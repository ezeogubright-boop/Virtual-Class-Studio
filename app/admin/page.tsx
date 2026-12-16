// app/admin/page.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  Ban,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Code2,
  Copy,
  CreditCard,
  DollarSign,
  Globe,
  Hand,
  HardDrive,
  HelpCircle,
  Home,
  KeyRound,
  Lightbulb,
  MessageSquare,
  Plus,
  Radio,
  Receipt,
  Save,
  Search,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Tag,
  ThumbsUp,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AssignmentsManager } from '@/components/admin/AssignmentsManager';
import { useAuth, useDashboardRealtime, type PlanInfo } from '@/components/Providers';
import { ApiError, apiFetch } from '@/src/lib/api-client';
import { PieBurstScreen } from '@/components/PieBurstLoader';

interface OnlineStudentItem {
  userId: number;
  name: string;
  email: string;
  source: 'dashboard' | 'classroom';
  classroomId?: number;
  connectedAt: number;
}

interface AdminStudentQuestion {
  id: number;
  classroomId: number | null;
  classroomTitle: string | null;
  classroomCode: string | null;
  authorId: number;
  authorName: string;
  authorEmail: string;
  title: string | null;
  body: string | null;
  status: string;
  responseText: string | null;
  createdAt: string;
  replies: Array<{
    id: number;
    authorName: string;
    authorRole: string;
    body: string;
    createdAt: string;
  }>;
}

interface AdminStudentReaction {
  id: number;
  type: string;
  isActive: boolean;
  userId: number;
  userName: string;
  userEmail: string;
  classroomId: number | null;
  classroomTitle: string | null;
  classroomCode: string | null;
  createdAt: string;
}

interface AdminOverviewResponse {
  isAdmin: boolean;
  metrics: {
    totalUsers: number;
    totalInstructors: number;
    totalStudents: number;
    onlineStudentsCount?: number;
    pendingQuestionsCount?: number;
    totalLikesCount?: number;
    activeClassrooms: number;
    liveSessions: number;
    activeSubscriptions: number;
    totalRevenueCents: number;
    failedPayments: number;
    storageMb: number;
  };
  onlineStudents?: OnlineStudentItem[];
  users: Array<{
    id: number;
    name: string;
    email: string;
    role: 'admin' | 'instructor' | 'student';
    isSuspended: boolean;
    authProvider?: string;
    hasPassword?: boolean;
    credentialSummary?: string;
    latestSessionIp?: string | null;
    latestNetworkIp?: string | null;
    latestSessionAt?: string | null;
    loginCount?: number;
    lastLoginAt?: string | null;
    createdAt: string;
  }>;
  loginSessions?: Array<{
    id: number;
    userId: number;
    ipAddress: string;
    networkIp: string | null;
    userAgent: string | null;
    createdAt: string;
    expiresAt: string;
    revokedAt: string | null;
    isActive: boolean;
    userName: string;
    userEmail: string;
    userRole: string;
    authProvider: string;
  }>;
  classrooms: Array<{
    id: number;
    code: string;
    title: string;
    status: string;
    language: string;
    instructorName: string;
    maxCapacity: number;
  }>;
  plans: PlanInfo[];
  payments: Array<{
    id: number;
    userId: number;
    provider: string;
    amountCents: number;
    currency: string;
    status: string;
    invoiceNumber: string | null;
    createdAt: string;
  }>;
  promoCodes: Array<{
    id: number;
    code: string;
    discountPercent: number;
    usedCount: number;
    maxUses: number | null;
    isActive: boolean;
  }>;
  auditLogs: Array<{
    id: number;
    actorUserId: number | null;
    action: string;
    targetType: string;
    targetId: string | null;
    createdAt: string;
  }>;
  studentQuestions?: AdminStudentQuestion[];
  studentReactions?: AdminStudentReaction[];
  reactionTotals?: Record<string, number>;
  recentStudentLogins?: Array<{
    id: number;
    actorId: number | null;
    action: string;
    createdAt: string;
    userName: string;
    userEmail: string;
    authProvider: string;
    role: string;
    sessionIp?: string | null;
    networkIp?: string | null;
  }>;
  settings: Record<string, unknown>;
}

type AdminTab =
  | 'live'
  | 'users'
  | 'classrooms'
  | 'assignments'
  | 'plans'
  | 'payments'
  | 'settings';

export default function AdminConsolePage() {
  const { user, loading: authLoading, toast } = useAuth();
  const { wsConnected: adminWsConnected, onlineStudents: wsOnlineStudents } =
    useDashboardRealtime();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<AdminTab>('live');
  const [userSearch, setUserSearch] = useState('');
  const [newPromoCode, setNewPromoCode] = useState('');
  const [newPromoDiscount, setNewPromoDiscount] = useState(20);
  const [siteBannerDraft, setSiteBannerDraft] = useState<string | null>(null);
  const [allowPublicRegistrationDraft, setAllowPublicRegistrationDraft] = useState<boolean | null>(
    null
  );
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [sendingReplyId, setSendingReplyId] = useState<number | null>(null);
  const [issuedCredential, setIssuedCredential] = useState<{
    userId: number;
    userName: string;
    userEmail: string;
    temporaryPassword: string;
  } | null>(null);
  const [resettingUserId, setResettingUserId] = useState<number | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiFetch<AdminOverviewResponse>('/api/v1/admin/overview'),
    enabled: Boolean(user),
    retry: false,
    refetchInterval: adminWsConnected ? false : 25_000,
  });

  const siteBanner = siteBannerDraft ?? String(data?.settings?.announcementBanner ?? '');
  const allowPublicRegistration =
    allowPublicRegistrationDraft ?? data?.settings?.allowPublicRegistration !== false;

  const runAction = async (payload: Record<string, unknown>, successMsg: string) => {
    try {
      await apiFetch('/api/v1/admin/actions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast(successMsg, 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const updatePlan = async (plan: PlanInfo, patch: Partial<PlanInfo>) => {
    try {
      await apiFetch('/api/v1/subscriptions/plans', {
        method: 'PATCH',
        body: JSON.stringify({ id: plan.id, ...patch }),
      });
      toast(`Updated ${plan.name} plan configuration.`, 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      await queryClient.invalidateQueries({ queryKey: ['subscription-plans'] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to update plan.', 'error');
    }
  };

  const handleAnswerStudentQuestion = async (questionId: number) => {
    const text = (replyDrafts[questionId] || '').trim();
    if (!text) return;
    setSendingReplyId(questionId);
    try {
      await apiFetch('/api/v1/admin/actions', {
        method: 'POST',
        body: JSON.stringify({
          action: 'answer_question',
          questionId,
          responseText: text,
        }),
      });
      setReplyDrafts((prev) => ({ ...prev, [questionId]: '' }));
      toast('Reply sent to student dashboard.', 'success');
      await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to send reply.', 'error');
    } finally {
      setSendingReplyId(null);
    }
  };

  const handleResetUserPassword = async (targetUser: { id: number; name: string; email: string }) => {
    setResettingUserId(targetUser.id);
    try {
      const res = await apiFetch<{
        ok: boolean;
        userId: number;
        userName: string;
        userEmail: string;
        temporaryPassword: string;
      }>('/api/v1/admin/actions', {
        method: 'POST',
        body: JSON.stringify({
          action: 'reset_user_password',
          userId: targetUser.id,
        }),
      });
      setIssuedCredential({
        userId: res.userId,
        userName: res.userName,
        userEmail: res.userEmail,
        temporaryPassword: res.temporaryPassword,
      });
      toast(`Temporary password issued for ${targetUser.name}. Copy it now.`, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-users-directory'] }),
      ]);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Failed to issue password.', 'error');
    } finally {
      setResettingUserId(null);
    }
  };

  const onlineStudents = wsOnlineStudents ?? data?.onlineStudents ?? [];
  const onlineIds = new Set(onlineStudents.map((s) => s.userId));
  const studentQuestions = data?.studentQuestions || [];
  const studentReactions = data?.studentReactions || [];
  const recentStudentLogins = data?.recentStudentLogins || [];
  const loginSessions = data?.loginSessions || [];

  const isForbidden = error instanceof ApiError && error.status === 403;

  const filteredUsers = (data?.users || []).filter(
    (u) =>
      !userSearch.trim() ||
      u.name.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.email.toLowerCase().includes(userSearch.toLowerCase())
  );

  return (
    <AppShell
      title="Instructor & Administrator Console"
      subtitle="Unified classroom studio controls, platform governance, plans, and audit logs"
    >
      {authLoading || (user && isLoading) ? (
        <PieBurstScreen label="Loading platform console..." />
      ) : !user || isForbidden || !data?.isAdmin ? (
        <div className="max-w-md mx-auto mt-6 sm:mt-10 rounded-3xl bg-[#14151B] shadow-xl shadow-black/30 p-6 sm:p-8 space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#35C98A]/15 flex items-center justify-center text-[#35C98A]">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h2 className="text-lg sm:text-xl font-semibold text-[#F5F5F7]">
            Instructor &amp; Admin Authentication Required
          </h2>
          <p className="text-xs sm:text-sm text-[#A0A1AD] leading-relaxed">
            Access to the Instructor &amp; Administrator section is restricted exclusively to the
            designated administrator email (<span className="font-mono text-[#F5F5F7]">ezeogubright@gmail.com</span>)
            using the secret access code.
          </p>
          <Link
            href="/login?mode=instructor&redirect=/admin"
            className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Sign In to Admin / Instructor Section</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Instructor Studio Quick Access Strip */}
          <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[#35C98A]/15 text-[#35C98A] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#F5F5F7] truncate flex items-center gap-2">
                  <span>Verified Instructor &amp; Administrator</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#35C98A]/12 text-[#35C98A] text-[10px] font-mono">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        adminWsConnected ? 'bg-[#35C98A] animate-pulse' : 'bg-[#71727F]'
                      }`}
                    />
                    {adminWsConnected ? 'Live Sync' : 'Connecting'}
                  </span>
                </p>
                <p className="text-xs text-[#71727F] font-mono truncate">{user.email}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/classes/new"
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-xs font-semibold transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Create Classroom</span>
              </Link>
              <Link
                href="/dashboard"
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-[#F5F5F7] text-xs font-medium transition-colors"
              >
                <Home className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Dashboard</span>
              </Link>
              <Link
                href="/admin/users"
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-[#F5F5F7] text-xs font-medium transition-colors whitespace-nowrap"
              >
                <Users className="w-3.5 h-3.5 text-[#35C98A]" />
                <span>Users Directory</span>
              </Link>
              <Link
                href="/classes"
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-[#F5F5F7] text-xs font-medium transition-colors whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#8B7CFF]" />
                <span>Classrooms</span>
              </Link>
            </div>
          </div>
          {/* Platform Metrics */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/20 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#71727F]">Online Students</p>
                <Radio className="w-4 h-4 text-[#35C98A]" />
              </div>
              <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#35C98A]">
                {onlineStudents.length}
              </p>
              <p className="text-[11px] text-[#A0A1AD]">
                {data.metrics.totalStudents} total students
              </p>
            </div>

            <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/20 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#71727F]">Questions</p>
                <HelpCircle className="w-4 h-4 text-[#F5B942]" />
              </div>
              <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                {studentQuestions.length}
              </p>
              <p className="text-[11px] text-[#F5B942]">
                {data.metrics.pendingQuestionsCount ?? 0} pending reply
              </p>
            </div>

            <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/20 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#71727F]">Student Likes</p>
                <ThumbsUp className="w-4 h-4 text-[#8B7CFF]" />
              </div>
              <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#8B7CFF]">
                {data.metrics.totalLikesCount ?? 0}
              </p>
              <p className="text-[11px] text-[#A0A1AD]">
                {studentReactions.length} total reactions
              </p>
            </div>

            <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/20 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#71727F]">Live / Active</p>
                <Radio className="w-4 h-4 text-[#35C98A]" />
              </div>
              <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#35C98A]">
                {data.metrics.liveSessions} / {data.metrics.activeClassrooms}
              </p>
              <p className="text-[11px] text-[#A0A1AD]">Class sessions</p>
            </div>

            <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/20 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#71727F]">Revenue</p>
                <DollarSign className="w-4 h-4 text-[#35C98A]" />
              </div>
              <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                ${(data.metrics.totalRevenueCents / 100).toFixed(2)}
              </p>
              <p className="text-[11px] text-[#A0A1AD]">
                {data.metrics.activeSubscriptions} active subs
              </p>
            </div>

            <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/20 p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#71727F]">Board Storage</p>
                <HardDrive className="w-4 h-4 text-[#F5B942]" />
              </div>
              <p className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                {data.metrics.storageMb} MB
              </p>
              <p className="text-[11px] text-[#A0A1AD]">Uploaded resources</p>
            </div>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-1.5 p-1.5 rounded-2xl bg-[#101116] overflow-x-auto no-scrollbar">
            {[
              { id: 'live', label: 'Live Student Sync & Q&A', icon: Activity },
              { id: 'users', label: 'Users & Roles', icon: Users },
              { id: 'classrooms', label: 'Classrooms', icon: BookOpen },
              { id: 'assignments', label: 'Assignments', icon: ClipboardList },
              { id: 'plans', label: 'Plans & Capacity', icon: CreditCard },
              { id: 'payments', label: 'Payments & Promos', icon: Receipt },
              { id: 'settings', label: 'Settings & Audit', icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as AdminTab)}
                  className={`min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition-colors shrink-0 ${
                    tab === item.id
                      ? 'bg-[#22232D] text-[#F5F5F7]'
                      : 'text-[#71727F] hover:text-[#A0A1AD]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab 0: Live Student Activity, Questions & Likes Sync */}
          {tab === 'live' && (
            <div className="space-y-6">
              {/* Online Now + Recent Logins */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#F5F5F7] flex items-center gap-2">
                      <Radio className="w-4 h-4 text-[#35C98A]" />
                      <span>Students Online Right Now ({onlineStudents.length})</span>
                    </h3>
                  </div>

                  {onlineStudents.length === 0 ? (
                    <div className="rounded-xl bg-[#101116] p-5 text-xs text-[#71727F]">
                      No students currently active in the Student Dashboard or live classrooms.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {onlineStudents.map((s) => (
                        <div
                          key={s.userId}
                          className="rounded-xl bg-[#101116] border border-[#35C98A]/20 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full bg-[#35C98A] animate-pulse shrink-0" />
                              <span className="font-semibold text-[#F5F5F7] truncate">
                                {s.name}
                              </span>
                            </div>
                            <p className="text-[11px] font-mono text-[#71727F] truncate pl-4">
                              {s.email || `User #${s.userId}`}
                            </p>
                          </div>
                          <span className="px-2 py-0.5 rounded-md bg-[#35C98A]/12 text-[#35C98A] text-[10px] font-medium shrink-0">
                            {s.source === 'classroom'
                              ? `Studio #${s.classroomId}`
                              : 'Student Dashboard'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="pt-2 border-t border-white/[0.06] space-y-2.5">
                    <h4 className="text-xs font-semibold text-[#A0A1AD]">
                      Recent Student Logins &amp; Class Joins
                    </h4>
                    {recentStudentLogins.length === 0 ? (
                      <p className="text-xs text-[#71727F]">No recent logins recorded.</p>
                    ) : (
                      <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                        {recentStudentLogins.slice(0, 12).map((ev) => (
                          <div
                            key={ev.id}
                            className="rounded-xl bg-[#101116] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded bg-[#8B7CFF]/15 text-[#A497FF] text-[10px] font-semibold truncate max-w-[140px]">
                                  {ev.userName}
                                </span>
                                <span className="text-[11px] text-[#A0A1AD] truncate">
                                  {ev.action === 'auth.register.student' ||
                                  ev.action === 'auth.register.google'
                                    ? 'registered'
                                    : ev.action === 'classroom.join'
                                    ? 'joined class'
                                    : 'logged in'}
                                </span>
                                {ev.sessionIp && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#35C98A]/12 text-[#35C98A] font-mono text-[10px]">
                                    {ev.sessionIp}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono text-[#71727F] truncate mt-0.5">
                                {ev.userEmail}
                              </p>
                            </div>
                            <span className="text-[10px] font-mono text-[#71727F] shrink-0 text-right">
                              {new Date(ev.createdAt).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Student Questions Inbox with Name Tags + Instant Answer */}
                <div className="lg:col-span-7 rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#F5F5F7] flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-[#F5B942]" />
                      <span>Student Questions ({studentQuestions.length})</span>
                    </h3>
                    <span className="text-[11px] font-mono text-[#71727F]">
                      Answers sync back instantly
                    </span>
                  </div>

                  {studentQuestions.length === 0 ? (
                    <div className="rounded-xl bg-[#101116] p-8 text-center text-xs text-[#71727F]">
                      No student questions submitted yet. Questions asked from the Student Dashboard
                      or live classrooms appear here immediately with the student&apos;s name tag.
                    </div>
                  ) : (
                    <div className="max-h-[480px] overflow-y-auto space-y-3 pr-1">
                      {studentQuestions.map((q) => {
                        const answered =
                          q.status === 'answered' ||
                          Boolean(q.responseText) ||
                          q.replies.length > 0;
                        return (
                          <div
                            key={q.id}
                            className="rounded-xl bg-[#101116] border border-white/[0.06] p-4 space-y-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#35C98A]/15 text-[#35C98A] font-semibold">
                                  <span>{q.authorName}</span>
                                </span>
                                <span className="font-mono text-[11px] text-[#71727F] truncate">
                                  {q.authorEmail}
                                </span>
                                <span className="px-2 py-0.5 rounded-md bg-[#1B1C24] text-[10px] text-[#A0A1AD]">
                                  {q.classroomTitle || 'Student Dashboard'}
                                </span>
                              </div>
                              <span
                                className={`text-[11px] font-semibold shrink-0 ${
                                  answered ? 'text-[#35C98A]' : 'text-[#F5B942]'
                                }`}
                              >
                                {answered ? 'Answered' : 'Pending'} ·{' '}
                                {new Date(q.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>

                            <p className="text-sm text-[#F5F5F7] leading-relaxed">
                              {q.body || q.title}
                            </p>

                            {q.replies.length > 0 ? (
                              <div className="space-y-1.5">
                                {q.replies.map((rep) => (
                                  <div
                                    key={rep.id}
                                    className="rounded-lg bg-[#14151B] border border-[#8B7CFF]/20 px-3 py-2 text-xs"
                                  >
                                    <span className="text-[#8B7CFF] font-semibold">
                                      {rep.authorName}:{' '}
                                    </span>
                                    <span className="text-[#E6E7EE]">{rep.body}</span>
                                  </div>
                                ))}
                              </div>
                            ) : q.responseText ? (
                              <div className="rounded-lg bg-[#14151B] border border-[#8B7CFF]/20 px-3 py-2 text-xs">
                                <span className="text-[#8B7CFF] font-semibold">Instructor: </span>
                                <span className="text-[#E6E7EE]">{q.responseText}</span>
                              </div>
                            ) : null}

                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void handleAnswerStudentQuestion(q.id);
                              }}
                              className="flex items-center gap-2 pt-1"
                            >
                              <input
                                type="text"
                                value={replyDrafts[q.id] || ''}
                                onChange={(e) =>
                                  setReplyDrafts((prev) => ({
                                    ...prev,
                                    [q.id]: e.target.value,
                                  }))
                                }
                                placeholder={`Reply to ${q.authorName}...`}
                                className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-[#14151B] border border-white/[0.06] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                              />
                              <button
                                type="submit"
                                disabled={
                                  sendingReplyId === q.id || !(replyDrafts[q.id] || '').trim()
                                }
                                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 shrink-0"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Reply</span>
                              </button>
                            </form>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Student Likes & Reactions Feed with Student Name Tags */}
              <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#F5F5F7] flex items-center gap-2">
                    <ThumbsUp className="w-4 h-4 text-[#8B7CFF]" />
                    <span>Student Likes &amp; Live Reactions ({studentReactions.length})</span>
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2.5 py-1 rounded-lg bg-[#8B7CFF]/15 text-[#A497FF] font-mono">
                      Likes: {data.reactionTotals?.like ?? 0}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#35C98A]/15 text-[#35C98A] font-mono">
                      Applause: {data.reactionTotals?.applause ?? 0}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#1B1C24] text-[#F5F5F7] font-mono">
                      Understand: {data.reactionTotals?.understanding ?? 0}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-[#F5B942]/15 text-[#F5B942] font-mono">
                      Hands: {data.reactionTotals?.raise_hand ?? 0}
                    </span>
                  </div>
                </div>

                {studentReactions.length === 0 ? (
                  <p className="text-xs text-[#71727F] py-3">
                    When any student clicks Like, Applause, Understand, or Raise Hand, it appears
                    here immediately with their name tag.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto pr-1">
                    {studentReactions.map((r) => {
                      const ReactionIcon =
                        r.type === 'like'
                          ? ThumbsUp
                          : r.type === 'applause'
                          ? Sparkles
                          : r.type === 'understanding'
                          ? Lightbulb
                          : r.type === 'raise_hand'
                          ? Hand
                          : HelpCircle;
                      const label =
                        r.type === 'like'
                          ? 'Liked'
                          : r.type === 'applause'
                          ? 'Applause'
                          : r.type === 'understanding'
                          ? 'Understood'
                          : r.type === 'raise_hand'
                          ? 'Raised Hand'
                          : 'Needs Help';

                      return (
                        <div
                          key={r.id}
                          className="rounded-xl bg-[#101116] border border-white/[0.06] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded bg-[#8B7CFF]/15 text-[#A497FF] text-[11px] font-semibold truncate max-w-[130px]">
                                {r.userName}
                              </span>
                              <span className="inline-flex items-center gap-1 text-[#35C98A] font-medium shrink-0">
                                <ReactionIcon className="w-3 h-3" />
                                <span>{label}</span>
                              </span>
                            </div>
                            <p className="text-[11px] text-[#71727F] truncate">
                              {r.classroomTitle || 'Student Dashboard'} · {r.userEmail}
                            </p>
                          </div>
                          <span className="text-[10px] font-mono text-[#71727F] shrink-0">
                            {new Date(r.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* All Login Sessions with Unique Non-Clashing IP Addresses */}
              <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#F5F5F7] flex items-center gap-2">
                    <Globe className="w-4 h-4 text-[#35C98A]" />
                    <span>Login Sessions &amp; Unique Session IPs ({loginSessions.length})</span>
                  </h3>
                  <span className="text-[11px] font-mono text-[#71727F]">
                    Every login receives its own dedicated IPv4 address
                  </span>
                </div>

                {loginSessions.length === 0 ? (
                  <p className="text-xs text-[#71727F]">No login sessions recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto max-h-80 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#101116] text-[11px] uppercase tracking-wider text-[#71727F]">
                          <th className="py-2.5 px-3 rounded-l-xl">User</th>
                          <th className="py-2.5 px-3">Unique Session IP</th>
                          <th className="py-2.5 px-3">Login Time</th>
                          <th className="py-2.5 px-3">Method</th>
                          <th className="py-2.5 px-3 rounded-r-xl text-right">Session State</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.04]">
                        {loginSessions.slice(0, 30).map((s) => (
                          <tr key={s.id} className="hover:bg-[#101116]/60 transition-colors">
                            <td className="py-2.5 px-3">
                              <p className="font-medium text-[#F5F5F7]">{s.userName}</p>
                              <p className="text-[11px] font-mono text-[#71727F]">{s.userEmail}</p>
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#35C98A]/12 text-[#35C98A] font-mono text-[11px]">
                                {s.ipAddress}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[#A0A1AD]">
                              {new Date(s.createdAt).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </td>
                            <td className="py-2.5 px-3 capitalize text-[#A0A1AD]">
                              {s.authProvider === 'access_code' ? 'Access Code' : s.authProvider}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                  s.isActive
                                    ? 'bg-[#35C98A]/15 text-[#35C98A]'
                                    : s.revokedAt
                                    ? 'bg-[#F06C79]/15 text-[#F06C79]'
                                    : 'bg-[#1B1C24] text-[#71727F]'
                                }`}
                              >
                                {s.isActive ? 'Active' : s.revokedAt ? 'Signed Out' : 'Expired'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Tab 1: Users */}
          {tab === 'users' && (
            <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-4 sm:p-5 space-y-4">
              {issuedCredential && (
                <div className="rounded-xl bg-[#35C98A]/10 border border-[#35C98A]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <p className="font-semibold text-[#F5F5F7]">
                      One-Time Temporary Password Issued for {issuedCredential.userName} ({issuedCredential.userEmail})
                    </p>
                    <p className="text-[#A0A1AD]">
                      Passwords are stored securely using bcrypt hashing and cannot be read in plaintext. Share this temporary password now:
                    </p>
                    <p className="font-mono text-sm text-[#35C98A] font-semibold">
                      {issuedCredential.temporaryPassword}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(issuedCredential.temporaryPassword);
                        toast('Temporary password copied.', 'success');
                      }}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#35C98A] text-[#0E0F13] font-semibold"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Password</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIssuedCredential(null)}
                      className="p-2 rounded-lg text-[#A0A1AD] hover:text-[#F5F5F7]"
                      aria-label="Dismiss"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="text-sm font-semibold text-[#F5F5F7] flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#8B7CFF]" />
                    <span>User Accounts ({filteredUsers.length})</span>
                  </h3>
                  <Link
                    href="/admin/users"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#8B7CFF] hover:underline whitespace-nowrap"
                  >
                    <span>Open Full Users Page</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Filter users by name, email, or IP..."
                    className="w-full min-h-[44px] pl-9 pr-3.5 py-2 rounded-xl bg-[#101116] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                  />
                </div>
              </div>

              {/* Mobile User Cards */}
              <div className="md:hidden space-y-3">
                {filteredUsers.map((u) => (
                  <div key={u.id} className="rounded-xl bg-[#101116] p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F5F5F7] truncate">{u.name}</p>
                        <p className="text-[11px] text-[#71727F] truncate">{u.email}</p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md font-medium shrink-0 ${
                          u.isSuspended
                            ? 'bg-[#F06C79]/12 text-[#F06C79]'
                            : 'bg-[#35C98A]/12 text-[#35C98A]'
                        }`}
                      >
                        {u.isSuspended ? 'Suspended' : 'Active'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-lg bg-[#14151B] px-2.5 py-2">
                        <span className="text-[#71727F] block">Latest Unique IP</span>
                        <span className="font-mono text-[#35C98A]">
                          {u.latestSessionIp || 'No session'}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#14151B] px-2.5 py-2">
                        <span className="text-[#71727F] block">Credential Status</span>
                        <span className="text-[#F5F5F7]">
                          {u.credentialSummary || (u.hasPassword ? 'Bcrypt Hash Protected' : 'OAuth / Code')}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#14151B] px-2.5 py-2 col-span-2">
                        <span className="text-[#71727F] block">Last Login</span>
                        <span className="font-mono text-[#A0A1AD]">
                          {u.latestSessionAt
                            ? new Date(u.latestSessionAt).toLocaleString()
                            : 'Never'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <select
                        defaultValue=""
                        aria-label={`Assign plan to ${u.name}`}
                        onChange={(e) => {
                          if (!e.target.value) return;
                          runAction(
                            { action: 'grant_plan', userId: u.id, planSlug: e.target.value },
                            `Granted ${e.target.value} plan to ${u.name}.`
                          );
                          e.target.value = '';
                        }}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-[#14151B] text-xs text-[#A0A1AD] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                      >
                        <option value="">Assign plan...</option>
                        <option value="free">Free</option>
                        <option value="starter">Starter</option>
                        <option value="professional">Professional</option>
                        <option value="enterprise">Enterprise</option>
                      </select>

                      {u.role !== 'admin' && (
                        <button
                          type="button"
                          disabled={resettingUserId === u.id}
                          onClick={() => handleResetUserPassword(u)}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#8B7CFF]/15 text-[#A497FF] text-xs font-medium disabled:opacity-60"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Reset Password</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          {
                            action: 'user_status',
                            userId: u.id,
                            isSuspended: !u.isSuspended,
                          },
                          u.isSuspended ? 'User reactivated.' : 'User suspended.'
                        )
                      }
                      className={`w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium ${
                        u.isSuspended
                          ? 'bg-[#35C98A]/15 text-[#35C98A]'
                          : 'bg-[#F06C79]/15 text-[#F06C79]'
                      }`}
                    >
                      {u.isSuspended ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Reactivate Account</span>
                        </>
                      ) : (
                        <>
                          <Ban className="w-4 h-4" />
                          <span>Suspend Account</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>

              {/* Desktop User Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#101116] text-[11px] uppercase tracking-wider text-[#71727F]">
                      <th className="py-2.5 px-3 rounded-l-xl">User</th>
                      <th className="py-2.5 px-3">Role</th>
                      <th className="py-2.5 px-3">Latest Unique IP</th>
                      <th className="py-2.5 px-3">Last Login</th>
                      <th className="py-2.5 px-3">Credential Status</th>
                      <th className="py-2.5 px-3">Grant Plan</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right rounded-r-xl">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-[#101116]/60 transition-colors">
                        <td className="py-3 px-3 rounded-l-xl">
                          <p className="font-medium text-[#F5F5F7]">{u.name}</p>
                          <p className="text-[11px] text-[#71727F] font-mono">{u.email}</p>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                              u.role === 'admin'
                                ? 'bg-[#8B7CFF]/15 text-[#8B7CFF]'
                                : 'bg-[#101116] text-[#A0A1AD]'
                            }`}
                          >
                            {u.role === 'admin' ? 'Admin & Instructor' : 'Student'}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          {u.latestSessionIp ? (
                            <span className="inline-flex px-2 py-0.5 rounded bg-[#35C98A]/12 text-[#35C98A] font-mono text-[11px]">
                              {u.latestSessionIp}
                            </span>
                          ) : (
                            <span className="text-[#71727F]">—</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-[11px] text-[#A0A1AD]">
                          {u.latestSessionAt
                            ? new Date(u.latestSessionAt).toLocaleString([], {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}
                        </td>
                        <td className="py-3 px-3">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#101116] text-[#A0A1AD] text-[11px]">
                            <KeyRound className="w-3 h-3 text-[#8B7CFF]" />
                            {u.credentialSummary || (u.hasPassword ? 'Bcrypt Hash Protected' : 'Passwordless')}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              if (!e.target.value) return;
                              runAction(
                                { action: 'grant_plan', userId: u.id, planSlug: e.target.value },
                                `Granted ${e.target.value} plan to ${u.name}.`
                              );
                              e.target.value = '';
                            }}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#101116] text-xs text-[#A0A1AD] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                          >
                            <option value="">Assign plan...</option>
                            <option value="free">Free</option>
                            <option value="starter">Starter</option>
                            <option value="professional">Professional</option>
                            <option value="enterprise">Enterprise</option>
                          </select>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`font-medium ${
                              u.isSuspended ? 'text-[#F06C79]' : 'text-[#35C98A]'
                            }`}
                          >
                            {u.isSuspended ? 'Suspended' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right rounded-r-xl">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {u.role !== 'admin' && (
                              <button
                                type="button"
                                disabled={resettingUserId === u.id}
                                onClick={() => handleResetUserPassword(u)}
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#8B7CFF]/15 text-[#A497FF] text-xs font-medium disabled:opacity-60"
                                title="Issue a temporary password (stored as bcrypt hash)"
                              >
                                <KeyRound className="w-3.5 h-3.5" />
                                <span>Reset Pw</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                runAction(
                                  {
                                    action: 'user_status',
                                    userId: u.id,
                                    isSuspended: !u.isSuspended,
                                  },
                                  u.isSuspended ? 'User reactivated.' : 'User suspended.'
                                )
                              }
                              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium ${
                                u.isSuspended
                                  ? 'bg-[#35C98A]/15 text-[#35C98A]'
                                  : 'bg-[#F06C79]/15 text-[#F06C79]'
                              }`}
                            >
                              {u.isSuspended ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Reactivate</span>
                                </>
                              ) : (
                                <>
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>Suspend</span>
                                </>
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tab 2: Classrooms */}
          {tab === 'classrooms' && (
            <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-4 sm:p-5">
              {/* Mobile Classroom Cards */}
              <div className="md:hidden space-y-3">
                {data.classrooms.map((c) => (
                  <div key={c.id} className="rounded-xl bg-[#101116] p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F5F5F7] truncate">{c.title}</p>
                        <p className="text-[11px] font-mono text-[#71727F]">{c.code}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-[#1B1C24] capitalize text-[#A0A1AD] shrink-0">
                        {c.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-[#A0A1AD]">
                      <span>Instructor: {c.instructorName}</span>
                      <span className="inline-flex items-center gap-1">
                        <Code2 className="w-3.5 h-3.5 text-[#8B7CFF]" />
                        {c.language}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Users className="w-3.5 h-3.5 text-[#71727F]" />
                        {c.maxCapacity}
                      </span>
                    </div>

                    <select
                      value={c.status || 'scheduled'}
                      aria-label={`Governance status for ${c.title}`}
                      onChange={(e) =>
                        runAction(
                          {
                            action: 'classroom_status',
                            classroomId: c.id,
                            status: e.target.value,
                          },
                          `Classroom ${c.code} set to ${e.target.value}.`
                        )
                      }
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#14151B] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                    >
                      <option value="scheduled">scheduled</option>
                      <option value="live">live</option>
                      <option value="paused">paused</option>
                      <option value="completed">completed</option>
                      <option value="archived">archived</option>
                      <option value="suspended">suspended</option>
                    </select>
                  </div>
                ))}
              </div>

              {/* Desktop Classroom Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#101116] text-[11px] uppercase tracking-wider text-[#71727F]">
                      <th className="py-2.5 px-3 rounded-l-xl">Classroom</th>
                      <th className="py-2.5 px-3">Instructor</th>
                      <th className="py-2.5 px-3">Language</th>
                      <th className="py-2.5 px-3">Capacity</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right rounded-r-xl">Governance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.classrooms.map((c) => (
                      <tr key={c.id} className="hover:bg-[#101116]/60 transition-colors">
                        <td className="py-3 px-3 rounded-l-xl">
                          <p className="font-medium text-[#F5F5F7]">{c.title}</p>
                          <p className="text-[11px] font-mono text-[#71727F]">{c.code}</p>
                        </td>
                        <td className="py-3 px-3 text-[#A0A1AD]">{c.instructorName}</td>
                        <td className="py-3 px-3 text-[#A0A1AD]">{c.language}</td>
                        <td className="py-3 px-3 font-mono text-[#F5F5F7]">{c.maxCapacity}</td>
                        <td className="py-3 px-3 capitalize text-[#A0A1AD]">{c.status}</td>
                        <td className="py-3 px-3 text-right rounded-r-xl">
                          <select
                            value={c.status || 'scheduled'}
                            onChange={(e) =>
                              runAction(
                                {
                                  action: 'classroom_status',
                                  classroomId: c.id,
                                  status: e.target.value,
                                },
                                `Classroom ${c.code} set to ${e.target.value}.`
                              )
                            }
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#101116] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                          >
                            <option value="scheduled">scheduled</option>
                            <option value="live">live</option>
                            <option value="paused">paused</option>
                            <option value="completed">completed</option>
                            <option value="archived">archived</option>
                            <option value="suspended">suspended</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tab 2b: Assignments & Student Submissions */}
          {tab === 'assignments' && <AssignmentsManager />}

          {/* Tab 3: Subscription Plans & Capacity Limits */}
          {tab === 'plans' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {data.plans.map((plan) => (
                <div
                  key={plan.id}
                  className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-base font-semibold text-[#F5F5F7]">{plan.name}</h3>
                      <p className="text-xs text-[#71727F] font-mono">{plan.slug}</p>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-[#8B7CFF]/12 text-sm font-mono font-semibold text-[#8B7CFF]">
                      ${(plan.priceMonthlyCents / 100).toFixed(0)}/mo
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1.5">
                      <span className="text-[#71727F] block">Monthly (cents)</span>
                      <input
                        type="number"
                        defaultValue={plan.priceMonthlyCents}
                        onBlur={(e) => {
                          const val = Number(e.target.value);
                          if (val !== plan.priceMonthlyCents && val >= 0) {
                            updatePlan(plan, { priceMonthlyCents: val });
                          }
                        }}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#101116] font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                      />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-[#71727F] block">Max Students / Class</span>
                      <input
                        type="number"
                        defaultValue={plan.maxStudentsPerClassroom}
                        onBlur={(e) => {
                          const val = Number(e.target.value);
                          if (val !== plan.maxStudentsPerClassroom && val >= 1) {
                            updatePlan(plan, { maxStudentsPerClassroom: val });
                          }
                        }}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#101116] font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                      />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-[#71727F] block">Max Active Classes</span>
                      <input
                        type="number"
                        defaultValue={plan.maxActiveClassrooms}
                        onBlur={(e) => {
                          const val = Number(e.target.value);
                          if (val !== plan.maxActiveClassrooms && val >= 1) {
                            updatePlan(plan, { maxActiveClassrooms: val });
                          }
                        }}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#101116] font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                      />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-[#71727F] block">Storage Limit (MB)</span>
                      <input
                        type="number"
                        defaultValue={plan.storageLimitMb}
                        onBlur={(e) => {
                          const val = Number(e.target.value);
                          if (val !== plan.storageLimitMb && val >= 10) {
                            updatePlan(plan, { storageLimitMb: val });
                          }
                        }}
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#101116] font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Tab 4: Payments & Promo Codes */}
          {tab === 'payments' && (
            <div className="space-y-6">
              <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Tag className="w-4 h-4 text-[#8B7CFF]" />
                  <h3 className="text-sm font-semibold text-[#F5F5F7]">Promo Codes</h3>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <input
                    type="text"
                    value={newPromoCode}
                    onChange={(e) => setNewPromoCode(e.target.value.toUpperCase())}
                    placeholder="CODE2026"
                    className="w-full sm:w-48 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#101116] text-xs font-mono text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                  />
                  <div className="flex items-center gap-2.5">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={newPromoDiscount}
                      onChange={(e) => setNewPromoDiscount(Number(e.target.value))}
                      className="w-24 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#101116] text-xs font-mono text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newPromoCode.trim()) return;
                        runAction(
                          {
                            action: 'create_promo',
                            code: newPromoCode.trim(),
                            discountPercent: newPromoDiscount,
                          },
                          `Promo ${newPromoCode} created.`
                        );
                        setNewPromoCode('');
                      }}
                      className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-xs font-semibold transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add Promo</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {data.promoCodes.map((pc) => (
                    <button
                      key={pc.id}
                      type="button"
                      onClick={() =>
                        runAction(
                          { action: 'toggle_promo', promoId: pc.id, isActive: !pc.isActive },
                          `Promo ${pc.code} ${pc.isActive ? 'disabled' : 'enabled'}.`
                        )
                      }
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-mono transition-colors ${
                        pc.isActive
                          ? 'bg-[#35C98A]/15 text-[#35C98A]'
                          : 'bg-[#101116] text-[#71727F]'
                      }`}
                    >
                      {pc.code} ({pc.discountPercent}% off · {pc.usedCount} used)
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Receipt className="w-4 h-4 text-[#8B7CFF]" />
                  <h3 className="text-sm font-semibold text-[#F5F5F7]">Recent Payments</h3>
                </div>

                {/* Mobile Payment Cards */}
                <div className="md:hidden space-y-3">
                  {data.payments.map((p) => (
                    <div key={p.id} className="rounded-xl bg-[#101116] p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium text-[#F5F5F7]">
                          {p.invoiceNumber || `#${p.id}`}
                        </span>
                        <span className="capitalize text-[#A0A1AD]">{p.status}</span>
                      </div>
                      <div className="flex items-center justify-between text-[#A0A1AD]">
                        <span>
                          User #{p.userId} · <span className="capitalize">{p.provider}</span>
                        </span>
                        <span className="font-mono font-semibold text-[#F5F5F7]">
                          {(p.amountCents / 100).toFixed(2)} {p.currency}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-[#71727F]">
                        {new Date(p.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Desktop Payment Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#101116] text-[11px] uppercase tracking-wider text-[#71727F]">
                        <th className="py-2.5 px-3 rounded-l-xl">Invoice</th>
                        <th className="py-2.5 px-3">User ID</th>
                        <th className="py-2.5 px-3">Provider</th>
                        <th className="py-2.5 px-3">Amount</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right rounded-r-xl">Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.payments.map((p) => (
                        <tr key={p.id} className="hover:bg-[#101116]/60 transition-colors">
                          <td className="py-2.5 px-3 font-mono text-[#F5F5F7] rounded-l-xl">
                            {p.invoiceNumber || p.id}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[#A0A1AD]">#{p.userId}</td>
                          <td className="py-2.5 px-3 capitalize text-[#A0A1AD]">{p.provider}</td>
                          <td className="py-2.5 px-3 font-mono text-[#F5F5F7]">
                            {(p.amountCents / 100).toFixed(2)} {p.currency}
                          </td>
                          <td className="py-2.5 px-3 capitalize text-[#A0A1AD]">{p.status}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#71727F] rounded-r-xl">
                            {new Date(p.createdAt).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Tab 5: Platform Settings & Audit Logs */}
          {tab === 'settings' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#8B7CFF]" />
                  <h3 className="text-sm font-semibold text-[#F5F5F7]">Platform Configuration</h3>
                </div>

                <div className="space-y-3 text-xs">
                  <label className="block space-y-1.5">
                    <span className="text-[#A0A1AD]">Global Announcement Banner</span>
                    <input
                      type="text"
                      value={siteBanner}
                      onChange={(e) => setSiteBannerDraft(e.target.value)}
                      placeholder="Optional maintenance or cohort notice"
                      className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#101116] text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                    />
                  </label>
                  <label className="min-h-[44px] flex items-center justify-between rounded-xl bg-[#101116] px-3.5 py-2.5 text-[#A0A1AD] cursor-pointer">
                    <span>Allow public registration</span>
                    <input
                      type="checkbox"
                      checked={Boolean(allowPublicRegistration)}
                      onChange={(e) => setAllowPublicRegistrationDraft(e.target.checked)}
                      className="w-4 h-4 accent-[#8B7CFF]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        {
                          action: 'update_settings',
                          settings: {
                            announcementBanner: siteBanner,
                            allowPublicRegistration,
                          },
                        },
                        'Platform settings saved.'
                      )
                    }
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] font-semibold transition-colors"
                  >
                    <Save className="w-4 h-4" />
                    <span>Save Platform Settings</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[#8B7CFF]" />
                  <h3 className="text-sm font-semibold text-[#F5F5F7]">Recent Audit Logs</h3>
                </div>
                <div className="max-h-72 overflow-y-auto space-y-2 text-xs">
                  {data.auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl bg-[#101116] px-3.5 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-[#F5F5F7] truncate">{log.action}</p>
                        <p className="text-[11px] text-[#71727F]">
                          {log.targetType} #{log.targetId || '-'} · actor #{log.actorUserId || '-'}
                        </p>
                      </div>
                      <span className="text-[11px] font-mono text-[#71727F] shrink-0">
                        {new Date(log.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
