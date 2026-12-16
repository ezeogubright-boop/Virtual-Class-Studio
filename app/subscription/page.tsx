// app/subscription/page.tsx
'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CalendarClock,
  Check,
  CreditCard,
  Crown,
  HardDrive,
  Receipt,
  Sparkles,
  Tag,
  Users,
  XCircle,
  Zap,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AppLogo } from '@/components/AppLogo';
import { useAuth, type PlanInfo, type UserEntitlements } from '@/components/Providers';
import { apiFetch } from '@/src/lib/api-client';
import { PieBurstLoader, PieBurstScreen } from '@/components/PieBurstLoader';

interface PaymentRecord {
  id: number;
  provider: string;
  providerReference: string;
  amountCents: number;
  currency: string;
  status: string;
  invoiceNumber: string | null;
  createdAt: string;
}

function SubscriptionContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { user, entitlements, refreshUser, toast } = useAuth();

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [provider, setProvider] = useState<'stripe' | 'paystack'>('stripe');
  const [promoCode, setPromoCode] = useState('');
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [setupNotice, setSetupNotice] = useState<string | null>(null);

  const { data: plansData } = useQuery({
    queryKey: ['subscription-plans'],
    queryFn: () =>
      apiFetch<{
        plans: PlanInfo[];
        providers: { stripeConfigured: boolean; paystackConfigured: boolean };
      }>('/api/v1/subscriptions/plans'),
  });

  const { data: currentData } = useQuery({
    queryKey: ['subscription-current'],
    queryFn: () =>
      apiFetch<{
        entitlements: UserEntitlements;
        payments: PaymentRecord[];
      }>('/api/v1/subscriptions/current'),
    enabled: Boolean(user),
  });

  const providerParam = searchParams.get('provider');
  const callbackRef = searchParams.get('session_id') || searchParams.get('reference');
  const shouldVerify = Boolean(
    user &&
      (providerParam === 'stripe' || providerParam === 'paystack') &&
      callbackRef
  );

  const verifyQuery = useQuery({
    queryKey: ['verify-payment', providerParam, callbackRef],
    queryFn: async () => {
      const res = await apiFetch<{ verified: boolean }>('/api/v1/subscriptions/verify', {
        method: 'POST',
        body: JSON.stringify({ provider: providerParam, reference: callbackRef }),
      });
      if (res.verified) {
        toast('Subscription payment verified and activated!', 'success');
        await refreshUser();
        await queryClient.invalidateQueries({ queryKey: ['subscription-current'] });
      }
      return res;
    },
    enabled: shouldVerify,
    retry: false,
  });

  const verifying = verifyQuery.isFetching;

  const plans = plansData?.plans || [];
  const providers = plansData?.providers;
  const activeEnt = currentData?.entitlements || entitlements;
  const paymentHistory = currentData?.payments || [];

  const handleCheckout = async (planSlug: string) => {
    setBusySlug(planSlug);
    setSetupNotice(null);
    try {
      const res = await apiFetch<{
        switchedToFree?: boolean;
        checkoutUrl?: string;
      }>('/api/v1/subscriptions/checkout', {
        method: 'POST',
        body: JSON.stringify({
          planSlug,
          provider,
          billingCycle,
          promoCode: promoCode.trim() || undefined,
        }),
      });

      if (res.switchedToFree) {
        toast('Switched to Free plan.', 'success');
        await refreshUser();
        await queryClient.invalidateQueries({ queryKey: ['subscription-current'] });
      } else if (res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Checkout failed.';
      if (msg.includes('STRIPE_SECRET_KEY') || msg.includes('PAYSTACK_SECRET_KEY')) {
        setSetupNotice(msg);
      } else {
        toast(msg, 'error');
      }
    } finally {
      setBusySlug(null);
    }
  };

  const handleCancelSubscription = async () => {
    try {
      await apiFetch('/api/v1/subscriptions/current', {
        method: 'POST',
        body: JSON.stringify({ action: 'cancel' }),
      });
      toast('Subscription scheduled to cancel at period end.', 'info');
      await refreshUser();
      await queryClient.invalidateQueries({ queryKey: ['subscription-current'] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Cancel request failed.', 'error');
    }
  };

  const isStaff = Boolean(user && (user.role === 'admin' || user.role === 'instructor'));
  const subscriptionBody = (
      <div className="space-y-6 sm:space-y-8">
        {verifying && (
          <div className="rounded-2xl bg-[#8B7CFF]/15 p-4 flex items-center gap-3 text-sm text-[#F5F5F7]">
            <PieBurstLoader size={20} className="shrink-0" />
            <span>Verifying payment with provider...</span>
          </div>
        )}

        {setupNotice && (
          <div className="rounded-2xl bg-[#F5B942]/12 p-4 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#F5B942] shrink-0 mt-0.5" />
            <div className="text-xs text-[#F5F5F7] space-y-1">
              <p className="font-semibold text-[#F5B942]">Payment Provider Configuration Required</p>
              <p className="text-[#A0A1AD] leading-relaxed">{setupNotice}</p>
            </div>
          </div>
        )}

        {/* Current Plan & Usage Summary */}
        {activeEnt && (
          <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <p className="inline-flex items-center gap-1.5 text-xs text-[#8B7CFF] font-medium uppercase tracking-wider">
                  <Crown className="w-3.5 h-3.5" />
                  <span>Current Plan</span>
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl sm:text-2xl font-semibold text-[#F5F5F7]">
                    {activeEnt.plan.name}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-lg bg-[#35C98A]/12 text-xs text-[#35C98A] font-medium">
                    {activeEnt.subscription?.cancelAtPeriodEnd
                      ? 'Cancels at period end'
                      : 'Active'}
                  </span>
                </div>
                <p className="text-xs text-[#A0A1AD] mt-1">{activeEnt.plan.tagline}</p>
              </div>

              {activeEnt.subscription &&
                activeEnt.plan.slug !== 'free' &&
                !activeEnt.subscription.cancelAtPeriodEnd && (
                  <button
                    type="button"
                    onClick={handleCancelSubscription}
                    className="w-full md:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#F06C79]/12 hover:bg-[#F06C79]/20 text-xs font-medium text-[#F06C79] transition-colors"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Cancel at Period End</span>
                  </button>
                )}
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
              <div className="rounded-xl bg-[#101116] p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#8B7CFF]/12 text-[#8B7CFF] flex items-center justify-center shrink-0">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs text-[#71727F]">Max Students / Classroom</p>
                  <p className="mt-0.5 text-lg sm:text-xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                    {activeEnt.plan.maxStudentsPerClassroom}
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-[#101116] p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#35C98A]/12 text-[#35C98A] flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs text-[#71727F]">Active Classrooms</p>
                  <p className="mt-0.5 text-lg sm:text-xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                    {activeEnt.usage.activeClassrooms} / {activeEnt.plan.maxActiveClassrooms}
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-[#101116] p-4 flex items-center gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-[#F5B942]/12 text-[#F5B942] flex items-center justify-center shrink-0">
                  <HardDrive className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs text-[#71727F]">Storage Used</p>
                  <p className="mt-0.5 text-lg sm:text-xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                    {activeEnt.usage.storageUsedMb} MB / {activeEnt.plan.storageLimitMb} MB
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Controls: Billing Cycle, Payment Gateway, Promo Code */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-4">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
            <div className="grid grid-cols-2 sm:inline-flex p-1 rounded-xl bg-[#101116]">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  billingCycle === 'monthly'
                    ? 'bg-[#22232D] text-[#F5F5F7]'
                    : 'text-[#71727F] hover:text-[#A0A1AD]'
                }`}
              >
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Monthly</span>
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  billingCycle === 'annual'
                    ? 'bg-[#22232D] text-[#F5F5F7]'
                    : 'text-[#71727F] hover:text-[#A0A1AD]'
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-[#35C98A]" />
                <span>Annual (2 mo free)</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:inline-flex p-1 rounded-xl bg-[#101116]">
              <button
                type="button"
                onClick={() => setProvider('stripe')}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  provider === 'stripe'
                    ? 'bg-[#8B7CFF] text-[#0E0F13]'
                    : 'text-[#A0A1AD] hover:text-[#F5F5F7]'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Stripe (USD)</span>
                {!providers?.stripeConfigured && (
                  <span className="hidden sm:inline text-[10px] opacity-75">· Setup</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setProvider('paystack')}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  provider === 'paystack'
                    ? 'bg-[#8B7CFF] text-[#0E0F13]'
                    : 'text-[#A0A1AD] hover:text-[#F5F5F7]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Paystack</span>
                {!providers?.paystackConfigured && (
                  <span className="hidden sm:inline text-[10px] opacity-75">· Setup</span>
                )}
              </button>
            </div>
          </div>

          <div className="relative w-full lg:w-64">
            <Tag className="w-3.5 h-3.5 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="Promo code (optional)"
              className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-xl bg-[#101116] text-xs font-mono text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>
        </div>

        {/* Plans Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {plans.map((plan) => {
            const isCurrent = activeEnt?.plan.slug === plan.slug;
            const cents =
              billingCycle === 'annual' ? plan.priceAnnualCents : plan.priceMonthlyCents;
            const priceLabel = cents === 0 ? '$0' : `$${(cents / 100).toFixed(0)}`;
            const isFeatured = plan.slug === 'professional';

            return (
              <div
                key={plan.id}
                className={`rounded-2xl p-5 flex flex-col justify-between shadow-lg ${
                  isFeatured
                    ? 'bg-[#1B1C24] shadow-[#8B7CFF]/10'
                    : 'bg-[#14151B] shadow-black/25'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-[#F5F5F7] flex items-center gap-2">
                      {isFeatured && <Sparkles className="w-4 h-4 text-[#8B7CFF]" />}
                      <span>{plan.name}</span>
                    </h3>
                    {isCurrent ? (
                      <span className="px-2 py-0.5 rounded-md bg-[#35C98A]/12 text-[11px] font-medium text-[#35C98A]">
                        Current
                      </span>
                    ) : isFeatured ? (
                      <span className="px-2 py-0.5 rounded-md bg-[#8B7CFF]/15 text-[11px] font-medium text-[#8B7CFF]">
                        Popular
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs text-[#71727F] mt-1">{plan.tagline}</p>

                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="text-3xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                      {priceLabel}
                    </span>
                    <span className="text-xs text-[#71727F]">
                      /{billingCycle === 'annual' ? 'year' : 'month'}
                    </span>
                  </div>

                  <ul className="mt-5 space-y-2.5 text-xs text-[#A0A1AD]">
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-[#35C98A] shrink-0" />
                      <span>Up to {plan.maxStudentsPerClassroom} students / class</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-[#35C98A] shrink-0" />
                      <span>{plan.maxActiveClassrooms} active classrooms</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-[#35C98A] shrink-0" />
                      <span>{plan.storageLimitMb} MB board storage</span>
                    </li>
                    {(plan.features || []).slice(0, 3).map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-[#8B7CFF] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={isCurrent || busySlug === plan.slug}
                  onClick={() => handleCheckout(plan.slug)}
                  className={`mt-6 w-full min-h-[44px] py-2.5 px-4 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-2 ${
                    isCurrent
                      ? 'bg-[#101116] text-[#71727F] cursor-default'
                      : 'bg-[#8B7CFF] text-[#0E0F13] hover:bg-[#9D90FF]'
                  }`}
                >
                  {busySlug === plan.slug && (
                    <PieBurstLoader size={16} baseColor="#0E0F13" accentColor="#22232D" />
                  )}
                  <span>
                    {isCurrent
                      ? 'Active Plan'
                      : plan.slug === 'free'
                      ? 'Switch to Free'
                      : `Subscribe via ${provider === 'stripe' ? 'Stripe' : 'Paystack'}`}
                  </span>
                </button>
              </div>
            );
          })}
        </div>

        {/* Billing History / Invoices */}
        <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6">
          <div className="flex items-center gap-2 mb-4">
            <Receipt className="w-4 h-4 text-[#8B7CFF]" />
            <h3 className="text-base font-semibold text-[#F5F5F7]">Billing History</h3>
          </div>

          {paymentHistory.length === 0 ? (
            <div className="rounded-xl bg-[#101116] p-6 text-center text-xs text-[#71727F]">
              No payment transactions recorded yet.
            </div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="md:hidden space-y-3">
                {paymentHistory.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl bg-[#101116] p-4 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-[#F5F5F7] truncate">
                        {p.invoiceNumber || p.providerReference}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md capitalize font-medium ${
                          p.status === 'succeeded'
                            ? 'bg-[#35C98A]/12 text-[#35C98A]'
                            : p.status === 'pending'
                            ? 'bg-[#F5B942]/12 text-[#F5B942]'
                            : 'bg-[#F06C79]/12 text-[#F06C79]'
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[#A0A1AD]">
                      <span className="capitalize">{p.provider}</span>
                      <span className="font-mono tabular-nums font-semibold text-[#F5F5F7]">
                        {(p.amountCents / 100).toFixed(2)} {p.currency}
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-[#71727F]">
                      {new Date(p.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#101116] text-[11px] uppercase tracking-wider text-[#71727F]">
                      <th className="py-2.5 px-3 rounded-l-xl">Invoice</th>
                      <th className="py-2.5 px-3">Provider</th>
                      <th className="py-2.5 px-3">Amount</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right rounded-r-xl">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentHistory.map((p) => (
                      <tr key={p.id} className="hover:bg-[#101116]/60 transition-colors">
                        <td className="py-3 px-3 font-mono text-[#F5F5F7] rounded-l-xl">
                          {p.invoiceNumber || p.providerReference}
                        </td>
                        <td className="py-3 px-3 capitalize text-[#A0A1AD]">{p.provider}</td>
                        <td className="py-3 px-3 font-mono tabular-nums text-[#F5F5F7]">
                          {(p.amountCents / 100).toFixed(2)} {p.currency}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`capitalize font-medium ${
                              p.status === 'succeeded'
                                ? 'text-[#35C98A]'
                                : p.status === 'pending'
                                ? 'text-[#F5B942]'
                                : 'text-[#F06C79]'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right text-[#71727F] font-mono rounded-r-xl">
                          {new Date(p.createdAt).toLocaleDateString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
  );

  if (isStaff) {
    return (
      <AppShell
        title="Subscription & Billing"
        subtitle="Manage classroom capacity limits, storage quotas, and payment providers"
      >
        {subscriptionBody}
      </AppShell>
    );
  }

  return (
    <div className="min-h-dvh bg-[#0E0F13] text-[#F5F5F7]">
      <header className="sticky top-0 z-20 bg-[#101116]/95 backdrop-blur-md border-b border-white/[0.06]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <AppLogo size="sm" />
            <span className="text-sm font-semibold text-[#F5F5F7]">Virtual Class Studio</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href={user?.role === 'student' ? '/student' : '/login?mode=instructor'}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8B7CFF] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{user?.role === 'student' ? 'Student Dashboard' : 'Instructor Sign In'}</span>
            </Link>
          </div>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F5F7]">Subscription Plans</h1>
          <p className="text-xs sm:text-sm text-[#A0A1AD] mt-1">
            Instructor classroom capacity tiers and billing overview
          </p>
        </div>
        {subscriptionBody}
      </main>
    </div>
  );
}

export default function SubscriptionPage() {
  return (
    <Suspense fallback={<PieBurstScreen fullViewport label="Loading subscription plans..." />}>
      <SubscriptionContent />
    </Suspense>
  );
}
