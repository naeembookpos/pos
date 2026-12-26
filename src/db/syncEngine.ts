import { useSyncExternalStore } from 'react';
import type { PosDataSnapshot } from '../context/PosContext';
import { DB } from './indexedDb';
import {
  NeonPullPayload,
  pullChangesFromNeon,
  pushOutboxOpsToNeon,
  syncSnapshotToNeon,
} from './neonSync';

export type SyncPhase = 'synced' | 'pending' | 'syncing' | 'offline' | 'error';

export type PullApplier = (delta: NeonPullPayload) => Promise<number>;

export interface SyncStatusState {
  online: boolean;
  phase: SyncPhase;
  pendingBatches: number;
  pendingOps: number;
  lastSyncedAt: string | null;
  lastPulledAt: string | null;
  lastPulledCount: number;
  lastError: string | null;
  busy: boolean;
}

interface SyncMetaRecord {
  lastSyncedAt?: string | null;
  lastPulledAt?: string | null;
  lastError?: string | null;
  seededBootstrap?: boolean;
}

const listeners = new Set<() => void>();
let snapshotGetter: (() => Partial<PosDataSnapshot>) | null = null;
let pullApplier: PullApplier | null = null;
let idbEnabled = false;
let inFlight: Promise<boolean> | null = null;
let debounceTimer: number | null = null;
let retryTimer: number | null = null;
let intervalTimer: number | null = null;
let failureCount = 0;

let state: SyncStatusState = {
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  phase: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
  pendingBatches: 0,
  pendingOps: 0,
  lastSyncedAt: null,
  lastPulledAt: null,
  lastPulledCount: 0,
  lastError: null,
  busy: false,
};

function computePhase(next: SyncStatusState): SyncPhase {
  if (!next.online) return 'offline';
  if (next.busy) return 'syncing';
  if (next.lastError && next.pendingOps > 0) return 'error';
  if (next.pendingOps > 0) return 'pending';
  if (next.lastError) return 'error';
  return 'synced';
}

function emit(patch: Partial<SyncStatusState>): void {
  const merged = { ...state, ...patch };
  merged.phase = computePhase(merged);
  state = merged;
  listeners.forEach((fn) => fn());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshotState(): SyncStatusState {
  return state;
}

function clearTimers(): void {
  if (debounceTimer !== null) {
    window.clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (retryTimer !== null) {
    window.clearTimeout(retryTimer);
    retryTimer = null;
  }
}

async function persistSyncMeta(meta: SyncMetaRecord): Promise<void> {
  if (!idbEnabled) return;
  try {
    await DB.tx(
      [{ store: 'meta', op: 'put', key: 'sync_state', value: meta }],
      { queueSync: false },
    );
  } catch {
    // ignore storage errors
  }
}

async function refreshPendingCounts(): Promise<{ batches: number; ops: number }> {
  if (!idbEnabled) {
    emit({ pendingBatches: 0, pendingOps: 0 });
    return { batches: 0, ops: 0 };
  }
  const entries = await DB.getOutbox();
  const batches = entries.length;
  const ops = entries.reduce((sum, e) => sum + (Array.isArray(e.ops) ? e.ops.length : 0), 0);
  emit({ pendingBatches: batches, pendingOps: ops });
  return { batches, ops };
}

function hasUserLocalData(snap: Partial<PosDataSnapshot> | undefined): boolean {
  if (!snap) return false;
  return (
    (snap.items?.length || 0) > 0 ||
    (snap.bills?.length || 0) > 0 ||
    (snap.purchases?.length || 0) > 0 ||
    (snap.customers?.length || 0) > 1 ||
    (snap.suppliers?.length || 0) > 1 ||
    (snap.payments?.length || 0) > 0 ||
    (snap.notes?.length || 0) > 0
  );
}

function scheduleRetry(): void {
  if (!state.online || retryTimer !== null) return;
  const delayMs = Math.min(60000, 5000 * Math.pow(2, Math.max(0, failureCount - 1)));
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    if (state.online && state.pendingOps > 0) {
      void flushOutbox();
    }
  }, delayMs);
}

function scheduleDebouncedFlush(delayMs = 1500, pullAfter = true): void {
  if (!state.online || !idbEnabled) return;
  if (debounceTimer !== null) window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(() => {
    debounceTimer = null;
    void flushOutbox({ pullAfterPush: pullAfter });
  }, delayMs);
}

/**
 * Run a push-then-pull sync cycle:
 * 1. Push any queued IndexedDB outbox changes to Neon SQL.
 * 2. When outbox is empty, pull remote changes from Neon SQL since `lastPulledAt` and merge cleanly.
 */
export function flushOutbox(opts?: {
  forceFullSnapshot?: boolean;
  forceFullPull?: boolean;
  pullAfterPush?: boolean;
  silent?: boolean;
}): Promise<boolean> {
  if (inFlight) return inFlight;

  inFlight = (async () => {
    if (!idbEnabled && !opts?.forceFullSnapshot && !opts?.forceFullPull) {
      return false;
    }

    if (!navigator.onLine) {
      emit({ online: false, busy: false });
      return false;
    }

    clearTimers();
    emit({ online: true, busy: true, lastError: null });

    try {
      const prevMeta = idbEnabled
        ? await DB.get<SyncMetaRecord>('meta', 'sync_state').catch(() => undefined)
        : undefined;
      let lastSynced = state.lastSyncedAt || prevMeta?.lastSyncedAt || null;
      let lastPulled = state.lastPulledAt || prevMeta?.lastPulledAt || null;
      let pushedAnything = false;

      if (idbEnabled) {
        const entries = await DB.getOutbox();
        if (entries.length > 0) {
          pushedAnything = true;
          for (const entry of entries) {
            if (!navigator.onLine) {
              throw new Error('Offline');
            }
            const res = await pushOutboxOpsToNeon(entry.ops);
            lastSynced = res.syncedAt;
            if (entry.id !== undefined) {
              await DB.deleteOutboxIds([entry.id]);
            }
            await refreshPendingCounts();
          }
        }
      }

      const snap = snapshotGetter ? snapshotGetter() : undefined;
      let shouldPushFull = !!opts?.forceFullSnapshot;

      if (!shouldPushFull && idbEnabled && snap) {
        if (!prevMeta?.seededBootstrap && !prevMeta?.lastSyncedAt && hasUserLocalData(snap)) {
          shouldPushFull = true;
        }
      }

      if (shouldPushFull && snap) {
        pushedAnything = true;
        const res = await syncSnapshotToNeon(snap);
        lastSynced = res.syncedAt;
        if (idbEnabled) await DB.clearOutbox();
      }

      let appliedCount = state.lastPulledCount;
      const shouldPull = opts?.pullAfterPush !== false;

      if (shouldPull && navigator.onLine) {
        const remaining = idbEnabled ? await DB.getOutbox() : [];
        if (remaining.length === 0) {
          const since = opts?.forceFullPull ? null : lastPulled;
          const delta = await pullChangesFromNeon(since);
          if (pullApplier) {
            appliedCount = await pullApplier(delta);
          }
          lastPulled = delta.serverTime || new Date().toISOString();
          if (pushedAnything && !lastSynced) {
            lastSynced = lastPulled;
          }
        }
      }

      failureCount = 0;
      const doneSyncAt = lastSynced || prevMeta?.lastSyncedAt || lastPulled || new Date().toISOString();
      await persistSyncMeta({
        lastSyncedAt: doneSyncAt,
        lastPulledAt: lastPulled,
        lastError: null,
        seededBootstrap: true,
      });
      await refreshPendingCounts();
      emit({
        busy: false,
        lastSyncedAt: doneSyncAt,
        lastPulledAt: lastPulled,
        lastPulledCount: appliedCount,
        lastError: null,
      });
      return true;
    } catch (err) {
      const onlineNow = navigator.onLine;
      const msg = onlineNow ? (err instanceof Error ? err.message : String(err)) : null;
      if (onlineNow) {
        failureCount += 1;
        await persistSyncMeta({
          lastSyncedAt: state.lastSyncedAt,
          lastPulledAt: state.lastPulledAt,
          lastError: msg,
          seededBootstrap: !!state.lastSyncedAt,
        });
      }
      await refreshPendingCounts();
      emit({ online: onlineNow, busy: false, lastError: msg });
      if (onlineNow && state.pendingOps > 0) {
        scheduleRetry();
      }
      return false;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

/** Trigger an immediate manual sync cycle (push pending/snapshot, then pull remote changes). */
export function triggerManualSync(opts?: {
  fullSnapshot?: boolean;
  fullPull?: boolean;
}): Promise<boolean> {
  failureCount = 0;
  return flushOutbox({
    forceFullSnapshot: opts?.fullSnapshot,
    forceFullPull: opts?.fullPull,
    pullAfterPush: true,
  });
}

/** Initialize background push-and-pull outbox auto-sync for the mounted PosProvider. */
export function initAutoSync(
  getSnapshot: () => Partial<PosDataSnapshot>,
  useIdb: boolean,
  onPullDelta?: PullApplier,
): () => void {
  snapshotGetter = getSnapshot;
  pullApplier = onPullDelta || null;
  idbEnabled = useIdb;
  clearTimers();
  if (intervalTimer !== null) {
    window.clearInterval(intervalTimer);
    intervalTimer = null;
  }

  let disposed = false;

  const unsubscribeOutbox = DB.onOutboxChange((queuedNow) => {
    if (disposed) return;
    void refreshPendingCounts().then(({ ops }) => {
      if (disposed) return;
      if (queuedNow && ops > 0 && navigator.onLine) {
        failureCount = 0;
        scheduleDebouncedFlush(1500, true);
      }
    });
  });

  const onOnline = () => {
    emit({ online: true, lastError: null });
    failureCount = 0;
    scheduleDebouncedFlush(800, true);
  };

  const onOffline = () => {
    clearTimers();
    emit({ online: false, busy: false });
  };

  const onVisibility = () => {
    if (document.visibilityState === 'visible' && navigator.onLine && !inFlight) {
      scheduleDebouncedFlush(600, true);
    }
  };

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisibility);

  // Periodic background sync every 30s when online (flushes any outbox + pulls remote deltas)
  intervalTimer = window.setInterval(() => {
    if (navigator.onLine && !inFlight && retryTimer === null) {
      void flushOutbox({ pullAfterPush: true });
    }
  }, 30000);

  // Hydrate initial outbox counts & last sync metadata, then run initial push/pull sync
  void (async () => {
    if (!useIdb) {
      emit({ online: navigator.onLine, pendingBatches: 0, pendingOps: 0 });
      return;
    }
    const meta = await DB.get<SyncMetaRecord>('meta', 'sync_state').catch(() => undefined);
    if (disposed) return;
    const counts = await refreshPendingCounts();
    if (disposed) return;
    emit({
      online: navigator.onLine,
      lastSyncedAt: meta?.lastSyncedAt || null,
      lastPulledAt: meta?.lastPulledAt || null,
      lastError: meta?.lastError || null,
    });
    if (navigator.onLine) {
      const delay = counts.ops > 0 ? 1200 : 1000;
      scheduleDebouncedFlush(delay, true);
    }
  })();

  return () => {
    disposed = true;
    clearTimers();
    if (intervalTimer !== null) {
      window.clearInterval(intervalTimer);
      intervalTimer = null;
    }
    unsubscribeOutbox();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

/** Subscribe to live background sync status & pending outbox counts. */
export function useSyncStatus(): SyncStatusState {
  return useSyncExternalStore(subscribe, getSnapshotState, getSnapshotState);
}
