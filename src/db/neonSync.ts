import type { PosDataSnapshot } from '../context/PosContext';
import type { DbOp } from './indexedDb';

const API_BASE_KEY = 'nbd_api_base';

export function getApiBaseUrl(): string {
  try {
    const saved = localStorage.getItem(API_BASE_KEY);
    if (saved && saved.trim()) return saved.trim().replace(/\/+$/, '');
  } catch {
    // ignore storage blocked
  }
  const envBase = (import.meta.env.VITE_API_BASE as string | undefined) || '';
  return envBase.trim().replace(/\/+$/, '');
}

export function setApiBaseUrl(url: string): string {
  const clean = url.trim().replace(/\/+$/, '');
  try {
    if (clean) localStorage.setItem(API_BASE_KEY, clean);
    else localStorage.removeItem(API_BASE_KEY);
  } catch {
    // ignore storage blocked
  }
  return clean;
}

export function apiUrl(route: string): string {
  const base = getApiBaseUrl();
  if (!base) return route;
  return route.startsWith('/') ? `${base}${route}` : `${base}/${route}`;
}

export interface NeonHealthResponse {
  ok: boolean;
  db?: string;
  server_time?: string;
  counts?: {
    items: number;
    bills: number;
    purchases: number;
    customers: number;
    suppliers: number;
  };
  error?: string;
}

export interface SyncDeleteTombstone {
  store: string;
  key: string;
}

export interface NeonPullPayload extends Partial<PosDataSnapshot> {
  ok: boolean;
  full: boolean;
  serverTime: string;
  deletes?: SyncDeleteTombstone[];
}

async function fetchJsonWithTimeout<T>(url: string, init: RequestInit, timeoutMs: number): Promise<T> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  const fullUrl = apiUrl(url);
  try {
    const res = await fetch(fullUrl, { ...init, signal: ctrl.signal });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json') && !ct.includes('json')) {
      const targetHint = getApiBaseUrl() || 'local /api proxy';
      throw new Error(
        `API unreachable at ${targetHint} (HTTP ${res.status}). Start "npm run api" or set Cloud API URL in Help › About.`,
      );
    }
    const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out — API slow or unreachable');
    }
    if (err instanceof TypeError) {
      throw new Error('Cannot connect to API server (is "npm run api" running?)');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkNeonHealth(): Promise<NeonHealthResponse> {
  return fetchJsonWithTimeout<NeonHealthResponse>('/api/health', { method: 'GET' }, 8000);
}

export async function pushOutboxOpsToNeon(
  ops: DbOp[],
): Promise<{ ok: boolean; applied: number; syncedAt: string }> {
  const data = await fetchJsonWithTimeout<{
    ok?: boolean;
    applied?: number;
    syncedAt?: string;
    error?: string;
  }>(
    '/api/sync/ops',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ops }),
    },
    45000,
  );
  if (!data.ok) throw new Error(data.error || 'Sync failed');
  return {
    ok: true,
    applied: Number(data.applied || ops.length),
    syncedAt: data.syncedAt || new Date().toISOString(),
  };
}

export async function syncSnapshotToNeon(
  snapshot: Partial<PosDataSnapshot>,
): Promise<{ ok: boolean; syncedAt: string }> {
  const data = await fetchJsonWithTimeout<{ ok?: boolean; syncedAt?: string; error?: string }>(
    '/api/sync/push',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(snapshot),
    },
    90000,
  );
  if (!data.ok) throw new Error(data.error || 'Sync failed');
  return { ok: true, syncedAt: data.syncedAt || new Date().toISOString() };
}

export async function pullChangesFromNeon(since?: string | null): Promise<NeonPullPayload> {
  const q = since ? `?since=${encodeURIComponent(since)}` : '';
  const data = await fetchJsonWithTimeout<NeonPullPayload>(
    `/api/sync/pull${q}`,
    { method: 'GET' },
    45000,
  );
  if (!data.ok) throw new Error('Pull sync failed');
  return data;
}
