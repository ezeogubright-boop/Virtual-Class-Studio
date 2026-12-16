// app/api/v1/classrooms/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  boardStates,
  classroomInvitations,
  classroomMembers,
  classrooms,
  classroomSessions,
  projectFiles,
  projects,
  questionPermissions,
  questionReplies,
  questions,
  resources,
  users,
} from '@/src/db/schema.ts';
import {
  authenticateRequest,
  getUserEntitlements,
  logAudit,
} from '@/src/lib/auth-server.ts';
import { initializeClassroomWorkspace } from '@/src/db/seed-defaults.ts';

const patchSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  description: z.string().trim().min(5).max(1000).optional(),
  category: z.string().trim().min(2).max(60).optional(),
  language: z.string().trim().min(1).max(40).optional(),
  scheduledAt: z.string().optional(),
  durationMinutes: z.number().int().min(15).max(480).optional(),
  maxCapacity: z.number().int().min(1).max(1000).optional(),
  visibility: z.enum(['public', 'private', 'unlisted']).optional(),
  requireApproval: z.boolean().optional(),
  accessCode: z.string().max(32).nullable().optional(),
  recordingConsentEnabled: z.boolean().optional(),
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
    if (!Number.isInteger(classroomId) || classroomId <= 0) {
      return NextResponse.json({ error: 'Invalid classroom ID.' }, { status: 400 });
    }

    const found = await db
      .select({
        classroom: classrooms,
        instructorName: users.name,
        instructorEmail: users.email,
        instructorAvatar: users.avatarUrl,
      })
      .from(classrooms)
      .innerJoin(users, eq(classrooms.instructorId, users.id))
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (found.length === 0) {
      return NextResponse.json({ error: 'Classroom not found.' }, { status: 404 });
    }

    const classroom = found[0].classroom;
    const isInstructor = classroom.instructorId === user.id || user.role === 'admin';

    let membership: typeof classroomMembers.$inferSelect | null = null;
    if (!isInstructor) {
      const mRows = await db
        .select()
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.classroomId, classroomId),
            eq(classroomMembers.userId, user.id)
          )
        )
        .limit(1);

      if (mRows.length === 0 || mRows[0].membershipStatus !== 'approved') {
        return NextResponse.json(
          {
            error: 'Access denied. You are not an approved member of this classroom.',
            membershipStatus: mRows[0]?.membershipStatus || 'none',
          },
          { status: 403 }
        );
      }
      membership = mRows[0];
    }

    await initializeClassroomWorkspace(classroomId, classroom.title, classroom.language);

    const [
      projectRows,
      participants,
      classResources,
      boardStateRows,
      qPermRows,
      classQuestions,
      replyRows,
      invitations,
      sessions,
      instructorEntitlements,
    ] = await Promise.all([
      db
        .select()
        .from(projects)
        .where(eq(projects.classroomId, classroomId))
        .limit(1),
      db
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
        .orderBy(desc(classroomMembers.joinedAt)),
      db
        .select()
        .from(resources)
        .where(eq(resources.classroomId, classroomId))
        .orderBy(desc(resources.createdAt)),
      db
        .select()
        .from(boardStates)
        .where(eq(boardStates.classroomId, classroomId))
        .limit(1),
      db
        .select()
        .from(questionPermissions)
        .where(eq(questionPermissions.classroomId, classroomId))
        .limit(1),
      db
        .select({
          question: questions,
          authorName: users.name,
          authorRole: users.role,
          authorAvatar: users.avatarUrl,
        })
        .from(questions)
        .innerJoin(users, eq(questions.authorId, users.id))
        .where(eq(questions.classroomId, classroomId))
        .orderBy(desc(questions.isPinned), desc(questions.createdAt)),
      db
        .select({
          id: questionReplies.id,
          questionId: questionReplies.questionId,
          authorId: questionReplies.authorId,
          authorName: users.name,
          authorRole: users.role,
          body: questionReplies.body,
          createdAt: questionReplies.createdAt,
        })
        .from(questionReplies)
        .innerJoin(users, eq(questionReplies.authorId, users.id))
        .where(eq(questionReplies.classroomId, classroomId))
        .orderBy(asc(questionReplies.createdAt)),
      isInstructor
        ? db
            .select()
            .from(classroomInvitations)
            .where(eq(classroomInvitations.classroomId, classroomId))
            .orderBy(desc(classroomInvitations.createdAt))
        : Promise.resolve([]),
      db
        .select()
        .from(classroomSessions)
        .where(eq(classroomSessions.classroomId, classroomId))
        .orderBy(desc(classroomSessions.startedAt)),
      getUserEntitlements(classroom.instructorId),
    ]);

    const project = projectRows[0];
    const boardState = boardStateRows[0];
    const qPerm = qPermRows[0];

    const files = project
      ? await db
          .select()
          .from(projectFiles)
          .where(eq(projectFiles.projectId, project.id))
          .orderBy(projectFiles.path)
      : [];

    const repliesByQuestion = new Map<
      number,
      Array<{
        id: number;
        questionId: number;
        authorId: number;
        authorName: string;
        authorRole: string;
        body: string;
        createdAt: Date;
      }>
    >();

    for (const r of replyRows) {
      if (!isInstructor && r.authorId !== user.id && r.authorId !== classroom.instructorId) {
        continue;
      }
      const list = repliesByQuestion.get(r.questionId) || [];
      list.push({
        ...r,
        authorRole:
          r.authorId === classroom.instructorId || r.authorRole === 'admin'
            ? 'instructor'
            : 'student',
      });
      repliesByQuestion.set(r.questionId, list);
    }

    const visibleQuestions = isInstructor
      ? classQuestions
      : classQuestions.filter(
          (r) =>
            r.question.authorId === user.id ||
            r.question.authorId === classroom.instructorId
        );

    return NextResponse.json({
      classroom: {
        ...classroom,
        accessCode: isInstructor ? classroom.accessCode : undefined,
        requiresAccessCode: Boolean(classroom.accessCode),
        instructorName: found[0].instructorName,
        instructorEmail: isInstructor ? found[0].instructorEmail : undefined,
        instructorAvatar: found[0].instructorAvatar,
      },
      isInstructor,
      membership,
      project,
      files,
      participants: isInstructor
        ? participants
        : participants.filter((p) => p.userId === user.id),
      resources: classResources,
      boardState,
      questionPermission: qPerm,
      questions: visibleQuestions.map((r) => ({
        ...r.question,
        authorName: r.authorName,
        authorRole:
          r.question.authorId === classroom.instructorId || r.authorRole === 'admin'
            ? 'instructor'
            : 'student',
        authorAvatar: r.authorAvatar,
        replies: repliesByQuestion.get(r.question.id) || [],
      })),
      invitations,
      sessions,
      instructorPlanLimit: instructorEntitlements.plan.maxStudentsPerClassroom,
    });
  } catch (error) {
    console.error('Classroom GET error:', error);
    return NextResponse.json({ error: 'Failed to load classroom.' }, { status: 500 });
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
    const [existing] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!existing) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    if (existing.instructorId !== user.id && user.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = patchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid update payload.' }, { status: 400 });
    }

    const entitlements = await getUserEntitlements(existing.instructorId);
    const cappedMax =
      parsed.data.maxCapacity !== undefined
        ? user.role === 'admin'
          ? parsed.data.maxCapacity
          : Math.min(parsed.data.maxCapacity, entitlements.plan.maxStudentsPerClassroom)
        : undefined;

    const [updated] = await db
      .update(classrooms)
      .set({
        ...(parsed.data.title ? { title: parsed.data.title } : {}),
        ...(parsed.data.description ? { description: parsed.data.description } : {}),
        ...(parsed.data.category ? { category: parsed.data.category } : {}),
        ...(parsed.data.language ? { language: parsed.data.language } : {}),
        ...(parsed.data.scheduledAt ? { scheduledAt: new Date(parsed.data.scheduledAt) } : {}),
        ...(parsed.data.durationMinutes ? { durationMinutes: parsed.data.durationMinutes } : {}),
        ...(cappedMax !== undefined ? { maxCapacity: cappedMax } : {}),
        ...(parsed.data.visibility ? { visibility: parsed.data.visibility } : {}),
        ...(parsed.data.requireApproval !== undefined
          ? { requireApproval: parsed.data.requireApproval }
          : {}),
        ...(parsed.data.accessCode !== undefined ? { accessCode: parsed.data.accessCode } : {}),
        ...(parsed.data.recordingConsentEnabled !== undefined
          ? { recordingConsentEnabled: parsed.data.recordingConsentEnabled }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(classrooms.id, classroomId))
      .returning();

    await logAudit(user.id, 'classroom.updated', 'classroom', String(classroomId));
    return NextResponse.json({ classroom: updated });
  } catch (error) {
    console.error('Classroom PATCH error:', error);
    return NextResponse.json({ error: 'Failed to update classroom.' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);
    const [existing] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!existing) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    if (existing.instructorId !== user.id && user.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await db.delete(classrooms).where(eq(classrooms.id, classroomId));
    await logAudit(user.id, 'classroom.deleted', 'classroom', String(classroomId));
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error('Classroom DELETE error:', error);
    return NextResponse.json({ error: 'Failed to delete classroom.' }, { status: 500 });
  }
}
