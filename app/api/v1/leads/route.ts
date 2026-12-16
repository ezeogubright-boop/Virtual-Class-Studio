// app/api/v1/leads/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { logAudit, notifyPrimaryAdmin } from '@/src/lib/auth-server.ts';

const leadSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').max(180),
  source: z.string().trim().max(64).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = leadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Enter a valid email address.' },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const source = parsed.data.source || 'landing_footer_cta';

    await Promise.all([
      logAudit(null, 'landing.studio_access_request', 'lead', email, { email, source }),
      notifyPrimaryAdmin(
        'system',
        'New Studio Access Request',
        `${email} requested access from the Virtual Class Studio landing page.`,
        '/admin/users'
      ),
    ]);

    return NextResponse.json({
      ok: true,
      email,
      message: 'Your studio invite link is ready.',
    });
  } catch (error) {
    console.error('Lead capture error:', error);
    return NextResponse.json(
      { error: 'Unable to save request right now. Please try again.' },
      { status: 500 }
    );
  }
}
