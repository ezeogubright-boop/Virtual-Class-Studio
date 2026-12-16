// app/api/v1/auth/reset-password/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { userSessions, users } from '@/src/db/schema.ts';
import { hashPassword, logAudit } from '@/src/lib/auth-server.ts';

const schema = z.object({
  token: z.string().min(16),
  password: z.string().min(8).max(128),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Valid token and password (8+ chars) required.' }, { status: 400 });
    }

    const found = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.resetToken, parsed.data.token),
          gt(users.resetTokenExpiresAt, new Date())
        )
      )
      .limit(1);

    if (found.length === 0) {
      return NextResponse.json({ error: 'Reset token is invalid or expired.' }, { status: 400 });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    await db
      .update(users)
      .set({
        passwordHash,
        resetToken: null,
        resetTokenExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, found[0].id));

    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(eq(userSessions.userId, found[0].id));

    await logAudit(found[0].id, 'auth.password_reset', 'user', String(found[0].id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Reset password error:', error);
    return NextResponse.json({ error: 'Failed to reset password.' }, { status: 500 });
  }
}
