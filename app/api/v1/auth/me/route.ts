// app/api/v1/auth/me/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { users } from '@/src/db/schema.ts';
import {
  authenticateRequest,
  clearSessionCookie,
  getSessionIpForToken,
  getUserEntitlements,
  invalidateUserAuthCache,
  logAudit,
  sanitizeUser,
  SESSION_COOKIE_NAME,
} from '@/src/lib/auth-server.ts';

const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  bio: z.string().max(400).optional(),
  timezone: z.string().max(80).optional(),
  avatarUrl: z.string().max(500).nullable().optional(),
  notificationPrefs: z
    .object({
      emailInvites: z.boolean(),
      emailClassStart: z.boolean(),
      emailQuestionReplies: z.boolean(),
      inAppAll: z.boolean(),
    })
    .optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) {
      const res = NextResponse.json({ user: null }, { status: 401 });
      if (req.cookies.get(SESSION_COOKIE_NAME)?.value) {
        clearSessionCookie(res, req);
      }
      return res;
    }
    const cookieToken = req.cookies.get(SESSION_COOKIE_NAME)?.value || null;
    const authHeader = req.headers.get('authorization');
    const wsToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : cookieToken;
    const [entitlements, sessionIp] = await Promise.all([
      getUserEntitlements(user.id),
      wsToken ? getSessionIpForToken(wsToken) : Promise.resolve(null),
    ]);

    return NextResponse.json({
      user: sanitizeUser(user),
      entitlements,
      wsToken,
      sessionIp,
    });
  } catch (error) {
    console.error('Me GET error:', error);
    return NextResponse.json({ error: 'Failed to load profile.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid profile update.' }, { status: 400 });
    }

    const [updated] = await db
      .update(users)
      .set({
        ...(parsed.data.name ? { name: parsed.data.name } : {}),
        ...(parsed.data.bio !== undefined ? { bio: parsed.data.bio } : {}),
        ...(parsed.data.timezone ? { timezone: parsed.data.timezone } : {}),
        ...(parsed.data.avatarUrl !== undefined ? { avatarUrl: parsed.data.avatarUrl } : {}),
        ...(parsed.data.notificationPrefs
          ? { notificationPrefs: parsed.data.notificationPrefs }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning();

    invalidateUserAuthCache(user.id);
    await logAudit(user.id, 'profile.updated', 'user', String(user.id));
    return NextResponse.json({ user: sanitizeUser(updated) });
  } catch (error) {
    console.error('Me PATCH error:', error);
    return NextResponse.json({ error: 'Failed to update profile.' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    await logAudit(user.id, 'account.deleted', 'user', String(user.id));
    await db.delete(users).where(eq(users.id, user.id));
    invalidateUserAuthCache(user.id);

    const res = NextResponse.json({ deleted: true });
    clearSessionCookie(res, req);
    return res;
  } catch (error) {
    console.error('Account DELETE error:', error);
    return NextResponse.json({ error: 'Failed to delete account.' }, { status: 500 });
  }
}
