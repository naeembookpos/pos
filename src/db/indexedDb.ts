export interface DbOp {
  store: 'items' | 'bills' | 'customers' | 'meta' | 'purchases' | 'suppliers' | 'payments' | 'notes';
  op: 'put' | 'add' | 'delete' | 'clear';
  value?: unknown;
  key?: IDBValidKey;
}

class PosDatabase {
  db: IDBDatabase | null = null;

  open(onBlocked?: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB not available'));
        return;
      }
      const r = indexedDB.open('nbd_pos', 4);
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

  tx(ops: DbOp[]): Promise<void> {
    if (!this.db || !ops.length) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const stores = Array.from(new Set(ops.map((o) => o.store)));
      const t = this.db!.transaction(stores, 'readwrite');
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
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('save was cancelled'));
    });
  }
}

export const DB = new PosDatabase();
