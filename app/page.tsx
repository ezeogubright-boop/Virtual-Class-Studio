// app/page.tsx
import { getCachedSubscriptionPlans } from '@/src/db/seed-defaults.ts';
import { LandingClient } from '@/components/LandingClient';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  let plans: Array<{
    id: number;
    slug: string;
    name: string;
    tagline: string;
    priceMonthlyCents: number;
    priceAnnualCents: number;
    currency: string;
    maxStudentsPerClassroom: number;
    maxActiveClassrooms: number;
    maxSimultaneousSessions: number;
    storageLimitMb: number;
    maxUploadSizeMb: number;
    maxInstructors: number;
    features: string[];
  }> = [];

  try {
    plans = await getCachedSubscriptionPlans();
  } catch (err) {
    console.error('Landing page plans fetch error:', err);
  }

  return <LandingClient plans={plans} />;
}
