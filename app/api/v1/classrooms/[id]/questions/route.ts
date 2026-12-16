// app/api/v1/classrooms/[id]/questions/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  classroomMembers,
  classrooms,
  questionPermissions,
  questionReplies,
  questions,
  users,
} from '@/src/db/schema.ts';
import {
  authenticateRequest,
  createNotification,
  logAudit,
} from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

async function canSubmitQuestion(classroomId: number, userId: number, type: 'written' | 'voice') {
  const [perm] = await db
    .select()
    .from(questionPermissions)
    .where(eq(questionPermissions.classroomId, classroomId))
    .limit(1);

  if (!perm) return { allowed: true };

  if (perm.windowMode === 'closed') {
    return { allowed: false, reason: 'Question submissions are currently closed by the instructor.' };
  }
  if (perm.windowMode === 'timed' && perm.windowExpiresAt) {
    if (new Date(perm.windowExpiresAt).getTime() <= Date.now()) {
      return { allowed: false, reason: 'The question submission window has expired.' };
    }
  }
  if (perm.windowMode === 'selective') {
    const allowedIds = perm.allowedUserIds || [];
    if (!allowedIds.includes(userId)) {
      return { allowed: false, reason: 'Question submissions are restricted to selected students.' };
    }
  }
  if (type === 'written' && !perm.writtenEnabled) {
    return { allowed: false, reason: 'Written questions are currently disabled.' };
  }
  if (type === 'voice' && !perm.voiceEnabled) {
    return { allowed: false, reason: 'Voice-note questions are currently disabled.' };
  }
  return { allowed: true };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);

    const [cls] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!cls) {
      return NextResponse.json({ error: 'Classroom not found.' }, { status: 404 });
    }

    const isInstructor = cls.instructorId === user.id || user.role === 'admin';
    if (!isInstructor) {
      const [member] = await db
        .select()
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.classroomId, classroomId),
            eq(classroomMembers.userId, user.id),
            eq(classroomMembers.membershipStatus, 'approved')
          )
        )
        .limit(1);
      if (!member) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const rows = await db
      .select({
        question: questions,
        authorName: users.name,
        authorRole: users.role,
        authorAvatar: users.avatarUrl,
      })
      .from(questions)
      .innerJoin(users, eq(questions.authorId, users.id))
      .where(eq(questions.classroomId, classroomId))
      .orderBy(desc(questions.isPinned), desc(questions.createdAt));

    const visibleRows = isInstructor
      ? rows
      : rows.filter(
          (r) => r.question.authorId === user.id || r.question.authorId === cls.instructorId
        );

    const replyRows = await db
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
      .orderBy(asc(questionReplies.createdAt));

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

    for (const rep of replyRows) {
      if (!isInstructor && rep.authorId !== user.id && rep.authorId !== cls.instructorId) {
        continue;
      }
      const list = repliesByQuestion.get(rep.questionId) || [];
      list.push({
        ...rep,
        authorRole:
          rep.authorId === cls.instructorId || rep.authorRole === 'admin'
            ? 'instructor'
            : 'student',
      });
      repliesByQuestion.set(rep.questionId, list);
    }

    return NextResponse.json({
      questions: visibleRows.map((r) => ({
        ...r.question,
        authorName: r.authorName,
        authorRole:
          r.question.authorId === cls.instructorId || r.authorRole === 'admin'
            ? 'instructor'
            : 'student',
        authorAvatar: r.authorAvatar,
        replies: repliesByQuestion.get(r.question.id) || [],
      })),
    });
  } catch (error) {
    console.error('Questions GET error:', error);
    return NextResponse.json({ error: 'Failed to load questions.' }, { status: 500 });
  }
}

const createQuestionSchema = z.object({
  type: z.enum(['written', 'voice']),
  title: z.string().trim().max(160).optional(),
  body: z.string().trim().max(2000).optional(),
  fileRef: z.string().trim().max(160).optional(),
  screenshotPath: z.string().max(300).optional(),
  voiceNotePath: z.string().max(300).optional(),
  voiceDurationSeconds: z.number().int().min(0).max(600).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);
    const [cls] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!cls) return NextResponse.json({ error: 'Classroom not found.' }, { status: 404 });

    const isInstructor = cls.instructorId === user.id || user.role === 'admin';
    if (!isInstructor) {
      const [member] = await db
        .select()
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.classroomId, classroomId),
            eq(classroomMembers.userId, user.id),
            eq(classroomMembers.membershipStatus, 'approved')
          )
        )
        .limit(1);
      if (!member) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      if (!member.questionAllowed) {
        return NextResponse.json(
          { error: 'Your question permission has been paused by the instructor.' },
          { status: 403 }
        );
      }
    }

    const body = await req.json();
    const parsed = createQuestionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid question submission.' }, { status: 400 });
    }

    if (!isInstructor) {
      const check = await canSubmitQuestion(classroomId, user.id, parsed.data.type);
      if (!check.allowed) {
        return NextResponse.json({ error: check.reason }, { status: 403 });
      }
    }

    if (parsed.data.type === 'written' && !parsed.data.body) {
      return NextResponse.json({ error: 'Question text is required.' }, { status: 400 });
    }
    if (parsed.data.type === 'voice' && !parsed.data.voiceNotePath) {
      return NextResponse.json({ error: 'Voice recording is required.' }, { status: 400 });
    }

    const [created] = await db
      .insert(questions)
      .values({
        classroomId,
        authorId: user.id,
        type: parsed.data.type,
        title: parsed.data.title || (parsed.data.type === 'voice' ? 'Voice Question' : 'Student Question'),
        body: parsed.data.body || '',
        fileRef: parsed.data.fileRef || '',
        screenshotPath: parsed.data.screenshotPath || null,
        voiceNotePath: parsed.data.voiceNotePath || null,
        voiceDurationSeconds: parsed.data.voiceDurationSeconds || 0,
        status: 'pending',
      })
      .returning();

    const enriched = {
      ...created,
      authorName: user.name,
      authorRole: isInstructor ? 'instructor' : 'student',
      authorAvatar: user.avatarUrl,
      replies: [],
    };

    const hub = getRealtimeHub();
    if (isInstructor) {
      hub.broadcastToRoom(classroomId, 'question:submitted', enriched);
    } else {
      hub.sendToClassroomInstructors(classroomId, 'question:submitted', enriched);
      hub.sendToUser(user.id, 'question:submitted', enriched);
    }

    if (!isInstructor) {
      hub.broadcastToAdmins('student:question', {
        ...enriched,
        authorEmail: user.email,
        classroomTitle: cls.title,
        classroomCode: cls.code,
      });
      await createNotification(
        cls.instructorId,
        'question_submitted',
        'New Student Question',
        `${user.name} submitted a ${parsed.data.type} question in ${cls.title}.`,
        `/studio/${classroomId}`
      );
    }

    await logAudit(user.id, 'question.submitted', 'question', String(created.id), {
      classroomId,
      type: created.type,
    });

    return NextResponse.json({ question: enriched }, { status: 201 });
  } catch (error) {
    console.error('Questions POST error:', error);
    return NextResponse.json({ error: 'Failed to submit question.' }, { status: 500 });
  }
}

const patchQuestionSchema = z.object({
  questionId: z.number().int().positive(),
  status: z.enum(['pending', 'in_progress', 'answered', 'archived']).optional(),
  isPinned: z.boolean().optional(),
  responseText: z.string().max(2000).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);
    const [cls] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!cls || (cls.instructorId !== user.id && user.role !== 'admin')) {
      return NextResponse.json({ error: 'Only the instructor can manage questions.' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = patchQuestionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid question update.' }, { status: 400 });
    }

    const [updated] = await db
      .update(questions)
      .set({
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.isPinned !== undefined ? { isPinned: parsed.data.isPinned } : {}),
        ...(parsed.data.responseText !== undefined
          ? {
              responseText: parsed.data.responseText,
              respondedById: user.id,
              respondedAt: new Date(),
              status: parsed.data.status || 'answered',
            }
          : {}),
      })
      .where(
        and(eq(questions.id, parsed.data.questionId), eq(questions.classroomId, classroomId))
      )
      .returning();

    if (!updated) return NextResponse.json({ error: 'Question not found.' }, { status: 404 });

    if (parsed.data.responseText) {
      await createNotification(
        updated.authorId,
        'question_answered',
        'Your Question Was Answered',
        `${user.name} responded to your question in ${cls.title}.`,
        `/studio/${classroomId}`
      );
    }

    const hub = getRealtimeHub();
    if (updated.authorId === cls.instructorId) {
      hub.broadcastToRoom(classroomId, 'question:updated', updated);
    } else {
      hub.sendToClassroomInstructors(classroomId, 'question:updated', updated);
      hub.sendToUser(updated.authorId, 'question:updated', updated);
    }
    if (parsed.data.responseText) {
      const answerPayload = {
        questionId: updated.id,
        classroomId,
        responseText: updated.responseText,
        respondedByName: user.name,
        status: updated.status,
      };
      hub.sendToUser(updated.authorId, 'student:question_answered', answerPayload);
      hub.broadcastToAdmins('student:question_answered', answerPayload);
    }
    return NextResponse.json({ question: updated });
  } catch (error) {
    console.error('Questions PATCH error:', error);
    return NextResponse.json({ error: 'Failed to update question.' }, { status: 500 });
  }
}
