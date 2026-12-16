// app/classes/page.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, BookOpen, Clock, Code2, Globe, KeyRound, Plus, Search, Settings, Users } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { apiFetch } from '@/src/lib/api-client';
import { PieBurstScreen } from '@/components/PieBurstLoader';
import { FastScrollReveal, FastScrollText } from '@/components/MotionPrimitives';

interface ClassItem {
  id: number;
  code: string;
  title: string;
  description: string;
  category: string;
  language: string;
  status: string;
  scheduledAt: string;
  durationMinutes: number;
  maxCapacity: number;
  studentCount?: number;
  instructorName?: string;
}

export default function ClassesPage() {
  const { user } = useAuth();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['classrooms'],
    queryFn: () =>
      apiFetch<{ classrooms: ClassItem[]; discover?: ClassItem[] }>('/api/v1/classrooms'),
    enabled: Boolean(user),
  });

  const isInstructor = user?.role === 'instructor' || user?.role === 'admin';
  const classrooms = data?.classrooms || [];
  const discover = data?.discover || [];

  const filtered = classrooms.filter((c) => {
    const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
    const matchesSearch =
      !search.trim() ||
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      c.code.toLowerCase().includes(search.toLowerCase()) ||
      c.language.toLowerCase().includes(search.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  const tabs = [
    { key: 'all', label: 'All' },
    { key: 'live', label: 'Active' },
    { key: 'scheduled', label: 'Scheduled' },
    { key: 'completed', label: 'Completed' },
    { key: 'archived', label: 'Archived' },
  ];

  return (
    <AppShell
      title="Classes"
      subtitle="Manage live, scheduled, completed, and archived classrooms"
      action={
        isInstructor ? (
          <Link
            href="/classes/new"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF]"
          >
            <Plus className="w-4 h-4" />
            <span>Create Classroom</span>
          </Link>
        ) : (
          <Link
            href="/join"
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF]"
          >
            <KeyRound className="w-4 h-4" />
            <span>Join Classroom</span>
          </Link>
        )
      }
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#14151B] overflow-x-auto">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === tab.key
                    ? 'bg-[#22232D] text-[#F5F5F7]'
                    : 'text-[#71727F] hover:text-[#A0A1AD]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, code, language"
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 rounded-2xl bg-[#14151B] text-xs text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>
        </div>

        {isLoading ? (
          <PieBurstScreen label="Loading classrooms..." />
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl bg-[#14151B] p-10 sm:p-12 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#1B1C24] text-[#8B7CFF] flex items-center justify-center mx-auto mb-3">
              <BookOpen className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium text-[#F5F5F7]">No classrooms match this filter</p>
            <p className="text-xs text-[#71727F] mt-1">
              {isInstructor
                ? 'Create a new classroom or clear your search filter.'
                : 'Join a classroom with an invitation link or explore public classes below.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((cls, idx) => (
              <FastScrollReveal
                key={cls.id}
                delay={idx * 0.015}
                className="rounded-2xl bg-[#14151B] hover:bg-[#171820] transition-colors p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-[#71727F]">
                    <span className="font-mono">{cls.code}</span>
                    <span
                      className={`capitalize font-medium px-2 py-0.5 rounded-md ${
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
                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[#71727F]">
                    <span className="inline-flex items-center gap-1">
                      <Code2 className="w-3.5 h-3.5 text-[#8B7CFF]" />
                      {cls.language}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {cls.durationMinutes}m
                    </span>
                  </div>
                </div>

                <div className="bg-[#101116] rounded-xl p-3 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#71727F] font-mono tabular-nums">
                    <Users className="w-3.5 h-3.5" />
                    {cls.studentCount ?? 0}/{cls.maxCapacity}
                  </span>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/classes/${cls.id}`}
                      className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1B1C24] text-xs text-[#A0A1AD] hover:text-[#F5F5F7]"
                    >
                      <Settings className="w-3.5 h-3.5" />
                      <span>Manage</span>
                    </Link>
                    <Link
                      href={`/studio/${cls.id}`}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF]"
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      <span>Studio</span>
                    </Link>
                  </div>
                </div>
              </FastScrollReveal>
            ))}
          </div>
        )}

        {/* Public Classrooms Discovery for Students */}
        {discover.length > 0 && (
          <div className="pt-4">
            <FastScrollText as="h2" className="text-base font-semibold text-[#F5F5F7] mb-4 flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#8B7CFF]" />
              <span>Public Classrooms You Can Join</span>
            </FastScrollText>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {discover.map((cls, idx) => (
                <FastScrollReveal
                  key={cls.id}
                  delay={idx * 0.015}
                  className="rounded-2xl bg-[#14151B] p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <p className="text-xs text-[#71727F]">
                      {cls.code} · {cls.language} · Instructor: {cls.instructorName}
                    </p>
                    <FastScrollText as="h3" className="mt-2 text-base font-semibold text-[#F5F5F7]">
                      {cls.title}
                    </FastScrollText>
                    <FastScrollText as="p" className="mt-1 text-xs text-[#A0A1AD] line-clamp-2">
                      {cls.description}
                    </FastScrollText>
                  </div>
                  <Link
                    href={`/join/${cls.code}`}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1B1C24] text-xs font-semibold text-[#F5F5F7] hover:bg-[#22232D]"
                  >
                    <span>Join Classroom</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#8B7CFF]" />
                  </Link>
                </FastScrollReveal>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
