// app/api/v1/auth/logout/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { userSessions } from '@/src/db/schema.ts';
import {
  authenticateRequest,
  clearSessionCookie,
  hashToken,
  invalidateUserAuthCache,
  logAudit,
  SESSION_COOKIE_NAME,
} from '@/src/lib/auth-server.ts';

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    const body = await req.json().catch(() => ({}));
    const allDevices = Boolean(body?.allDevices);

    if (user && allDevices) {
      await db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(userSessions.userId, user.id), isNull(userSessions.revokedAt)));
      await logAudit(user.id, 'auth.logout_all', 'user', String(user.id));
    } else {
      const authHeader = req.headers.get('authorization');
      const rawToken =
        (authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null) ||
        req.cookies.get(SESSION_COOKIE_NAME)?.value;
      if (rawToken) {
        await db
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(eq(userSessions.tokenHash, hashToken(rawToken)));
      }
      if (user) {
        invalidateUserAuthCache(user.id);
        await logAudit(user.id, 'auth.logout', 'user', String(user.id));
      }
    }
    if (user && allDevices) {
      invalidateUserAuthCache(user.id);
    }

    const res = NextResponse.json({ ok: true, allDevices });
    clearSessionCookie(res, req);
    return res;
  } catch (error) {
    console.error('Logout error:', error);
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res, req);
    return res;
  }
}
