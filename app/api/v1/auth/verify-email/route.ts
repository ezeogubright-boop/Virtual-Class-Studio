// app/api/v1/auth/verify-email/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { users } from '@/src/db/schema.ts';
import { authenticateRequest } from '@/src/lib/auth-server.ts';

const schema = z.object({
  token: z.string().min(8).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const parsed = schema.safeParse(body);

    if (parsed.success && parsed.data.token) {
      const found = await db
        .select()
        .from(users)
        .where(eq(users.verificationToken, parsed.data.token))
        .limit(1);
      if (found.length === 0) {
        return NextResponse.json({ error: 'Invalid verification token.' }, { status: 400 });
      }
      await db
        .update(users)
        .set({ emailVerified: true, verificationToken: null, updatedAt: new Date() })
        .where(eq(users.id, found[0].id));
      return NextResponse.json({ verified: true });
    }

    const user = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    return NextResponse.json({
      verified: user.emailVerified,
      hasPendingToken: Boolean(user.verificationToken),
    });
  } catch (error) {
    console.error('Verify email error:', error);
    return NextResponse.json({ error: 'Verification failed.' }, { status: 500 });
  }
}
