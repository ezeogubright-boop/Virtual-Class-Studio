// app/verify-email/page.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, KeyRound } from 'lucide-react';
import { apiFetch } from '@/src/lib/api-client';
import { useAuth } from '@/components/Providers';
import { PieBurstLoader } from '@/components/PieBurstLoader';
import { AppLogo } from '@/components/AppLogo';

export default function VerifyEmailPage() {
  const { user, refreshUser } = useAuth();
  const [token, setToken] = useState('');
  const [status, setStatus] = useState<'idle' | 'verified' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg('');
    try {
      await apiFetch('/api/v1/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
      setStatus('verified');
      await refreshUser();
    } catch (err: unknown) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0E0F13] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-3xl bg-[#14151B] shadow-2xl shadow-black/40 p-6 sm:p-8">
        <Link href="/" className="inline-flex items-center gap-2.5 mb-6">
          <AppLogo size="md" />
          <span className="text-sm font-semibold text-[#F5F5F7]">Virtual Class Studio</span>
        </Link>

        <h1 className="text-xl sm:text-2xl font-semibold text-[#F5F5F7]">Email Verification</h1>

        {user?.emailVerified || status === 'verified' ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl bg-[#35C98A]/12 p-4 flex items-center gap-2.5 text-sm text-[#35C98A]">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>Your email address is verified.</span>
            </div>
            <Link
              href={user?.role === 'admin' || user?.role === 'instructor' ? '/admin' : '/student'}
              className="min-h-[48px] flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-sm font-semibold transition-colors"
            >
              <span>Go to Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleVerify} className="mt-4 space-y-4">
            <p className="text-xs text-[#A0A1AD] leading-relaxed">
              Enter your verification token to confirm your email address.
            </p>
            {errorMsg && (
              <div className="rounded-xl bg-[#F06C79]/12 px-4 py-3 text-xs text-[#F06C79]">
                {errorMsg}
              </div>
            )}
            <div className="relative">
              <KeyRound className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Verification token"
                className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-xl bg-[#101116] text-sm font-mono text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] py-3 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {busy && <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />}
              <span>Verify Email</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
