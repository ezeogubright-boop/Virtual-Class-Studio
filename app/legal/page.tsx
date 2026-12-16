// app/legal/page.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, CreditCard, Database, Mic, Scale, Terminal } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { AppLogo } from '@/components/AppLogo';

export default function LegalPage() {
  const { user } = useAuth();
  const isStaff = Boolean(user && (user.role === 'admin' || user.role === 'instructor'));

  const content = (
    <div className="w-full space-y-5 text-xs text-[#A0A1AD] leading-relaxed">
      <section className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6 space-y-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#8B7CFF]/15 text-[#8B7CFF] flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <h2 className="text-base font-semibold text-[#F5F5F7]">1. Privacy &amp; Data Ownership</h2>
        </div>
        <p>
          Virtual Class Studio stores account profiles, classroom source code, teaching board
          uploads, and participation records solely to deliver synchronized live instruction.
          {isStaff && (
            <>
              {' '}
              You may export a complete JSON archive of your account data or permanently delete your
              account at any time from{' '}
              <Link href="/settings" className="text-[#8B7CFF] hover:underline">
                Account Settings
              </Link>
              .
            </>
          )}
        </p>
      </section>

      <section className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6 space-y-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#35C98A]/15 text-[#35C98A] flex items-center justify-center shrink-0">
            <Mic className="w-4 h-4" />
          </div>
          <h2 className="text-base font-semibold text-[#F5F5F7]">
            2. Classroom Audio, Video &amp; Voice Notes
          </h2>
        </div>
        <p>
          Classroom audio/video streams and student voice-note questions require explicit browser
          microphone and camera consent. Instructors may enable recording consent notices per
          classroom; participants are notified inside the studio when a live session is active.
        </p>
      </section>

      <section className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6 space-y-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#F5B942]/15 text-[#F5B942] flex items-center justify-center shrink-0">
            <Terminal className="w-4 h-4" />
          </div>
          <h2 className="text-base font-semibold text-[#F5F5F7]">
            3. Acceptable Use &amp; Sandboxed Execution
          </h2>
        </div>
        <p>
          Code execution in the live studio runs inside isolated temporary directories with
          execution timeouts and restricted environment variables. Attempts to abuse server
          execution resources, bypass classroom capacity controls, or disrupt live sessions may
          result in classroom or account suspension by platform administrators.
        </p>
      </section>

      <section className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6 space-y-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#8B7CFF]/15 text-[#8B7CFF] flex items-center justify-center shrink-0">
            <CreditCard className="w-4 h-4" />
          </div>
          <h2 className="text-base font-semibold text-[#F5F5F7]">
            4. Subscription Billing &amp; Cancellation
          </h2>
        </div>
        <p>
          Paid subscriptions billed through Stripe or Paystack remain active through the end of the
          current billing period. Scheduling a cancellation prevents renewal while preserving
          existing classroom access until the period ends.
        </p>
      </section>

      <div className="rounded-2xl bg-[#101116] p-4 flex items-center gap-3 text-xs text-[#71727F]">
        <Scale className="w-4 h-4 text-[#8B7CFF] shrink-0" />
        <span>
          Questions about governance or compliance? Visit Help &amp; Support for operator guides.
        </span>
      </div>
    </div>
  );

  if (isStaff) {
    return (
      <AppShell
        title="Legal & Privacy Policies"
        subtitle="Terms of Service, Privacy Policy, and Classroom Recording Consent"
      >
        {content}
      </AppShell>
    );
  }

  return (
    <div className="min-h-dvh bg-[#0E0F13] text-[#F5F5F7]">
      <header className="sticky top-0 z-20 bg-[#101116]/95 backdrop-blur-md border-b border-white/[0.06]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <AppLogo size="sm" />
            <span className="text-sm font-semibold text-[#F5F5F7]">Virtual Class Studio</span>
          </Link>
          <Link
            href={user?.role === 'student' ? '/student' : '/'}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8B7CFF] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{user?.role === 'student' ? 'Student Dashboard' : 'Back to Home'}</span>
          </Link>
        </div>
      </header>
      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F5F7]">Legal &amp; Privacy Policies</h1>
          <p className="text-xs sm:text-sm text-[#A0A1AD] mt-1">
            Terms of Service, Privacy Policy, and Classroom Recording Consent
          </p>
        </div>
        {content}
      </main>
    </div>
  );
}
