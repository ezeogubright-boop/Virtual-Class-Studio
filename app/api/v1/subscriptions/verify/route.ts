// app/api/v1/subscriptions/verify/route.ts
import Stripe from 'stripe';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { payments, userSubscriptions } from '@/src/db/schema.ts';
import {
  authenticateRequest,
  createNotification,
  getUserEntitlements,
  logAudit,
} from '@/src/lib/auth-server.ts';

const verifySchema = z.object({
  provider: z.enum(['stripe', 'paystack']),
  reference: z.string().min(4),
});

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid verification payload.' }, { status: 400 });
    }

    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.providerReference, parsed.data.reference))
      .limit(1);

    if (!payment || payment.userId !== user.id) {
      return NextResponse.json({ error: 'Payment record not found.' }, { status: 404 });
    }

    if (payment.status === 'succeeded') {
      const entitlements = await getUserEntitlements(user.id);
      return NextResponse.json({ verified: true, entitlements });
    }

    let confirmed = false;
    let billingCycle = 'monthly';

    if (parsed.data.provider === 'stripe' && process.env.STRIPE_SECRET_KEY) {
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
      const session = await stripe.checkout.sessions.retrieve(parsed.data.reference);
      confirmed = session.payment_status === 'paid';
      billingCycle = session.metadata?.billingCycle || 'monthly';
    } else if (parsed.data.provider === 'paystack' && process.env.PAYSTACK_SECRET_KEY) {
      const res = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(parsed.data.reference)}`,
        {
          headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` },
        }
      );
      const json = await res.json();
      confirmed = Boolean(json.status && json.data?.status === 'success');
      billingCycle = json.data?.metadata?.billingCycle || 'monthly';
    } else {
      return NextResponse.json(
        { error: 'Payment provider secret key is not configured on the server.' },
        { status: 503 }
      );
    }

    if (!confirmed) {
      await db
        .update(payments)
        .set({ status: 'failed', failureReason: 'Payment not completed at provider.' })
        .where(eq(payments.id, payment.id));
      return NextResponse.json({ verified: false, error: 'Payment was not confirmed.' }, { status: 402 });
    }

    const now = new Date();
    const periodEnd = new Date(
      now.getTime() + (billingCycle === 'annual' ? 365 : 30) * 24 * 3600 * 1000
    );

    await db
      .update(userSubscriptions)
      .set({ status: 'canceled', updatedAt: now })
      .where(eq(userSubscriptions.userId, user.id));

    const [sub] = await db
      .insert(userSubscriptions)
      .values({
        userId: user.id,
        planId: payment.planId!,
        provider: parsed.data.provider,
        providerSubscriptionId: parsed.data.reference,
        status: 'active',
        billingCycle,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
      })
      .returning();

    await db
      .update(payments)
      .set({ status: 'succeeded', subscriptionId: sub.id })
      .where(eq(payments.id, payment.id));

    await createNotification(
      user.id,
      'subscription_activated',
      'Subscription Activated',
      `Your subscription payment (${payment.invoiceNumber}) was verified and your plan entitlements are now active.`,
      '/subscription'
    );
    await logAudit(user.id, 'payment.verified', 'payment', String(payment.id));

    const entitlements = await getUserEntitlements(user.id);
    return NextResponse.json({ verified: true, entitlements });
  } catch (error) {
    console.error('Payment verify error:', error);
    return NextResponse.json({ error: 'Payment verification failed.' }, { status: 500 });
  }
}
