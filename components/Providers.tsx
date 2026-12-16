// components/Providers.tsx
'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { ApiError, apiFetch, setInMemoryAuthToken } from '@/src/lib/api-client';
import { useNetworkProfile, type NetworkProfile } from '@/src/lib/network-monitor';
import { useDashboardWebSocket } from '@/src/lib/use-dashboard-ws';
import { PieBurstLoader } from '@/components/PieBurstLoader';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

const AUTH_SNAPSHOT_KEY = 'vcs_auth_snapshot_v2';
const QUERY_SNAPSHOT_KEY = 'vcs_query_snapshot_v2';
const LEGACY_SNAPSHOT_KEYS = ['vcs_auth_snapshot_v1', 'vcs_query_snapshot_v1'];
const GOOGLE_REDIRECT_FLAG_KEY = 'vcs_google_redirect_pending';
const GOOGLE_REDIRECT_PORTAL_KEY = 'vcs_google_redirect_portal';
const SNAPSHOT_TTL_MS = 1000 * 60 * 30; // 30 minutes fast client boot cache

async function loadFirebaseAuth() {
  const [fbModule, authModule] = await Promise.all([
    import('@/src/lib/firebase'),
    import('firebase/auth'),
  ]);
  return {
    firebaseAuth: fbModule.firebaseAuth,
    googleAuthProvider: fbModule.googleAuthProvider,
    ...authModule,
  };
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  name: string;
  role: 'admin' | 'instructor' | 'student';
  avatarUrl: string | null;
  bio: string | null;
  timezone: string | null;
  emailVerified: boolean;
  isSuspended: boolean;
  authProvider?: string;
  sessionIp?: string | null;
  loginCount?: number;
  lastLoginAt?: string | null;
  notificationPrefs?: {
    emailInvites: boolean;
    emailClassStart: boolean;
    emailQuestionReplies: boolean;
    inAppAll: boolean;
  };
  createdAt: string;
}

export interface PlanInfo {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  priceMonthlyCents: number;
  priceAnnualCents: number;
  currency: string;
  maxStudentsPerClassroom: number;
  maxActiveClassrooms: number;
  maxSimultaneousSessions: number;
  storageLimitMb: number;
  maxUploadSizeMb: number;
  maxInstructors: number;
  features: string[];
}

export interface UserEntitlements {
  plan: PlanInfo;
  subscription: {
    id: number;
    status: string;
    billingCycle: string;
    currentPeriodEnd: string | null;
    cancelAtPeriodEnd: boolean;
  } | null;
  usage: {
    activeClassrooms: number;
    storageUsedMb: number;
  };
}

export interface SavedAccount {
  id: number;
  email: string;
  name: string;
  role: string;
  token: string;
}

interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AuthSnapshot {
  user: UserProfile;
  entitlements: UserEntitlements | null;
  wsToken: string | null;
  savedAt: number;
}

function readAuthSnapshot(): AuthSnapshot | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(AUTH_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSnapshot;
    if (!parsed?.user || !parsed.savedAt || Date.now() - parsed.savedAt > SNAPSHOT_TTL_MS) {
      window.sessionStorage.removeItem(AUTH_SNAPSHOT_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeAuthSnapshot(
  user: UserProfile | null,
  entitlements: UserEntitlements | null,
  wsToken: string | null = null
) {
  if (typeof window === 'undefined') return;
  try {
    if (!user) {
      window.sessionStorage.removeItem(AUTH_SNAPSHOT_KEY);
      return;
    }
    window.sessionStorage.setItem(
      AUTH_SNAPSHOT_KEY,
      JSON.stringify({
        user,
        entitlements,
        wsToken,
        savedAt: Date.now(),
      } satisfies AuthSnapshot)
    );
  } catch {
    // Ignore storage quota errors
  }
}

function clearQuerySnapshot() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(QUERY_SNAPSHOT_KEY);
  } catch {
    // Ignore
  }
}

const PERSISTABLE_QUERY_ROOTS = new Set([
  'classrooms',
  'notifications',
  'notifications-page',
  'classroom-history',
  'subscription-plans',
  'subscription-current',
]);

interface QuerySnapshotEnvelope {
  userId: number;
  entries: Array<{ key: readonly unknown[]; data: unknown; dataUpdatedAt: number }>;
}

function hydrateQueryCacheFromSession(queryClient: QueryClient, expectedUserId?: number) {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(QUERY_SNAPSHOT_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as QuerySnapshotEnvelope;
    if (
      !expectedUserId ||
      !parsed ||
      parsed.userId !== expectedUserId ||
      !Array.isArray(parsed.entries)
    ) {
      window.sessionStorage.removeItem(QUERY_SNAPSHOT_KEY);
      return;
    }
    const now = Date.now();
    for (const item of parsed.entries) {
      if (item?.key && item.data !== undefined && now - (item.dataUpdatedAt || 0) < SNAPSHOT_TTL_MS) {
        queryClient.setQueryData(item.key, item.data, { updatedAt: item.dataUpdatedAt });
      }
    }
  } catch {
    // Ignore corrupt cache
  }
}

function persistQueryCacheToSession(queryClient: QueryClient, userId?: number | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!userId) {
      window.sessionStorage.removeItem(QUERY_SNAPSHOT_KEY);
      return;
    }
    const entries = queryClient
      .getQueryCache()
      .getAll()
      .filter((q) => {
        const root = Array.isArray(q.queryKey) ? String(q.queryKey[0]) : '';
        return (
          PERSISTABLE_QUERY_ROOTS.has(root) &&
          q.state.status === 'success' &&
          q.state.data !== undefined
        );
      })
      .slice(0, 12)
      .map((q) => ({
        key: q.queryKey,
        data: q.state.data,
        dataUpdatedAt: q.state.dataUpdatedAt,
      }));
    const payload: QuerySnapshotEnvelope = { userId, entries };
    window.sessionStorage.setItem(QUERY_SNAPSHOT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage errors
  }
}

function mapFirebaseGoogleError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed before completing. Please try again.';
    case 'auth/popup-blocked':
      return 'Popups are blocked in your browser. Attempting redirect sign-in instead...';
    case 'auth/unauthorized-domain':
      return `This domain (${typeof window !== 'undefined' ? window.location.hostname : 'host'}) is not authorized for Firebase Google OAuth. Please use email registration/sign-in or authorize this domain in Firebase Auth.`;
    case 'auth/network-request-failed':
      return 'Network error contacting Google Sign-In. Check your connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    default:
      return err instanceof Error ? err.message : 'Google sign-in failed.';
  }
}

interface GlobalLoadingContextValue {
  isNavigating: boolean;
  networkProfile: NetworkProfile;
  startNavigation: (label?: string, targetUrl?: string) => void;
  finishNavigation: () => void;
}

const GlobalLoadingContext = createContext<GlobalLoadingContextValue | null>(null);

export function useGlobalLoading() {
  const ctx = useContext(GlobalLoadingContext);
  if (!ctx) {
    throw new Error('useGlobalLoading must be used inside Providers');
  }
  return ctx;
}

interface AuthContextValue {
  user: UserProfile | null;
  entitlements: UserEntitlements | null;
  wsToken: string | null;
  loading: boolean;
  savedAccounts: SavedAccount[];
  refreshUser: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<UserProfile>;
  registerWithEmail: (
    name: string,
    email: string,
    password: string
  ) => Promise<{ user: UserProfile; verificationToken?: string }>;
  loginWithGoogle: (portal?: 'student' | 'admin') => Promise<UserProfile>;
  loginAdminWithCode: (email: string, code: string) => Promise<UserProfile>;
  switchAccount: (account: SavedAccount) => Promise<void>;
  logout: (allDevices?: boolean) => Promise<void>;
  toast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside Providers');
  return ctx;
}

export interface OnlineStudentSummaryItem {
  userId: number;
  name: string;
  email: string;
  source: 'dashboard' | 'classroom';
  classroomId?: number;
  connectedAt: number;
}

export interface NotificationRecord {
  id: number;
  userId?: number;
  type: string;
  title: string;
  message?: string;
  body?: string;
  link?: string | null;
  linkUrl?: string | null;
  isRead: boolean;
  createdAt: string;
}

interface DashboardRealtimeContextValue {
  wsConnected: boolean;
  onlineStudents: OnlineStudentSummaryItem[] | null;
}

const DashboardRealtimeContext = createContext<DashboardRealtimeContextValue>({
  wsConnected: false,
  onlineStudents: null,
});

export function useDashboardRealtime() {
  return useContext(DashboardRealtimeContext);
}

const TOAST_HANDLED_BY_WS_EVENT = new Set([
  'student_registered',
  'student_login',
  'student_reaction',
  'question_submitted',
  'student_joined_class',
  'question_answered',
  'assignment_submitted',
  'assignment_published',
  'assignment_graded',
]);

function DashboardRealtimeProvider({
  children,
  user,
  wsToken,
  pathname,
  queryClient,
  refreshUser,
  toast,
}: {
  children: React.ReactNode;
  user: UserProfile | null;
  wsToken: string | null;
  pathname: string | null;
  queryClient: QueryClient;
  refreshUser: () => Promise<void>;
  toast: (message: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [onlineStudents, setOnlineStudents] = useState<OnlineStudentSummaryItem[] | null>(null);

  const prependNotificationToCache = useCallback(
    (notif: NotificationRecord) => {
      const patchCache = (key: readonly unknown[]) => {
        queryClient.setQueryData<{ notifications?: NotificationRecord[] }>(key, (old) => {
          if (!old || !Array.isArray(old.notifications)) return old;
          if (old.notifications.some((n) => n.id === notif.id)) return old;
          return {
            ...old,
            notifications: [notif, ...old.notifications].slice(0, 50),
          };
        });
      };
      patchCache(['notifications']);
      patchCache(['notifications-page']);
      patchCache(['student-notifications']);
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
      void queryClient.invalidateQueries({ queryKey: ['student-notifications'] });
    },
    [queryClient]
  );

  const handleWsEvent = useCallback(
    (event: string, payload: Record<string, unknown>) => {
      if (event === 'admin:init' || event === 'student:presence-updated') {
        if (Array.isArray(payload.onlineStudents)) {
          setOnlineStudents(payload.onlineStudents as OnlineStudentSummaryItem[]);
        }
        if (event === 'student:presence-updated') {
          const action = String(payload.action || '');
          const name = String(payload.userName || payload.userEmail || 'Student');
          if (action === 'online' || action === 'studio_online') {
            toast(`${name} is now online on the Student Portal.`, 'info');
          }
          void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
          void queryClient.invalidateQueries({ queryKey: ['admin-users-directory'] });
        }
        return;
      }

      if (event === 'notification:new') {
        const notif = payload.notification as NotificationRecord | undefined;
        if (notif && typeof notif.id === 'number') {
          prependNotificationToCache(notif);
          if (!TOAST_HANDLED_BY_WS_EVENT.has(notif.type)) {
            toast(notif.title || 'New notification received', 'info');
          }
        } else {
          void queryClient.invalidateQueries({ queryKey: ['notifications'] });
          void queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
          void queryClient.invalidateQueries({ queryKey: ['student-notifications'] });
        }
        return;
      }

      if (event === 'student:logged_in') {
        const name = String(payload.name || payload.email || 'Student');
        const sIp = payload.sessionIp ? ` · IP ${String(payload.sessionIp)}` : '';
        toast(
          payload.action === 'register'
            ? `${name} just registered as a student!${sIp}`
            : `${name} just signed into the Student Dashboard.${sIp}`,
          'info'
        );
        void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-users-directory'] });
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
        return;
      }

      if (event === 'student:reaction') {
        const name = String(payload.userName || 'Student');
        const type = String(payload.type || 'like');
        const isActive = payload.isActive !== false;
        const label =
          type === 'like'
            ? isActive
              ? 'clicked Like 👍'
              : 'removed Like'
            : `sent ${type.replace('_', ' ')}`;
        toast(`${name} ${label}`, 'info');
        void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
        return;
      }

      if (event === 'student:reaction_counts_updated') {
        void queryClient.invalidateQueries({ queryKey: ['student-activity'] });
        return;
      }

      if (event === 'student:question') {
        const name = String(payload.authorName || 'Student');
        toast(`New question from ${name}`, 'info');
        void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
        void queryClient.invalidateQueries({ queryKey: ['classroom-detail'] });
        return;
      }

      if (event === 'student:question_answered') {
        void queryClient.invalidateQueries({ queryKey: ['student-activity'] });
        void queryClient.invalidateQueries({ queryKey: ['student-notifications'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
        if (user?.role === 'student') {
          const responder = String(payload.respondedByName || 'Your instructor');
          toast(`${responder} answered your question.`, 'success');
        }
        return;
      }

      if (event === 'student:joined_class') {
        const name = String(payload.userName || 'Student');
        const clsTitle = String(payload.classroomTitle || 'classroom');
        toast(`${name} joined ${clsTitle}.`, 'info');
        void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
        void queryClient.invalidateQueries({ queryKey: ['classrooms'] });
        void queryClient.invalidateQueries({ queryKey: ['classroom-detail'] });
        void queryClient.invalidateQueries({ queryKey: ['participants-directory'] });
        return;
      }

      if (event === 'assignment:submitted') {
        const name = String(payload.studentName || 'Student');
        const title = String(payload.title || 'assignment');
        toast(`${name} submitted "${title}".`, 'info');
        void queryClient.invalidateQueries({ queryKey: ['admin-assignments'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
        return;
      }

      if (event === 'assignment:published') {
        if (user?.role === 'student') {
          const a = payload.assignment as { title?: string } | undefined;
          toast(`New assignment published: ${a?.title || 'Assignment'}`, 'info');
        }
        void queryClient.invalidateQueries({ queryKey: ['student-assignments'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-assignments'] });
        return;
      }

      if (event === 'assignment:graded') {
        if (user?.role === 'student') {
          toast('Your assignment submission has been graded.', 'success');
        }
        void queryClient.invalidateQueries({ queryKey: ['student-assignments'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-assignments'] });
        return;
      }

      if (
        event === 'assignment:created' ||
        event === 'assignment:updated' ||
        event === 'assignment:deleted'
      ) {
        void queryClient.invalidateQueries({ queryKey: ['admin-assignments'] });
        void queryClient.invalidateQueries({ queryKey: ['student-assignments'] });
        return;
      }

      if (event === 'classroom:created' || event === 'classroom:status-changed') {
        if (
          event === 'classroom:status-changed' &&
          user?.role === 'student' &&
          payload.status === 'live'
        ) {
          toast(`${String(payload.title || 'A classroom')} is now LIVE!`, 'info');
        }
        void queryClient.invalidateQueries({ queryKey: ['classrooms'] });
        void queryClient.invalidateQueries({ queryKey: ['student-classrooms'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
        void queryClient.invalidateQueries({ queryKey: ['classroom-detail'] });
        void queryClient.invalidateQueries({ queryKey: ['classroom-history'] });
        return;
      }

      if (
        event === 'participant:updated' ||
        event === 'participant:removed' ||
        event === 'admin:updated' ||
        event === 'account:updated'
      ) {
        void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
        void queryClient.invalidateQueries({ queryKey: ['admin-users-directory'] });
        void queryClient.invalidateQueries({ queryKey: ['participants-directory'] });
        void queryClient.invalidateQueries({ queryKey: ['classrooms'] });
        void queryClient.invalidateQueries({ queryKey: ['student-classrooms'] });
        void queryClient.invalidateQueries({ queryKey: ['classroom-detail'] });
        if (event === 'account:updated') {
          void refreshUser();
        }
      }
    },
    [prependNotificationToCache, queryClient, refreshUser, toast, user?.role]
  );

  const scope: 'admin' | 'student' = user?.role === 'admin' ? 'admin' : 'student';
  const enabled = Boolean(user) && !pathname?.startsWith('/studio/');
  const { connected } = useDashboardWebSocket({
    scope,
    enabled,
    wsToken,
    onEvent: handleWsEvent,
  });

  return (
    <DashboardRealtimeContext.Provider
      value={{
        wsConnected: connected,
        onlineStudents: user ? onlineStudents : null,
      }}
    >
      {children}
    </DashboardRealtimeContext.Provider>
  );
}

function ProvidersInner({
  children,
  queryClient,
}: {
  children: React.ReactNode;
  queryClient: QueryClient;
}) {
  const pathname = usePathname();
  const networkProfile = useNetworkProfile();

  const [isNavigating, setIsNavigating] = useState(false);
  const [navLabel, setNavLabel] = useState<string | undefined>(undefined);
  const [settledPathname, setSettledPathname] = useState(pathname);

  const navStartedAtRef = useRef<number>(0);
  const pendingTargetPathnameRef = useRef<string | null>(null);

  const startNavigation = useCallback(
    (label?: string, targetUrl?: string) => {
      navStartedAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (targetUrl && typeof window !== 'undefined') {
        try {
          const u = new URL(targetUrl, window.location.origin);
          pendingTargetPathnameRef.current = u.pathname;
        } catch {
          pendingTargetPathnameRef.current = null;
        }
      } else {
        pendingTargetPathnameRef.current = null;
      }
      setNavLabel(label);
      setSettledPathname(pathname);
      setIsNavigating(true);
    },
    [pathname]
  );

  const finishNavigation = useCallback(() => {
    setIsNavigating(false);
    setNavLabel(undefined);
    pendingTargetPathnameRef.current = null;
  }, []);

  // Intercept internal Link / <a> route transitions and browser history navigation globally
  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a') as HTMLAnchorElement | null;
      if (!anchor || !anchor.href) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;
      if (anchor.dataset.noTransition === 'true') return;

      let parsed: URL;
      try {
        parsed = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (parsed.origin !== window.location.origin) return;
      if (parsed.pathname.startsWith('/api/')) return;

      const samePath = parsed.pathname === window.location.pathname;
      const sameQuery = parsed.search === window.location.search;
      if (samePath && sameQuery) return;

      const label = anchor.dataset.loadingLabel || undefined;
      startNavigation(label, parsed.pathname);
    };

    const handlePopState = () => {
      startNavigation(undefined, window.location.pathname);
    };

    document.addEventListener('click', handleDocumentClick, true);
    window.addEventListener('popstate', handlePopState);
    return () => {
      document.removeEventListener('click', handleDocumentClick, true);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [startNavigation]);

  useEffect(() => {
    if (!isNavigating) return;

    const routeArrived =
      pathname !== settledPathname ||
      pendingTargetPathnameRef.current === null ||
      pendingTargetPathnameRef.current === pathname;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = now - navStartedAtRef.current;
    const remainingFloor = Math.max(0, networkProfile.minDisplayMs - elapsed);

    const maxTimer = window.setTimeout(() => {
      finishNavigation();
    }, networkProfile.maxWaitMs);

    if (!routeArrived) {
      return () => {
        window.clearTimeout(maxTimer);
      };
    }

    const waitMs = Math.max(remainingFloor, networkProfile.settleGraceMs);
    const settleTimer = window.setTimeout(() => {
      finishNavigation();
    }, waitMs);

    return () => {
      window.clearTimeout(maxTimer);
      window.clearTimeout(settleTimer);
    };
  }, [
    isNavigating,
    pathname,
    settledPathname,
    networkProfile.minDisplayMs,
    networkProfile.settleGraceMs,
    networkProfile.maxWaitMs,
    finishNavigation,
  ]);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [entitlements, setEntitlements] = useState<UserEntitlements | null>(null);
  const [wsToken, setWsToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const rememberAccount = useCallback((u: UserProfile, token?: string | null) => {
    if (!token) return;
    setSavedAccounts((prev) => {
      const next = prev.filter((a) => a.id !== u.id);
      return [{ id: u.id, email: u.email, name: u.name, role: u.role, token }, ...next].slice(0, 5);
    });
  }, []);

  const sessionEpochRef = useRef(0);
  const lastIdentityRef = useRef<{ id: number; role: string } | null>(null);

  const applyAuthenticatedSession = useCallback(
    (u: UserProfile, ent: UserEntitlements | null, token: string | null) => {
      sessionEpochRef.current += 1;
      const prevId = lastIdentityRef.current;
      if (prevId && (prevId.id !== u.id || prevId.role !== u.role)) {
        clearQuerySnapshot();
        queryClient.clear();
      }
      lastIdentityRef.current = { id: u.id, role: u.role };
      if (token) {
        setInMemoryAuthToken(token);
      }
      setUser(u);
      setEntitlements(ent);
      setWsToken(token);
      writeAuthSnapshot(u, ent, token);
      if (token) {
        rememberAccount(u, token);
      }
    },
    [queryClient, rememberAccount]
  );

  const clearAuthenticatedSession = useCallback(() => {
    sessionEpochRef.current += 1;
    lastIdentityRef.current = null;
    setInMemoryAuthToken(null);
    writeAuthSnapshot(null, null, null);
    clearQuerySnapshot();
    queryClient.clear();
    setUser(null);
    setEntitlements(null);
    setWsToken(null);
  }, [queryClient]);

  // Hydrate cached snapshot synchronously on mount and verify session + redirect result
  useEffect(() => {
    if (typeof window !== 'undefined') {
      for (const oldKey of LEGACY_SNAPSHOT_KEYS) {
        try {
          window.sessionStorage.removeItem(oldKey);
        } catch {
          // Ignore
        }
      }
    }
    const snap = readAuthSnapshot();
    if (snap?.wsToken) {
      setInMemoryAuthToken(snap.wsToken);
    }
    if (snap?.user?.id) {
      lastIdentityRef.current = { id: snap.user.id, role: snap.user.role };
    }
    hydrateQueryCacheFromSession(queryClient, snap?.user?.id);

    let saveTimer: number | null = null;
    const unsub = queryClient.getQueryCache().subscribe(() => {
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        persistQueryCacheToSession(queryClient, lastIdentityRef.current?.id);
      }, 300);
    });

    let active = true;
    const startEpoch = sessionEpochRef.current;
    (async () => {
      await Promise.resolve();
      if (!active) return;
      if (snap && sessionEpochRef.current === startEpoch) {
        if (snap.wsToken) {
          setWsToken(snap.wsToken);
        }
        setUser((prev) => prev || snap.user);
        if (snap.entitlements) {
          setEntitlements((prev) => prev || snap.entitlements);
        }
        setLoading(false);
      }

      try {
        // Complete any pending Google redirect login flow only when a redirect was initiated
        const hasPendingRedirect =
          typeof window !== 'undefined' &&
          window.sessionStorage.getItem(GOOGLE_REDIRECT_FLAG_KEY) === '1';
        if (hasPendingRedirect) {
          const pendingPortalRaw = window.sessionStorage.getItem(GOOGLE_REDIRECT_PORTAL_KEY);
          const pendingPortal: 'student' | 'admin' =
            pendingPortalRaw === 'admin' ? 'admin' : 'student';
          window.sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG_KEY);
          window.sessionStorage.removeItem(GOOGLE_REDIRECT_PORTAL_KEY);
          const { firebaseAuth, getRedirectResult } = await loadFirebaseAuth();
          const redirectCred = await getRedirectResult(firebaseAuth).catch(() => null);
          if (redirectCred?.user && active) {
            const idToken = await redirectCred.user.getIdToken();
            const res = await apiFetch<{
              user: UserProfile;
              token: string;
              entitlements: UserEntitlements;
            }>('/api/v1/auth/login', {
              method: 'POST',
              body: JSON.stringify({ firebaseIdToken: idToken, portal: pendingPortal }),
            });
            if (!active) return;
            applyAuthenticatedSession(res.user, res.entitlements, res.token);
            toast('Signed in with Google', 'success');
            setLoading(false);
            return;
          }
        }

        const res = await apiFetch<{
          user: UserProfile;
          entitlements: UserEntitlements;
          wsToken: string | null;
        }>('/api/v1/auth/me');
        if (!active || sessionEpochRef.current !== startEpoch) return;
        const resolvedToken = res.wsToken || snap?.wsToken || null;
        applyAuthenticatedSession(res.user, res.entitlements, resolvedToken);
      } catch (err) {
        if (!active || sessionEpochRef.current !== startEpoch) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          clearAuthenticatedSession();
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      unsub();
      if (saveTimer !== null) window.clearTimeout(saveTimer);
    };
  }, [applyAuthenticatedSession, clearAuthenticatedSession, queryClient, toast]);

  useEffect(() => {
    const isExtensionNoise = (msg: string, sourceOrStack: string) => {
      const combined = `${msg} ${sourceOrStack}`.toLowerCase();
      return (
        combined.includes('chrome-extension://') ||
        combined.includes('moz-extension://') ||
        combined.includes('safari-extension://') ||
        combined.includes('nkbihfbeogaeaoehlefnkodbefgpgknn') ||
        combined.includes('scripts/inpage.js') ||
        combined.includes('failed to connect to metamask')
      );
    };

    const onError = (ev: ErrorEvent) => {
      const src = `${ev.filename || ''} ${ev.error?.stack || ''}`;
      if (isExtensionNoise(ev.message || '', src)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    };

    const onRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev.reason;
      const msg =
        typeof reason === 'string'
          ? reason
          : reason instanceof Error
          ? reason.message
          : String((reason as { message?: string })?.message || reason || '');
      const stack =
        reason instanceof Error
          ? reason.stack || ''
          : String((reason as { stack?: string })?.stack || '');
      if (isExtensionNoise(msg, stack)) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    };

    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onRejection, true);
    return () => {
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onRejection, true);
    };
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await apiFetch<{
        user: UserProfile;
        entitlements: UserEntitlements;
        wsToken: string | null;
      }>('/api/v1/auth/me');
      applyAuthenticatedSession(res.user, res.entitlements, res.wsToken);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        clearAuthenticatedSession();
      }
    } finally {
      setLoading(false);
    }
  }, [applyAuthenticatedSession, clearAuthenticatedSession]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const res = await apiFetch<{
        user: UserProfile;
        token: string;
        entitlements: UserEntitlements;
      }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      applyAuthenticatedSession(res.user, res.entitlements, res.token);
      return res.user;
    },
    [applyAuthenticatedSession]
  );

  const registerWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      const res = await apiFetch<{
        user: UserProfile;
        token: string;
        verificationToken?: string;
        entitlements: UserEntitlements;
      }>('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
      applyAuthenticatedSession(res.user, res.entitlements, res.token);
      return { user: res.user, verificationToken: res.verificationToken };
    },
    [applyAuthenticatedSession]
  );

  const loginWithGoogle = useCallback(
    async (portal: 'student' | 'admin' = 'student') => {
      try {
        const { firebaseAuth, googleAuthProvider, signInWithPopup, signInWithRedirect } =
          await loadFirebaseAuth();
        try {
          const cred = await signInWithPopup(firebaseAuth, googleAuthProvider);
          const idToken = await cred.user.getIdToken();
          const res = await apiFetch<{
            user: UserProfile;
            token: string;
            entitlements: UserEntitlements;
          }>('/api/v1/auth/login', {
            method: 'POST',
            body: JSON.stringify({ firebaseIdToken: idToken, portal }),
          });
          applyAuthenticatedSession(res.user, res.entitlements, res.token);
          return res.user;
        } catch (err: unknown) {
          const code = (err as { code?: string })?.code || '';
          if (
            code === 'auth/popup-blocked' ||
            code === 'auth/operation-not-supported-in-this-environment'
          ) {
            const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
            if (!isInIframe) {
              if (typeof window !== 'undefined') {
                window.sessionStorage.setItem(GOOGLE_REDIRECT_FLAG_KEY, '1');
                window.sessionStorage.setItem(GOOGLE_REDIRECT_PORTAL_KEY, portal);
              }
              await signInWithRedirect(firebaseAuth, googleAuthProvider);
              throw new Error('Redirecting to Google Sign-In...');
            }
            throw new Error(
              'Google sign-in popup was blocked. Allow popups for this site in your browser and try again.'
            );
          }
          throw err;
        }
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          throw err;
        }
        throw new Error(mapFirebaseGoogleError(err));
      }
    },
    [applyAuthenticatedSession]
  );

  const loginAdminWithCode = useCallback(
    async (email: string, code: string) => {
      const res = await apiFetch<{
        user: UserProfile;
        token: string;
        entitlements: UserEntitlements;
      }>('/api/v1/auth/admin-login', {
        method: 'POST',
        body: JSON.stringify({ email, code }),
      });
      applyAuthenticatedSession(res.user, res.entitlements, res.token);
      return res.user;
    },
    [applyAuthenticatedSession]
  );

  const switchAccount = useCallback(
    async (account: SavedAccount) => {
      setInMemoryAuthToken(account.token);
      const res = await apiFetch<{
        user: UserProfile;
        entitlements: UserEntitlements;
      }>('/api/v1/auth/me', {
        headers: { Authorization: `Bearer ${account.token}` },
      });
      applyAuthenticatedSession(res.user, res.entitlements, account.token);
      clearQuerySnapshot();
      queryClient.clear();
      toast(`Switched to ${res.user.name} (${res.user.role})`, 'success');
    },
    [applyAuthenticatedSession, queryClient, toast]
  );

  const logout = useCallback(
    async (allDevices = false) => {
      await apiFetch('/api/v1/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ allDevices }),
      }).catch(() => {});
      if (user?.authProvider === 'google') {
        const { firebaseAuth, signOut } = await loadFirebaseAuth();
        await signOut(firebaseAuth).catch(() => {});
      }
      clearAuthenticatedSession();
      clearQuerySnapshot();
      setSavedAccounts([]);
      queryClient.clear();
    },
    [clearAuthenticatedSession, queryClient, user?.authProvider]
  );

  return (
    <GlobalLoadingContext.Provider
      value={{
        isNavigating,
        networkProfile,
        startNavigation,
        finishNavigation,
      }}
    >
      <AuthContext.Provider
        value={{
          user,
          entitlements,
          wsToken,
          loading,
          savedAccounts,
          refreshUser,
          loginWithEmail,
          registerWithEmail,
          loginWithGoogle,
          loginAdminWithCode,
          switchAccount,
          logout,
          toast,
        }}
      >
        <DashboardRealtimeProvider
          user={user}
          wsToken={wsToken}
          pathname={pathname}
          queryClient={queryClient}
          refreshUser={refreshUser}
          toast={toast}
        >
          {children}
        </DashboardRealtimeProvider>

        {/* Global Network-Adaptive PieBurst Page Transition Overlay */}
        <AnimatePresence>
          {isNavigating && (
            <motion.div
              key="global-pieburst-transition"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: networkProfile.tier === 'strong' ? 0.05 : 0.12 }}
              className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-3 bg-[#0E0F13]/88 px-4 pointer-events-auto"
              aria-live="polite"
            >
              <PieBurstLoader
                size={120}
                speed={networkProfile.speed}
                label={navLabel || 'Loading page'}
              />
              {navLabel && (
                <p className="text-sm font-medium text-[#F5F5F7] text-center">{navLabel}</p>
              )}
              {!networkProfile.online ? (
                <p className="text-xs text-[#F5B942] text-center max-w-xs">
                  Offline — waiting for network connection...
                </p>
              ) : networkProfile.tier === 'slow' ? (
                <p className="text-xs text-[#A0A1AD] text-center max-w-xs">
                  Slow connection detected — loading page...
                </p>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Toast notification viewport */}
        <div
          aria-live="polite"
          className="fixed bottom-20 lg:bottom-5 right-3 sm:right-5 left-3 sm:left-auto z-50 flex flex-col gap-2 sm:max-w-sm pointer-events-none"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto flex items-start gap-3 rounded-2xl bg-[#22232D] px-4 py-3 text-sm text-[#F5F5F7] shadow-2xl shadow-black/50"
            >
              {t.type === 'success' && (
                <CheckCircle2 className="w-4 h-4 text-[#35C98A] shrink-0 mt-0.5" />
              )}
              {t.type === 'error' && (
                <AlertTriangle className="w-4 h-4 text-[#F06C79] shrink-0 mt-0.5" />
              )}
              {t.type === 'info' && (
                <Info className="w-4 h-4 text-[#8B7CFF] shrink-0 mt-0.5" />
              )}
              <span className="flex-1 leading-snug">{t.message}</span>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="min-h-[28px] min-w-[28px] flex items-center justify-center rounded-lg text-[#71727F] hover:text-[#F5F5F7] hover:bg-white/5"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </AuthContext.Provider>
    </GlobalLoadingContext.Provider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            gcTime: 1000 * 60 * 15,
            refetchOnWindowFocus: false,
            refetchOnReconnect: 'always',
            networkMode: 'offlineFirst',
            retry: 1,
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ProvidersInner queryClient={queryClient}>{children}</ProvidersInner>
    </QueryClientProvider>
  );
}
