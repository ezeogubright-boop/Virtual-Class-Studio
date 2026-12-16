// app/register/page.tsx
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
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuth, useGlobalLoading } from '@/components/Providers';
import { PieBurstLoader, PieBurstScreen } from '@/components/PieBurstLoader';
import { GoogleLogo } from '@/components/GoogleLogo';
import { AppLogo } from '@/components/AppLogo';

const registerSchema = z.object({
  name: z.string().min(2, 'Full name must be at least 2 characters'),
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

type RegisterForm = z.infer<typeof registerSchema>;

function resolvePostRegisterTarget(role: string, redirectParam: string | null): string {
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

function RegisterPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const emailParam = searchParams.get('email') || '';
  const redirectTo = resolvePostRegisterTarget('student', redirectParam);

  const allowSwitch = searchParams.get('switch') === '1';

  const { user, registerWithEmail, loginWithGoogle, logout, toast } = useAuth();
  const { startNavigation } = useGlobalLoading();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    if (user && redirectParam && !allowSwitch) {
      const target = resolvePostRegisterTarget(user.role, redirectParam);
      router.replace(target);
    }
  }, [allowSwitch, redirectParam, router, user]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: emailParam, password: '' },
  });

  const onSubmit = async (data: RegisterForm) => {
    setErrorMsg(null);
    try {
      await registerWithEmail(data.name, data.email, data.password);
      toast('Student account created! Welcome to Virtual Class Studio.', 'success');
      startNavigation('Opening student dashboard...', redirectTo);
      router.push(redirectTo);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration failed.');
    }
  };

  const handleGoogle = async () => {
    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      const signedInUser = await loginWithGoogle('student');
      toast('Student account connected with Google.', 'success');
      const target = resolvePostRegisterTarget(signedInUser.role, redirectParam);
      startNavigation('Opening student workspace...', target);
      router.push(target);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Google sign-up failed.');
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0E0F13] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-3xl bg-[#14151B] shadow-2xl shadow-black/40 p-6 sm:p-8">
        <Link href="/" className="inline-flex items-center gap-2.5 mb-6">
          <AppLogo size="md" />
          <span className="text-sm font-semibold text-[#F5F5F7]">Virtual Class Studio</span>
        </Link>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#8B7CFF]/12 text-xs font-medium text-[#8B7CFF] mb-3">
          <GraduationCap className="w-3.5 h-3.5" />
          <span>Student Registration</span>
        </div>

        <h1 className="text-2xl font-semibold text-[#F5F5F7]">Create your student account</h1>
        <p className="text-sm text-[#A0A1AD] mt-1">
          Enter your full name, email address, and password to join live coding classrooms.
        </p>

        {user && (
          <div className="mt-4 rounded-2xl bg-[#101116] border border-white/[0.06] px-4 py-3 flex items-center justify-between gap-3 text-xs">
            <p className="text-[#F5F5F7] font-medium truncate">
              Active: {user.name} ({user.role === 'admin' ? 'Admin' : 'Student'})
            </p>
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
          <div className="mt-4 rounded-xl bg-[#F06C79]/12 px-4 py-3 text-xs text-[#F06C79] leading-relaxed">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogle}
          disabled={googleLoading}
          className="mt-6 w-full min-h-[48px] flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-sm font-medium text-[#F5F5F7] transition-colors disabled:opacity-60"
        >
          {googleLoading ? (
            <PieBurstLoader size={18} />
          ) : (
            <GoogleLogo className="w-4 h-4 shrink-0" />
          )}
          <span>Continue with Google as Student</span>
        </button>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-white/[0.08]" />
          <span className="text-[11px] font-medium text-[#71727F]">
            or register with your details
          </span>
          <div className="h-px flex-1 bg-white/[0.08]" />
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">Full Name</label>
            <div className="relative">
              <User className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                {...register('name')}
                placeholder="Jane Doe"
                className="w-full min-h-[48px] pl-10 pr-4 py-3 rounded-xl bg-[#101116] text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
            </div>
            {errors.name && <p className="text-xs text-[#F06C79] mt-1">{errors.name.message}</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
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
            <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="password"
                {...register('password')}
                placeholder="At least 8 characters"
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
            {isSubmitting && <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />}
            <span>Create Student Account</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 space-y-2 text-center text-xs text-[#A0A1AD]">
          <p>
            Already have an account?{' '}
            <Link href="/login" className="text-[#8B7CFF] font-medium hover:underline">
              Student Sign In
            </Link>
          </p>
          <p>
            <Link
              href="/login?mode=instructor"
              className="inline-flex items-center gap-1.5 text-[#35C98A] font-medium hover:underline"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Instructor / Admin Sign In</span>
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<PieBurstScreen fullViewport label="Loading registration..." />}>
      <RegisterPageContent />
    </Suspense>
  );
}
