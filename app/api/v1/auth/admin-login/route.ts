// app/api/v1/auth/admin-login/route.ts
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { platformSettings, users } from '@/src/db/schema.ts';
import {
  attachSessionCookie,
  AUTHORIZED_ADMIN_EMAIL,
  createUserSession,
  ensureSessionSecret,
  extractRequestNetworkIp,
  getSessionSecret,
  getUserEntitlements,
  invalidateUserAuthCache,
  isAuthorizedAdminEmail,
  logAudit,
  sanitizeUser,
} from '@/src/lib/auth-server.ts';
import { ensurePlansSeeded } from '@/src/db/seed-defaults.ts';

const adminLoginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  code: z.string().trim().min(1, 'Access code is required.').max(64),
});

interface LockoutState {
  attempts: number;
  lockedUntil?: number;
  updatedAt: number;
}

const LOCKOUT_KEY = 'admin_login_lockout';
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 2 * 60 * 1000;

function timingSafeCodeMatch(candidate: string, expected: string): boolean {
  const secret = getSessionSecret();
  const candDigest = crypto.createHmac('sha256', secret).update(candidate).digest();
  const expDigest = crypto.createHmac('sha256', secret).update(expected).digest();
  return crypto.timingSafeEqual(candDigest, expDigest);
}

export async function POST(req: NextRequest) {
  try {
    await ensurePlansSeeded();
    await ensureSessionSecret();
    const body = await req.json().catch(() => null);
    const parsed = adminLoginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Valid email and access code are required.' },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const submittedCode = parsed.data.code.trim();
    const ip = extractRequestNetworkIp(req);
    const ua = req.headers.get('user-agent') || '';

    if (!isAuthorizedAdminEmail(email)) {
      await logAudit(null, 'admin.login_rejected_email', 'auth', email.slice(0, 120), { ip });
      return NextResponse.json({ error: 'Unauthorized email address.' }, { status: 401 });
    }

    const lockoutRows = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, LOCKOUT_KEY))
      .limit(1);

    const existingState = lockoutRows[0]?.value as unknown as LockoutState | undefined;
    const now = Date.now();

    if (existingState?.lockedUntil && now < existingState.lockedUntil) {
      const waitSeconds = Math.ceil((existingState.lockedUntil - now) / 1000);
      return NextResponse.json(
        {
          error: `Too many failed attempts. Please wait ${waitSeconds}s before trying again.`,
        },
        { status: 429 }
      );
    }

    const activeAttempts =
      existingState?.lockedUntil && now >= existingState.lockedUntil
        ? 0
        : existingState?.attempts || 0;

    const expectedCode = (process.env.ADMIN_ACCESS_CODE || '2810').trim();
    const matches = timingSafeCodeMatch(submittedCode, expectedCode);

    if (!matches) {
      const nextAttempts = activeAttempts + 1;
      const lockedOut = nextAttempts >= MAX_ATTEMPTS;
      const nextState: LockoutState = {
        attempts: nextAttempts,
        ...(lockedOut ? { lockedUntil: now + LOCKOUT_MS } : {}),
        updatedAt: now,
      };

      await db
        .insert(platformSettings)
        .values({
          key: LOCKOUT_KEY,
          value: nextState as unknown as Record<string, unknown>,
        })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: {
            value: nextState as unknown as Record<string, unknown>,
            updatedAt: new Date(),
          },
        });

      await logAudit(null, 'admin.login_failed_code', 'auth', AUTHORIZED_ADMIN_EMAIL, {
        attempts: nextAttempts,
        ip,
      });

      return NextResponse.json(
        {
          error: lockedOut
            ? 'Maximum access attempts exceeded. Wait 2 minutes and try again.'
            : `Invalid access code. ${MAX_ATTEMPTS - nextAttempts} attempt(s) remaining.`,
        },
        { status: lockedOut ? 429 : 401 }
      );
    }

    // Clear lockout counter on success
    const resetState: LockoutState = { attempts: 0, updatedAt: now };
    await db
      .insert(platformSettings)
      .values({
        key: LOCKOUT_KEY,
        value: resetState as unknown as Record<string, unknown>,
      })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: {
          value: resetState as unknown as Record<string, unknown>,
          updatedAt: new Date(),
        },
      });

    // Provision or load the single authorized admin/instructor account
    const existingUsers = await db
      .select()
      .from(users)
      .where(eq(users.email, AUTHORIZED_ADMIN_EMAIL))
      .limit(1);

    const nowDate = new Date();
    let adminUser = existingUsers[0];
    if (adminUser) {
      if (adminUser.isSuspended) {
        return NextResponse.json(
          { error: 'This administrator account is suspended.' },
          { status: 423 }
        );
      }
      const [updated] = await db
        .update(users)
        .set({
          role: 'admin',
          emailVerified: true,
          authProvider: adminUser.authProvider || 'access_code',
          loginCount: sql`${users.loginCount} + 1`,
          lastLoginAt: nowDate,
          updatedAt: nowDate,
        })
        .where(eq(users.id, adminUser.id))
        .returning();
      adminUser = updated;
    } else {
      const [created] = await db
        .insert(users)
        .values({
          uid: `admin_${crypto.randomUUID()}`,
          email: AUTHORIZED_ADMIN_EMAIL,
          name: 'Lead Instructor & Admin',
          role: 'admin',
          authProvider: 'access_code',
          loginCount: 1,
          lastLoginAt: nowDate,
          emailVerified: true,
        })
        .returning();
      adminUser = created;
    }

    invalidateUserAuthCache(adminUser.id);
    const { token, expiresAt, sessionIp } = await createUserSession(adminUser.id, ua, ip);
    await logAudit(adminUser.id, 'admin.login_success', 'user', String(adminUser.id), {
      sessionIp,
      networkIp: ip,
    });
    const entitlements = await getUserEntitlements(adminUser.id);

    const res = NextResponse.json({
      user: sanitizeUser(adminUser),
      token,
      sessionIp,
      entitlements,
    });
    attachSessionCookie(res, token, expiresAt, req);
    return res;
  } catch (error) {
    console.error('Admin login error:', error);
    return NextResponse.json({ error: 'Authentication failed.' }, { status: 500 });
  }
}
