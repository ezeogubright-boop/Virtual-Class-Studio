// app/api/v1/subscriptions/current/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { payments, userSubscriptions } from '@/src/db/schema.ts';
import {
  authenticateRequest,
  getUserEntitlements,
  logAudit,
} from '@/src/lib/auth-server.ts';

export async function GET(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const entitlements = await getUserEntitlements(user.id);
    const billingHistory = await db
      .select()
      .from(payments)
      .where(eq(payments.userId, user.id))
      .orderBy(desc(payments.createdAt))
      .limit(50);

    return NextResponse.json({
      entitlements,
      payments: billingHistory,
    });
  } catch (error) {
    console.error('Current subscription GET error:', error);
    return NextResponse.json({ error: 'Failed to load subscription.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    if (body?.action === 'cancel') {
      await db
        .update(userSubscriptions)
        .set({ cancelAtPeriodEnd: true, updatedAt: new Date() })
        .where(
          and(
            eq(userSubscriptions.userId, user.id),
            eq(userSubscriptions.status, 'active')
          )
        );
      await logAudit(user.id, 'subscription.cancel_requested', 'user', String(user.id));
      const entitlements = await getUserEntitlements(user.id);
      return NextResponse.json({ ok: true, entitlements });
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (error) {
    console.error('Subscription POST error:', error);
    return NextResponse.json({ error: 'Failed to update subscription.' }, { status: 500 });
  }
}
