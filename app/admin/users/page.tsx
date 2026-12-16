// app/admin/users/page.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Ban,
  CheckCircle2,
  Copy,
  Globe,
  KeyRound,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth, useDashboardRealtime } from '@/components/Providers';
import { ApiError, apiFetch } from '@/src/lib/api-client';
import { PieBurstScreen } from '@/components/PieBurstLoader';
import { FastScrollReveal, FastScrollText } from '@/components/MotionPrimitives';

interface AdminDirectoryUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: 'admin' | 'instructor' | 'student';
  emailVerified: boolean;
  isSuspended: boolean;
  authProvider: string;
  hasPassword?: boolean;
  credentialSummary?: string;
  latestSessionIp?: string | null;
  latestNetworkIp?: string | null;
  latestUserAgent?: string | null;
  latestSessionAt?: string | null;
  loginCount: number;
  lastLoginAt: string | null;
  createdAt: string;
  planSlug: string;
  planName: string;
  enrolledClassroomsCount: number;
}

interface AdminLoginSession {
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
}

interface AdminAuthEvent {
  id: number;
  actorId: number | null;
  action: string;
  createdAt: string;
  userName: string | null;
  userEmail: string | null;
  sessionIp?: string | null;
  networkIp?: string | null;
}

interface AdminUsersResponse {
  isAdmin: boolean;
  metrics: {
    totalUsers: number;
    registeredToday: number;
    activeToday: number;
    studentsCount: number;
    googleUsersCount: number;
    emailUsersCount: number;
    suspendedCount: number;
    activeSessionsCount?: number;
  };
  users: AdminDirectoryUser[];
  loginSessions?: AdminLoginSession[];
  recentAuthEvents: AdminAuthEvent[];
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatAuthProvider(provider: string | undefined): string {
  switch (provider) {
    case 'google':
      return 'Google';
    case 'access_code':
      return 'Access Code';
    default:
      return 'Email';
  }
}

function formatAuthAction(action: string): string {
  switch (action) {
    case 'auth.register.student':
      return 'Created account (Email)';
    case 'auth.register.google':
      return 'Created account (Google)';
    case 'auth.login.email':
      return 'Signed in (Email)';
    case 'auth.login.google':
      return 'Signed in (Google)';
    case 'admin.login_success':
      return 'Admin sign-in (Access Code)';
    default:
      return action;
  }
}

export default function AdminUsersPage() {
  const { user, loading: authLoading, toast } = useAuth();
  const { wsConnected, onlineStudents } = useDashboardRealtime();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'student' | 'admin'>('all');
  const [providerFilter, setProviderFilter] = useState<'all' | 'google' | 'email' | 'access_code'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended'>('all');
  const [issuedCredential, setIssuedCredential] = useState<{
    userId: number;
    userName: string;
    userEmail: string;
    temporaryPassword: string;
  } | null>(null);
  const [resettingUserId, setResettingUserId] = useState<number | null>(null);

  const onlineStudentIds = (onlineStudents || []).map((s) => s.userId);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-users-directory', search, roleFilter, providerFilter, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (roleFilter !== 'all') params.set('role', roleFilter);
      if (providerFilter !== 'all') params.set('provider', providerFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);
      return apiFetch<AdminUsersResponse>(`/api/v1/admin/users?${params.toString()}`);
    },
    enabled: Boolean(user),
    retry: false,
    refetchInterval: wsConnected ? false : 25_000,
    refetchOnWindowFocus: true,
  });

  const runAction = async (payload: Record<string, unknown>, successMsg: string) => {
    try {
      await apiFetch('/api/v1/admin/actions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      toast(successMsg, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-users-directory'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
      ]);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const handleResetUserPassword = async (targetUser: AdminDirectoryUser) => {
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
      toast(`Temporary password issued for ${targetUser.name}.`, 'success');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-users-directory'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
      ]);
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Password reset failed.', 'error');
    } finally {
      setResettingUserId(null);
    }
  };

  const isForbidden = error instanceof ApiError && error.status === 403;

  return (
    <AppShell
      title="Users Directory"
      subtitle="Live registry of students and accounts created or signed into the platform"
      action={
        <div className="flex items-center gap-2">
          <Link
            href="/admin"
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1B1C24] border border-white/[0.06] text-xs font-medium text-[#A0A1AD] hover:text-[#F5F5F7] transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Admin Console</span>
          </Link>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      }
    >
      {authLoading || (user && isLoading && !data) ? (
        <PieBurstScreen label="Loading users directory..." />
      ) : !user || isForbidden || !data?.isAdmin ? (
        <div className="max-w-md mx-auto mt-6 sm:mt-10 rounded-2xl bg-[#14151B] border border-white/[0.06] p-6 sm:p-8 space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#35C98A]/15 text-[#35C98A] flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-semibold text-[#F5F5F7]">
            Administrator Access Required
          </h2>
          <p className="text-xs sm:text-sm text-[#A0A1AD] leading-relaxed">
            Sign in on the Instructor / Admin tab using the authorized email and secret access
            code to inspect registered accounts and sign-in logs.
          </p>
          <Link
            href="/login?mode=instructor&redirect=/admin/users"
            className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Sign In as Administrator</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <FastScrollReveal className="rounded-xl bg-[#14151B] border border-white/[0.06] p-4 space-y-1">
              <div className="flex items-center justify-between">
                <FastScrollText as="span" className="text-xs text-[#71727F]">
                  Registered Users
                </FastScrollText>
                <Users className="w-4 h-4 text-[#8B7CFF]" />
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                {data.metrics.totalUsers}
              </p>
              <p className="text-[11px] text-[#A0A1AD] font-mono tabular-nums">
                {data.metrics.studentsCount} students total
              </p>
            </FastScrollReveal>

            <FastScrollReveal delay={0.02} className="rounded-xl bg-[#14151B] border border-white/[0.06] p-4 space-y-1">
              <div className="flex items-center justify-between">
                <FastScrollText as="span" className="text-xs text-[#71727F]">
                  New &amp; Active Today
                </FastScrollText>
                <UserPlus className="w-4 h-4 text-[#35C98A]" />
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-[#35C98A]">
                {data.metrics.registeredToday} / {data.metrics.activeToday}
              </p>
              <p className="text-[11px] text-[#A0A1AD]">Signups / logins today</p>
            </FastScrollReveal>

            <FastScrollReveal delay={0.03} className="rounded-xl bg-[#14151B] border border-white/[0.06] p-4 space-y-1">
              <div className="flex items-center justify-between">
                <FastScrollText as="span" className="text-xs text-[#71727F]">
                  Google vs Email
                </FastScrollText>
                <Mail className="w-4 h-4 text-[#6B8CFF]" />
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                {data.metrics.googleUsersCount} / {data.metrics.emailUsersCount}
              </p>
              <p className="text-[11px] text-[#A0A1AD]">Google / Email accounts</p>
            </FastScrollReveal>

            <FastScrollReveal delay={0.04} className="rounded-xl bg-[#14151B] border border-white/[0.06] p-4 space-y-1">
              <div className="flex items-center justify-between">
                <FastScrollText as="span" className="text-xs text-[#71727F]">
                  Account Health
                </FastScrollText>
                <UserCheck className="w-4 h-4 text-[#8B7CFF]" />
              </div>
              <p className="text-2xl font-semibold font-mono tabular-nums text-[#F5F5F7]">
                {data.metrics.totalUsers - data.metrics.suspendedCount}
              </p>
              <p className="text-[11px] text-[#F06C79] font-mono tabular-nums">
                {data.metrics.suspendedCount} suspended
              </p>
            </FastScrollReveal>
          </div>

          {/* Search & Multi-Facet Filter Bar */}
          <FastScrollReveal className="rounded-xl bg-[#14151B] border border-white/[0.06] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search users by name, email, session IP, or ID..."
                className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-lg bg-[#101116] border border-white/[0.06] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              />
            </div>

            <div className="grid grid-cols-3 sm:flex sm:items-center gap-2">
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)}
                aria-label="Filter by role"
                className="min-h-[42px] px-3 py-2 rounded-lg bg-[#101116] border border-white/[0.06] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              >
                <option value="all">All Roles</option>
                <option value="student">Students</option>
                <option value="admin">Admin</option>
              </select>

              <select
                value={providerFilter}
                onChange={(e) => setProviderFilter(e.target.value as typeof providerFilter)}
                aria-label="Filter by sign-in method"
                className="min-h-[42px] px-3 py-2 rounded-lg bg-[#101116] border border-white/[0.06] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              >
                <option value="all">All Methods</option>
                <option value="google">Google</option>
                <option value="email">Email</option>
                <option value="access_code">Access Code</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                aria-label="Filter by account status"
                className="min-h-[42px] px-3 py-2 rounded-lg bg-[#101116] border border-white/[0.06] text-xs text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
              >
                <option value="all">All Status</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
          </FastScrollReveal>

          {issuedCredential && (
            <div className="rounded-xl bg-[#35C98A]/10 border border-[#35C98A]/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-[#F5F5F7]">
                  One-Time Temporary Password Issued for {issuedCredential.userName} ({issuedCredential.userEmail})
                </p>
                <p className="text-[#A0A1AD]">
                  Passwords are always stored securely as bcrypt hashes and never readable in plaintext. Copy this temporary password now:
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

          {/* Registered Users Table / Mobile Cards */}
          <FastScrollReveal className="rounded-xl bg-[#14151B] border border-white/[0.06] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <FastScrollText as="h2" className="text-sm font-semibold text-[#F5F5F7] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#8B7CFF]" />
                <span>Registered &amp; Logged-In Users ({data.users.length})</span>
              </FastScrollText>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#35C98A]">
                <span
                  className={`w-2 h-2 rounded-full ${
                    wsConnected ? 'bg-[#35C98A] animate-pulse' : 'bg-[#71727F]'
                  }`}
                />
                <span>{wsConnected ? 'Real-time Live Sync' : 'Syncing...'}</span>
              </span>
            </div>

            {data.users.length === 0 ? (
              <div className="rounded-xl bg-[#101116] border border-white/[0.05] p-8 text-center">
                <Users className="w-6 h-6 text-[#71727F] mx-auto mb-2" />
                <p className="text-sm font-medium text-[#F5F5F7]">No matching users found</p>
                <p className="text-xs text-[#71727F] mt-1">
                  Students automatically appear here as soon as they create an account or sign in.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile Cards */}
                <div className="md:hidden space-y-3">
                  {data.users.map((u) => (
                    <div
                      key={u.id}
                      className="rounded-xl bg-[#101116] border border-white/[0.06] p-4 space-y-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#F5F5F7] truncate">{u.name}</p>
                          <p className="text-[11px] text-[#71727F] truncate">{u.email}</p>
                        </div>
                        <span
                          className={`text-[11px] font-medium shrink-0 ${
                            u.isSuspended ? 'text-[#F06C79]' : 'text-[#35C98A]'
                          }`}
                        >
                          {u.isSuspended ? 'Suspended' : 'Active'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] text-[#A0A1AD]">
                        <div className="rounded-lg bg-[#14151B] px-2.5 py-2">
                          <span className="text-[#71727F] block">Unique Session IP</span>
                          <span className="font-mono text-[#35C98A]">
                            {u.latestSessionIp || '—'}
                          </span>
                        </div>
                        <div className="rounded-lg bg-[#14151B] px-2.5 py-2">
                          <span className="text-[#71727F] block">Credentials</span>
                          <span className="font-medium text-[#F5F5F7]">
                            {u.credentialSummary || formatAuthProvider(u.authProvider)}
                          </span>
                        </div>
                        <div className="rounded-lg bg-[#14151B] px-2.5 py-2">
                          <span className="text-[#71727F] block">Last Login</span>
                          <span className="font-mono tabular-nums text-[#F5F5F7]">
                            {formatDateTime(u.latestSessionAt || u.lastLoginAt || u.createdAt)}
                          </span>
                        </div>
                        <div className="rounded-lg bg-[#14151B] px-2.5 py-2">
                          <span className="text-[#71727F] block">Classes &amp; Logins</span>
                          <span className="font-mono tabular-nums text-[#F5F5F7]">
                            {u.enrolledClassroomsCount} joined · {u.loginCount ?? 0} logins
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
                          className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#14151B] border border-white/[0.06] text-xs text-[#A0A1AD] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                        >
                          <option value="">Plan: {u.planName}</option>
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
                            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8B7CFF]/15 text-[#A497FF] text-xs font-medium whitespace-nowrap disabled:opacity-60"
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
                        className={`w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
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
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#101116] text-[11px] uppercase tracking-wider text-[#71727F]">
                        <th className="py-2.5 px-3 rounded-l-lg">User</th>
                        <th className="py-2.5 px-3">Role</th>
                        <th className="py-2.5 px-3">Latest Unique IP</th>
                        <th className="py-2.5 px-3">Credentials</th>
                        <th className="py-2.5 px-3">Logins</th>
                        <th className="py-2.5 px-3">Last Login</th>
                        <th className="py-2.5 px-3">Plan</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right rounded-r-lg">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {data.users.map((u) => (
                        <tr key={u.id} className="hover:bg-[#101116]/70 transition-colors">
                          <td className="py-3 px-3">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-[#F5F5F7]">{u.name}</span>
                              {onlineStudentIds.includes(u.id) && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#35C98A]/15 text-[#35C98A] text-[10px] font-semibold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#35C98A] animate-pulse" />
                                  Online
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#71727F] font-mono">{u.email}</p>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`text-[11px] font-medium ${
                                u.role === 'admin' ? 'text-[#8B7CFF]' : 'text-[#A0A1AD]'
                              }`}
                            >
                              {u.role === 'admin' ? 'Admin / Instructor' : 'Student'}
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
                          <td className="py-3 px-3 text-[#A0A1AD]">
                            <span className="inline-flex items-center gap-1 text-[11px]">
                              <KeyRound className="w-3 h-3 text-[#8B7CFF]" />
                              {u.credentialSummary || formatAuthProvider(u.authProvider)}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-[#F5F5F7]">
                            {u.loginCount ?? 0}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-[#A0A1AD]">
                            {formatDateTime(u.latestSessionAt || u.lastLoginAt)}
                          </td>
                          <td className="py-3 px-3">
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
                              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#101116] border border-white/[0.06] text-xs text-[#A0A1AD] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                            >
                              <option value="">{u.planName}</option>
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
                          <td className="py-3 px-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {u.role !== 'admin' && (
                                <button
                                  type="button"
                                  disabled={resettingUserId === u.id}
                                  onClick={() => handleResetUserPassword(u)}
                                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#8B7CFF]/15 text-[#A497FF] text-xs font-medium whitespace-nowrap disabled:opacity-60"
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
                                className={`min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap ${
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
              </>
            )}
          </FastScrollReveal>

          {/* Login Sessions (Unique Non-Clashing IP per Session) */}
          <FastScrollReveal className="rounded-xl bg-[#14151B] border border-white/[0.06] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <FastScrollText as="h2" className="text-sm font-semibold text-[#F5F5F7] flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#35C98A]" />
                <span>Login Sessions &amp; Unique Non-Clashing IPs ({data.loginSessions?.length ?? 0})</span>
              </FastScrollText>
              <span className="text-[11px] font-mono text-[#71727F]">
                Unique IPv4 per login session
              </span>
            </div>

            {!data.loginSessions || data.loginSessions.length === 0 ? (
              <p className="text-xs text-[#71727F]">No login sessions recorded yet.</p>
            ) : (
              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#101116] text-[11px] uppercase tracking-wider text-[#71727F]">
                      <th className="py-2.5 px-3 rounded-l-lg">User</th>
                      <th className="py-2.5 px-3">Unique Session IP</th>
                      <th className="py-2.5 px-3">Login Timestamp</th>
                      <th className="py-2.5 px-3">Method</th>
                      <th className="py-2.5 px-3 text-right rounded-r-lg">State</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.04]">
                    {data.loginSessions.slice(0, 35).map((s) => (
                      <tr key={s.id} className="hover:bg-[#101116]/60 transition-colors">
                        <td className="py-2.5 px-3">
                          <p className="font-medium text-[#F5F5F7]">{s.userName}</p>
                          <p className="text-[11px] font-mono text-[#71727F]">{s.userEmail}</p>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="inline-flex px-2 py-0.5 rounded bg-[#35C98A]/12 text-[#35C98A] font-mono text-[11px]">
                            {s.ipAddress}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-[#A0A1AD]">
                          {formatDateTime(s.createdAt)}
                        </td>
                        <td className="py-2.5 px-3 text-[#A0A1AD]">
                          {formatAuthProvider(s.authProvider)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[11px] font-medium ${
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
          </FastScrollReveal>

          {/* Recent Registrations & Sign-In Events */}
          <FastScrollReveal className="rounded-xl bg-[#14151B] border border-white/[0.06] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <FastScrollText as="h2" className="text-sm font-semibold text-[#F5F5F7] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#8B7CFF]" />
                <span>Recent Registrations &amp; Sign-In Events</span>
              </FastScrollText>
              <span className="text-[11px] font-mono text-[#71727F]">
                Latest {data.recentAuthEvents.length} events
              </span>
            </div>

            {data.recentAuthEvents.length === 0 ? (
              <p className="text-xs text-[#71727F]">No sign-in or registration events recorded yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {data.recentAuthEvents.slice(0, 14).map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg bg-[#101116] border border-white/[0.05] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <KeyRound className="w-3.5 h-3.5 text-[#8B7CFF] shrink-0" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-medium text-[#F5F5F7] truncate">
                            {ev.userName || ev.userEmail || `User #${ev.actorId ?? '-'}`}
                          </p>
                          {ev.sessionIp && (
                            <span className="px-1.5 py-0.5 rounded bg-[#35C98A]/12 text-[#35C98A] font-mono text-[10px]">
                              {ev.sessionIp}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#71727F] truncate">
                          {formatAuthAction(ev.action)}
                          {ev.userEmail ? ` · ${ev.userEmail}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-[#71727F] shrink-0">
                      {formatDateTime(ev.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </FastScrollReveal>
        </div>
      )}
    </AppShell>
  );
}
