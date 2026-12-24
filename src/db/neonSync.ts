import type { PosDataSnapshot } from '../context/PosContext';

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

export async function checkNeonHealth(): Promise<NeonHealthResponse> {
  const res = await fetch('/api/health');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as NeonHealthResponse;
}

export async function syncSnapshotToNeon(snapshot: Partial<PosDataSnapshot>): Promise<{ ok: boolean; syncedAt?: string }> {
  const res = await fetch('/api/sync/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  });
  const data = (await res.json()) as { ok?: boolean; syncedAt?: string; error?: string };
  if (!res.ok || !data.ok) throw new Error(data.error || `Sync error ${res.status}`);
  return { ok: true, syncedAt: data.syncedAt };
}
