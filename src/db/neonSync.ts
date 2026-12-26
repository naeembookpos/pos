import type { PosDataSnapshot } from '../context/PosContext';
import type { DbOp } from './indexedDb';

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
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const data = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function checkNeonHealth(): Promise<NeonHealthResponse> {
  return fetchJsonWithTimeout<NeonHealthResponse>('/api/health', { method: 'GET' }, 4500);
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
    18000,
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
    30000,
  );
  if (!data.ok) throw new Error(data.error || 'Sync failed');
  return { ok: true, syncedAt: data.syncedAt || new Date().toISOString() };
}

export async function pullChangesFromNeon(since?: string | null): Promise<NeonPullPayload> {
  const q = since ? `?since=${encodeURIComponent(since)}` : '';
  const data = await fetchJsonWithTimeout<NeonPullPayload>(
    `/api/sync/pull${q}`,
    { method: 'GET' },
    25000,
  );
  if (!data.ok) throw new Error('Pull sync failed');
  return data;
}
