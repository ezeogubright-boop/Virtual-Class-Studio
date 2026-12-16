// app/api/v1/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { users } from '@/src/db/schema.ts';
import {
  attachSessionCookie,
  authenticateFirebaseIdToken,
  createUserSession,
  extractRequestNetworkIp,
  getUserEntitlements,
  invalidateUserAuthCache,
  isAuthorizedAdminEmail,
  logAudit,
  notifyPrimaryAdmin,
  sanitizeUser,
  verifyPassword,
} from '@/src/lib/auth-server.ts';
import { ensurePlansSeeded } from '@/src/db/seed-defaults.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const loginSchema = z.object({
  email: z.string().trim().email().optional(),
  password: z.string().optional(),
  firebaseIdToken: z.string().optional(),
  portal: z.enum(['student', 'admin']).optional(),
});

export async function POST(req: NextRequest) {
  try {
    await ensurePlansSeeded();
    const body = await req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid login request.' }, { status: 400 });
    }

    const ua = req.headers.get('user-agent') || '';
    const networkIp = extractRequestNetworkIp(req);

    // Google / Firebase Sign-In flow (defaults to student portal unless explicitly admin portal)
    if (parsed.data.firebaseIdToken) {
      const portal = parsed.data.portal === 'admin' ? 'admin' : 'student';
      const authResult = await authenticateFirebaseIdToken(parsed.data.firebaseIdToken, {
        trackLogin: true,
        portal,
      });
      if (!authResult.ok) {
        return NextResponse.json({ error: authResult.error }, { status: authResult.status });
      }

      const user = authResult.user;
      const { token, expiresAt, sessionIp } = await createUserSession(user.id, ua, networkIp);
      await logAudit(user.id, 'auth.login.google', 'user', String(user.id), {
        isNewUser: authResult.isNewUser,
        provider: 'google',
        role: user.role,
        portal,
        sessionIp,
        networkIp,
      });
      const entitlements = await getUserEntitlements(user.id);

      if (user.role === 'student') {
        if (authResult.isNewUser) {
          await notifyPrimaryAdmin(
            'student_registered',
            'New Student Registered',
            `${user.name} (${user.email}) registered via Google (Session IP: ${sessionIp}).`,
            '/admin/users'
          );
        } else {
          await notifyPrimaryAdmin(
            'student_login',
            'Student Signed In',
            `${user.name} (${user.email}) signed into the Student Dashboard (Session IP: ${sessionIp}).`,
            '/admin'
          );
        }

        getRealtimeHub().broadcastToAdmins('student:logged_in', {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          authProvider: user.authProvider,
          loginCount: user.loginCount,
          lastLoginAt: user.lastLoginAt,
          sessionIp,
          loginAt: new Date().toISOString(),
          action: authResult.isNewUser ? 'register' : 'login',
        });
      }

      const res = NextResponse.json({
        user: sanitizeUser(user),
        token,
        sessionIp,
        entitlements,
        isNewUser: authResult.isNewUser,
      });
      attachSessionCookie(res, token, expiresAt, req);
      return res;
    }

    // Student Email + Password login flow
    if (!parsed.data.email || !parsed.data.password) {
      return NextResponse.json(
        { error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();

    // Block password login for the authorized Instructor/Admin email (must use Google or secret access code)
    if (isAuthorizedAdminEmail(email)) {
      return NextResponse.json(
        {
          error:
            'This account uses Google Sign-In or the Instructor / Admin secret access code.',
        },
        { status: 401 }
      );
    }

    const found = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (found.length === 0) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const dbUser = found[0];
    if (dbUser.isSuspended) {
      return NextResponse.json(
        { error: 'This account has been suspended. Contact support.' },
        { status: 423 }
      );
    }

    if (!dbUser.passwordHash) {
      return NextResponse.json(
        {
          error:
            'This account uses Google Sign-In. Click "Continue with Google" above or reset your password to add a password.',
        },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(parsed.data.password, dbUser.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 });
    }

    const now = new Date();
    const [updatedUser] = await db
      .update(users)
      .set({
        role: dbUser.role !== 'student' ? 'student' : dbUser.role,
        lastLoginAt: now,
        loginCount: sql`${users.loginCount} + 1`,
        updatedAt: now,
      })
      .where(eq(users.id, dbUser.id))
      .returning();

    invalidateUserAuthCache(updatedUser.id);
    const { token, expiresAt, sessionIp } = await createUserSession(updatedUser.id, ua, networkIp);
    await logAudit(updatedUser.id, 'auth.login.email', 'user', String(updatedUser.id), {
      provider: 'email',
      sessionIp,
      networkIp,
    });
    const entitlements = await getUserEntitlements(updatedUser.id);

    await notifyPrimaryAdmin(
      'student_login',
      'Student Signed In',
      `${updatedUser.name} (${updatedUser.email}) signed into the Student Dashboard (Session IP: ${sessionIp}).`,
      '/admin'
    );

    getRealtimeHub().broadcastToAdmins('student:logged_in', {
      id: updatedUser.id,
      name: updatedUser.name,
      email: updatedUser.email,
      role: updatedUser.role,
      authProvider: updatedUser.authProvider,
      loginCount: updatedUser.loginCount,
      lastLoginAt: updatedUser.lastLoginAt,
      sessionIp,
      loginAt: now.toISOString(),
      action: 'login',
    });

    const res = NextResponse.json({
      user: sanitizeUser(updatedUser),
      token,
      sessionIp,
      entitlements,
    });
    attachSessionCookie(res, token, expiresAt, req);
    return res;
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json({ error: 'Authentication failed.' }, { status: 500 });
  }
}
