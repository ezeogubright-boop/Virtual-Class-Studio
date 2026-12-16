// app/forgot-password/page.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, Lock, Mail } from 'lucide-react';
import { apiFetch } from '@/src/lib/api-client';
import { PieBurstLoader } from '@/components/PieBurstLoader';
import { AppLogo } from '@/components/AppLogo';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'request' | 'reset' | 'done'>('request');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/v1/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setMessage(res.message);
      setStep('reset');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch('/api/v1/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      setStep('done');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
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

        <h1 className="text-xl sm:text-2xl font-semibold text-[#F5F5F7]">Reset your password</h1>

        {error && (
          <div className="mt-4 rounded-xl bg-[#F06C79]/12 px-4 py-3 text-xs text-[#F06C79]">
            {error}
          </div>
        )}
        {message && (
          <div className="mt-4 rounded-xl bg-[#35C98A]/12 px-4 py-3 text-xs text-[#35C98A]">
            {message}
          </div>
        )}

        {step === 'request' && (
          <form onSubmit={handleRequest} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                Account Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] py-3 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {busy && <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />}
              <span>Request Reset Token</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {step === 'reset' && (
          <form onSubmit={handleReset} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                Reset Token
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste reset token"
                  className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-xl bg-[#101116] text-sm font-mono text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                New Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] py-3 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {busy && <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />}
              <span>Update Password</span>
            </button>
          </form>
        )}

        {step === 'done' && (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl bg-[#35C98A]/12 p-4 flex items-center gap-2.5 text-sm text-[#35C98A]">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>Your password has been updated and all prior sessions were revoked.</span>
            </div>
            <Link
              href="/login"
              className="min-h-[48px] flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-sm font-semibold transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Return to Sign In</span>
            </Link>
          </div>
        )}

        <p className="mt-6 text-center text-xs text-[#A0A1AD]">
          Remembered your password?{' '}
          <Link href="/login" className="text-[#8B7CFF] font-medium hover:underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
