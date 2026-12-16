// app/api/v1/classrooms/[id]/questions/replies/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classroomMembers, classrooms, questionReplies, questions } from '@/src/db/schema.ts';
import { authenticateRequest, createNotification, logAudit } from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const createReplySchema = z.object({
  questionId: z.number().int().positive(),
  body: z.string().trim().min(1).max(2000),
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
    if (!Number.isInteger(classroomId) || classroomId <= 0) {
      return NextResponse.json({ error: 'Invalid classroom ID.' }, { status: 400 });
    }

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
      if (!member) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const body = await req.json().catch(() => null);
    const parsed = createReplySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Reply text is required.' }, { status: 400 });
    }

    const [question] = await db
      .select()
      .from(questions)
      .where(
        and(
          eq(questions.id, parsed.data.questionId),
          eq(questions.classroomId, classroomId)
        )
      )
      .limit(1);
    if (!question) {
      return NextResponse.json({ error: 'Question not found.' }, { status: 404 });
    }
    if (!isInstructor && question.authorId !== user.id && question.authorId !== cls.instructorId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [inserted] = await db
      .insert(questionReplies)
      .values({
        questionId: question.id,
        classroomId,
        authorId: user.id,
        body: parsed.data.body,
      })
      .returning();

    const reply = {
      id: inserted.id,
      questionId: inserted.questionId,
      authorId: user.id,
      authorName: user.name,
      authorRole: isInstructor ? 'instructor' : 'student',
      body: inserted.body,
      createdAt: inserted.createdAt,
    };

    const hub = getRealtimeHub();
    const replyEvent = { questionId: question.id, reply };
    if (!isInstructor) {
      hub.sendToClassroomInstructors(classroomId, 'question:reply-added', replyEvent);
      hub.sendToUser(user.id, 'question:reply-added', replyEvent);
    } else if (question.authorId !== user.id && question.authorId !== cls.instructorId) {
      hub.sendToClassroomInstructors(classroomId, 'question:reply-added', replyEvent);
      hub.sendToUser(question.authorId, 'question:reply-added', replyEvent);
    } else {
      hub.broadcastToRoom(classroomId, 'question:reply-added', replyEvent);
    }

    if (!isInstructor) {
      hub.broadcastToAdmins('student:question_answered', {
        questionId: question.id,
        classroomId,
        reply,
        respondedByName: user.name,
      });
      await createNotification(
        cls.instructorId,
        'question_reply',
        'New Student Reply',
        `${user.name} replied in ${cls.title}: "${parsed.data.body.slice(0, 80)}"`,
        `/studio/${classroomId}`
      );
    } else {
      const answerPayload = {
        questionId: question.id,
        classroomId,
        reply,
        respondedByName: user.name,
      };
      hub.sendToUser(question.authorId, 'student:question_answered', answerPayload);
      hub.broadcastToAdmins('student:question_answered', answerPayload);
      if (question.authorId !== user.id) {
        await createNotification(
          question.authorId,
          'question_answered',
          'Instructor Replied to Question',
          `${user.name} replied in ${cls.title}.`,
          `/studio/${classroomId}`
        );
      }
    }

    await logAudit(user.id, 'question.reply_created', 'question', String(question.id), {
      classroomId,
      replyId: inserted.id,
    });

    return NextResponse.json({ reply }, { status: 201 });
  } catch (error) {
    console.error('Question reply POST error:', error);
    return NextResponse.json({ error: 'Failed to submit reply.' }, { status: 500 });
  }
}
