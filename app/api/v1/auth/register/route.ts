// app/api/v1/auth/register/route.ts
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { platformSettings, users } from '@/src/db/schema.ts';
import {
  attachSessionCookie,
  createNotification,
  createUserSession,
  extractRequestNetworkIp,
  getUserEntitlements,
  hashPassword,
  isAuthorizedAdminEmail,
  logAudit,
  notifyPrimaryAdmin,
  sanitizeUser,
} from '@/src/lib/auth-server.ts';
import { ensurePlansSeeded } from '@/src/db/seed-defaults.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
  email: z.string().trim().email('Enter a valid email address').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export async function POST(req: NextRequest) {
  try {
    await ensurePlansSeeded();
    const body = await req.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid registration data.' },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();

    // Prevent overwriting the reserved Instructor/Admin email via public student signup
    if (isAuthorizedAdminEmail(email)) {
      return NextResponse.json(
        {
          error:
            'This email is already reserved for the Instructor / Admin account. Click "Continue with Google" or use the Instructor / Admin tab to sign in, or use another email for a student account.',
        },
        { status: 409 }
      );
    }

    // Check platform public registration toggle
    const settingsRows = await db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'general'))
      .limit(1);
    const allowPublicRegistration =
      (settingsRows[0]?.value as { allowPublicRegistration?: boolean } | undefined)
        ?.allowPublicRegistration !== false;
    if (!allowPublicRegistration) {
      return NextResponse.json(
        { error: 'New student registrations are currently paused by the administrator.' },
        { status: 423 }
      );
    }

    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      if (!existing[0].passwordHash) {
        return NextResponse.json(
          {
            error:
              'An account with this email already exists via Google Sign-In. Click "Continue with Google" to sign in.',
          },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: 'An account with this email already exists.' }, { status: 409 });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const verificationToken = crypto.randomBytes(24).toString('hex');
    const uid = `local_${crypto.randomUUID()}`;
    const now = new Date();

    // Public registration strictly creates student accounts and logs login #1
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email,
        name: parsed.data.name,
        passwordHash,
        role: 'student',
        authProvider: 'email',
        loginCount: 1,
        lastLoginAt: now,
        verificationToken,
        emailVerified: false,
      })
      .returning();

    const networkIp = extractRequestNetworkIp(req);
    const { token, expiresAt, sessionIp } = await createUserSession(
      created.id,
      req.headers.get('user-agent') || '',
      networkIp
    );

    await createNotification(
      created.id,
      'welcome',
      'Welcome to Virtual Class Studio',
      'Your student account is active. Log in to an ongoing class session or view your assignments.',
      '/student'
    );

    await logAudit(created.id, 'auth.register.student', 'user', String(created.id), {
      role: 'student',
      provider: 'email',
      sessionIp,
      networkIp,
    });

    await notifyPrimaryAdmin(
      'student_registered',
      'New Student Registered',
      `${created.name} (${created.email}) created a student account (Session IP: ${sessionIp}).`,
      '/admin/users'
    );

    getRealtimeHub().broadcastToAdmins('student:logged_in', {
      id: created.id,
      name: created.name,
      email: created.email,
      role: created.role,
      authProvider: 'email',
      loginCount: created.loginCount,
      lastLoginAt: created.lastLoginAt,
      sessionIp,
      loginAt: now.toISOString(),
      action: 'register',
    });

    const entitlements = await getUserEntitlements(created.id);
    const res = NextResponse.json(
      {
        user: sanitizeUser(created),
        token,
        sessionIp,
        verificationToken,
        entitlements,
      },
      { status: 201 }
    );
    attachSessionCookie(res, token, expiresAt, req);
    return res;
  } catch (error) {
    console.error('Register error:', error);
    return NextResponse.json({ error: 'Registration failed. Please try again.' }, { status: 500 });
  }
}
