// src/lib/network-monitor.ts
'use client';

import { useEffect, useState } from 'react';

export type NetworkTier = 'strong' | 'moderate' | 'slow' | 'offline';

export interface NetworkProfile {
  tier: NetworkTier;
  online: boolean;
  /** PieBurst WebGL rate parameter: higher = faster burst, calibrated to network strength. */
  speed: number;
  /** Brief floor so transitions register smoothly on ultra-fast local/fiber routes. */
  minDisplayMs: number;
  /** Grace window for newly mounted page queries to begin fetching before settling. */
  settleGraceMs: number;
  /** Hard safety ceiling so an unresolved external query never locks the screen. */
  maxWaitMs: number;
  /** Latest smoothed round-trip latency in ms if observed from real API traffic. */
  observedRttMs: number | null;
}

interface NetworkInformationLike extends EventTarget {
  effectiveType?: 'slow-2g' | '2g' | '3g' | '4g' | string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

interface NavigatorWithConnection extends Navigator {
  connection?: NetworkInformationLike;
  mozConnection?: NetworkInformationLike;
  webkitConnection?: NetworkInformationLike;
}

let smoothedRttMs: number | null = null;
const listeners = new Set<() => void>();

function getConnection(): NetworkInformationLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as NavigatorWithConnection;
  return nav.connection || nav.mozConnection || nav.webkitConnection;
}

export function getNetworkProfile(): NetworkProfile {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (!online) {
    return {
      tier: 'offline',
      online: false,
      speed: 68,
      minDisplayMs: 90,
      settleGraceMs: 15,
      maxWaitMs: 4500,
      observedRttMs: smoothedRttMs,
    };
  }

  const conn = getConnection();
  const effectiveType = conn?.effectiveType;
  const connRtt = typeof conn?.rtt === 'number' && conn.rtt > 0 ? conn.rtt : null;
  const downlink = typeof conn?.downlink === 'number' && conn.downlink > 0 ? conn.downlink : null;
  const saveData = Boolean(conn?.saveData);

  // Blend real measured app API RTT (when available) with browser connection hints
  const effectiveRtt =
    smoothedRttMs !== null && connRtt !== null
      ? Math.round(smoothedRttMs * 0.65 + connRtt * 0.35)
      : smoothedRttMs ?? connRtt;

  let tier: NetworkTier = 'strong';
  if (
    saveData ||
    effectiveType === 'slow-2g' ||
    effectiveType === '2g' ||
    (effectiveRtt !== null && effectiveRtt >= 450) ||
    (downlink !== null && downlink < 1.2)
  ) {
    tier = 'slow';
  } else if (
    effectiveType === '3g' ||
    (effectiveRtt !== null && effectiveRtt >= 160) ||
    (downlink !== null && downlink < 4.5)
  ) {
    tier = 'moderate';
  }

  if (tier === 'slow') {
    return {
      tier,
      online: true,
      speed: 88,
      minDisplayMs: 95,
      settleGraceMs: 10,
      maxWaitMs: 4000,
      observedRttMs: effectiveRtt,
    };
  }

  if (tier === 'moderate') {
    return {
      tier,
      online: true,
      speed: 140,
      minDisplayMs: 35,
      settleGraceMs: 0,
      maxWaitMs: 3000,
      observedRttMs: effectiveRtt,
    };
  }

  return {
    tier: 'strong',
    online: true,
    speed: 220,
    minDisplayMs: 0,
    settleGraceMs: 0,
    maxWaitMs: 2200,
    observedRttMs: effectiveRtt,
  };
}

let lastNotifiedTier: NetworkTier | null = null;
let lastNotifiedOnline: boolean | null = null;

function notifyIfChanged() {
  const cur = getNetworkProfile();
  if (cur.tier === lastNotifiedTier && cur.online === lastNotifiedOnline) return;
  lastNotifiedTier = cur.tier;
  lastNotifiedOnline = cur.online;
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // Ignore subscriber failure
    }
  });
}

/** Records a real HTTP fetch duration from apiFetch so loader speed adapts genuinely to network performance. */
export function reportNetworkSample(durationMs: number, ok: boolean) {
  if (typeof window === 'undefined' || !Number.isFinite(durationMs) || durationMs < 0) return;
  const clamped = Math.min(durationMs, 15000);
  const sample = ok ? clamped : Math.max(clamped, 700);
  smoothedRttMs =
    smoothedRttMs === null ? Math.round(sample) : Math.round(smoothedRttMs * 0.6 + sample * 0.4);
  notifyIfChanged();
}

export function subscribeNetworkProfile(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const SERVER_FALLBACK_PROFILE: NetworkProfile = {
  tier: 'strong',
  online: true,
  speed: 220,
  minDisplayMs: 0,
  settleGraceMs: 0,
  maxWaitMs: 2200,
  observedRttMs: null,
};

export function useNetworkProfile(): NetworkProfile {
  const [profile, setProfile] = useState<NetworkProfile>(SERVER_FALLBACK_PROFILE);

  useEffect(() => {
    const sync = () => {
      const next = getNetworkProfile();
      lastNotifiedTier = next.tier;
      lastNotifiedOnline = next.online;
      setProfile(next);
    };
    sync();

    const unsub = subscribeNetworkProfile(sync);
    const conn = getConnection();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    conn?.addEventListener?.('change', sync);

    return () => {
      unsub();
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
      conn?.removeEventListener?.('change', sync);
    };
  }, []);

  return profile;
}
