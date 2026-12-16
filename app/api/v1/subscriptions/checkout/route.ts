// app/api/v1/subscriptions/checkout/route.ts
import crypto from 'node:crypto';
import Stripe from 'stripe';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { payments, promoCodes, subscriptionPlans, userSubscriptions } from '@/src/db/schema.ts';
import { authenticateRequest, logAudit } from '@/src/lib/auth-server.ts';

const checkoutSchema = z.object({
  planSlug: z.enum(['free', 'starter', 'professional', 'enterprise']),
  provider: z.enum(['stripe', 'paystack']),
  billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
  promoCode: z.string().trim().max(40).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json();
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid checkout request.' }, { status: 400 });
    }

    const [plan] = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.slug, parsed.data.planSlug))
      .limit(1);

    if (!plan || !plan.isActive) {
      return NextResponse.json({ error: 'Selected plan is unavailable.' }, { status: 404 });
    }

    // Downgrade to free plan directly
    if (plan.slug === 'free' || plan.priceMonthlyCents === 0) {
      await db
        .update(userSubscriptions)
        .set({ status: 'canceled', updatedAt: new Date() })
        .where(eq(userSubscriptions.userId, user.id));

      await db.insert(userSubscriptions).values({
        userId: user.id,
        planId: plan.id,
        provider: 'system',
        status: 'active',
        billingCycle: 'monthly',
        currentPeriodStart: new Date(),
      });

      await logAudit(user.id, 'subscription.switched_free', 'user', String(user.id));
      return NextResponse.json({ switchedToFree: true });
    }

    let amountCents =
      parsed.data.billingCycle === 'annual' ? plan.priceAnnualCents : plan.priceMonthlyCents;

    if (parsed.data.promoCode) {
      const [promo] = await db
        .select()
        .from(promoCodes)
        .where(eq(promoCodes.code, parsed.data.promoCode.toUpperCase()))
        .limit(1);
      if (
        promo &&
        promo.isActive &&
        (!promo.expiresAt || new Date(promo.expiresAt) > new Date()) &&
        (!promo.maxUses || promo.usedCount < promo.maxUses)
      ) {
        amountCents = Math.max(0, Math.round(amountCents * (1 - promo.discountPercent / 100)));
      } else {
        return NextResponse.json({ error: 'Invalid or expired promo code.' }, { status: 400 });
      }
    }

    const appOrigin =
      process.env.APP_URL ||
      `${req.headers.get('x-forwarded-proto') || 'https'}://${req.headers.get('x-forwarded-host') || req.headers.get('host')}`;

    const invoiceNumber = `INV-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    if (parsed.data.provider === 'stripe') {
      const stripeKey = process.env.STRIPE_SECRET_KEY;
      if (!stripeKey) {
        return NextResponse.json(
          {
            error:
              'Stripe checkout requires STRIPE_SECRET_KEY in environment secrets. Configure STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET to enable live Stripe checkout.',
            configured: false,
            provider: 'stripe',
            requiredEnvVars: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
          },
          { status: 503 }
        );
      }

      const stripe = new Stripe(stripeKey);
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        customer_email: user.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: plan.currency.toLowerCase(),
              unit_amount: amountCents,
              product_data: {
                name: `Virtual Class Studio — ${plan.name} (${parsed.data.billingCycle})`,
                description: plan.tagline,
              },
            },
          },
        ],
        metadata: {
          userId: String(user.id),
          planId: String(plan.id),
          planSlug: plan.slug,
          billingCycle: parsed.data.billingCycle,
          invoiceNumber,
        },
        success_url: `${appOrigin}/subscription?provider=stripe&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appOrigin}/subscription?canceled=1`,
      });

      await db.insert(payments).values({
        userId: user.id,
        planId: plan.id,
        provider: 'stripe',
        providerReference: session.id,
        amountCents,
        currency: plan.currency,
        status: 'pending',
        invoiceNumber,
        metadata: { billingCycle: parsed.data.billingCycle },
      });

      return NextResponse.json({
        provider: 'stripe',
        checkoutUrl: session.url,
        reference: session.id,
      });
    }

    // Paystack checkout
    const paystackKey = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackKey) {
      return NextResponse.json(
        {
          error:
            'Paystack checkout requires PAYSTACK_SECRET_KEY in environment secrets. Configure PAYSTACK_SECRET_KEY to enable live Paystack payments.',
          configured: false,
          provider: 'paystack',
          requiredEnvVars: ['PAYSTACK_SECRET_KEY'],
        },
        { status: 503 }
      );
    }

    const reference = `VCS_PSK_${crypto.randomBytes(8).toString('hex')}`;
    const psRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${paystackKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: user.email,
        amount: amountCents,
        reference,
        callback_url: `${appOrigin}/subscription?provider=paystack&reference=${reference}`,
        metadata: {
          userId: user.id,
          planId: plan.id,
          planSlug: plan.slug,
          billingCycle: parsed.data.billingCycle,
          invoiceNumber,
        },
      }),
    });

    const psJson = await psRes.json();
    if (!psRes.ok || !psJson.status) {
      return NextResponse.json(
        { error: psJson.message || 'Paystack initialization failed.' },
        { status: 502 }
      );
    }

    await db.insert(payments).values({
      userId: user.id,
      planId: plan.id,
      provider: 'paystack',
      providerReference: reference,
      amountCents,
      currency: 'NGN',
      status: 'pending',
      invoiceNumber,
      metadata: { billingCycle: parsed.data.billingCycle },
    });

    return NextResponse.json({
      provider: 'paystack',
      checkoutUrl: psJson.data.authorization_url,
      reference,
    });
  } catch (error) {
    console.error('Checkout error:', error);
    return NextResponse.json({ error: 'Checkout initialization failed.' }, { status: 500 });
  }
}
