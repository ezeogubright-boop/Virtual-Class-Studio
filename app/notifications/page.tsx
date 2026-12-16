// app/notifications/page.tsx
'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, Check, CheckCheck, Clock, ExternalLink } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/Providers';
import { apiFetch } from '@/src/lib/api-client';
import { PieBurstScreen } from '@/components/PieBurstLoader';

interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message?: string;
  body?: string;
  link?: string | null;
  linkUrl?: string | null;
  isRead: boolean;
  createdAt: string;
}

export default function NotificationsPage() {
  const { user, toast } = useAuth();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['notifications-page'],
    queryFn: () =>
      apiFetch<{ notifications: NotificationItem[] }>('/api/v1/notifications'),
    enabled: Boolean(user),
  });

  const items = data?.notifications || [];
  const unreadCount = items.filter((n) => !n.isRead).length;

  const markRead = async (id?: number) => {
    await apiFetch('/api/v1/notifications', {
      method: 'PATCH',
      body: JSON.stringify(id ? { id } : {}),
    });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['notifications-page'] }),
      queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      queryClient.invalidateQueries({ queryKey: ['student-notifications'] }),
    ]);
    toast(id ? 'Notification marked as read.' : 'All notifications marked as read.', 'success');
  };

  return (
    <AppShell
      title="Notifications"
      subtitle="Classroom alerts, question responses, and subscription receipts"
      action={
        unreadCount > 0 ? (
          <button
            type="button"
            onClick={() => markRead()}
            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#1B1C24] hover:bg-[#22232D] text-xs font-medium text-[#F5F5F7] transition-colors"
          >
            <CheckCheck className="w-4 h-4 text-[#35C98A]" />
            <span>Mark all read ({unreadCount})</span>
          </button>
        ) : null
      }
    >
      <div className="w-full space-y-3">
        {isLoading ? (
          <PieBurstScreen label="Loading notifications..." />
        ) : items.length === 0 ? (
          <div className="rounded-2xl bg-[#14151B] shadow-lg shadow-black/25 p-10 sm:p-14 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#1B1C24] flex items-center justify-center mx-auto mb-3 text-[#71727F]">
              <Bell className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium text-[#F5F5F7]">You&apos;re all caught up</p>
            <p className="text-xs text-[#71727F] mt-1 max-w-sm mx-auto">
              Classroom invitations, live start notices, and billing alerts appear here.
            </p>
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors shadow-lg shadow-black/20 ${
                n.isRead ? 'bg-[#14151B]' : 'bg-[#1B1C24]'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    n.isRead
                      ? 'bg-[#101116] text-[#71727F]'
                      : 'bg-[#8B7CFF]/15 text-[#8B7CFF]'
                  }`}
                >
                  {n.isRead ? (
                    <Bell className="w-4 h-4" />
                  ) : (
                    <BellRing className="w-4 h-4" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#8B7CFF] shrink-0" />}
                    <h3 className="text-sm font-semibold text-[#F5F5F7]">{n.title}</h3>
                  </div>
                  <p className="text-xs text-[#A0A1AD] mt-1 leading-relaxed">
                    {n.message || n.body || ''}
                  </p>
                  <p className="inline-flex items-center gap-1 text-[11px] text-[#71727F] font-mono mt-2">
                    <Clock className="w-3 h-3" />
                    <span>{new Date(n.createdAt).toLocaleString()}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 sm:self-center">
                {(n.link || n.linkUrl) && (
                  <Link
                    href={n.link || n.linkUrl || '/dashboard'}
                    className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#101116] hover:bg-[#22232D] text-xs font-medium text-[#F5F5F7] transition-colors"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3.5 h-3.5 text-[#8B7CFF]" />
                  </Link>
                )}
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markRead(n.id)}
                    className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#8B7CFF]/12 hover:bg-[#8B7CFF]/20 text-xs font-medium text-[#8B7CFF] transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Mark read</span>
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </AppShell>
  );
}
