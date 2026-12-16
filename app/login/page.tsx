// app/login/page.tsx
'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowRight,
  GraduationCap,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { useAuth, useGlobalLoading } from '@/components/Providers';
import { PieBurstLoader, PieBurstScreen } from '@/components/PieBurstLoader';
import { GoogleLogo } from '@/components/GoogleLogo';
import { AppLogo } from '@/components/AppLogo';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

type LoginForm = z.infer<typeof loginSchema>;

function resolvePostLoginTarget(role: string, redirectParam: string | null): string {
  if (role === 'admin' || role === 'instructor') {
    if (redirectParam && redirectParam.startsWith('/')) return redirectParam;
    return '/admin';
  }
  if (
    redirectParam &&
    (redirectParam.startsWith('/student') ||
      redirectParam.startsWith('/studio/') ||
      redirectParam.startsWith('/join'))
  ) {
    return redirectParam;
  }
  return '/student';
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const modeParam = searchParams.get('mode');
  const initialMode =
    modeParam === 'instructor' || modeParam === 'admin' ? 'instructor' : 'student';
  const redirectParam = searchParams.get('redirect');
  const emailParam = searchParams.get('email') || '';

  const allowSwitch = searchParams.get('switch') === '1';

  const { user, loginWithEmail, loginWithGoogle, loginAdminWithCode, logout, toast } = useAuth();
  const { startNavigation } = useGlobalLoading();

  const [mode, setMode] = useState<'student' | 'instructor'>(initialMode);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    if (!user || allowSwitch || !redirectParam) return;
    if (mode === 'instructor' && user.role !== 'admin') return;
    const target = resolvePostLoginTarget(user.role, redirectParam);
    router.replace(target);
  }, [allowSwitch, mode, redirectParam, router, user]);

  // Instructor / Admin secret access code login state
  const [adminEmail, setAdminEmail] = useState(initialMode === 'instructor' ? emailParam : '');
  const [accessCode, setAccessCode] = useState('');
  const [adminBusy, setAdminBusy] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: initialMode === 'student' ? emailParam : '', password: '' },
  });

  const onStudentSubmit = async (data: LoginForm) => {
    setErrorMsg(null);
    try {
      const signedInUser = await loginWithEmail(data.email, data.password);
      toast('Signed in to Virtual Class Studio', 'success');
      const target = resolvePostLoginTarget(signedInUser.role, redirectParam);
      startNavigation('Opening workspace...', target);
      router.push(target);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Login failed.');
    }
  };

  const handleGoogle = async (portal: 'student' | 'admin') => {
    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      const signedInUser = await loginWithGoogle(portal);
      toast(
        signedInUser.role === 'admin'
          ? 'Signed in as Instructor & Administrator'
          : 'Signed in as Student',
        'success'
      );
      const target = resolvePostLoginTarget(signedInUser.role, redirectParam);
      startNavigation('Opening workspace...', target);
      router.push(target);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setAdminBusy(true);
    try {
      await loginAdminWithCode(adminEmail.trim(), accessCode.trim());
      toast('Authenticated as Instructor & Administrator.', 'success');
      const target = resolvePostLoginTarget('admin', redirectParam);
      startNavigation('Opening console...', target);
      router.push(target);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAdminBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0E0F13] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-3xl bg-[#14151B] shadow-2xl shadow-black/40 p-6 sm:p-8">
        <Link href="/" className="inline-flex items-center gap-2.5 mb-6">
          <AppLogo size="md" />
          <span className="text-sm font-semibold text-[#F5F5F7]">Virtual Class Studio</span>
        </Link>

        {/* Role Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-[#101116] mb-6">
          <button
            type="button"
            onClick={() => {
              setMode('student');
              setErrorMsg(null);
            }}
            className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors ${
              mode === 'student'
                ? 'bg-[#22232D] text-[#F5F5F7]'
                : 'text-[#71727F] hover:text-[#A0A1AD]'
            }`}
          >
            <GraduationCap className="w-4 h-4 text-[#8B7CFF]" />
            <span>Student Sign In</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('instructor');
              setErrorMsg(null);
            }}
            className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors ${
              mode === 'instructor'
                ? 'bg-[#22232D] text-[#F5F5F7]'
                : 'text-[#71727F] hover:text-[#A0A1AD]'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-[#35C98A]" />
            <span>Instructor / Admin</span>
          </button>
        </div>

        {user && (
          <div className="mb-5 rounded-2xl bg-[#101116] border border-white/[0.06] px-4 py-3 flex items-center justify-between gap-3 text-xs">
            <div className="min-w-0">
              <p className="text-[#F5F5F7] font-medium truncate">
                Active: {user.name} ({user.role === 'admin' ? 'Admin' : 'Student'})
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link
                href={user.role === 'admin' || user.role === 'instructor' ? '/admin' : '/student'}
                className="text-[#8B7CFF] font-semibold hover:underline"
              >
                Open
              </Link>
              <span className="text-[#71727F]">·</span>
              <button
                type="button"
                onClick={() => logout(false)}
                className="text-[#A0A1AD] hover:text-[#F06C79]"
              >
                Sign out
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mb-4 rounded-xl bg-[#F06C79]/12 px-4 py-3 text-xs text-[#F06C79] leading-relaxed">
            {errorMsg}
          </div>
        )}

        {mode === 'student' ? (
          <>
            <h1 className="text-2xl font-semibold text-[#F5F5F7]">Student Sign In</h1>
            <p className="text-sm text-[#A0A1AD] mt-1">
              Sign in with your student credentials to join classrooms and follow live lessons.
            </p>

            <button
              type="button"
              onClick={() => handleGoogle('student')}
              disabled={googleLoading}
              className="mt-6 w-full min-h-[48px] flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-sm font-medium text-[#F5F5F7] transition-colors disabled:opacity-60"
            >
              {googleLoading ? (
                <PieBurstLoader size={18} />
              ) : (
                <GoogleLogo className="w-4 h-4 shrink-0" />
              )}
              <span>Continue with Google</span>
            </button>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-white/[0.08]" />
              <span className="text-[11px] font-medium text-[#71727F]">
                or sign in with email
              </span>
              <div className="h-px flex-1 bg-white/[0.08]" />
            </div>

            <form key="student-login-form" onSubmit={handleSubmit(onStudentSubmit)} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">Email</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    key="student-email"
                    type="email"
                    {...register('email')}
                    placeholder="student@domain.com"
                    className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                  />
                </div>
                {errors.email && (
                  <p className="text-xs text-[#F06C79] mt-1">{errors.email.message}</p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-[#A0A1AD]">Password</label>
                  <Link
                    href="/forgot-password"
                    className="text-xs text-[#8B7CFF] hover:underline py-0.5"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    key="student-password"
                    type="password"
                    {...register('password')}
                    placeholder="Enter your password"
                    className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                  />
                </div>
                {errors.password && (
                  <p className="text-xs text-[#F06C79] mt-1">{errors.password.message}</p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-[48px] py-3 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-sm font-semibold hover:bg-[#9D90FF] transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isSubmitting ? (
                  <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>Sign In as Student</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <p className="mt-6 text-center text-xs text-[#A0A1AD]">
              New student?{' '}
              <Link href="/register" className="text-[#8B7CFF] font-medium hover:underline">
                Create a student account
              </Link>
            </p>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold text-[#F5F5F7]">Instructor &amp; Admin Access</h1>
            <p className="text-sm text-[#A0A1AD] mt-1">
              Enter the authorized administrator email and secret access code to continue.
            </p>

            <form key="admin-access-form" onSubmit={handleAdminLogin} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                  Authorized Instructor / Admin Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    key="admin-login-email"
                    type="email"
                    required
                    value={adminEmail ?? ''}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    placeholder="ezeogubright@gmail.com"
                    autoComplete="email"
                    className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                  Secret Access Code
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#8B7CFF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    key="admin-access-code"
                    type="password"
                    required
                    value={accessCode ?? ''}
                    onChange={(e) => setAccessCode(e.target.value)}
                    placeholder="Enter access code"
                    autoComplete="current-password"
                    className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={adminBusy || !adminEmail.trim() || !accessCode.trim()}
                className="w-full min-h-[48px] py-3 rounded-xl bg-[#35C98A] hover:bg-[#46D89A] text-[#0E0F13] text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                {adminBusy ? (
                  <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>Sign In to Admin / Instructor Section</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-white/[0.08]" />
              <span className="text-[11px] font-medium text-[#71727F]">or authorized Google</span>
              <div className="h-px flex-1 bg-white/[0.08]" />
            </div>

            <button
              type="button"
              onClick={() => handleGoogle('admin')}
              disabled={googleLoading}
              className="w-full min-h-[46px] flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-sm font-medium text-[#F5F5F7] transition-colors disabled:opacity-60"
            >
              {googleLoading ? (
                <PieBurstLoader size={18} />
              ) : (
                <GoogleLogo className="w-4 h-4 shrink-0" />
              )}
              <span>Continue with Google (Admin)</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<PieBurstScreen fullViewport label="Loading sign-in..." />}>
      <LoginPageContent />
    </Suspense>
  );
}
