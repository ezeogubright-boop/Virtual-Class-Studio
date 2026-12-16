// app/dashboard/page.tsx
'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  Clock,
  Code2,
  Crown,
  Play,
  Plus,
  Radio,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { apiFetch } from '@/src/lib/api-client';
import { PieBurstScreen } from '@/components/PieBurstLoader';
import { FastScrollReveal, FastScrollText } from '@/components/MotionPrimitives';

interface ClassroomItem {
  id: number;
  code: string;
  title: string;
  description: string;
  category: string;
  language: string;
  thumbnailColor: string;
  scheduledAt: string;
  durationMinutes: number;
  maxCapacity: number;
  status: string;
  instructorName?: string;
  studentCount?: number;
  membershipStatus?: string;
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, entitlements, loading } = useAuth();

  const isStaff = Boolean(user && (user.role === 'instructor' || user.role === 'admin'));

  useEffect(() => {
    if (!loading && user && user.role === 'student') {
      router.replace('/student');
    }
  }, [loading, router, user]);

  const { data: classroomsData, isLoading: clsLoading } = useQuery({
    queryKey: ['classrooms'],
    queryFn: () => apiFetch<{ classrooms: ClassroomItem[]; discover?: ClassroomItem[] }>('/api/v1/classrooms'),
    enabled: isStaff,
  });

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{
        notifications: Array<{ id: number; title: string; message: string; createdAt: string; link?: string }>;
      }>('/api/v1/notifications'),
    enabled: isStaff,
  });

  const classrooms = classroomsData?.classrooms || [];
  const liveClasses = classrooms.filter((c) => c.status === 'live');
  const upcomingClasses = classrooms.filter((c) => c.status === 'scheduled' || c.status === 'paused');
  const totalStudents = classrooms.reduce((sum, c) => sum + (c.studentCount || 0), 0);
  const notifications = notifData?.notifications || [];

  const rightSummary = (
    <div className="space-y-6">
      <div>
        <h3 className="text-xs font-semibold text-[#A0A1AD] uppercase tracking-wider flex items-center gap-1.5">
          <Crown className="w-3.5 h-3.5 text-[#8B7CFF]" />
          <span>Subscription &amp; Capacity</span>
        </h3>
        <div className="mt-3 rounded-2xl bg-[#14151B] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-[#F5F5F7]">
              {entitlements?.plan.name || 'Free'} Plan
            </span>
            <Link href="/subscription" className="text-xs font-medium text-[#8B7CFF] hover:underline">
              Manage
            </Link>
          </div>
          <div className="space-y-2 text-xs text-[#A0A1AD]">
            <div className="flex justify-between">
              <span>Max students / class</span>
              <span className="font-mono tabular-nums text-[#F5F5F7]">
                {entitlements?.plan.maxStudentsPerClassroom ?? 10}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Active classrooms</span>
              <span className="font-mono tabular-nums text-[#F5F5F7]">
                {entitlements?.usage.activeClassrooms ?? 0} /{' '}
                {entitlements?.plan.maxActiveClassrooms ?? 2}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Storage used</span>
              <span className="font-mono tabular-nums text-[#F5F5F7]">
                {entitlements?.usage.storageUsedMb ?? 0} /{' '}
                {entitlements?.plan.storageLimitMb ?? 100} MB
              </span>
            </div>
          </div>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[#A0A1AD] uppercase tracking-wider flex items-center gap-1.5">
            <Bell className="w-3.5 h-3.5 text-[#8B7CFF]" />
            <span>Recent Activity</span>
          </h3>
          <Link href="/notifications" className="text-xs font-medium text-[#8B7CFF] hover:underline">
            All
          </Link>
        </div>
        <div className="mt-3 space-y-2.5">
          {notifications.length === 0 ? (
            <div className="rounded-2xl bg-[#14151B] p-4 text-xs text-[#71727F]">
              No recent classroom notifications yet.
            </div>
          ) : (
            notifications.slice(0, 5).map((n) => (
              <div
                key={n.id}
                className="rounded-2xl bg-[#14151B] p-3.5 text-xs space-y-1"
              >
                <p className="font-medium text-[#F5F5F7]">{n.title}</p>
                <p className="text-[#A0A1AD] leading-relaxed">{n.message}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );

  return (
    <AppShell
      title="Instructor Dashboard"
      subtitle={user ? `Signed in as ${user.name} · ${user.email}` : undefined}
      action={
        <Link
          href="/classes/new"
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF] transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Create New Class</span>
        </Link>
      }
      rightPanel={rightSummary}
    >
      <div className="space-y-6 sm:space-y-8">
        {/* Metrics Overview */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <FastScrollReveal className="rounded-2xl bg-[#14151B] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <FastScrollText as="p" className="text-xs text-[#71727F]">
                Total Classes
              </FastScrollText>
              <div className="w-8 h-8 rounded-xl bg-[#1B1C24] text-[#8B7CFF] flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold font-mono tabular-nums text-[#F5F5F7]">
              {classrooms.length}
            </p>
          </FastScrollReveal>
          <FastScrollReveal delay={0.015} className="rounded-2xl bg-[#14151B] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <FastScrollText as="p" className="text-xs text-[#71727F]">
                Live Sessions
              </FastScrollText>
              <div className="w-8 h-8 rounded-xl bg-[#35C98A]/12 text-[#35C98A] flex items-center justify-center shrink-0">
                <Radio className="w-4 h-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold font-mono tabular-nums text-[#35C98A]">
              {liveClasses.length}
            </p>
          </FastScrollReveal>
          <FastScrollReveal delay={0.03} className="rounded-2xl bg-[#14151B] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <FastScrollText as="p" className="text-xs text-[#71727F]">
                Upcoming Classes
              </FastScrollText>
              <div className="w-8 h-8 rounded-xl bg-[#8B7CFF]/12 text-[#8B7CFF] flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold font-mono tabular-nums text-[#8B7CFF]">
              {upcomingClasses.length}
            </p>
          </FastScrollReveal>
          <FastScrollReveal delay={0.04} className="rounded-2xl bg-[#14151B] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <FastScrollText as="p" className="text-xs text-[#71727F]">
                Registered Students
              </FastScrollText>
              <div className="w-8 h-8 rounded-xl bg-[#1B1C24] text-[#A0A1AD] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold font-mono tabular-nums text-[#F5F5F7]">
              {totalStudents}
            </p>
          </FastScrollReveal>
        </div>

        {/* Mobile / Tablet Subscription Summary (hidden on xl where rightPanel shows) */}
        <div className="xl:hidden rounded-2xl bg-[#14151B] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#8B7CFF]/15 text-[#8B7CFF] flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#F5F5F7]">
                {entitlements?.plan.name || 'Free'} Plan
              </p>
              <p className="text-xs text-[#A0A1AD] mt-0.5 font-mono tabular-nums">
                {entitlements?.usage.activeClassrooms ?? 0}/{entitlements?.plan.maxActiveClassrooms ?? 2} classes ·{' '}
                {entitlements?.plan.maxStudentsPerClassroom ?? 10} seats ·{' '}
                {entitlements?.usage.storageUsedMb ?? 0}/{entitlements?.plan.storageLimitMb ?? 100} MB
              </p>
            </div>
          </div>
          <Link
            href="/subscription"
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#1B1C24] text-xs font-semibold text-[#8B7CFF] hover:bg-[#22232D] shrink-0"
          >
            <span>Manage Plan</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Active & Upcoming Classrooms */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <FastScrollText as="h2" className="text-base font-semibold text-[#F5F5F7]">
              Your Classrooms
            </FastScrollText>
            <Link
              href="/classes"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#8B7CFF] hover:underline"
            >
              <span>View all classes</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {clsLoading ? (
            <PieBurstScreen label="Loading classrooms..." />
          ) : classrooms.length === 0 ? (
            <div className="rounded-2xl bg-[#14151B] p-8 sm:p-10 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#1B1C24] text-[#8B7CFF] flex items-center justify-center mx-auto mb-3">
                <BookOpen className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-semibold text-[#F5F5F7]">No classrooms created yet</h3>
              <p className="text-xs text-[#71727F] mt-1 max-w-md mx-auto">
                Create a virtual classroom to get an invitation link, Monaco coding workspace, and teaching board.
              </p>
              <Link
                href="/classes/new"
                className="mt-5 min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold"
              >
                <Plus className="w-4 h-4" />
                <span>Create First Classroom</span>
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {classrooms.slice(0, 6).map((cls, idx) => (
                <FastScrollReveal
                  key={cls.id}
                  delay={idx * 0.015}
                  className="rounded-2xl bg-[#14151B] hover:bg-[#171820] transition-colors p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-[#71727F]">
                      <span className="truncate">
                        {cls.code} · {cls.language} · {cls.category}
                      </span>
                      <span
                        className={`font-medium capitalize shrink-0 px-2 py-0.5 rounded-md ${
                          cls.status === 'live'
                            ? 'bg-[#35C98A]/12 text-[#35C98A]'
                            : cls.status === 'paused'
                            ? 'bg-[#F5B942]/12 text-[#F5B942]'
                            : 'bg-[#1B1C24] text-[#A0A1AD]'
                        }`}
                      >
                        {cls.status}
                      </span>
                    </div>
                    <FastScrollText as="h3" className="mt-2.5 text-base font-semibold text-[#F5F5F7] truncate">
                      {cls.title}
                    </FastScrollText>
                    <FastScrollText as="p" className="mt-1 text-xs text-[#A0A1AD] line-clamp-2 leading-relaxed">
                      {cls.description}
                    </FastScrollText>
                  </div>

                  <div className="pt-3 bg-[#101116] rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#71727F]">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {new Date(cls.scheduledAt).toLocaleDateString()}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        {cls.durationMinutes}m
                      </span>
                      {typeof cls.studentCount === 'number' && (
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Users className="w-3.5 h-3.5" />
                          {cls.studentCount}/{cls.maxCapacity}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <Link
                        href={`/classes/${cls.id}`}
                        className="min-h-[40px] inline-flex items-center justify-center px-3 py-1.5 rounded-xl text-xs font-medium text-[#A0A1AD] hover:text-[#F5F5F7] bg-[#1B1C24]"
                      >
                        Details
                      </Link>
                      <Link
                        href={`/studio/${cls.id}`}
                        className="flex-1 sm:flex-initial min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#8B7CFF]/15 text-[#8B7CFF] text-xs font-semibold hover:bg-[#8B7CFF]/25"
                      >
                        {cls.status === 'live' ? (
                          <Play className="w-3.5 h-3.5" />
                        ) : (
                          <Code2 className="w-3.5 h-3.5" />
                        )}
                        <span>Open Studio</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>
                </FastScrollReveal>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
