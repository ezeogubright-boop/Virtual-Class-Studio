// app/participants/page.tsx
'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Code2,
  Filter,
  Mic,
  MicOff,
  Search,
  UserCheck,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { apiFetch } from '@/src/lib/api-client';
import { PieBurstScreen } from '@/components/PieBurstLoader';

interface ParticipantRow {
  id: number;
  userId: number;
  name: string;
  email: string;
  avatarUrl: string | null;
  classroomId: number;
  classroomTitle: string;
  classroomCode: string;
  membershipStatus: string;
  attendanceStatus: string;
  isOnline: boolean;
  micAllowed: boolean;
  canEditCode: boolean;
  joinedAt: string;
}

export default function ParticipantsPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const { data, isLoading } = useQuery({
    queryKey: ['participants-directory', search, statusFilter, page],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter) params.set('status', statusFilter);
      return apiFetch<{
        participants: ParticipantRow[];
        total: number;
        page: number;
        pageSize: number;
      }>(`/api/v1/participants?${params.toString()}`);
    },
    enabled: Boolean(user),
  });

  const rows = data?.participants || [];
  const total = data?.total || 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <AppShell
      title="Participants"
      subtitle="Directory of learners, attendance, and permissions across your classrooms"
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 sm:max-w-md">
            <Search className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by student name, email, or classroom"
              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl bg-[#101116] text-xs sm:text-sm text-[#F5F5F7] placeholder:text-[#71727F] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            />
          </div>

          <div className="relative w-full sm:w-auto">
            <Filter className="w-4 h-4 text-[#71727F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter participants by status"
              className="w-full sm:w-52 min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl bg-[#101116] text-xs sm:text-sm text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
            >
              <option value="">All statuses</option>
              <option value="present">Present</option>
              <option value="absent">Absent</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending approval</option>
              <option value="suspended">Suspended</option>
            </select>
          </div>
        </div>

        <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 overflow-hidden p-3 sm:p-4">
          {isLoading ? (
            <PieBurstScreen label="Loading participants..." />
          ) : rows.length === 0 ? (
            <div className="p-10 sm:p-14 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#1B1C24] flex items-center justify-center mx-auto mb-3 text-[#71727F]">
                <Users className="w-6 h-6" />
              </div>
              <p className="text-sm font-medium text-[#F5F5F7]">No participants found</p>
              <p className="text-xs text-[#71727F] mt-1 max-w-sm mx-auto">
                {search || statusFilter
                  ? 'Try adjusting your search or filter criteria.'
                  : 'Participants appear here once students join your classrooms.'}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile card list */}
              <div className="md:hidden space-y-3">
                {rows.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl bg-[#101116] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#8B7CFF]/15 flex items-center justify-center text-xs font-semibold text-[#8B7CFF] shrink-0">
                          {p.name.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#F5F5F7] flex items-center gap-2 truncate">
                            <span className="truncate">{p.name}</span>
                            {p.isOnline && (
                              <span
                                className="w-2 h-2 rounded-full bg-[#35C98A] shrink-0"
                                title="Online"
                              />
                            )}
                          </p>
                          <p className="text-xs text-[#71727F] truncate">{p.email}</p>
                        </div>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize shrink-0 ${
                          p.membershipStatus === 'approved'
                            ? 'bg-[#35C98A]/12 text-[#35C98A]'
                            : p.membershipStatus === 'pending'
                            ? 'bg-[#F5B942]/12 text-[#F5B942]'
                            : 'bg-[#F06C79]/12 text-[#F06C79]'
                        }`}
                      >
                        {p.membershipStatus}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg bg-[#14151B] px-3 py-2.5">
                      <div className="min-w-0">
                        <Link
                          href={`/classes/${p.classroomId}`}
                          className="text-xs font-medium text-[#F5F5F7] hover:text-[#8B7CFF] inline-flex items-center gap-1 max-w-full"
                        >
                          <span className="truncate">{p.classroomTitle}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-[#8B7CFF]" />
                        </Link>
                        <p className="text-[11px] font-mono text-[#71727F]">{p.classroomCode}</p>
                      </div>
                      <span className="text-[11px] font-mono text-[#71727F] shrink-0">
                        {new Date(p.joinedAt).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 capitalize text-[#A0A1AD]">
                        <UserCheck className="w-3.5 h-3.5 text-[#71727F]" />
                        {p.attendanceStatus}
                      </span>

                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1B1C24] text-[11px] text-[#A0A1AD]">
                          {p.micAllowed ? (
                            <Mic className="w-3.5 h-3.5 text-[#35C98A]" />
                          ) : (
                            <MicOff className="w-3.5 h-3.5 text-[#71727F]" />
                          )}
                          Mic
                        </span>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1B1C24] text-[11px] text-[#A0A1AD]">
                          <Code2
                            className={`w-3.5 h-3.5 ${
                              p.canEditCode ? 'text-[#8B7CFF]' : 'text-[#71727F]'
                            }`}
                          />
                          {p.canEditCode ? 'Edit' : 'Read'}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#101116] text-[11px] uppercase tracking-wider text-[#71727F]">
                      <th className="py-3 px-4 font-medium rounded-l-xl">Participant</th>
                      <th className="py-3 px-4 font-medium">Classroom</th>
                      <th className="py-3 px-4 font-medium">Membership</th>
                      <th className="py-3 px-4 font-medium">Attendance</th>
                      <th className="py-3 px-4 font-medium">Studio Access</th>
                      <th className="py-3 px-4 font-medium text-right rounded-r-xl">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs">
                    {rows.map((p) => (
                      <tr key={p.id} className="hover:bg-[#101116]/60 transition-colors">
                        <td className="py-3.5 px-4 rounded-l-xl">
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg bg-[#8B7CFF]/15 flex items-center justify-center text-[11px] font-semibold text-[#8B7CFF] shrink-0">
                              {p.name.slice(0, 2).toUpperCase()}
                            </div>
                            <div>
                              <p className="font-medium text-[#F5F5F7] flex items-center gap-2">
                                <span>{p.name}</span>
                                {p.isOnline && (
                                  <span
                                    className="w-1.5 h-1.5 rounded-full bg-[#35C98A]"
                                    title="Online"
                                  />
                                )}
                              </p>
                              <p className="text-[11px] text-[#71727F]">{p.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <Link
                            href={`/classes/${p.classroomId}`}
                            className="text-[#F5F5F7] hover:text-[#8B7CFF] font-medium"
                          >
                            {p.classroomTitle}
                          </Link>
                          <p className="text-[11px] font-mono text-[#71727F]">{p.classroomCode}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`capitalize font-medium ${
                              p.membershipStatus === 'approved'
                                ? 'text-[#35C98A]'
                                : p.membershipStatus === 'pending'
                                ? 'text-[#F5B942]'
                                : 'text-[#F06C79]'
                            }`}
                          >
                            {p.membershipStatus}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 capitalize text-[#A0A1AD]">
                          {p.attendanceStatus}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3 text-[11px] text-[#A0A1AD]">
                            <span className="inline-flex items-center gap-1">
                              {p.micAllowed ? (
                                <Mic className="w-3.5 h-3.5 text-[#35C98A]" />
                              ) : (
                                <MicOff className="w-3.5 h-3.5 text-[#71727F]" />
                              )}
                              Mic
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Code2
                                className={`w-3.5 h-3.5 ${
                                  p.canEditCode ? 'text-[#8B7CFF]' : 'text-[#71727F]'
                                }`}
                              />
                              {p.canEditCode ? 'Edit' : 'Read'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right text-[#71727F] font-mono tabular-nums rounded-r-xl">
                          {new Date(p.joinedAt).toLocaleDateString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {total > pageSize && (
            <div className="mt-4 pt-3 px-2 sm:px-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#71727F]">
              <span>
                Page {page} of {totalPages} · {total} participants
              </span>
              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#101116] text-[#F5F5F7] hover:bg-[#1B1C24] disabled:opacity-40 inline-flex items-center justify-center transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-[#101116] text-[#F5F5F7] hover:bg-[#1B1C24] disabled:opacity-40 inline-flex items-center justify-center transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
