// components/StudentShell.tsx
'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BookOpen,
  CheckCheck,
  ClipboardCheck,
  GraduationCap,
  KeyRound,
  LogIn,
  LogOut,
  Radio,
  User,
  X,
} from 'lucide-react';
import { AppLogo } from './AppLogo';
import { useAuth, useGlobalLoading } from './Providers';
import { PieBurstLoader, PieBurstScreen } from './PieBurstLoader';
import { apiFetch } from '@/src/lib/api-client';

export type StudentTab = 'overview' | 'sessions' | 'assignments' | 'submissions';

interface StudentShellProps {
  activeTab: StudentTab;
  onChangeTab: (tab: StudentTab) => void;
  pendingAssignmentsCount?: number;
  liveSessionsCount?: number;
  children: React.ReactNode;
}

interface StudentNotification {
  id: number;
  title: string;
  message?: string;
  body?: string;
  link?: string | null;
  linkUrl?: string | null;
  isRead: boolean;
  createdAt: string;
}

export function StudentShell({
  activeTab,
  onChangeTab,
  pendingAssignmentsCount = 0,
  liveSessionsCount = 0,
  children,
}: StudentShellProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, loading, logout, refreshUser, toast } = useAuth();
  const { startNavigation } = useGlobalLoading();

  const [notifOpen, setNotifOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const { data: notifData } = useQuery({
    queryKey: ['student-notifications'],
    queryFn: () =>
      apiFetch<{ notifications: StudentNotification[] }>('/api/v1/notifications'),
    enabled: Boolean(user),
    staleTime: 30_000,
  });

  const notifications = notifData?.notifications || [];
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [notifOpen]);

  const handleLogout = async () => {
    startNavigation('Signing out...', '/login');
    await logout(false);
    router.push('/login');
  };

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/v1/notifications', {
        method: 'PATCH',
        body: JSON.stringify({}),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['student-notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
    } catch {
      // Ignore
    }
  };

  const handleOpenNotification = async (n: StudentNotification) => {
    if (!n.isRead) {
      await apiFetch('/api/v1/notifications', {
        method: 'PATCH',
        body: JSON.stringify({ id: n.id }),
      }).catch(() => {});
      void queryClient.invalidateQueries({ queryKey: ['student-notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    }
    setNotifOpen(false);
    const target = n.link || n.linkUrl;
    if (!target) return;
    if (target.startsWith('/student?tab=')) {
      const tabVal = target.split('tab=')[1] as StudentTab;
      if (
        tabVal === 'overview' ||
        tabVal === 'sessions' ||
        tabVal === 'assignments' ||
        tabVal === 'submissions'
      ) {
        onChangeTab(tabVal);
      }
      router.push(target);
      return;
    }
    router.push(target);
  };

  const openAccountModal = () => {
    setProfileName(user?.name || '');
    setAccountOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileName.trim().length < 2) {
      toast('Name must be at least 2 characters.', 'error');
      return;
    }
    setSavingProfile(true);
    try {
      await apiFetch('/api/v1/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ name: profileName.trim() }),
      });
      await refreshUser();
      setAccountOpen(false);
      toast('Profile updated.', 'success');
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : 'Update failed.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  if (loading) {
    return <PieBurstScreen fullViewport label="Loading student portal..." />;
  }

  if (!user) {
    return (
      <div className="min-h-dvh bg-[#0E0F13] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl bg-[#14151B] border border-white/[0.07] p-7 text-center space-y-4">
          <div className="inline-flex items-center gap-2.5 mx-auto">
            <AppLogo size="md" />
            <span className="text-sm font-semibold text-[#F5F5F7]">Virtual Class Studio</span>
          </div>
          <h1 className="text-xl font-semibold text-[#F5F5F7]">Student Sign In Required</h1>
          <p className="text-xs sm:text-sm text-[#A0A1AD] leading-relaxed">
            Sign in with your student account or Google to join ongoing live sessions, complete
            assigned work, and submit assignments.
          </p>
          <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
            <Link
              href="/login?redirect=/student"
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF] transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>Student Sign In</span>
            </Link>
            <Link
              href="/register?redirect=/student"
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1B1C24] text-[#F5F5F7] text-xs font-semibold hover:bg-[#22232D] transition-colors"
            >
              <span>Create Account</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const navTabs: Array<{
    id: StudentTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: 'overview', label: 'Dashboard', icon: GraduationCap },
    {
      id: 'sessions',
      label: 'Live Classrooms',
      icon: Radio,
      count: liveSessionsCount > 0 ? liveSessionsCount : undefined,
    },
    {
      id: 'assignments',
      label: 'Assignments',
      icon: BookOpen,
      count: pendingAssignmentsCount > 0 ? pendingAssignmentsCount : undefined,
    },
    { id: 'submissions', label: 'Submissions', icon: ClipboardCheck },
  ];

  const studentDisplayName =
    user.name && !/lead instructor|admin/i.test(user.name)
      ? user.name
      : user.email.split('@')[0] || 'Student';

  return (
    <div className="min-h-dvh w-full bg-[#0E0F13] text-[#F5F5F7] flex flex-col overflow-x-hidden">
      {/* Dedicated Student Portal Header — strictly student workspace only */}
      <header className="sticky top-0 z-30 w-full bg-[#101116]/95 backdrop-blur-md border-b border-white/[0.06]">
        <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onChangeTab('overview')}
              className="inline-flex items-center gap-2.5 text-left group shrink-0"
            >
              <AppLogo size="md" />
              <div className="min-w-0">
                <span className="block text-sm font-semibold tracking-tight text-[#F5F5F7] whitespace-nowrap">
                  Virtual Class Studio
                </span>
                <span className="block text-[11px] text-[#8B7CFF] font-medium whitespace-nowrap">
                  Student Workspace
                </span>
              </div>
            </button>
          </div>

          {/* Desktop Navigation Tabs */}
          <nav
            aria-label="Student workspace sections"
            className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-[#0E0F13] border border-white/[0.06]"
          >
            {navTabs.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeTab(item.id)}
                  className={`min-h-[38px] inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#1B1C24] text-[#F5F5F7]'
                      : 'text-[#71727F] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#8B7CFF]' : 'text-[#71727F]'}`} />
                  <span>{item.label}</span>
                  {item.count !== undefined && (
                    <span className="font-mono tabular-nums text-[11px] text-[#35C98A]">
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Utilities */}
          <div className="flex items-center gap-2 shrink-0">

            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#14151B] border border-white/[0.06] text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-[#1B1C24] transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#8B7CFF] text-[#0E0F13] text-[10px] font-bold font-mono tabular-nums flex items-center justify-center shadow-sm shadow-black/50">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[92vw] rounded-2xl bg-[#14151B] border border-white/[0.08] shadow-2xl shadow-black/60 p-4 z-50"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-semibold text-[#F5F5F7]">
                        Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        {unreadCount > 0 && (
                          <button
                            type="button"
                            onClick={handleMarkAllRead}
                            className="inline-flex items-center gap-1 text-[11px] text-[#8B7CFF] hover:underline"
                          >
                            <CheckCheck className="w-3 h-3" />
                            <span>Mark read</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setNotifOpen(false)}
                          className="p-1 text-[#71727F] hover:text-[#F5F5F7]"
                          aria-label="Close notifications"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="max-h-72 overflow-y-auto space-y-2">
                      {notifications.length === 0 ? (
                        <p className="text-xs text-[#71727F] py-4 text-center">
                          No classroom or assignment notifications yet.
                        </p>
                      ) : (
                        notifications.slice(0, 10).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleOpenNotification(n)}
                            className={`w-full text-left rounded-xl p-3 text-xs space-y-1 transition-colors border ${
                              n.isRead
                                ? 'bg-[#101116] border-transparent hover:bg-[#181922]'
                                : 'bg-[#1B1C24] border-[#8B7CFF]/25 hover:bg-[#22232D]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-medium text-[#F5F5F7] min-w-0 truncate">
                                {!n.isRead && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#8B7CFF] shrink-0" />
                                )}
                                <span className="truncate">{n.title}</span>
                              </span>
                              <span className="text-[10px] font-mono text-[#71727F] shrink-0">
                                {new Date(n.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#A0A1AD] leading-relaxed line-clamp-2">
                              {n.message || n.body || ''}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={openAccountModal}
              className="min-h-[40px] inline-flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#14151B] border border-white/[0.06] hover:bg-[#1B1C24] transition-colors shrink-0"
              title="Student Account"
            >
              <span className="w-6 h-6 rounded-lg bg-[#8B7CFF]/20 text-[#8B7CFF] text-[11px] font-semibold flex items-center justify-center shrink-0">
                {studentDisplayName.slice(0, 2).toUpperCase()}
              </span>
              <span className="hidden sm:inline text-xs font-medium text-[#F5F5F7] max-w-[130px] truncate">
                {studentDisplayName}
              </span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#14151B] border border-white/[0.06] text-xs font-medium text-[#A0A1AD] hover:text-[#F06C79] hover:bg-[#F06C79]/10 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-10">
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Student mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#101116]/95 backdrop-blur-md border-t border-white/[0.06] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 h-16 items-center px-1">
          {navTabs.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeTab(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
                  active ? 'text-[#8B7CFF]' : 'text-[#71727F] hover:text-[#A0A1AD]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[10px] font-medium truncate max-w-full px-1">
                  {item.label === 'Live Classrooms' ? 'Live Class' : item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Student Account Settings Modal */}
      <AnimatePresence>
        {accountOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              className="w-full max-w-md rounded-2xl bg-[#14151B] border border-white/[0.08] p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <User className="w-4 h-4 text-[#8B7CFF]" />
                  <h2 className="text-base font-semibold text-[#F5F5F7]">Student Profile</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setAccountOpen(false)}
                  className="p-1.5 rounded-lg text-[#71727F] hover:text-[#F5F5F7]"
                  aria-label="Close student profile"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#0E0F13] border border-white/[0.06] text-sm text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#8B7CFF]/60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#A0A1AD] mb-1.5">
                    Student Email
                  </label>
                  <input
                    type="email"
                    disabled
                    value={user.email}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#101116] text-sm font-mono text-[#71727F]"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <Link
                    href="/forgot-password"
                    onClick={() => setAccountOpen(false)}
                    className="inline-flex items-center gap-1.5 text-xs text-[#8B7CFF] hover:underline"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Reset Password</span>
                  </Link>
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#8B7CFF] hover:bg-[#9D90FF] text-[#0E0F13] text-xs font-semibold disabled:opacity-60"
                  >
                    {savingProfile && (
                      <PieBurstLoader size={16} baseColor="#0E0F13" accentColor="#22232D" />
                    )}
                    <span>Save Profile</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
