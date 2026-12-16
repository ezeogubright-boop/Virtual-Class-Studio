// app/classes/[id]/page.tsx
'use client';

import React, { use, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  Check,
  Code2,
  Copy,
  Link2,
  Pause,
  Play,
  Plus,
  Shield,
  Square,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { UpgradeModal } from '@/components/UpgradeModal';
import { ApiError, apiFetch } from '@/src/lib/api-client';
import { PieBurstScreen } from '@/components/PieBurstLoader';

interface ClassroomDetailPayload {
  classroom: {
    id: number;
    code: string;
    title: string;
    description: string;
    category: string;
    language: string;
    status: string;
    maxCapacity: number;
    scheduledAt: string;
    durationMinutes: number;
    visibility: string;
    requireApproval: boolean;
    instructorName: string;
  };
  isInstructor: boolean;
  participants: Array<{
    id: number;
    userId: number;
    name: string;
    email: string;
    membershipStatus: string;
    attendanceStatus: string;
    isOnline: boolean;
    joinedAt: string;
  }>;
  invitations: Array<{
    id: number;
    token: string;
    usedCount: number;
    maxUses: number | null;
    expiresAt: string | null;
    revokedAt: string | null;
  }>;
  instructorPlanLimit: number;
}

export default function ClassroomDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const { entitlements, toast } = useAuth();
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['classroom-detail', id],
    queryFn: () => apiFetch<ClassroomDetailPayload>(`/api/v1/classrooms/${id}`),
  });

  const handleLifecycle = async (action: 'start' | 'pause' | 'resume' | 'end' | 'archive') => {
    try {
      await apiFetch(`/api/v1/classrooms/${id}/lifecycle`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      toast(`Classroom session ${action}ed.`, 'success');
      queryClient.invalidateQueries({ queryKey: ['classroom-detail', id] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const handleCreateInvite = async () => {
    try {
      await apiFetch(`/api/v1/classrooms/${id}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ expiresInHours: 168 }),
      });
      toast('New secure invitation link generated.', 'success');
      queryClient.invalidateQueries({ queryKey: ['classroom-detail', id] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to create invite.', 'error');
    }
  };

  const handleRevokeInvite = async (inviteId: number) => {
    try {
      await apiFetch(`/api/v1/classrooms/${id}/invitations?inviteId=${inviteId}`, {
        method: 'DELETE',
      });
      toast('Invitation revoked.', 'info');
      queryClient.invalidateQueries({ queryKey: ['classroom-detail', id] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to revoke invite.', 'error');
    }
  };

  const handleParticipantAction = async (
    userId: number,
    membershipStatus: 'approved' | 'rejected' | 'removed'
  ) => {
    try {
      await apiFetch(`/api/v1/classrooms/${id}/participants`, {
        method: 'PATCH',
        body: JSON.stringify({ userId, membershipStatus }),
      });
      toast(`Participant ${membershipStatus}.`, 'success');
      queryClient.invalidateQueries({ queryKey: ['classroom-detail', id] });
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'CAPACITY_LIMIT_REACHED') {
        setUpgradeOpen(true);
        return;
      }
      toast(err instanceof Error ? err.message : 'Failed to update participant.', 'error');
    }
  };

  const copyInviteUrl = (token: string) => {
    const url = `${window.location.origin}/join/${token}`;
    navigator.clipboard.writeText(url);
    setCopiedToken(token);
    toast('Invitation link copied to clipboard.', 'success');
    setTimeout(() => setCopiedToken(null), 2000);
  };

  if (isLoading) {
    return (
      <AppShell title="Classroom Details">
        <PieBurstScreen label="Loading classroom details..." />
      </AppShell>
    );
  }

  if (error || !data) {
    return (
      <AppShell title="Classroom Details">
        <div className="rounded-2xl bg-[#14151B] p-8 text-center">
          <p className="text-sm text-[#F06C79]">
            {error instanceof Error ? error.message : 'Unable to load classroom.'}
          </p>
          <Link href="/classes" className="mt-4 inline-block text-xs text-[#8B7CFF] hover:underline">
            Back to Classes
          </Link>
        </div>
      </AppShell>
    );
  }

  const { classroom, isInstructor, participants, invitations, instructorPlanLimit } = data;
  const approvedCount = participants.filter((p) => p.membershipStatus === 'approved').length;

  return (
    <AppShell
      title={classroom.title}
      subtitle={`${classroom.code} · ${classroom.language} · ${classroom.category}`}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {isInstructor && classroom.status === 'scheduled' && (
            <button
              type="button"
              onClick={() => handleLifecycle('start')}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#35C98A] text-[#0E0F13] text-xs font-semibold hover:opacity-90"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start Class</span>
            </button>
          )}
          {isInstructor && classroom.status === 'live' && (
            <>
              <button
                type="button"
                onClick={() => handleLifecycle('pause')}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F5B942]/15 text-[#F5B942] text-xs font-semibold"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </button>
              <button
                type="button"
                onClick={() => handleLifecycle('end')}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F06C79]/15 text-[#F06C79] text-xs font-semibold"
              >
                <Square className="w-3.5 h-3.5" />
                <span>End Class</span>
              </button>
            </>
          )}
          {isInstructor && classroom.status === 'paused' && (
            <button
              type="button"
              onClick={() => handleLifecycle('resume')}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#35C98A] text-[#0E0F13] text-xs font-semibold"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume</span>
            </button>
          )}
          <Link
            href={`/studio/${classroom.id}`}
            className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF]"
          >
            <Code2 className="w-4 h-4" />
            <span>Open Live Studio</span>
          </Link>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Overview */}
        <div className="rounded-2xl bg-[#14151B] p-5 sm:p-6 grid grid-cols-1 md:grid-cols-4 gap-5 sm:gap-6">
          <div className="md:col-span-2">
            <p className="text-xs text-[#71727F]">Description</p>
            <p className="mt-1.5 text-sm text-[#A0A1AD] leading-relaxed">{classroom.description}</p>
          </div>
          <div className="rounded-xl bg-[#101116] p-4">
            <p className="text-xs text-[#71727F] inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#8B7CFF]" />
              <span>Session Status</span>
            </p>
            <p className="mt-1.5 text-sm font-semibold capitalize text-[#F5F5F7]">
              {classroom.status}
            </p>
            <p className="mt-2 text-xs text-[#71727F]">
              Scheduled: {new Date(classroom.scheduledAt).toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl bg-[#101116] p-4">
            <p className="text-xs text-[#71727F] inline-flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-[#8B7CFF]" />
              <span>Student Capacity</span>
            </p>
            <p className="mt-1.5 text-sm font-mono tabular-nums font-semibold text-[#F5F5F7]">
              {approvedCount} / {Math.min(classroom.maxCapacity, instructorPlanLimit)} admitted
            </p>
            <p className="mt-2 text-xs text-[#71727F]">
              Visibility: <span className="capitalize">{classroom.visibility}</span>
            </p>
          </div>
        </div>

        {/* Invitations */}
        {isInstructor && (
          <div className="rounded-2xl bg-[#14151B] p-5 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-[#F5F5F7] flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-[#8B7CFF]" />
                  <span>Invitation Links</span>
                </h2>
                <p className="text-xs text-[#71727F] mt-0.5">
                  Share secure joining links or revoke compromised tokens anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCreateInvite}
                className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B1C24] text-xs font-medium text-[#F5F5F7] hover:bg-[#22232D] shrink-0"
              >
                <Plus className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Generate Link</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-[#101116]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#1B1C24] text-[#8B7CFF] flex items-center justify-center shrink-0">
                      <Link2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-mono text-[#F5F5F7] truncate">
                        /join/{inv.token}
                      </p>
                      <p className="text-[11px] text-[#71727F]">
                        Used {inv.usedCount} times ·{' '}
                        {inv.revokedAt ? 'Revoked' : inv.expiresAt ? `Expires ${new Date(inv.expiresAt).toLocaleDateString()}` : 'Active'}
                      </p>
                    </div>
                  </div>
                  {!inv.revokedAt && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => copyInviteUrl(inv.token)}
                        className="flex-1 sm:flex-initial min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1B1C24] text-xs text-[#F5F5F7] hover:bg-[#22232D]"
                      >
                        {copiedToken === inv.token ? (
                          <Check className="w-3.5 h-3.5 text-[#35C98A]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>Copy Link</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRevokeInvite(inv.id)}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center p-2 rounded-xl bg-[#1B1C24] text-[#71727F] hover:text-[#F06C79]"
                        title="Revoke link"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Participants & Attendance */}
        <div className="rounded-2xl bg-[#14151B] p-5 sm:p-6">
          <h2 className="text-base font-semibold text-[#F5F5F7] mb-4 flex items-center gap-2">
            <Users className="w-4 h-4 text-[#8B7CFF]" />
            <span>Participants &amp; Attendance</span>
          </h2>
          {participants.length === 0 ? (
            <p className="text-xs text-[#71727F]">
              No students have joined yet. Share the invitation link above to invite learners.
            </p>
          ) : (
            <>
              {/* Mobile Participant Cards */}
              <div className="md:hidden space-y-3">
                {participants.map((p) => (
                  <div key={p.id} className="rounded-xl bg-[#101116] p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F5F5F7] truncate">{p.name}</p>
                        <p className="text-xs text-[#71727F] truncate">{p.email}</p>
                      </div>
                      <span className="capitalize text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#1B1C24] text-[#A0A1AD] shrink-0">
                        {p.membershipStatus}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-[#71727F]">
                      <span className="capitalize">Attendance: {p.attendanceStatus}</span>
                      <span className="font-mono tabular-nums">
                        {new Date(p.joinedAt).toLocaleDateString()}
                      </span>
                    </div>
                    {isInstructor && (
                      <div className="flex flex-wrap gap-2">
                        {p.membershipStatus === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleParticipantAction(p.userId, 'approved')}
                            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#35C98A]/15 text-[#35C98A] text-xs font-medium"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                        )}
                        {p.membershipStatus !== 'removed' && (
                          <button
                            type="button"
                            onClick={() => handleParticipantAction(p.userId, 'removed')}
                            className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F06C79]/10 text-[#F06C79] text-xs font-medium"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Borderless Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[#71727F] bg-[#101116]">
                      <th className="py-3 px-4 rounded-l-xl font-medium">Student</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium">Attendance</th>
                      <th className="py-3 px-4 font-medium">Joined</th>
                      {isInstructor && (
                        <th className="py-3 px-4 rounded-r-xl text-right font-medium">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {participants.map((p) => (
                      <tr key={p.id} className="hover:bg-[#101116]/60 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-[#F5F5F7]">{p.name}</p>
                          <p className="text-[#71727F]">{p.email}</p>
                        </td>
                        <td className="py-3.5 px-4 capitalize text-[#A0A1AD]">{p.membershipStatus}</td>
                        <td className="py-3.5 px-4 capitalize text-[#A0A1AD]">{p.attendanceStatus}</td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-[#71727F]">
                          {new Date(p.joinedAt).toLocaleDateString()}
                        </td>
                        {isInstructor && (
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-2">
                              {p.membershipStatus === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => handleParticipantAction(p.userId, 'approved')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#35C98A]/15 text-[#35C98A] hover:bg-[#35C98A]/25"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>Approve</span>
                                </button>
                              )}
                              {p.membershipStatus !== 'removed' && (
                                <button
                                  type="button"
                                  onClick={() => handleParticipantAction(p.userId, 'removed')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F06C79]/10 text-[#F06C79] hover:bg-[#F06C79]/20"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>Remove</span>
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      <UpgradeModal
        open={upgradeOpen}
        onClose={() => setUpgradeOpen(false)}
        currentPlan={entitlements?.plan.name}
        limit={instructorPlanLimit}
      />
    </AppShell>
  );
}
