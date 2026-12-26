export interface DbOp {
  store: 'items' | 'bills' | 'customers' | 'meta' | 'purchases' | 'suppliers' | 'payments' | 'notes';
  op: 'put' | 'add' | 'delete' | 'clear';
  value?: unknown;
  key?: IDBValidKey;
}

export interface OutboxEntry {
  id?: number;
  createdAt: string;
  ops: DbOp[];
}

export interface TxOptions {
  /** Queue these operations into the persistent IndexedDB outbox for cloud sync. */
  queueSync?: boolean;
}

const INTERNAL_META_KEYS = new Set(['autobackup', 'sync_state']);
const OUTBOX_CHUNK_SIZE = 200;

function isSyncableOp(o: DbOp): boolean {
  if (o.store === 'meta' && o.key !== undefined && INTERNAL_META_KEYS.has(String(o.key))) {
    return false;
  }
  return true;
}

function chunkSyncOps(ops: DbOp[]): DbOp[][] {
  const syncable = ops.filter(isSyncableOp);
  if (!syncable.length) return [];
  const chunks: DbOp[][] = [];
  for (let i = 0; i < syncable.length; i += OUTBOX_CHUNK_SIZE) {
    chunks.push(syncable.slice(i, i + OUTBOX_CHUNK_SIZE));
  }
  return chunks;
}

class PosDatabase {
  db: IDBDatabase | null = null;
  private outboxListeners = new Set<(queuedNow: boolean) => void>();

  onOutboxChange(fn: (queuedNow: boolean) => void): () => void {
    this.outboxListeners.add(fn);
    return () => {
      this.outboxListeners.delete(fn);
    };
  }

  private notifyOutbox(queuedNow: boolean): void {
    this.outboxListeners.forEach((fn) => fn(queuedNow));
  }

  open(onBlocked?: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB not available'));
        return;
      }
      const r = indexedDB.open('nbd_pos', 5);
      r.onupgradeneeded = () => {
        const d = r.result;
        const mk = (n: string, o?: IDBObjectStoreParameters) => {
          if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, o);
        };
        mk('items', { keyPath: 'code' });
        mk('bills', { keyPath: 'no' });
        mk('customers', { keyPath: 'key' });
        mk('meta');
        mk('purchases', { keyPath: 'no' });
        mk('suppliers', { keyPath: 'key' });
        mk('payments', { keyPath: 'no' });
        mk('notes', { keyPath: 'id' });
        mk('outbox', { keyPath: 'id', autoIncrement: true });
      };
      r.onblocked = () => {
        if (onBlocked) onBlocked();
      };
      r.onsuccess = () => {
        this.db = r.result;
        resolve();
      };
      r.onerror = () => reject(r.error);
    });
  }

  all<T = unknown>(store: DbOp['store']): Promise<T[]> {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        resolve([]);
        return;
      }
      const q = this.db.transaction(store).objectStore(store).getAll();
      q.onsuccess = () => resolve((q.result as T[]) || []);
      q.onerror = () => reject(q.error);
    });
  }

  get<T = unknown>(store: DbOp['store'], key: IDBValidKey): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      if (!this.db) {
        resolve(undefined);
        return;
      }
      const q = this.db.transaction(store).objectStore(store).get(key);
      q.onsuccess = () => resolve(q.result as T | undefined);
      q.onerror = () => reject(q.error);
    });
  }

  getOutbox(): Promise<OutboxEntry[]> {
    return new Promise((resolve, reject) => {
      if (!this.db || !this.db.objectStoreNames.contains('outbox')) {
        resolve([]);
        return;
      }
      const q = this.db.transaction('outbox').objectStore('outbox').getAll();
      q.onsuccess = () => {
        const list = (q.result as OutboxEntry[]) || [];
        list.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
        resolve(list);
      };
      q.onerror = () => reject(q.error);
    });
  }

  deleteOutboxIds(ids: number[]): Promise<void> {
    if (!this.db || !ids.length || !this.db.objectStoreNames.contains('outbox')) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const t = this.db!.transaction(['outbox'], 'readwrite');
      const s = t.objectStore('outbox');
      ids.forEach((id) => s.delete(id));
      t.oncomplete = () => {
        this.notifyOutbox(false);
        resolve();
      };
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('outbox cleanup aborted'));
    });
  }

  clearOutbox(): Promise<void> {
    if (!this.db || !this.db.objectStoreNames.contains('outbox')) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const t = this.db!.transaction(['outbox'], 'readwrite');
      t.objectStore('outbox').clear();
      t.oncomplete = () => {
        this.notifyOutbox(false);
        resolve();
      };
      t.onerror = () => reject(t.error);
    });
  }

  tx(ops: DbOp[], opts?: TxOptions): Promise<void> {
    if (!this.db || !ops.length) return Promise.resolve();
    const outboxChunks =
      opts?.queueSync && this.db.objectStoreNames.contains('outbox') ? chunkSyncOps(ops) : [];
    return new Promise((resolve, reject) => {
      const storeSet = new Set<string>(ops.map((o) => o.store));
      if (outboxChunks.length) storeSet.add('outbox');
      const t = this.db!.transaction(Array.from(storeSet), 'readwrite');
      ops.forEach((o) => {
        const s = t.objectStore(o.store);
        if (o.op === 'put') {
          if (o.key !== undefined) s.put(o.value, o.key);
          else s.put(o.value);
        } else if (o.op === 'add') {
          s.add(o.value);
        } else if (o.op === 'delete') {
          s.delete(o.key!);
        } else if (o.op === 'clear') {
          s.clear();
        }
      });
      if (outboxChunks.length) {
        const ob = t.objectStore('outbox');
        const createdAt = new Date().toISOString();
        outboxChunks.forEach((chunk) => {
          ob.add({ createdAt, ops: chunk });
        });
      }
      t.oncomplete = () => {
        if (outboxChunks.length) this.notifyOutbox(true);
        resolve();
      };
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('save was cancelled'));
    });
  }
}

export const DB = new PosDatabase();
