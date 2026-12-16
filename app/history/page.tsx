// app/history/page.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Calendar,
  Clock,
  Code2,
  Download,
  FileText,
  History,
  KeyRound,
  LayoutGrid,
  Search,
  User,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { apiFetch } from '@/src/lib/api-client';
import { PieBurstScreen } from '@/components/PieBurstLoader';

interface HistorySession {
  id: number;
  classroomId: number;
  classroomTitle: string;
  classroomCode: string;
  classroomStatus: string;
  language: string;
  instructorName: string;
  startedAt: string;
  endedAt: string | null;
  summary: string | null;
  attendanceCount: number;
  totalMembers: number;
  recordingConsentEnabled: boolean;
  resources: Array<{
    id: number;
    title: string;
    mimeType: string;
    sizeBytes: number;
  }>;
}

export default function HistoryPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['classroom-history'],
    queryFn: () => apiFetch<{ sessions: HistorySession[] }>('/api/v1/history'),
    enabled: Boolean(user),
  });

  const sessions = (data?.sessions || []).filter(
    (s) =>
      !search.trim() ||
      s.classroomTitle.toLowerCase().includes(search.toLowerCase()) ||
      s.classroomCode.toLowerCase().includes(search.toLowerCase()) ||
      s.instructorName.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <AppShell
      title="Session History"
      subtitle="Past live sessions, attendance records, and shared classroom materials"
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 sm:max-w-md">
            <Search className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter sessions by title, code, or instructor"
              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl bg-[#101116] text-xs sm:text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>
        </div>

        {isLoading ? (
          <PieBurstScreen label="Loading session history..." />
        ) : sessions.length === 0 ? (
          <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-10 sm:p-14 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#1B1C24] flex items-center justify-center mx-auto mb-3 text-[#71727F]">
              <History className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium text-[#F5F5F7]">No recorded sessions yet</p>
            <p className="text-xs text-[#71727F] mt-1 max-w-sm mx-auto">
              Session logs are created automatically when an instructor starts a live class.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {sessions.map((s) => {
              const durationMinutes = s.endedAt
                ? Math.max(
                    1,
                    Math.round((new Date(s.endedAt).getTime() - new Date(s.startedAt).getTime()) / 60000)
                  )
                : null;

              return (
                <div
                  key={s.id}
                  className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-4 sm:p-6 space-y-4"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#71727F]">
                        <span className="inline-flex items-center gap-1 font-mono bg-[#101116] px-2.5 py-1 rounded-lg text-[#A0A1AD]">
                          <KeyRound className="w-3 h-3 text-[#8B7CFF]" />
                          {s.classroomCode}
                        </span>
                        <span className="inline-flex items-center gap-1 bg-[#101116] px-2.5 py-1 rounded-lg text-[#A0A1AD]">
                          <Code2 className="w-3 h-3 text-[#8B7CFF]" />
                          {s.language}
                        </span>
                        <span className="capitalize bg-[#1B1C24] px-2.5 py-1 rounded-lg text-[#A0A1AD]">
                          {s.classroomStatus}
                        </span>
                      </div>
                      <h3 className="mt-2.5 text-base sm:text-lg font-semibold text-[#F5F5F7]">
                        {s.classroomTitle}
                      </h3>
                      <p className="inline-flex items-center gap-1.5 text-xs text-[#71727F] mt-1">
                        <User className="w-3.5 h-3.5" />
                        <span>Instructor: {s.instructorName}</span>
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                      <Link
                        href={`/classes/${s.classroomId}`}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-xs font-medium text-[#F5F5F7] inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <LayoutGrid className="w-3.5 h-3.5 text-[#A0A1AD]" />
                        <span>Class Overview</span>
                      </Link>
                      <Link
                        href={`/studio/${s.classroomId}`}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF] inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <span>Open Studio</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 sm:gap-5 text-xs text-[#A0A1AD] bg-[#101116] rounded-xl px-3.5 py-3">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#8B7CFF]" />
                      {new Date(s.startedAt).toLocaleString()}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#8B7CFF]" />
                      {durationMinutes ? `${durationMinutes} min` : 'In progress'}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <Users className="w-3.5 h-3.5 text-[#8B7CFF]" />
                      {s.attendanceCount}/{s.totalMembers} attended
                    </span>
                  </div>

                  {s.summary && (
                    <p className="text-xs text-[#A0A1AD] bg-[#101116] rounded-xl p-3.5 leading-relaxed">
                      {s.summary}
                    </p>
                  )}

                  {s.resources.length > 0 && (
                    <div className="pt-1 space-y-2.5">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-[#71727F]">
                        Teaching Materials ({s.resources.length})
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {s.resources.map((res) => (
                          <a
                            key={res.id}
                            href={`/api/v1/resources/${res.id}/file`}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#101116] hover:bg-[#1B1C24] text-xs text-[#F5F5F7] transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5 text-[#8B7CFF] shrink-0" />
                            <span className="max-w-[180px] sm:max-w-[240px] truncate">{res.title}</span>
                            <Download className="w-3.5 h-3.5 text-[#71727F] shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
