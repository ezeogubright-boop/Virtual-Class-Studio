// src/lib/api-client.ts
'use client';

import { reportNetworkSample } from './network-monitor';

let inMemoryToken: string | null = null;

export function setInMemoryAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;

  constructor(message: string, status: number, code?: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

const inflightGets = new Map<string, Promise<unknown>>();
const TRANSIENT_STATUSES = new Set([408, 429, 502, 503, 504]);

async function executeFetch<T>(
  url: string,
  options: RequestInit,
  method: string,
  canRetry: boolean
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');

  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const maxAttempts = canRetry ? 2 : 1;
  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const controller = new AbortController();
    const timeoutMs = options.body instanceof FormData ? 45_000 : 12_000;
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), timeoutMs)
        : null;

    let res: Response;
    try {
      res = await fetch(url, {
        ...options,
        method,
        headers,
        credentials: 'include',
        signal: options.signal ?? controller.signal,
      });
    } catch (err) {
      if (timer !== null) window.clearTimeout(timer);
      const elapsed =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
      reportNetworkSample(elapsed, false);
      lastError = err;
      if (attempt < maxAttempts - 1 && !options.signal?.aborted) {
        await new Promise((r) => setTimeout(r, 220));
        continue;
      }
      throw err;
    }

    if (timer !== null) window.clearTimeout(timer);
    const elapsed =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startedAt;
    reportNetworkSample(elapsed, res.ok);

    if (attempt < maxAttempts - 1 && TRANSIENT_STATUSES.has(res.status)) {
      await new Promise((r) => setTimeout(r, 260));
      continue;
    }

    const contentType = res.headers.get('content-type') || '';
    const payload = contentType.includes('application/json') ? await res.json() : null;

    if (!res.ok) {
      throw new ApiError(
        payload?.error || `Request failed (${res.status})`,
        res.status,
        payload?.code,
        payload || undefined
      );
    }

    return payload as T;
  }

  throw lastError instanceof Error ? lastError : new Error('Request failed.');
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isPureGet = method === 'GET' && !options.body && !options.signal && !options.headers;

  if (isPureGet) {
    const existing = inflightGets.get(url);
    if (existing) {
      return existing as Promise<T>;
    }
    const reqPromise = executeFetch<T>(url, options, method, true).finally(() => {
      inflightGets.delete(url);
    });
    inflightGets.set(url, reqPromise);
    return reqPromise;
  }

  return executeFetch<T>(url, options, method, method === 'GET');
}
