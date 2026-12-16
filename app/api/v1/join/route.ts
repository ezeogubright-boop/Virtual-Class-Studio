// app/api/v1/join/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  classroomInvitations,
  classroomMembers,
  classrooms,
  users,
} from '@/src/db/schema.ts';
import {
  authenticateRequest,
  createNotification,
  getUserEntitlements,
  logAudit,
  notifyPrimaryAdmin,
} from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

async function resolveClassroomByTokenOrCode(tokenOrCode: string) {
  const clean = tokenOrCode.trim();
  const invRows = await db
    .select()
    .from(classroomInvitations)
    .where(eq(classroomInvitations.token, clean))
    .limit(1);

  if (invRows.length > 0) {
    const inv = invRows[0];
    if (inv.revokedAt) {
      return { error: 'This invitation link has been revoked.', status: 410 as const };
    }
    if (inv.expiresAt && new Date(inv.expiresAt) < new Date()) {
      return { error: 'This invitation link has expired.', status: 410 as const };
    }
    if (inv.maxUses && inv.usedCount >= inv.maxUses) {
      return { error: 'This invitation link has reached its maximum uses.', status: 410 as const };
    }
    const [cls] = await db
      .select({
        classroom: classrooms,
        instructorName: users.name,
      })
      .from(classrooms)
      .innerJoin(users, eq(classrooms.instructorId, users.id))
      .where(eq(classrooms.id, inv.classroomId))
      .limit(1);
    if (!cls) return { error: 'Classroom not found.', status: 404 as const };
    return { classroom: cls.classroom, instructorName: cls.instructorName, invitation: inv };
  }

  const clsRows = await db
    .select({
      classroom: classrooms,
      instructorName: users.name,
    })
    .from(classrooms)
    .innerJoin(users, eq(classrooms.instructorId, users.id))
    .where(eq(classrooms.code, clean.toUpperCase()))
    .limit(1);

  if (clsRows.length === 0) {
    return { error: 'Invalid invitation link or classroom code.', status: 404 as const };
  }
  return {
    classroom: clsRows[0].classroom,
    instructorName: clsRows[0].instructorName,
    invitation: null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const code = req.nextUrl.searchParams.get('code') || '';
    if (!code) {
      return NextResponse.json({ error: 'Invitation code is required.' }, { status: 400 });
    }

    const resolved = await resolveClassroomByTokenOrCode(code);
    if ('error' in resolved) {
      return NextResponse.json({ error: resolved.error }, { status: resolved.status });
    }

    const { classroom, instructorName } = resolved;
    const countRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(classroomMembers)
      .where(
        and(
          eq(classroomMembers.classroomId, classroom.id),
          eq(classroomMembers.membershipStatus, 'approved')
        )
      );

    return NextResponse.json({
      classroom: {
        id: classroom.id,
        code: classroom.code,
        title: classroom.title,
        description: classroom.description,
        category: classroom.category,
        language: classroom.language,
        thumbnailColor: classroom.thumbnailColor,
        scheduledAt: classroom.scheduledAt,
        durationMinutes: classroom.durationMinutes,
        status: classroom.status,
        requireApproval: classroom.requireApproval,
        requiresAccessCode: Boolean(classroom.accessCode),
        instructorName,
        currentStudents: countRows[0]?.count || 0,
        maxCapacity: classroom.maxCapacity,
      },
    });
  } catch (error) {
    console.error('Join GET error:', error);
    return NextResponse.json({ error: 'Failed to verify invitation.' }, { status: 500 });
  }
}

const joinSchema = z.object({
  code: z.string().min(2),
  accessCode: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Please sign in to join.' }, { status: 401 });

    const body = await req.json();
    const parsed = joinSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invitation code is required.' }, { status: 400 });
    }

    const resolved = await resolveClassroomByTokenOrCode(parsed.data.code);
    if ('error' in resolved) {
      return NextResponse.json({ error: resolved.error }, { status: resolved.status });
    }

    const { classroom, invitation } = resolved;

    if (classroom.status === 'suspended' || classroom.status === 'archived') {
      return NextResponse.json(
        { error: 'This classroom is no longer accepting participants.' },
        { status: 410 }
      );
    }

    if (classroom.instructorId === user.id) {
      return NextResponse.json({
        classroomId: classroom.id,
        membershipStatus: 'approved',
        classroomStatus: classroom.status,
      });
    }

    if (classroom.accessCode && classroom.accessCode !== (parsed.data.accessCode || '').trim()) {
      return NextResponse.json({ error: 'Invalid classroom access code.' }, { status: 401 });
    }

    const existing = await db
      .select()
      .from(classroomMembers)
      .where(
        and(
          eq(classroomMembers.classroomId, classroom.id),
          eq(classroomMembers.userId, user.id)
        )
      )
      .limit(1);

    if (existing.length > 0) {
      if (existing[0].membershipStatus === 'removed' || existing[0].membershipStatus === 'rejected') {
        return NextResponse.json(
          { error: 'You do not have permission to enter this classroom.' },
          { status: 423 }
        );
      }
      if (user.role === 'student') {
        getRealtimeHub().broadcastToAdmins('student:joined_class', {
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          classroomId: classroom.id,
          classroomTitle: classroom.title,
          membershipStatus: existing[0].membershipStatus,
        });
      }
      return NextResponse.json({
        classroomId: classroom.id,
        membershipStatus: existing[0].membershipStatus,
        classroomStatus: classroom.status,
      });
    }

    // Enforce instructor's subscription student capacity limit
    const entitlements = await getUserEntitlements(classroom.instructorId);
    const approvedCountRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(classroomMembers)
      .where(
        and(
          eq(classroomMembers.classroomId, classroom.id),
          eq(classroomMembers.membershipStatus, 'approved')
        )
      );
    const currentApproved = approvedCountRows[0]?.count || 0;
    const effectiveLimit = Math.min(
      classroom.maxCapacity,
      entitlements.plan.maxStudentsPerClassroom
    );

    if (!classroom.requireApproval && currentApproved >= effectiveLimit) {
      await createNotification(
        classroom.instructorId,
        'capacity_reached',
        'Classroom Capacity Reached',
        `${user.name} attempted to join ${classroom.title}, which has reached its ${effectiveLimit}-student limit on your ${entitlements.plan.name} plan.`,
        '/subscription'
      );
      return NextResponse.json(
        {
          error: `This classroom has reached its ${effectiveLimit}-student capacity limit.`,
          code: 'CAPACITY_LIMIT_REACHED',
          currentPlan: entitlements.plan.slug,
          limit: effectiveLimit,
        },
        { status: 402 }
      );
    }

    const membershipStatus = classroom.requireApproval ? 'pending' : 'approved';
    const [member] = await db
      .insert(classroomMembers)
      .values({
        classroomId: classroom.id,
        userId: user.id,
        role: 'student',
        membershipStatus,
      })
      .returning();

    if (invitation) {
      await db
        .update(classroomInvitations)
        .set({ usedCount: invitation.usedCount + 1 })
        .where(eq(classroomInvitations.id, invitation.id));
    }

    const hub = getRealtimeHub();
    const participantPayload = {
      ...member,
      name: user.name,
      email: user.email,
      avatarUrl: user.avatarUrl,
    };
    hub.sendToClassroomInstructors(classroom.id, 'participant:updated', participantPayload);
    hub.sendToUser(user.id, 'participant:updated', participantPayload);
    hub.broadcastToAdmins('participant:updated', participantPayload);

    if (membershipStatus === 'pending') {
      await createNotification(
        classroom.instructorId,
        'join_request',
        'Student Join Request',
        `${user.name} (${user.email}) requested to join ${classroom.title}.`,
        `/classes/${classroom.id}`
      );
      await notifyPrimaryAdmin(
        'join_request',
        'Student Join Request',
        `${user.name} (${user.email}) requested to join ${classroom.title}.`,
        `/classes/${classroom.id}`,
        classroom.instructorId
      );
    } else if (user.role === 'student') {
      await notifyPrimaryAdmin(
        'student_joined_class',
        'Student Joined Classroom',
        `${user.name} (${user.email}) joined ${classroom.title}.`,
        `/classes/${classroom.id}`
      );
    }

    if (user.role === 'student') {
      hub.broadcastToAdmins('student:joined_class', {
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        classroomId: classroom.id,
        classroomTitle: classroom.title,
        membershipStatus,
      });
    }

    await logAudit(user.id, 'classroom.join', 'classroom', String(classroom.id), {
      membershipStatus,
    });

    return NextResponse.json({
      classroomId: classroom.id,
      membershipStatus,
      classroomStatus: classroom.status,
    });
  } catch (error) {
    console.error('Join POST error:', error);
    return NextResponse.json({ error: 'Failed to join classroom.' }, { status: 500 });
  }
}
