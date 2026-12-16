// app/assignments/page.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AssignmentsManager } from '@/components/admin/AssignmentsManager';
import { useAuth } from '@/components/Providers';
import { PieBurstScreen } from '@/components/PieBurstLoader';

export default function AdminAssignmentsPage() {
  const { user, loading } = useAuth();
  const isStaff = user?.role === 'admin' || user?.role === 'instructor';

  return (
    <AppShell
      title="Assignments & Submissions"
      subtitle="Create coding or written assignments for students and review submitted work"
    >
      {loading ? (
        <PieBurstScreen label="Loading assignments manager..." />
      ) : !user || !isStaff ? (
        <div className="max-w-md mx-auto mt-8 rounded-2xl bg-[#14151B] border border-white/[0.06] p-6 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[#35C98A]/15 text-[#35C98A] flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-semibold text-[#F5F5F7]">
            Instructor &amp; Admin Access Required
          </h2>
          <p className="text-xs text-[#A0A1AD] leading-relaxed">
            Sign in with the Instructor / Admin section to create and grade assignments.
          </p>
          <Link
            href="/login?mode=instructor&redirect=/assignments"
            className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold"
          >
            <span>Instructor / Admin Sign In</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <AssignmentsManager />
      )}
    </AppShell>
  );
}
