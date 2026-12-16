// app/api/v1/admin/overview/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  auditLogs,
  classrooms,
  payments,
  platformSettings,
  promoCodes,
  questionReplies,
  questions,
  reactions,
  resources,
  subscriptionPlans,
  userSessions,
  users,
  userSubscriptions,
} from '@/src/db/schema.ts';
import {
  authenticateRequest,
  isAuthorizedAdmin,
  sanitizeUserForAdmin,
} from '@/src/lib/auth-server.ts';
import { ensurePlansSeeded } from '@/src/db/seed-defaults.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

export async function GET(req: NextRequest) {
  try {
    await ensurePlansSeeded();
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    if (!isAuthorizedAdmin(user)) {
      return NextResponse.json(
        {
          isAdmin: false,
          error: 'Authorized Instructor / Administrator access is required.',
        },
        { status: 403 }
      );
    }

    const [
      allUsers,
      allClassrooms,
      plans,
      activeSubs,
      allPayments,
      promos,
      logs,
      settingsRows,
      storageRows,
      recentQuestionsRows,
      recentReactionRows,
      reactionCountsRows,
      recentAuthLogins,
      recentSessions,
    ] = await Promise.all([
      db.select().from(users).orderBy(desc(users.lastLoginAt), desc(users.createdAt)),
      db
        .select({
          classroom: classrooms,
          instructorName: users.name,
        })
        .from(classrooms)
        .innerJoin(users, eq(classrooms.instructorId, users.id))
        .orderBy(desc(classrooms.createdAt)),
      db.select().from(subscriptionPlans).orderBy(subscriptionPlans.priceMonthlyCents),
      db.select().from(userSubscriptions).where(eq(userSubscriptions.status, 'active')),
      db.select().from(payments).orderBy(desc(payments.createdAt)).limit(50),
      db.select().from(promoCodes).orderBy(desc(promoCodes.createdAt)),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(50),
      db.select().from(platformSettings),
      db
        .select({ bytes: sql<number>`coalesce(sum(${resources.sizeBytes}), 0)::bigint` })
        .from(resources),
      db
        .select({
          question: questions,
          authorName: users.name,
          authorEmail: users.email,
          authorRole: users.role,
          classroomTitle: classrooms.title,
          classroomCode: classrooms.code,
        })
        .from(questions)
        .innerJoin(users, eq(questions.authorId, users.id))
        .leftJoin(classrooms, eq(questions.classroomId, classrooms.id))
        .orderBy(desc(questions.createdAt))
        .limit(40),
      db
        .select({
          id: reactions.id,
          type: reactions.type,
          isActive: reactions.isActive,
          userId: reactions.userId,
          userName: users.name,
          userEmail: users.email,
          classroomId: reactions.classroomId,
          classroomTitle: classrooms.title,
          classroomCode: classrooms.code,
          createdAt: reactions.createdAt,
        })
        .from(reactions)
        .innerJoin(users, eq(reactions.userId, users.id))
        .leftJoin(classrooms, eq(reactions.classroomId, classrooms.id))
        .where(eq(reactions.isActive, true))
        .orderBy(desc(reactions.createdAt))
        .limit(50),
      db
        .select({
          type: reactions.type,
          count: sql<number>`count(*)::int`,
        })
        .from(reactions)
        .where(eq(reactions.isActive, true))
        .groupBy(reactions.type),
      db
        .select({
          id: auditLogs.id,
          actorId: auditLogs.actorId,
          action: auditLogs.action,
          details: auditLogs.details,
          createdAt: auditLogs.createdAt,
          userName: users.name,
          userEmail: users.email,
          authProvider: users.authProvider,
          role: users.role,
        })
        .from(auditLogs)
        .innerJoin(users, eq(auditLogs.actorId, users.id))
        .where(
          inArray(auditLogs.action, [
            'auth.register.student',
            'auth.register.google',
            'auth.login.email',
            'auth.login.google',
            'admin.login_success',
            'classroom.join',
          ])
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(35),
      db
        .select({
          id: userSessions.id,
          userId: userSessions.userId,
          ipAddress: userSessions.ipAddress,
          networkIp: userSessions.networkIp,
          userAgent: userSessions.userAgent,
          createdAt: userSessions.createdAt,
          expiresAt: userSessions.expiresAt,
          revokedAt: userSessions.revokedAt,
          userName: users.name,
          userEmail: users.email,
          userRole: users.role,
          authProvider: users.authProvider,
        })
        .from(userSessions)
        .innerJoin(users, eq(userSessions.userId, users.id))
        .orderBy(desc(userSessions.createdAt))
        .limit(80),
    ]);

    const nowMs = Date.now();
    const loginSessions = recentSessions.map((s) => ({
      ...s,
      isActive: !s.revokedAt && new Date(s.expiresAt).getTime() > nowMs,
    }));

    const latestSessionByUser = new Map<number, (typeof loginSessions)[number]>();
    for (const s of loginSessions) {
      const existing = latestSessionByUser.get(s.userId);
      if (!existing || (!existing.isActive && s.isActive)) {
        latestSessionByUser.set(s.userId, s);
      }
    }

    const qIds = recentQuestionsRows.map((r) => r.question.id);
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

    const repliesByQ = new Map<number, typeof replyRows>();
    for (const rep of replyRows) {
      const list = repliesByQ.get(rep.questionId) || [];
      list.push(rep);
      repliesByQ.set(rep.questionId, list);
    }

    const totalRevenueCents = allPayments
      .filter((p) => p.status === 'succeeded')
      .reduce((acc, p) => acc + p.amountCents, 0);

    const settingsMap: Record<string, unknown> = {};
    for (const s of settingsRows) {
      if (s.key === 'general') {
        settingsMap[s.key] = s.value;
      }
    }

    const reactionTotals: Record<string, number> = {
      like: 0,
      applause: 0,
      understanding: 0,
      clarification: 0,
      raise_hand: 0,
    };
    for (const rc of reactionCountsRows) {
      reactionTotals[rc.type] = rc.count;
    }

    const hub = getRealtimeHub();
    const onlineStudents = hub.getOnlineStudents();

    return NextResponse.json({
      isAdmin: true,
      metrics: {
        totalUsers: allUsers.length,
        totalInstructors: allUsers.filter((u) => u.role === 'admin' || u.role === 'instructor')
          .length,
        totalStudents: allUsers.filter((u) => u.role === 'student').length,
        onlineStudentsCount: onlineStudents.length,
        pendingQuestionsCount: recentQuestionsRows.filter(
          (r) => r.question.status === 'pending'
        ).length,
        totalLikesCount: reactionTotals.like,
        activeClassrooms: allClassrooms.filter((c) =>
          ['live', 'paused', 'scheduled'].includes(c.classroom.status)
        ).length,
        liveSessions: allClassrooms.filter((c) => c.classroom.status === 'live').length,
        activeSubscriptions: activeSubs.length,
        totalRevenueCents,
        failedPayments: allPayments.filter((p) => p.status === 'failed').length,
        storageMb: Math.round((Number(storageRows[0]?.bytes || 0) / (1024 * 1024)) * 100) / 100,
      },
      onlineStudents,
      users: allUsers.map((u) => {
        const latestSess = latestSessionByUser.get(u.id);
        return {
          ...sanitizeUserForAdmin(u),
          latestSessionIp: latestSess?.ipAddress || null,
          latestNetworkIp: latestSess?.networkIp || null,
          latestSessionAt: latestSess?.createdAt || u.lastLoginAt || null,
        };
      }),
      loginSessions,
      classrooms: allClassrooms.map((c) => ({ ...c.classroom, instructorName: c.instructorName })),
      plans,
      payments: allPayments,
      promoCodes: promos,
      auditLogs: logs,
      studentQuestions: recentQuestionsRows.map((r) => ({
        ...r.question,
        authorName: r.authorName,
        authorEmail: r.authorEmail,
        authorRole: r.authorRole,
        classroomTitle: r.classroomTitle,
        classroomCode: r.classroomCode,
        replies: repliesByQ.get(r.question.id) || [],
      })),
      studentReactions: recentReactionRows,
      reactionTotals,
      recentStudentLogins: recentAuthLogins.map((ev) => {
        const det = (ev.details as { sessionIp?: string; networkIp?: string } | null) || null;
        const fallbackSess = ev.actorId ? latestSessionByUser.get(ev.actorId) : undefined;
        return {
          id: ev.id,
          actorId: ev.actorId,
          action: ev.action,
          createdAt: ev.createdAt,
          userName: ev.userName,
          userEmail: ev.userEmail,
          authProvider: ev.authProvider,
          role: ev.role,
          sessionIp: det?.sessionIp || fallbackSess?.ipAddress || null,
          networkIp: det?.networkIp || fallbackSess?.networkIp || null,
        };
      }),
      settings: settingsMap.general || {},
    });
  } catch (error) {
    console.error('Admin overview GET error:', error);
    return NextResponse.json({ error: 'Failed to load admin overview.' }, { status: 500 });
  }
}
