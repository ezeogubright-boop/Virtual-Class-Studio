// src/lib/use-dashboard-ws.ts
'use client';

import { useEffect, useRef, useState } from 'react';

interface UseDashboardWebSocketOptions {
  scope: 'admin' | 'student';
  enabled: boolean;
  wsToken: string | null;
  onEvent: (event: string, payload: Record<string, unknown>) => void;
}

export function useDashboardWebSocket({
  scope,
  enabled,
  wsToken,
  onEvent,
}: UseDashboardWebSocketOptions) {
  const [wsConnected, setWsConnected] = useState(false);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const tokenQuery = wsToken ? `&token=${encodeURIComponent(wsToken)}` : '';
    const wsUrl = `${proto}//${window.location.host}/ws?scope=${scope}${tokenQuery}`;

    let ws: WebSocket | null = null;
    let heartbeat: ReturnType<typeof setInterval>;
    let reconnectTimer: ReturnType<typeof setTimeout>;
    let retryAttempt = 0;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      clearTimeout(reconnectTimer);
      clearInterval(heartbeat);

      try {
        ws = new WebSocket(wsUrl);
      } catch {
        return;
      }

      ws.onopen = () => {
        retryAttempt = 0;
        setWsConnected(true);
        heartbeat = setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ping' }));
          }
        }, 18000);
      };

      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data) as {
            event?: string;
            payload?: Record<string, unknown>;
          };
          if (!parsed?.event || parsed.event === 'pong') return;
          onEventRef.current(parsed.event, parsed.payload || {});
        } catch {
          // Ignore malformed WS frames
        }
      };

      ws.onerror = () => {
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
          ws.close();
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        clearInterval(heartbeat);
        if (!unmounted) {
          const delay = Math.min(6000, 500 * Math.pow(2, retryAttempt));
          retryAttempt = Math.min(retryAttempt + 1, 5);
          reconnectTimer = setTimeout(connect, delay);
        }
      };
    };

    const handleVisibilityOrOnline = () => {
      if (unmounted) return;
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        retryAttempt = 0;
        connect();
      } else if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event: 'ping' }));
      }
    };

    window.addEventListener('online', handleVisibilityOrOnline);
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    connect();

    return () => {
      unmounted = true;
      window.removeEventListener('online', handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      clearInterval(heartbeat);
      clearTimeout(reconnectTimer);
      setWsConnected(false);
      ws?.close();
    };
  }, [scope, enabled, wsToken]);

  return { connected: enabled && wsConnected };
}
