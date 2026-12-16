// app/api/v1/payments/webhooks/paystack/route.ts
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { paymentEvents, payments, userSubscriptions } from '@/src/db/schema.ts';
import { createNotification } from '@/src/lib/auth-server.ts';

export async function POST(req: NextRequest) {
  try {
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
      return NextResponse.json({ error: 'Paystack secret not configured.' }, { status: 503 });
    }

    const sig = req.headers.get('x-paystack-signature');
    const rawBody = await req.text();
    const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');

    if (!sig || sig !== expected) {
      return NextResponse.json({ error: 'Invalid Paystack signature.' }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);
    const eventId = `paystack_${payload.event}_${payload.data?.reference || Date.now()}`;

    const existing = await db
      .select()
      .from(paymentEvents)
      .where(eq(paymentEvents.eventId, eventId))
      .limit(1);
    if (existing.length > 0) {
      return NextResponse.json({ received: true, duplicate: true });
    }

    await db.insert(paymentEvents).values({
      provider: 'paystack',
      eventId,
      eventType: payload.event,
      payload,
    });

    if (payload.event === 'charge.success') {
      const ref = String(payload.data?.reference || '');
      const meta = payload.data?.metadata || {};
      const userId = Number(meta.userId);
      const planId = Number(meta.planId);
      const billingCycle = meta.billingCycle || 'monthly';

      if (Number.isInteger(userId) && Number.isInteger(planId)) {
        const now = new Date();
        const periodEnd = new Date(
          now.getTime() + (billingCycle === 'annual' ? 365 : 30) * 24 * 3600 * 1000
        );

        await db
          .update(userSubscriptions)
          .set({ status: 'canceled', updatedAt: now })
          .where(eq(userSubscriptions.userId, userId));

        const [sub] = await db
          .insert(userSubscriptions)
          .values({
            userId,
            planId,
            provider: 'paystack',
            providerSubscriptionId: ref,
            status: 'active',
            billingCycle,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
          })
          .returning();

        await db
          .update(payments)
          .set({ status: 'succeeded', subscriptionId: sub.id })
          .where(eq(payments.providerReference, ref));

        await createNotification(
          userId,
          'subscription_activated',
          'Paystack Payment Confirmed',
          'Your Paystack subscription payment succeeded and your plan is active.',
          '/subscription'
        );
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Paystack webhook error:', error);
    return NextResponse.json({ error: 'Paystack webhook error.' }, { status: 500 });
  }
}
