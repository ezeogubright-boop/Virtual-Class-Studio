// app/join/[[...code]]/page.tsx
'use client';

import React, { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, CheckCircle2, Clock, KeyRound, Lock, ShieldCheck, Users } from 'lucide-react';
import { useAuth, useGlobalLoading } from '@/components/Providers';
import { UpgradeModal } from '@/components/UpgradeModal';
import { ApiError, apiFetch } from '@/src/lib/api-client';
import { PieBurstLoader } from '@/components/PieBurstLoader';
import { AppLogo } from '@/components/AppLogo';

interface ClassroomPreview {
  id: number;
  code: string;
  title: string;
  description: string;
  category: string;
  language: string;
  scheduledAt: string;
  durationMinutes: number;
  status: string;
  requireApproval: boolean;
  requiresAccessCode: boolean;
  instructorName: string;
  currentStudents: number;
  maxCapacity: number;
}

export default function JoinClassroomPage({
  params,
}: {
  params: Promise<{ code?: string[] }>;
}) {
  const { code: routeParts } = use(params);
  const initialCode = routeParts?.[0] || '';
  const router = useRouter();
  const { user, toast } = useAuth();
  const { startNavigation } = useGlobalLoading();

  const [codeInput, setCodeInput] = useState(initialCode);
  const [accessCode, setAccessCode] = useState('');
  const [preview, setPreview] = useState<ClassroomPreview | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(Boolean(initialCode));
  const [joining, setJoining] = useState(false);
  const [joinState, setJoinState] = useState<'idle' | 'pending' | 'waiting'>('idle');
  const [joinedClassroomId, setJoinedClassroomId] = useState<number | null>(null);
  const [capacityModal, setCapacityModal] = useState<{ open: boolean; limit: number }>({
    open: false,
    limit: 10,
  });

  const verifyCode = async (targetCode: string) => {
    if (!targetCode.trim()) return;
    setLoadingPreview(true);
    setLookupError(null);
    try {
      const res = await apiFetch<{ classroom: ClassroomPreview }>(
        `/api/v1/join?code=${encodeURIComponent(targetCode.trim())}`
      );
      setPreview(res.classroom);
    } catch (err: unknown) {
      setPreview(null);
      setLookupError(err instanceof Error ? err.message : 'Invitation not found.');
    } finally {
      setLoadingPreview(false);
    }
  };

  useEffect(() => {
    if (!initialCode) return;
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ classroom: ClassroomPreview }>(
          `/api/v1/join?code=${encodeURIComponent(initialCode.trim())}`
        );
        if (active) {
          setPreview(res.classroom);
          setLookupError(null);
        }
      } catch (err: unknown) {
        if (active) {
          setPreview(null);
          setLookupError(err instanceof Error ? err.message : 'Invitation not found.');
        }
      } finally {
        if (active) setLoadingPreview(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [initialCode]);

  // Poll classroom status while in waiting room so students auto-enter when class starts
  useEffect(() => {
    if (joinState !== 'waiting' && joinState !== 'pending') return;
    if (!joinedClassroomId) return;

    const timer = setInterval(async () => {
      try {
        const res = await apiFetch<{
          classroom: { status: string };
          membership: { membershipStatus: string } | null;
        }>(`/api/v1/classrooms/${joinedClassroomId}`);
        if (res.classroom.status === 'live') {
          startNavigation('Entering live studio...', `/studio/${joinedClassroomId}`);
          router.push(`/studio/${joinedClassroomId}`);
        }
      } catch {
        // Still pending approval
      }
    }, 3500);

    return () => clearInterval(timer);
  }, [joinState, joinedClassroomId, router, startNavigation]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      const target = `/login?redirect=/join/${encodeURIComponent(codeInput)}`;
      startNavigation(undefined, target);
      router.push(target);
      return;
    }
    setJoining(true);
    setLookupError(null);
    try {
      const res = await apiFetch<{
        classroomId: number;
        membershipStatus: string;
        classroomStatus: string;
      }>('/api/v1/join', {
        method: 'POST',
        body: JSON.stringify({ code: codeInput, accessCode }),
      });

      setJoinedClassroomId(res.classroomId);
      if (res.membershipStatus === 'pending') {
        setJoinState('pending');
        toast('Join request sent to the instructor.', 'info');
      } else if (res.classroomStatus === 'live') {
        startNavigation('Entering live studio...', `/studio/${res.classroomId}`);
        router.push(`/studio/${res.classroomId}`);
      } else {
        setJoinState('waiting');
      }
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'CAPACITY_LIMIT_REACHED') {
        setCapacityModal({
          open: true,
          limit: Number(err.data?.limit || 10),
        });
        return;
      }
      setLookupError(err instanceof Error ? err.message : 'Unable to join classroom.');
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#0E0F13] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-3xl bg-[#14151B] shadow-2xl p-6 sm:p-8">
        <div className="flex items-center justify-between gap-3 mb-6">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <AppLogo size="md" />
            <span className="text-sm font-semibold text-[#F5F5F7]">Virtual Class Studio</span>
          </Link>
          {user && (
            <Link
              href={user.role === 'student' ? '/student' : '/dashboard'}
              className="text-xs font-medium text-[#8B7CFF] hover:underline"
            >
              {user.role === 'student' ? 'Student Dashboard' : 'Dashboard'}
            </Link>
          )}
        </div>

        {joinState === 'pending' && (
          <div className="space-y-4">
            <div className="w-11 h-11 rounded-2xl bg-[#8B7CFF]/15 text-[#8B7CFF] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-semibold text-[#F5F5F7]">Waiting for Instructor Approval</h1>
            <p className="text-sm text-[#A0A1AD] leading-relaxed">
              Your request to join <span className="text-[#F5F5F7] font-medium">{preview?.title}</span> has
              been submitted. You will automatically enter the live studio once approved.
            </p>
            <div className="flex items-center gap-2.5 text-xs text-[#8B7CFF]">
              <PieBurstLoader size={18} />
              <span>Listening for admission update...</span>
            </div>
          </div>
        )}

        {joinState === 'waiting' && (
          <div className="space-y-4">
            <div className="w-11 h-11 rounded-2xl bg-[#35C98A]/15 text-[#35C98A] flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <h1 className="text-xl font-semibold text-[#F5F5F7]">You Are Admitted — Waiting Room</h1>
            <p className="text-sm text-[#A0A1AD] leading-relaxed">
              <span className="text-[#F5F5F7] font-medium">{preview?.title}</span> has not started yet. Stay
              on this screen to enter automatically as soon as {preview?.instructorName} starts the
              session, or preview the workspace now.
            </p>
            <div className="rounded-2xl bg-[#101116] p-4 text-xs text-[#A0A1AD] space-y-1.5">
              <p>Scheduled: {preview ? new Date(preview.scheduledAt).toLocaleString() : ''}</p>
              <p>Instructor: {preview?.instructorName}</p>
            </div>
            {joinedClassroomId && (
              <Link
                href={`/studio/${joinedClassroomId}`}
                className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold"
              >
                <span>Enter Classroom Workspace</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        )}

        {joinState === 'idle' && (
          <>
            <h1 className="text-2xl font-semibold text-[#F5F5F7]">Join a Classroom</h1>
            <p className="text-sm text-[#A0A1AD] mt-1">
              Verify your invitation link or classroom code to enter the synchronized session.
            </p>

            <div className="mt-5 flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <KeyRound className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="Paste invitation token or VCS-XXXXXX"
                  className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm font-mono text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                />
              </div>
              <button
                type="button"
                onClick={() => verifyCode(codeInput)}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#1B1C24] text-xs font-semibold text-[#F5F5F7] hover:bg-[#22232D]"
              >
                Verify
              </button>
            </div>

            {loadingPreview && (
              <div className="mt-6 flex items-center gap-2.5 text-xs text-[#A0A1AD]">
                <PieBurstLoader size={18} />
                <span>Verifying classroom invitation...</span>
              </div>
            )}

            {lookupError && (
              <div className="mt-4 rounded-xl bg-[#F06C79]/12 p-3.5 text-xs text-[#F06C79]">
                {lookupError}
              </div>
            )}

            {preview && (
              <form onSubmit={handleJoin} className="mt-6 space-y-5">
                <div className="rounded-2xl bg-[#101116] p-5 space-y-3">
                  <div className="flex items-center justify-between text-xs text-[#71727F]">
                    <span>
                      {preview.code} · {preview.language}
                    </span>
                    <span
                      className={`capitalize font-medium px-2 py-0.5 rounded-md ${
                        preview.status === 'live'
                          ? 'bg-[#35C98A]/12 text-[#35C98A]'
                          : 'bg-[#1B1C24] text-[#A0A1AD]'
                      }`}
                    >
                      {preview.status}
                    </span>
                  </div>
                  <h2 className="text-lg font-semibold text-[#F5F5F7]">{preview.title}</h2>
                  <p className="text-xs text-[#A0A1AD] leading-relaxed">{preview.description}</p>
                  <div className="pt-2 flex flex-wrap gap-4 text-xs text-[#71727F]">
                    <span>Instructor: {preview.instructorName}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {preview.durationMinutes}m
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Users className="w-3.5 h-3.5" />
                      {preview.currentStudents}/{preview.maxCapacity}
                    </span>
                  </div>
                </div>

                {preview.requiresAccessCode && (
                  <div>
                    <label className="flex items-center gap-1.5 text-xs font-medium text-[#A0A1AD] mb-1.5">
                      <Lock className="w-3.5 h-3.5 text-[#8B7CFF]" />
                      <span>Classroom Access Passcode</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      placeholder="Enter passcode shared by instructor"
                      className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[#0E0F13] text-sm font-mono text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                    />
                  </div>
                )}

                {!user ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Link
                      href={`/login?redirect=${encodeURIComponent(`/join/${codeInput}`)}`}
                      className="min-h-[46px] inline-flex items-center justify-center py-2.5 px-4 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold text-center"
                    >
                      Sign In to Join
                    </Link>
                    <Link
                      href={`/register?role=student&redirect=${encodeURIComponent(`/join/${codeInput}`)}`}
                      className="min-h-[46px] inline-flex items-center justify-center py-2.5 px-4 rounded-xl bg-[#1B1C24] text-xs font-semibold text-[#F5F5F7] text-center hover:bg-[#22232D]"
                    >
                      Create Student Account
                    </Link>
                  </div>
                ) : (
                  <button
                    type="submit"
                    disabled={joining}
                    className="w-full min-h-[48px] py-3 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-sm font-semibold hover:bg-[#9D90FF] flex items-center justify-center gap-2"
                  >
                    {joining && (
                      <PieBurstLoader size={18} baseColor="#0E0F13" accentColor="#22232D" />
                    )}
                    <span>
                      {preview.requireApproval
                        ? 'Request to Join Classroom'
                        : preview.status === 'live'
                        ? 'Enter Live Classroom'
                        : 'Join Classroom'}
                    </span>
                  </button>
                )}
              </form>
            )}
          </>
        )}
      </div>

      <UpgradeModal
        open={capacityModal.open}
        onClose={() => setCapacityModal({ open: false, limit: 10 })}
        title="Classroom Capacity Reached"
        description="This classroom has reached the maximum student capacity allowed by the instructor's current plan."
        limit={capacityModal.limit}
      />
    </div>
  );
}
