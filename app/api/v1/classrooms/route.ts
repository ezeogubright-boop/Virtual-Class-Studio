// app/api/v1/classrooms/route.ts
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  classroomInvitations,
  classroomMembers,
  classrooms,
  users,
} from '@/src/db/schema.ts';
import {
  authenticateRequest,
  getUserEntitlements,
  logAudit,
} from '@/src/lib/auth-server.ts';
import { initializeClassroomWorkspace } from '@/src/db/seed-defaults.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const createClassroomSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(5).max(1000),
  category: z.string().trim().min(2).max(60).default('Web Development'),
  language: z.string().trim().min(1).max(40).default('TypeScript'),
  thumbnailColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default('#8B7CFF'),
  scheduledAt: z.string().optional(),
  durationMinutes: z.number().int().min(15).max(480).default(60),
  maxCapacity: z.number().int().min(1).max(1000).default(10),
  visibility: z.enum(['public', 'private', 'unlisted']).default('private'),
  requireApproval: z.boolean().default(false),
  accessCode: z.string().max(32).optional(),
  recordingConsentEnabled: z.boolean().default(false),
});

export async function GET(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const filterStatus = req.nextUrl.searchParams.get('status');

    if (user.role === 'admin') {
      const all = await db
        .select({
          classroom: classrooms,
          instructorName: users.name,
          instructorEmail: users.email,
        })
        .from(classrooms)
        .innerJoin(users, eq(classrooms.instructorId, users.id))
        .orderBy(desc(classrooms.createdAt));

      const filtered = filterStatus
        ? all.filter((r) => r.classroom.status === filterStatus)
        : all;

      return NextResponse.json({
        classrooms: filtered.map((r) => ({
          ...r.classroom,
          instructorName: r.instructorName,
          instructorEmail: r.instructorEmail,
        })),
      });
    }

    if (user.role === 'instructor') {
      const owned = await db
        .select()
        .from(classrooms)
        .where(eq(classrooms.instructorId, user.id))
        .orderBy(desc(classrooms.createdAt));

      const memberCounts = owned.length
        ? await db
            .select()
            .from(classroomMembers)
            .where(
              inArray(
                classroomMembers.classroomId,
                owned.map((c) => c.id)
              )
            )
        : [];

      const countMap = new Map<number, number>();
      for (const m of memberCounts) {
        if (m.membershipStatus === 'approved') {
          countMap.set(m.classroomId, (countMap.get(m.classroomId) || 0) + 1);
        }
      }

      const enriched = owned
        .filter((c) => !filterStatus || c.status === filterStatus)
        .map((c) => ({
          ...c,
          instructorName: user.name,
          studentCount: countMap.get(c.id) || 0,
        }));

      return NextResponse.json({ classrooms: enriched });
    }

    // Student view: joined classrooms + public available classrooms + ongoing live sessions (in parallel)
    const [memberships, publicRooms, ongoingRooms] = await Promise.all([
      db
        .select({
          classroom: classrooms,
          membershipStatus: classroomMembers.membershipStatus,
          instructorName: users.name,
        })
        .from(classroomMembers)
        .innerJoin(classrooms, eq(classroomMembers.classroomId, classrooms.id))
        .innerJoin(users, eq(classrooms.instructorId, users.id))
        .where(eq(classroomMembers.userId, user.id))
        .orderBy(desc(classroomMembers.joinedAt)),
      db
        .select({
          classroom: classrooms,
          instructorName: users.name,
        })
        .from(classrooms)
        .innerJoin(users, eq(classrooms.instructorId, users.id))
        .where(eq(classrooms.visibility, 'public'))
        .orderBy(desc(classrooms.createdAt))
        .limit(20),
      db
        .select({
          classroom: classrooms,
          instructorName: users.name,
        })
        .from(classrooms)
        .innerJoin(users, eq(classrooms.instructorId, users.id))
        .where(inArray(classrooms.status, ['live', 'paused']))
        .orderBy(desc(classrooms.startedAt), desc(classrooms.createdAt))
        .limit(20),
    ]);

    const membershipMap = new Map(
      memberships.map((m) => [m.classroom.id, m.membershipStatus])
    );

    const sanitizeForStudent = (
      cls: typeof classrooms.$inferSelect,
      instructorName: string,
      membershipStatus?: string
    ) => ({
      id: cls.id,
      code: cls.code,
      title: cls.title,
      description: cls.description,
      category: cls.category,
      language: cls.language,
      thumbnailColor: cls.thumbnailColor,
      scheduledAt: cls.scheduledAt,
      durationMinutes: cls.durationMinutes,
      maxCapacity: cls.maxCapacity,
      visibility: cls.visibility,
      requireApproval: cls.requireApproval,
      requiresAccessCode: Boolean(cls.accessCode),
      status: cls.status,
      startedAt: cls.startedAt,
      instructorName,
      ...(membershipStatus ? { membershipStatus } : {}),
    });

    return NextResponse.json({
      classrooms: memberships.map((m) =>
        sanitizeForStudent(m.classroom, m.instructorName, m.membershipStatus)
      ),
      discover: publicRooms
        .filter((r) => !membershipMap.has(r.classroom.id) && r.classroom.status !== 'archived')
        .map((r) => sanitizeForStudent(r.classroom, r.instructorName)),
      ongoingSessions: ongoingRooms
        .filter((r) => r.classroom.visibility !== 'unlisted' || membershipMap.has(r.classroom.id))
        .map((r) =>
          sanitizeForStudent(
            r.classroom,
            r.instructorName,
            membershipMap.get(r.classroom.id)
          )
        ),
    });
  } catch (error) {
    console.error('Classrooms GET error:', error);
    return NextResponse.json({ error: 'Failed to load classrooms.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'instructor' && user.role !== 'admin') {
      return NextResponse.json(
        { error: 'Only instructors can create classrooms.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = createClassroomSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid classroom fields.' },
        { status: 400 }
      );
    }

    const entitlements = await getUserEntitlements(user.id);
    if (
      user.role !== 'admin' &&
      entitlements.usage.activeClassrooms >= entitlements.plan.maxActiveClassrooms
    ) {
      return NextResponse.json(
        {
          error: `Your ${entitlements.plan.name} plan allows up to ${entitlements.plan.maxActiveClassrooms} active classrooms.`,
          code: 'CAPACITY_LIMIT_REACHED',
          currentPlan: entitlements.plan.slug,
          limit: entitlements.plan.maxActiveClassrooms,
        },
        { status: 402 }
      );
    }

    const cappedCapacity =
      user.role === 'admin'
        ? parsed.data.maxCapacity
        : Math.min(parsed.data.maxCapacity, entitlements.plan.maxStudentsPerClassroom);

    const code = `VCS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const [created] = await db
      .insert(classrooms)
      .values({
        code,
        instructorId: user.id,
        title: parsed.data.title,
        description: parsed.data.description,
        category: parsed.data.category,
        language: parsed.data.language,
        thumbnailColor: parsed.data.thumbnailColor,
        scheduledAt: parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : new Date(),
        durationMinutes: parsed.data.durationMinutes,
        maxCapacity: cappedCapacity,
        visibility: parsed.data.visibility,
        requireApproval: parsed.data.requireApproval,
        accessCode: parsed.data.accessCode?.trim() || null,
        status: 'scheduled',
        recordingConsentEnabled: parsed.data.recordingConsentEnabled,
      })
      .returning();

    const inviteToken = crypto.randomBytes(12).toString('base64url');
    const [invite] = await db
      .insert(classroomInvitations)
      .values({
        classroomId: created.id,
        token: inviteToken,
        createdById: user.id,
      })
      .returning();

    await initializeClassroomWorkspace(created.id, created.title, created.language);
    await logAudit(user.id, 'classroom.created', 'classroom', String(created.id), {
      code: created.code,
    });

    const hub = getRealtimeHub();
    hub.broadcastToAdmins('classroom:created', { classroom: created });
    if (created.visibility === 'public') {
      hub.broadcastToAllStudents('classroom:created', { classroom: created });
    }

    return NextResponse.json(
      {
        classroom: created,
        invitation: invite,
        entitlements,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Classrooms POST error:', error);
    return NextResponse.json({ error: 'Failed to create classroom.' }, { status: 500 });
  }
}
