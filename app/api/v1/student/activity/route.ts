// app/api/v1/student/activity/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  classroomMembers,
  classrooms,
  questionReplies,
  questions,
  reactions,
  users,
} from '@/src/db/schema.ts';
import {
  authenticateRequest,
  logAudit,
  notifyPrimaryAdmin,
} from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

async function loadStudentReactionSummary(userId: number) {
  const [countsRows, myRows] = await Promise.all([
    db
      .select({
        type: reactions.type,
        count: sql<number>`count(*)::int`,
      })
      .from(reactions)
      .where(and(eq(reactions.userId, userId), eq(reactions.isActive, true)))
      .groupBy(reactions.type),
    db
      .select({
        type: reactions.type,
      })
      .from(reactions)
      .where(and(eq(reactions.userId, userId), eq(reactions.isActive, true))),
  ]);

  const counts: Record<string, number> = {
    like: 0,
    applause: 0,
    understanding: 0,
    clarification: 0,
    raise_hand: 0,
  };
  for (const row of countsRows) {
    counts[row.type] = row.count;
  }

  const myActiveTypes = Array.from(new Set(myRows.map((r) => r.type)));
  return { counts, myActiveTypes };
}

export async function GET(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const [myQuestions, reactionSummary] = await Promise.all([
      db
        .select({
          question: questions,
          classroomTitle: classrooms.title,
          classroomCode: classrooms.code,
        })
        .from(questions)
        .leftJoin(classrooms, eq(questions.classroomId, classrooms.id))
        .where(eq(questions.authorId, user.id))
        .orderBy(desc(questions.createdAt))
        .limit(40),
      loadStudentReactionSummary(user.id),
    ]);

    const qIds = myQuestions.map((r) => r.question.id);
    const replyRows =
      qIds.length > 0
        ? await db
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
            .where(inArray(questionReplies.questionId, qIds))
            .orderBy(asc(questionReplies.createdAt))
        : [];

    const repliesMap = new Map<number, typeof replyRows>();
    for (const rep of replyRows) {
      const list = repliesMap.get(rep.questionId) || [];
      list.push(rep);
      repliesMap.set(rep.questionId, list);
    }

    return NextResponse.json({
      questions: myQuestions.map((r) => ({
        ...r.question,
        classroomTitle: r.classroomTitle,
        classroomCode: r.classroomCode,
        replies: repliesMap.get(r.question.id) || [],
      })),
      reactionCounts: reactionSummary.counts,
      myActiveReactions: reactionSummary.myActiveTypes,
    });
  } catch (error) {
    console.error('Student activity GET error:', error);
    return NextResponse.json({ error: 'Failed to load student activity.' }, { status: 500 });
  }
}

const activityPostSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('reaction'),
    type: z.enum(['like', 'applause', 'understanding', 'clarification', 'raise_hand']),
    classroomId: z.number().int().positive().nullable().optional(),
    mode: z.enum(['toggle', 'pulse']).optional(),
  }),
  z.object({
    kind: z.literal('question'),
    title: z.string().trim().max(160).optional(),
    body: z.string().trim().min(2, 'Enter a question first.').max(2000),
    classroomId: z.number().int().positive().nullable().optional(),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const raw = await req.json().catch(() => null);
    const parsed = activityPostSchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid student activity payload.' },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const classroomId = data.classroomId ?? null;
    let classroomTitle: string | null = null;
    let classroomCode: string | null = null;

    if (classroomId !== null) {
      const [cls] = await db
        .select()
        .from(classrooms)
        .where(eq(classrooms.id, classroomId))
        .limit(1);
      if (!cls) {
        return NextResponse.json({ error: 'Selected classroom not found.' }, { status: 404 });
      }
      if (cls.instructorId !== user.id && user.role !== 'admin') {
        const [member] = await db
          .select({ id: classroomMembers.id })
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
          return NextResponse.json(
            { error: 'Join this classroom before posting to it.' },
            { status: 403 }
          );
        }
      }
      classroomTitle = cls.title;
      classroomCode = cls.code;
    }

    const hub = getRealtimeHub();

    if (data.kind === 'reaction') {
      const shouldToggle =
        data.mode === 'toggle' ||
        (data.mode === undefined && (data.type === 'like' || data.type === 'raise_hand'));

      let activeNow = true;
      let reactionId = Date.now();

      if (shouldToggle) {
        const existing = await db
          .select()
          .from(reactions)
          .where(
            and(
              classroomId === null
                ? isNull(reactions.classroomId)
                : eq(reactions.classroomId, classroomId),
              eq(reactions.userId, user.id),
              eq(reactions.type, data.type),
              eq(reactions.isActive, true)
            )
          )
          .limit(1);

        if (existing.length > 0) {
          await db
            .update(reactions)
            .set({ isActive: false })
            .where(eq(reactions.id, existing[0].id));
          activeNow = false;
          reactionId = existing[0].id;
        } else {
          const [ins] = await db
            .insert(reactions)
            .values({
              classroomId,
              userId: user.id,
              type: data.type,
              isActive: true,
            })
            .returning();
          reactionId = ins.id;
        }
      } else {
        const [ins] = await db
          .insert(reactions)
          .values({
            classroomId,
            userId: user.id,
            type: data.type,
            isActive: true,
          })
          .returning();
        reactionId = ins.id;
      }

      const summary = await loadStudentReactionSummary(user.id);

      hub.broadcastToAdmins('student:reaction', {
        id: reactionId,
        type: data.type,
        isActive: activeNow,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        classroomId,
        classroomTitle,
        classroomCode,
        totalLikes: summary.counts.like,
        createdAt: new Date().toISOString(),
      });

      hub.sendToUser(user.id, 'student:reaction_counts_updated', {
        type: data.type,
        userId: user.id,
        isActive: activeNow,
        reactionCounts: summary.counts,
      });

      if (classroomId !== null) {
        const roomReactions = await db
          .select({
            id: reactions.id,
            type: reactions.type,
            userId: reactions.userId,
            userName: users.name,
            isActive: reactions.isActive,
          })
          .from(reactions)
          .innerJoin(users, eq(reactions.userId, users.id))
          .where(and(eq(reactions.classroomId, classroomId), eq(reactions.isActive, true)));

        hub.sendToClassroomInstructors(classroomId, 'reaction:updated', {
          reactions: roomReactions,
          latest: { type: data.type, userId: user.id, userName: user.name },
        });
        hub.sendToUser(user.id, 'reaction:updated', {
          reactions: roomReactions.filter((r) => r.userId === user.id),
          latest: { type: data.type, userId: user.id, userName: user.name },
        });
      }

      if (activeNow) {
        const reactionLabel =
          data.type === 'like'
            ? 'Like'
            : data.type
                .split('_')
                .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                .join(' ');
        await notifyPrimaryAdmin(
          'student_reaction',
          data.type === 'like'
            ? `New Like from ${user.name}`
            : `Student ${reactionLabel} from ${user.name}`,
          `${user.name} (${user.email}) sent a ${reactionLabel}${classroomTitle ? ` in ${classroomTitle}` : ' from the Student Dashboard'}.`,
          '/admin'
        );
      }

      await logAudit(user.id, `student.reaction.${data.type}`, 'reaction', String(reactionId), {
        active: activeNow,
        classroomId,
      });

      return NextResponse.json({
        active: activeNow,
        type: data.type,
        reactionCounts: summary.counts,
        myActiveReactions: summary.myActiveTypes,
      });
    }

    // Question submission from Student Dashboard
    const title = (data.title || '').trim() || 'Student Question';
    const [created] = await db
      .insert(questions)
      .values({
        classroomId,
        authorId: user.id,
        type: 'written',
        title,
        body: data.body,
        status: 'pending',
      })
      .returning();

    const enrichedQuestion = {
      ...created,
      authorName: user.name,
      authorEmail: user.email,
      authorRole: user.role === 'admin' ? 'instructor' : 'student',
      authorAvatar: user.avatarUrl,
      classroomTitle,
      classroomCode,
      replies: [],
    };

    hub.broadcastToAdmins('student:question', enrichedQuestion);

    if (classroomId !== null) {
      hub.sendToClassroomInstructors(classroomId, 'question:submitted', enrichedQuestion);
      hub.sendToUser(user.id, 'question:submitted', enrichedQuestion);
    }

    await notifyPrimaryAdmin(
      'question_submitted',
      `Question from ${user.name}`,
      `${user.name} (${user.email})${classroomTitle ? ` in ${classroomTitle}` : ''}: "${data.body.slice(0, 120)}"`,
      '/admin'
    );

    await logAudit(user.id, 'student.question_submitted', 'question', String(created.id), {
      classroomId,
    });

    return NextResponse.json({ question: enrichedQuestion }, { status: 201 });
  } catch (error) {
    console.error('Student activity POST error:', error);
    return NextResponse.json({ error: 'Failed to submit student activity.' }, { status: 500 });
  }
}
