// app/api/v1/admin/users/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  auditLogs,
  classroomMembers,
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

    const search = (req.nextUrl.searchParams.get('search') || '').trim().toLowerCase();
    const roleFilter = (req.nextUrl.searchParams.get('role') || 'all').trim().toLowerCase();
    const providerFilter = (req.nextUrl.searchParams.get('provider') || 'all').trim().toLowerCase();
    const statusFilter = (req.nextUrl.searchParams.get('status') || 'all').trim().toLowerCase();

    const [allUsers, activeSubs, memberCounts, authEvents, recentSessions] = await Promise.all([
      db.select().from(users).orderBy(desc(users.lastLoginAt), desc(users.createdAt)),
      db
        .select({
          userId: userSubscriptions.userId,
          planSlug: subscriptionPlans.slug,
          planName: subscriptionPlans.name,
        })
        .from(userSubscriptions)
        .innerJoin(subscriptionPlans, eq(userSubscriptions.planId, subscriptionPlans.id))
        .where(eq(userSubscriptions.status, 'active')),
      db
        .select({
          userId: classroomMembers.userId,
          count: sql<number>`count(*)::int`,
        })
        .from(classroomMembers)
        .groupBy(classroomMembers.userId),
      db
        .select({
          id: auditLogs.id,
          actorId: auditLogs.actorId,
          action: auditLogs.action,
          details: auditLogs.details,
          createdAt: auditLogs.createdAt,
          userName: users.name,
          userEmail: users.email,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorId, users.id))
        .where(
          inArray(auditLogs.action, [
            'auth.register.student',
            'auth.register.google',
            'auth.login.email',
            'auth.login.google',
            'admin.login_success',
          ])
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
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
        .limit(100),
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

    const subMap = new Map<number, { planSlug: string; planName: string }>();
    for (const s of activeSubs) {
      if (!subMap.has(s.userId)) {
        subMap.set(s.userId, { planSlug: s.planSlug, planName: s.planName });
      }
    }

    const classCountMap = new Map<number, number>();
    for (const mc of memberCounts) {
      classCountMap.set(mc.userId, mc.count);
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();

    const enrichedUsers = allUsers.map((u) => {
      const sanitized = sanitizeUserForAdmin(u);
      const planInfo = subMap.get(u.id);
      const latestSess = latestSessionByUser.get(u.id);
      return {
        ...sanitized,
        planSlug: planInfo?.planSlug || 'free',
        planName: planInfo?.planName || 'Free',
        enrolledClassroomsCount: classCountMap.get(u.id) || 0,
        latestSessionIp: latestSess?.ipAddress || null,
        latestNetworkIp: latestSess?.networkIp || null,
        latestUserAgent: latestSess?.userAgent || null,
        latestSessionAt: latestSess?.createdAt || u.lastLoginAt || null,
      };
    });

    const filteredUsers = enrichedUsers.filter((u) => {
      if (search) {
        const matchesSearch =
          u.name.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search) ||
          (u.latestSessionIp || '').toLowerCase().includes(search) ||
          String(u.id).includes(search);
        if (!matchesSearch) return false;
      }
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (providerFilter !== 'all' && (u.authProvider || 'email') !== providerFilter) return false;
      if (statusFilter === 'active' && u.isSuspended) return false;
      if (statusFilter === 'suspended' && !u.isSuspended) return false;
      return true;
    });

    const metrics = {
      totalUsers: allUsers.length,
      registeredToday: allUsers.filter((u) => new Date(u.createdAt).getTime() >= todayMs).length,
      activeToday: allUsers.filter(
        (u) => u.lastLoginAt && new Date(u.lastLoginAt).getTime() >= todayMs
      ).length,
      studentsCount: allUsers.filter((u) => u.role === 'student').length,
      googleUsersCount: allUsers.filter((u) => u.authProvider === 'google').length,
      emailUsersCount: allUsers.filter((u) => u.authProvider === 'email').length,
      suspendedCount: allUsers.filter((u) => u.isSuspended).length,
      activeSessionsCount: loginSessions.filter((s) => s.isActive).length,
    };

    return NextResponse.json({
      isAdmin: true,
      metrics,
      users: filteredUsers,
      loginSessions,
      recentAuthEvents: authEvents.map((ev) => {
        const det = (ev.details as { sessionIp?: string; networkIp?: string } | null) || null;
        const fallbackSess = ev.actorId ? latestSessionByUser.get(ev.actorId) : undefined;
        return {
          id: ev.id,
          actorId: ev.actorId,
          action: ev.action,
          createdAt: ev.createdAt,
          userName: ev.userName,
          userEmail: ev.userEmail,
          sessionIp: det?.sessionIp || fallbackSess?.ipAddress || null,
          networkIp: det?.networkIp || fallbackSess?.networkIp || null,
        };
      }),
    });
  } catch (error) {
    console.error('Admin users GET error:', error);
    return NextResponse.json({ error: 'Failed to load admin users directory.' }, { status: 500 });
  }
}
