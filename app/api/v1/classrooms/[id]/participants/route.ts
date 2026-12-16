// app/api/v1/classrooms/[id]/participants/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classroomMembers, classrooms, users } from '@/src/db/schema.ts';
import {
  authenticateRequest,
  createNotification,
  getUserEntitlements,
  logAudit,
} from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const updateMemberSchema = z.object({
  userId: z.number().int().positive(),
  membershipStatus: z.enum(['pending', 'approved', 'rejected', 'removed']).optional(),
  micAllowed: z.boolean().optional(),
  canEditCode: z.boolean().optional(),
  questionAllowed: z.boolean().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);
    const [classroom] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!classroom) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const isInstructor = classroom.instructorId === user.id || user.role === 'admin';
    if (!isInstructor) {
      const [member] = await db
        .select()
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.classroomId, classroomId),
            eq(classroomMembers.userId, user.id)
          )
        )
        .limit(1);
      if (!member || member.membershipStatus !== 'approved') {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const rows = await db
      .select({
        id: classroomMembers.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        avatarUrl: users.avatarUrl,
        membershipStatus: classroomMembers.membershipStatus,
        micAllowed: classroomMembers.micAllowed,
        canEditCode: classroomMembers.canEditCode,
        questionAllowed: classroomMembers.questionAllowed,
        isOnline: classroomMembers.isOnline,
        attendanceStatus: classroomMembers.attendanceStatus,
        joinedAt: classroomMembers.joinedAt,
      })
      .from(classroomMembers)
      .innerJoin(users, eq(classroomMembers.userId, users.id))
      .where(eq(classroomMembers.classroomId, classroomId))
      .orderBy(desc(classroomMembers.joinedAt));

    return NextResponse.json({
      participants: isInstructor ? rows : rows.filter((r) => r.userId === user.id),
    });
  } catch (error) {
    console.error('Participants GET error:', error);
    return NextResponse.json({ error: 'Failed to load participants.' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);
    const [classroom] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!classroom) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (classroom.instructorId !== user.id && user.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = updateMemberSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid participant update.' }, { status: 400 });
    }

    const { userId, membershipStatus, micAllowed, canEditCode, questionAllowed } = parsed.data;

    // Enforce plan student limit before approving a pending student
    if (membershipStatus === 'approved') {
      const entitlements = await getUserEntitlements(classroom.instructorId);
      const countRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.classroomId, classroomId),
            eq(classroomMembers.membershipStatus, 'approved')
          )
        );
      const currentApproved = countRows[0]?.count || 0;
      const effectiveLimit = Math.min(
        classroom.maxCapacity,
        entitlements.plan.maxStudentsPerClassroom
      );

      if (currentApproved >= effectiveLimit) {
        return NextResponse.json(
          {
            error: `Classroom capacity reached (${effectiveLimit} students on ${entitlements.plan.name} plan). Upgrade your plan to admit more students.`,
            code: 'CAPACITY_LIMIT_REACHED',
            currentPlan: entitlements.plan.slug,
            limit: effectiveLimit,
          },
          { status: 402 }
        );
      }
    }

    const [updated] = await db
      .update(classroomMembers)
      .set({
        ...(membershipStatus !== undefined ? { membershipStatus } : {}),
        ...(micAllowed !== undefined ? { micAllowed } : {}),
        ...(canEditCode !== undefined ? { canEditCode } : {}),
        ...(questionAllowed !== undefined ? { questionAllowed } : {}),
      })
      .where(
        and(
          eq(classroomMembers.classroomId, classroomId),
          eq(classroomMembers.userId, userId)
        )
      )
      .returning();

    if (!updated) {
      return NextResponse.json({ error: 'Participant not found.' }, { status: 404 });
    }

    if (membershipStatus === 'approved') {
      await createNotification(
        userId,
        'admission_approved',
        'Classroom Admission Approved',
        `You have been admitted to ${classroom.title}.`,
        `/studio/${classroomId}`
      );
    }

    const hub = getRealtimeHub();
    hub.updatePeerPermissions(classroomId, userId, {
      canEditCode: updated.canEditCode,
      micAllowed: updated.micAllowed,
    });
    hub.sendToClassroomInstructors(classroomId, 'participant:updated', updated);
    hub.sendToUser(userId, 'participant:updated', updated);
    hub.broadcastToAdmins('participant:updated', updated);
    if (micAllowed === false) {
      const mutedPayload = {
        userId,
        micEnabled: false,
        cameraEnabled: false,
        isSpeaking: false,
        audioLevel: 0,
      };
      hub.sendToClassroomInstructors(classroomId, 'media:state', mutedPayload);
      hub.sendToUser(userId, 'media:state', mutedPayload);
    }
    if (membershipStatus === 'removed' || membershipStatus === 'rejected') {
      hub.sendToUser(userId, 'participant:removed', { classroomId });
    }

    await logAudit(user.id, 'participant.updated', 'classroom_member', String(updated.id), {
      userId,
      membershipStatus,
      micAllowed,
      canEditCode,
    });

    return NextResponse.json({ participant: updated });
  } catch (error) {
    console.error('Participants PATCH error:', error);
    return NextResponse.json({ error: 'Failed to update participant.' }, { status: 500 });
  }
}
