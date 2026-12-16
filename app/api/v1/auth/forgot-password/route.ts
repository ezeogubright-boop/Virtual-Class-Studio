// app/api/v1/auth/forgot-password/route.ts
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { users } from '@/src/db/schema.ts';

import { isAuthorizedAdminEmail } from '@/src/lib/auth-server.ts';

const schema = z.object({
  email: z.string().trim().email(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Valid email is required.' }, { status: 400 });
    }

    const email = parsed.data.email.toLowerCase();
    if (isAuthorizedAdminEmail(email)) {
      return NextResponse.json({
        ok: true,
        message: 'If an account matches that email, a password reset link has been generated.',
      });
    }

    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (existing.length > 0) {
      const resetToken = crypto.randomBytes(24).toString('hex');
      const resetTokenExpiresAt = new Date(Date.now() + 1000 * 60 * 30);
      await db
        .update(users)
        .set({ resetToken, resetTokenExpiresAt, updatedAt: new Date() })
        .where(eq(users.id, existing[0].id));

      return NextResponse.json({
        ok: true,
        message: 'If an account matches that email, a password reset link has been generated.',
      });
    }

    return NextResponse.json({
      ok: true,
      message: 'If an account matches that email, a password reset link has been generated.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    return NextResponse.json({ error: 'Request failed.' }, { status: 500 });
  }
}
