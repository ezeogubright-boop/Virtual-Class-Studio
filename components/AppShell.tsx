// components/AppShell.tsx
'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'motion/react';
import {
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ClipboardList,
  CreditCard,
  HelpCircle,
  History,
  Home,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '@/src/lib/api-client';
import { useAuth, useGlobalLoading, type NotificationRecord } from './Providers';
import { AppLogo } from './AppLogo';
import { PieBurstScreen } from './PieBurstLoader';

interface AppShellProps {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  rightPanel?: React.ReactNode;
}

export function AppShell({ children, title, subtitle, action, rightPanel }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, loading, savedAccounts, switchAccount, logout } = useAuth();
  const { startNavigation } = useGlobalLoading();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const isStaffUser = Boolean(user && (user.role === 'admin' || user.role === 'instructor'));
  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{ notifications: NotificationRecord[] }>('/api/v1/notifications'),
    enabled: isStaffUser,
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

  const handleMarkAllRead = async () => {
    try {
      await apiFetch('/api/v1/notifications', {
        method: 'PATCH',
        body: JSON.stringify({}),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications-page'] }),
      ]);
    } catch {
      // Ignore
    }
  };

  const handleNotificationClick = async (item: NotificationRecord) => {
    if (!item.isRead) {
      await apiFetch('/api/v1/notifications', {
        method: 'PATCH',
        body: JSON.stringify({ id: item.id }),
      }).catch(() => {});
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
    }
    setNotifOpen(false);
    const targetLink = item.link || item.linkUrl;
    if (targetLink) {
      router.push(targetLink);
    }
  };

  const mainNav = [
    { href: '/dashboard', label: 'Home', icon: Home },
    { href: '/classes', label: 'Classes', icon: BookOpen },
    { href: '/participants', label: 'Participants', icon: Users },
    { href: '/history', label: 'History', icon: History },
  ];

  const bottomNav = [
    { href: '/assignments', label: 'Assignments', icon: ClipboardList },
    { href: '/settings', label: 'Settings', icon: Settings },
    { href: '/subscription', label: 'Subscription', icon: CreditCard },
    { href: '/notifications', label: 'Notifications', icon: Bell },
    { href: '/support', label: 'Help and Support', icon: HelpCircle },
    { href: '/admin', label: 'Admin Console', icon: Shield },
    ...(user?.role === 'admin'
      ? [{ href: '/admin/users', label: 'Admin Users', icon: UserCheck }]
      : []),
  ];

  // Strict UI separation: students never access the Admin/Instructor shell
  useEffect(() => {
    if (!loading && user && user.role === 'student') {
      router.replace('/student');
    }
  }, [loading, router, user]);

  const warmRouteAndData = useCallback(
    (href: string) => {
      router.prefetch(href);
      if (!user) return;
      if (href === '/dashboard' || href === '/classes') {
        void queryClient.prefetchQuery({
          queryKey: ['classrooms'],
          queryFn: () => apiFetch('/api/v1/classrooms'),
          staleTime: 60_000,
        });
      } else if (href === '/notifications') {
        void queryClient.prefetchQuery({
          queryKey: ['notifications-page'],
          queryFn: () => apiFetch('/api/v1/notifications'),
          staleTime: 60_000,
        });
      } else if (href === '/subscription') {
        void queryClient.prefetchQuery({
          queryKey: ['subscription-plans'],
          queryFn: () => apiFetch('/api/v1/subscriptions'),
          staleTime: 60_000,
        });
      }
    },
    [queryClient, router, user]
  );

  // Prefetch all primary navigation routes & shared API caches lazily during idle time (staff only)
  useEffect(() => {
    if (!user || (user.role !== 'admin' && user.role !== 'instructor')) return;
    const routes = [
      '/dashboard',
      '/classes',
      '/participants',
      '/history',
      '/assignments',
      '/settings',
      '/subscription',
      '/notifications',
      '/support',
    ];
    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const runPrefetch = () => {
      routes.forEach((href) => {
        if (href !== pathname) {
          router.prefetch(href);
        }
      });
      void queryClient.prefetchQuery({
        queryKey: ['classrooms'],
        queryFn: () => apiFetch('/api/v1/classrooms'),
        staleTime: 60_000,
      });
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(runPrefetch, { timeout: 900 });
      return () => win.cancelIdleCallback?.(idleId);
    }
    const timer = window.setTimeout(runPrefetch, 250);
    return () => window.clearTimeout(timer);
  }, [pathname, queryClient, router, user]);

  const handleLogout = async (allDevices = false) => {
    startNavigation(undefined, '/login?switch=1');
    await logout(allDevices);
    router.push('/login?switch=1');
  };

  if (loading) {
    return <PieBurstScreen fullViewport label="Verifying workspace access..." />;
  }

  if (user && user.role === 'student') {
    return <PieBurstScreen fullViewport label="Redirecting to Student Workspace..." />;
  }

  if (!user || (user.role !== 'admin' && user.role !== 'instructor')) {
    const redirectTarget = encodeURIComponent(pathname || '/admin');
    return (
      <div className="min-h-dvh bg-[#0E0F13] flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-3xl bg-[#14151B] border border-white/[0.07] p-7 text-center space-y-4 shadow-2xl shadow-black/50">
          <div className="inline-flex items-center gap-2.5 mx-auto">
            <AppLogo size="md" />
            <span className="text-sm font-semibold text-[#F5F5F7]">Virtual Class Studio</span>
          </div>
          <h1 className="text-xl font-semibold text-[#F5F5F7]">Sign In Required</h1>
          <p className="text-xs sm:text-sm text-[#A0A1AD] leading-relaxed">
            Sign in with an Instructor / Administrator account to access the teaching console, or
            use Student Sign In to open the Student Workspace.
          </p>
          <div className="pt-2 flex flex-col gap-2.5">
            <Link
              href={`/login?mode=instructor&redirect=${redirectTarget}`}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#35C98A] text-[#0E0F13] text-xs font-semibold hover:bg-[#46D89A] transition-colors"
            >
              <Shield className="w-4 h-4" />
              <span>Instructor / Admin Sign In</span>
            </Link>
            <Link
              href="/login?redirect=/student"
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF] transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>Student Sign In</span>
            </Link>
            <Link
              href="/"
              className="w-full min-h-[40px] inline-flex items-center justify-center text-xs text-[#A0A1AD] hover:text-[#F5F5F7] transition-colors"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#101116] select-none">
      {/* Brand header */}
      <div className="px-4 py-4 flex items-center justify-between">
        <Link href="/dashboard" className="flex items-center gap-2.5 group">
          <AppLogo size="md" />
          <span className="text-sm font-semibold tracking-tight text-[#F5F5F7] whitespace-nowrap">
            Virtual Class Studio
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/5"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Quick Create CTA for instructors */}
      {(user?.role === 'instructor' || user?.role === 'admin') && (
        <div className="px-3 pt-2 pb-3">
          <Link
            href="/classes/new"
            onClick={() => setMobileOpen(false)}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-sm font-semibold hover:bg-[#9D90FF] transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Create New Class</span>
          </Link>
        </div>
      )}

      {/* Main Navigation */}
      <nav className="flex-1 px-3 py-2 space-y-1.5 overflow-y-auto">
        {mainNav.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onMouseEnter={() => warmRouteAndData(item.href)}
              onTouchStart={() => warmRouteAndData(item.href)}
              onClick={() => setMobileOpen(false)}
              className={`relative min-h-[44px] flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'text-[#F5F5F7] bg-[#1B1C24]'
                  : 'text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/[0.04]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="sidebar-active-pill"
                  className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-[#8B7CFF]"
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                />
              )}
              <Icon className={`w-4 h-4 ${active ? 'text-[#8B7CFF]' : 'text-[#71727F]'}`} />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <div className="pt-5 mt-4 space-y-1.5">
          {bottomNav.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            const isNotificationsNav = item.href === '/notifications';
            return (
              <Link
                key={item.href}
                href={item.href}
                onMouseEnter={() => warmRouteAndData(item.href)}
                onTouchStart={() => warmRouteAndData(item.href)}
                onClick={() => setMobileOpen(false)}
                className={`min-h-[44px] flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[#F5F5F7] bg-[#1B1C24] font-medium'
                    : 'text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/[0.04]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#8B7CFF]' : 'text-[#71727F]'}`} />
                  <span>{item.label}</span>
                </span>
                {isNotificationsNav && unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#8B7CFF] text-[#0E0F13] text-[10px] font-bold font-mono tabular-nums leading-none">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Bottom Profile & Switch Account / Logout */}
      <div className="p-3 space-y-2">
        {user ? (
          <>
            <Link
              href="/settings"
              onClick={() => setMobileOpen(false)}
              className="min-h-[48px] flex items-center gap-3 p-2.5 rounded-xl bg-[#14151B] hover:bg-[#1B1C24] transition-colors"
            >
              <div className="w-9 h-9 rounded-xl bg-[#8B7CFF]/20 flex items-center justify-center text-xs font-semibold text-[#8B7CFF] shrink-0">
                {user.name.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-[#F5F5F7] truncate">{user.name}</p>
                <p className="text-[11px] text-[#71727F] capitalize truncate">{user.role}</p>
              </div>
            </Link>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSwitchOpen(true)}
                className="min-h-[42px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-[#14151B] text-xs text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-[#1B1C24] transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Switch</span>
              </button>
              <button
                type="button"
                onClick={() => handleLogout(false)}
                className="min-h-[42px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-[#14151B] text-xs text-[#A0A1AD] hover:text-[#F06C79] hover:bg-[#F06C79]/10 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout</span>
              </button>
            </div>
          </>
        ) : (
          !loading && (
            <Link
              href="/login"
              className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-sm font-semibold"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In</span>
            </Link>
          )
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh w-full bg-[#0E0F13] text-[#F5F5F7] flex overflow-x-hidden">
      {/* Desktop persistent left sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-dvh">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ duration: 0.2 }}
              className="relative z-10 w-72 max-w-[85vw] h-full shadow-2xl shadow-black/60"
            >
              {renderSidebarContent()}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Center Working Environment + Optional Right Panel */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 min-h-14 px-3 sm:px-6 py-2 bg-[#0E0F13]/92 backdrop-blur-md flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-white/5 shrink-0"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              {title && (
                <h1 className="text-sm sm:text-base font-semibold text-[#F5F5F7] truncate">
                  {title}
                </h1>
              )}
              {subtitle && (
                <p className="text-[11px] sm:text-xs text-[#71727F] truncate">{subtitle}</p>
              )}
            </div>
          </div>
          <div className="shrink-0 flex items-center gap-2">
            <div ref={notifContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#14151B] border border-white/[0.06] text-[#A0A1AD] hover:text-[#F5F5F7] hover:bg-[#1B1C24] transition-colors"
                aria-label="Open notifications"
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
                    className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[92vw] rounded-2xl bg-[#14151B] border border-white/[0.08] shadow-2xl shadow-black/70 p-4 z-50"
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
                            <span>Mark all read</span>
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

                    <div className="max-h-80 overflow-y-auto space-y-2">
                      {notifications.length === 0 ? (
                        <p className="text-xs text-[#71727F] py-6 text-center">
                          No live activity notifications yet.
                        </p>
                      ) : (
                        notifications.slice(0, 12).map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleNotificationClick(n)}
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

                    <div className="pt-3 mt-3 border-t border-white/[0.06] flex items-center justify-between">
                      <Link
                        href="/notifications"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs font-medium text-[#8B7CFF] hover:underline"
                      >
                        View all notifications
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            {action}
          </div>
        </header>

        <div className="flex-1 flex min-w-0">
          <main className="flex-1 min-w-0 p-4 sm:p-6 pb-24 lg:pb-8 bg-[#14151B]/45">
            {children}
          </main>
          {rightPanel && (
            <aside className="hidden xl:block w-80 shrink-0 bg-[#101116]/85 p-5">
              {rightPanel}
            </aside>
          )}
        </div>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Navigation) */}
      <nav
        aria-label="Mobile primary navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#101116]/95 backdrop-blur-md shadow-[0_-8px_24px_rgba(0,0,0,0.45)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16 items-center px-1">
          {mainNav.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl transition-colors ${
                  active ? 'text-[#8B7CFF]' : 'text-[#71727F] hover:text-[#A0A1AD]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight truncate max-w-full px-1">
                  {item.label === 'Participants' ? 'People' : item.label}
                </span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="min-h-[48px] flex flex-col items-center justify-center gap-1 rounded-xl text-[#71727F] hover:text-[#A0A1AD] transition-colors"
            aria-label="Open more tools"
          >
            <LayoutGrid className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight">More</span>
          </button>
        </div>
      </nav>

      {/* Switch Account Modal (Borderless Bottom-Sheet / Center Card) */}
      <AnimatePresence>
        {switchOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 12 }}
              className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#1B1C24] p-5 sm:p-6 shadow-2xl shadow-black/60"
            >
              <div className="w-10 h-1 rounded-full bg-white/15 mx-auto mb-4 sm:hidden" />

              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-semibold text-[#F5F5F7]">Switch Account</h3>
                <button
                  type="button"
                  onClick={() => setSwitchOpen(false)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#71727F] hover:text-[#F5F5F7] hover:bg-white/5"
                  aria-label="Close switch account dialog"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#A0A1AD] mb-4">
                Choose an authorized session from this browser or sign in with another account.
              </p>

              <div className="space-y-2 mb-5 max-h-60 overflow-y-auto">
                {savedAccounts.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={async () => {
                      await switchAccount(acc);
                      setSwitchOpen(false);
                      router.refresh();
                    }}
                    className={`w-full min-h-[52px] flex items-center justify-between p-3.5 rounded-2xl text-left transition-colors ${
                      user?.id === acc.id
                        ? 'bg-[#8B7CFF]/15'
                        : 'bg-[#14151B] hover:bg-[#22232D]'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F5F5F7] truncate">{acc.name}</p>
                      <p className="text-xs text-[#71727F] truncate">
                        {acc.email} · {acc.role}
                      </p>
                    </div>
                    {user?.id === acc.id && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8B7CFF] shrink-0">
                        <Check className="w-3.5 h-3.5" />
                        Active
                      </span>
                    )}
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => handleLogout(true)}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 text-xs text-[#F06C79] hover:underline"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Logout all devices</span>
                </button>
                <Link
                  href="/login?switch=1"
                  onClick={() => setSwitchOpen(false)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#8B7CFF] text-[#0E0F13] text-xs font-semibold hover:bg-[#9D90FF]"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign in to another account</span>
                </Link>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
