// app/support/page.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Code2,
  CreditCard,
  Headphones,
  MessageSquare,
  Presentation,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { AppLogo } from '@/components/AppLogo';

export default function SupportPage() {
  const { user } = useAuth();
  const isStaff = Boolean(user && (user.role === 'admin' || user.role === 'instructor'));

  const guides = [
    {
      icon: Code2,
      title: 'Live Collaborative Studio & Execution',
      body: 'Instructors can grant or revoke student edit rights in real time. Node.js and Python 3 scripts execute inside isolated server sandboxes, while HTML/CSS/JS runs inside a sandboxed preview frame with bridged console logs.',
    },
    {
      icon: Headphones,
      title: 'Microphone, Camera & LiveKit Audio',
      body: 'Instructors hold full broadcast control and can allow or mute student microphones per participant. When LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET are set, LiveKit SFU handles large cohorts; otherwise peer-to-peer WebRTC connects participants automatically.',
    },
    {
      icon: Presentation,
      title: 'Synchronized Teaching Board',
      body: 'Upload PDFs, images, GIFs, or videos directly into the Teaching Board tab. Instructors control the active slide, page number, zoom, and video playback timestamp, keeping every connected student in sync.',
    },
    {
      icon: MessageSquare,
      title: 'Questions & Timed Permission Windows',
      body: 'Instructors can open written or voice-note questions for a fixed duration (1m, 5m, 15m, or always open) or authorize specific students. Submissions outside open windows are rejected cleanly at the backend.',
    },
    {
      icon: CreditCard,
      title: 'Stripe & Paystack Payments',
      body: 'Upgrade plans via Stripe or Paystack from the Subscription page. Configure STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, and PAYSTACK_SECRET_KEY in environment secrets to accept live payments.',
    },
    {
      icon: ShieldCheck,
      title: 'Administrator Console & Governance',
      body: 'Platform administrators can monitor live classrooms, manage user roles or suspensions, update plan pricing and capacity limits, create promo codes, and review audit logs from the Admin Console.',
    },
  ];

  const content = (
    <div className="w-full space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {guides.map((g) => {
          const Icon = g.icon;
          return (
            <div
              key={g.title}
              className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6 space-y-3"
            >
              <div className="w-10 h-10 rounded-xl bg-[#8B7CFF]/15 flex items-center justify-center text-[#8B7CFF]">
                <Icon className="w-5 h-5" />
              </div>
              <h2 className="text-sm font-semibold text-[#F5F5F7]">{g.title}</h2>
              <p className="text-xs text-[#A0A1AD] leading-relaxed">{g.body}</p>
            </div>
          );
        })}
      </div>

      <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-[#8B7CFF]/15 flex items-center justify-center text-[#8B7CFF] shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-[#F5F5F7]">
              Policies &amp; Recording Consent
            </h3>
            <p className="text-xs text-[#A0A1AD] mt-1 leading-relaxed">
              Review our Privacy Policy, Terms of Service, and classroom recording consent notice.
            </p>
          </div>
        </div>
        <Link
          href="/legal"
          className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-xs font-medium text-[#F5F5F7] shrink-0 transition-colors"
        >
          <span>Read Legal Policies</span>
          <ArrowRight className="w-3.5 h-3.5 text-[#8B7CFF]" />
        </Link>
      </div>
    </div>
  );

  if (isStaff) {
    return (
      <AppShell
        title="Help & Support"
        subtitle="Documentation for instructors, students, and platform administrators"
      >
        {content}
      </AppShell>
    );
  }

  return (
    <div className="min-h-dvh bg-[#0E0F13] text-[#F5F5F7]">
      <header className="sticky top-0 z-20 bg-[#101116]/95 backdrop-blur-md border-b border-white/[0.06]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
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
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-[#F5F5F7]">Help &amp; Support</h1>
          <p className="text-xs sm:text-sm text-[#A0A1AD] mt-1">
            Documentation for instructors, students, and platform administrators
          </p>
        </div>
        {content}
      </main>
    </div>
  );
}
