// app/api/v1/subscriptions/plans/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/src/db/index.ts';
import { subscriptionPlans } from '@/src/db/schema.ts';
import { authenticateRequest, isAuthorizedAdmin, logAudit } from '@/src/lib/auth-server.ts';
import { ensurePlansSeeded } from '@/src/db/seed-defaults.ts';

export async function GET() {
  try {
    await ensurePlansSeeded();
    const plans = await db
      .select()
      .from(subscriptionPlans)
      .orderBy(asc(subscriptionPlans.priceMonthlyCents));
    return NextResponse.json({
      plans,
      providers: {
        stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
        paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY),
      },
    });
  } catch (error) {
    console.error('Plans GET error:', error);
    return NextResponse.json({ error: 'Failed to load plans.' }, { status: 500 });
  }
}

const updatePlanSchema = z.object({
  id: z.number().int().positive(),
  priceMonthlyCents: z.number().int().min(0).optional(),
  priceAnnualCents: z.number().int().min(0).optional(),
  maxStudentsPerClassroom: z.number().int().min(1).max(10000).optional(),
  maxActiveClassrooms: z.number().int().min(1).max(5000).optional(),
  maxSimultaneousSessions: z.number().int().min(1).max(1000).optional(),
  storageLimitMb: z.number().int().min(10).max(10000000).optional(),
  maxUploadSizeMb: z.number().int().min(1).max(5000).optional(),
  maxInstructors: z.number().int().min(1).max(1000).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user || !isAuthorizedAdmin(user)) {
      return NextResponse.json({ error: 'Administrator access required.' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = updatePlanSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid plan update.' }, { status: 400 });
    }

    const { id, ...fields } = parsed.data;
    const [updated] = await db
      .update(subscriptionPlans)
      .set({ ...fields, updatedAt: new Date() })
      .where(eq(subscriptionPlans.id, id))
      .returning();

    if (!updated) return NextResponse.json({ error: 'Plan not found.' }, { status: 404 });
    await logAudit(user.id, 'admin.plan.updated', 'subscription_plan', String(id), fields);
    return NextResponse.json({ plan: updated });
  } catch (error) {
    console.error('Plans PATCH error:', error);
    return NextResponse.json({ error: 'Failed to update plan.' }, { status: 500 });
  }
}
