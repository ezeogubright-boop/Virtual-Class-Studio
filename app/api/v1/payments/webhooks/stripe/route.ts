// app/api/v1/payments/webhooks/stripe/route.ts
import Stripe from 'stripe';
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { paymentEvents, payments, userSubscriptions } from '@/src/db/schema.ts';
import { createNotification } from '@/src/lib/auth-server.ts';

export async function POST(req: NextRequest) {
  try {
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!stripeKey || !webhookSecret) {
      return NextResponse.json({ error: 'Stripe webhook secrets not configured.' }, { status: 503 });
    }

    const sig = req.headers.get('stripe-signature');
    if (!sig) return NextResponse.json({ error: 'Missing signature.' }, { status: 400 });

    const rawBody = await req.text();
    const stripe = new Stripe(stripeKey);

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
    } catch (err) {
      console.error('Stripe signature mismatch:', err);
      return NextResponse.json({ error: 'Invalid signature.' }, { status: 400 });
    }

    // Idempotent event check
    const existing = await db
      .select()
      .from(paymentEvents)
      .where(eq(paymentEvents.eventId, event.id))
      .limit(1);
    if (existing.length > 0) {
      return NextResponse.json({ received: true, duplicate: true });
    }

    await db.insert(paymentEvents).values({
      provider: 'stripe',
      eventId: event.id,
      eventType: event.type,
      payload: event as unknown as Record<string, unknown>,
    });

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = Number(session.metadata?.userId);
      const planId = Number(session.metadata?.planId);
      const billingCycle = session.metadata?.billingCycle || 'monthly';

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
            provider: 'stripe',
            providerSubscriptionId: session.id,
            status: 'active',
            billingCycle,
            currentPeriodStart: now,
            currentPeriodEnd: periodEnd,
          })
          .returning();

        await db
          .update(payments)
          .set({ status: 'succeeded', subscriptionId: sub.id })
          .where(eq(payments.providerReference, session.id));

        await createNotification(
          userId,
          'subscription_activated',
          'Payment Confirmed',
          'Your Stripe subscription payment succeeded and entitlements are active.',
          '/subscription'
        );
      }
    } else if (event.type === 'checkout.session.expired' || event.type === 'payment_intent.payment_failed') {
      const obj = event.data.object as { id: string; metadata?: Record<string, string> };
      await db
        .update(payments)
        .set({ status: 'failed', failureReason: event.type })
        .where(eq(payments.providerReference, obj.id));
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Stripe webhook error:', error);
    return NextResponse.json({ error: 'Webhook processing failed.' }, { status: 500 });
  }
}
