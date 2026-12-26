import type { PosDataSnapshot } from '../context/PosContext';
import { CASH_KEY, GENERAL_KEY } from '../utils/posCalculations';
import type {
  Bill,
  BillPayment,
  CashRecEntry,
  Customer,
  CustReceipt,
  Item,
  Kit,
  ListsData,
  OrderBookEntry,
  Purchase,
  SalesmanInfo,
  StockAdjEntry,
  Supplier,
  SupplierVoucher,
  Syllabus,
  WhStockEntry,
} from '../types/pos';
import { DB, DbOp } from './indexedDb';
import type { NeonPullPayload } from './neonSync';

function voucherNoteKey(v: { id?: string; kind?: string; no: number }): string {
  if (v.id) return String(v.id);
  const tag = v.kind === 'debit' ? 'DN' : v.kind === 'credit' ? 'CN' : String(v.kind || 'N');
  return `${tag}-${v.no}`;
}

function unionStringArray(cur: string[], inc: string[] | undefined): string[] {
  if (!Array.isArray(inc) || inc.length === 0) return cur;
  const seen = new Set(cur.map((s) => s.toLowerCase()));
  const out = cur.slice();
  for (const raw of inc) {
    const clean = String(raw || '').trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function mergeLists(cur: ListsData, inc: ListsData): ListsData {
  const smMap = new Map<string, SalesmanInfo>();
  (cur.smInfo || []).forEach((s) => {
    if (s?.name) smMap.set(s.name.toLowerCase(), s);
  });
  (inc.smInfo || []).forEach((s) => {
    if (s?.name) smMap.set(s.name.toLowerCase(), s);
  });
  return {
    company: unionStringArray(cur.company || [], inc.company),
    group: unionStringArray(cur.group || [], inc.group),
    category: unionStringArray(cur.category || [], inc.category),
    type: unionStringArray(cur.type || [], inc.type),
    salesman: unionStringArray(cur.salesman || [], inc.salesman),
    city: unionStringArray(cur.city || [], inc.city),
    town: unionStringArray(cur.town || [], inc.town),
    custType: unionStringArray(cur.custType || [], inc.custType),
    smInfo: Array.from(smMap.values()),
  };
}

function mergeKeyedList<T>(
  curr: T[],
  incoming: T[] | undefined,
  cleared: boolean,
  deletedKeys: Set<string>,
  keyFn: (item: T) => string,
  sortFn?: (a: T, b: T) => number,
): { next: T[]; changed: boolean; applied: number } {
  const hasIncoming = Array.isArray(incoming) && incoming.length > 0;
  if (!cleared && !hasIncoming && deletedKeys.size === 0) {
    return { next: curr, changed: false, applied: 0 };
  }
  const map = new Map<string, T>();
  if (!cleared) {
    for (const item of curr) map.set(keyFn(item), item);
  }
  let applied = 0;
  for (const dk of deletedKeys) {
    if (map.delete(dk)) applied += 1;
  }
  if (hasIncoming) {
    for (const item of incoming!) {
      map.set(keyFn(item), item);
      applied += 1;
    }
  }
  const next = Array.from(map.values());
  if (sortFn) next.sort(sortFn);
  const changed = cleared || applied > 0;
  return { next, changed, applied };
}

function mergeLedgerObject(
  cur: Record<string, unknown> | null,
  inc: Record<string, unknown>,
): Record<string, unknown> {
  const c = cur && typeof cur === 'object' ? cur : {};
  const mergeArr = (aKey: string, idKey: string) => {
    const cArr = Array.isArray(c[aKey]) ? (c[aKey] as Record<string, unknown>[]) : [];
    const iArr = Array.isArray(inc[aKey]) ? (inc[aKey] as Record<string, unknown>[]) : [];
    const m = new Map<string, Record<string, unknown>>();
    cArr.forEach((x) => {
      if (x && x[idKey] != null) m.set(String(x[idKey]), x);
    });
    iArr.forEach((x) => {
      if (x && x[idKey] != null) m.set(String(x[idKey]), x);
    });
    return Array.from(m.values());
  };
  return {
    ...c,
    ...inc,
    acc: mergeArr('acc', 'id'),
    atx: mergeArr('atx', 'ref'),
    sl: mergeArr('sl', 'id'),
    exp: mergeArr('exp', 'id'),
    sal: mergeArr('sal', 'id'),
    wrk: mergeArr('wrk', 'id'),
    cats: unionStringArray(
      Array.isArray(c.cats) ? (c.cats as string[]) : [],
      Array.isArray(inc.cats) ? (inc.cats as string[]) : [],
    ),
  };
}

/**
 * Merge a Neon pull delta payload into the live POS snapshot and persist to IndexedDB
 * without re-queuing changes back into the outbox.
 */
export async function applyPullDelta(
  delta: NeonPullPayload,
  current: PosDataSnapshot,
  useIdb: boolean,
): Promise<{ patch: Partial<PosDataSnapshot>; dbOpsCount: number; appliedCount: number }> {
  const patch: Partial<PosDataSnapshot> = {};
  const dbOps: DbOp[] = [];
  let appliedCount = 0;

  const delByStore = new Map<string, Set<string>>();
  const clearedStores = new Set<string>();
  for (const d of delta.deletes || []) {
    if (d.store.endsWith('.__clear__')) {
      clearedStores.add(d.store.replace('.__clear__', ''));
    } else {
      if (!delByStore.has(d.store)) delByStore.set(d.store, new Set());
      delByStore.get(d.store)!.add(String(d.key));
    }
  }

  const clearMeta = clearedStores.has('meta');

  // 1. Keyed IndexedDB Object Stores
  const custMerged = mergeKeyedList<Customer>(
    current.customers,
    delta.customers,
    clearedStores.has('customers'),
    delByStore.get('customers') || new Set(),
    (c) => c.key,
  );
  if (custMerged.changed) {
    if (clearedStores.has('customers') && !custMerged.next.some((c) => c.key === CASH_KEY)) {
      const cash = current.customers.find((c) => c.key === CASH_KEY);
      if (cash) custMerged.next.unshift(cash);
    }
    patch.customers = custMerged.next;
    appliedCount += custMerged.applied;
    if (clearedStores.has('customers')) {
      dbOps.push({ store: 'customers', op: 'clear' });
      custMerged.next.forEach((v) => dbOps.push({ store: 'customers', op: 'put', value: v }));
    } else {
      (delByStore.get('customers') || new Set()).forEach((k) =>
        dbOps.push({ store: 'customers', op: 'delete', key: k }),
      );
      (delta.customers || []).forEach((v) => dbOps.push({ store: 'customers', op: 'put', value: v }));
    }
  }

  const supMerged = mergeKeyedList<Supplier>(
    current.suppliers,
    delta.suppliers,
    clearedStores.has('suppliers'),
    delByStore.get('suppliers') || new Set(),
    (s) => s.key,
  );
  if (supMerged.changed) {
    if (clearedStores.has('suppliers') && !supMerged.next.some((s) => s.key === GENERAL_KEY)) {
      const gen = current.suppliers.find((s) => s.key === GENERAL_KEY);
      if (gen) supMerged.next.unshift(gen);
    }
    patch.suppliers = supMerged.next;
    appliedCount += supMerged.applied;
    if (clearedStores.has('suppliers')) {
      dbOps.push({ store: 'suppliers', op: 'clear' });
      supMerged.next.forEach((v) => dbOps.push({ store: 'suppliers', op: 'put', value: v }));
    } else {
      (delByStore.get('suppliers') || new Set()).forEach((k) =>
        dbOps.push({ store: 'suppliers', op: 'delete', key: k }),
      );
      (delta.suppliers || []).forEach((v) => dbOps.push({ store: 'suppliers', op: 'put', value: v }));
    }
  }

  const itemsMerged = mergeKeyedList<Item>(
    current.items,
    delta.items,
    clearedStores.has('items'),
    delByStore.get('items') || new Set(),
    (it) => String(it.code),
    (a, b) => (+a.code || 0) - (+b.code || 0),
  );
  if (itemsMerged.changed) {
    patch.items = itemsMerged.next;
    appliedCount += itemsMerged.applied;
    if (clearedStores.has('items')) {
      dbOps.push({ store: 'items', op: 'clear' });
      itemsMerged.next.forEach((v) => dbOps.push({ store: 'items', op: 'put', value: v }));
    } else {
      (delByStore.get('items') || new Set()).forEach((k) =>
        dbOps.push({ store: 'items', op: 'delete', key: Number(k) }),
      );
      (delta.items || []).forEach((v) => dbOps.push({ store: 'items', op: 'put', value: v }));
    }
  }

  const billsMerged = mergeKeyedList<Bill>(
    current.bills,
    delta.bills,
    clearedStores.has('bills'),
    delByStore.get('bills') || new Set(),
    (b) => String(b.no),
    (a, b) => (+a.no || 0) - (+b.no || 0),
  );
  if (billsMerged.changed) {
    patch.bills = billsMerged.next;
    appliedCount += billsMerged.applied;
    if (clearedStores.has('bills')) {
      dbOps.push({ store: 'bills', op: 'clear' });
      billsMerged.next.forEach((v) => dbOps.push({ store: 'bills', op: 'put', value: v }));
    } else {
      (delByStore.get('bills') || new Set()).forEach((k) =>
        dbOps.push({ store: 'bills', op: 'delete', key: Number(k) }),
      );
      (delta.bills || []).forEach((v) => dbOps.push({ store: 'bills', op: 'put', value: v }));
    }
  }

  const purMerged = mergeKeyedList<Purchase>(
    current.purchases,
    delta.purchases,
    clearedStores.has('purchases'),
    delByStore.get('purchases') || new Set(),
    (p) => String(p.no),
    (a, b) => (+a.no || 0) - (+b.no || 0),
  );
  if (purMerged.changed) {
    patch.purchases = purMerged.next;
    appliedCount += purMerged.applied;
    if (clearedStores.has('purchases')) {
      dbOps.push({ store: 'purchases', op: 'clear' });
      purMerged.next.forEach((v) => dbOps.push({ store: 'purchases', op: 'put', value: v }));
    } else {
      (delByStore.get('purchases') || new Set()).forEach((k) =>
        dbOps.push({ store: 'purchases', op: 'delete', key: Number(k) }),
      );
      (delta.purchases || []).forEach((v) => dbOps.push({ store: 'purchases', op: 'put', value: v }));
    }
  }

  const payMerged = mergeKeyedList<SupplierVoucher>(
    current.payments,
    delta.payments,
    clearedStores.has('payments'),
    delByStore.get('payments') || new Set(),
    (p) => String(p.no),
    (a, b) => (+a.no || 0) - (+b.no || 0),
  );
  if (payMerged.changed) {
    patch.payments = payMerged.next;
    appliedCount += payMerged.applied;
    if (clearedStores.has('payments')) {
      dbOps.push({ store: 'payments', op: 'clear' });
      payMerged.next.forEach((v) => dbOps.push({ store: 'payments', op: 'put', value: v }));
    } else {
      (delByStore.get('payments') || new Set()).forEach((k) =>
        dbOps.push({ store: 'payments', op: 'delete', key: Number(k) }),
      );
      (delta.payments || []).forEach((v) => dbOps.push({ store: 'payments', op: 'put', value: v }));
    }
  }

  const noteMerged = mergeKeyedList<SupplierVoucher>(
    current.notes,
    delta.notes,
    clearedStores.has('notes'),
    delByStore.get('notes') || new Set(),
    voucherNoteKey,
  );
  if (noteMerged.changed) {
    patch.notes = noteMerged.next;
    appliedCount += noteMerged.applied;
    if (clearedStores.has('notes')) {
      dbOps.push({ store: 'notes', op: 'clear' });
      noteMerged.next.forEach((v) => dbOps.push({ store: 'notes', op: 'put', value: v }));
    } else {
      (delByStore.get('notes') || new Set()).forEach((k) =>
        dbOps.push({ store: 'notes', op: 'delete', key: k }),
      );
      (delta.notes || []).forEach((v) => dbOps.push({ store: 'notes', op: 'put', value: v }));
    }
  }

  // 2. Meta Array Collections (union-merged so multi-counter work never clobbers)
  const bpMerged = mergeKeyedList<BillPayment>(
    current.billPays,
    delta.billPays,
    clearedStores.has('bills') || clearMeta,
    new Set(),
    (bp) => String(bp.no),
  );
  if (bpMerged.changed) {
    patch.billPays = bpMerged.next;
    appliedCount += bpMerged.applied;
    dbOps.push({ store: 'meta', op: 'put', key: 'billpay', value: bpMerged.next });
  }

  const recMerged = mergeKeyedList<CustReceipt>(
    current.receipts,
    delta.receipts,
    clearMeta,
    new Set(),
    (r) => String(r.no),
  );
  if (recMerged.changed) {
    patch.receipts = recMerged.next;
    appliedCount += recMerged.applied;
    dbOps.push({ store: 'meta', op: 'put', key: 'custreceipts', value: recMerged.next });
  }

  const cnMerged = mergeKeyedList<CustReceipt>(
    current.custNotes,
    delta.custNotes,
    clearMeta,
    new Set(),
    voucherNoteKey,
  );
  if (cnMerged.changed) {
    patch.custNotes = cnMerged.next;
    appliedCount += cnMerged.applied;
    dbOps.push({ store: 'meta', op: 'put', key: 'custnotes', value: cnMerged.next });
  }

  const kitMerged = mergeKeyedList<Kit>(
    current.kits,
    delta.kits,
    clearMeta,
    new Set(),
    (k) => k.id,
  );
  if (kitMerged.changed) {
    patch.kits = kitMerged.next;
    appliedCount += kitMerged.applied;
    dbOps.push({ store: 'meta', op: 'put', key: 'kits', value: kitMerged.next });
  }

  const sylMerged = mergeKeyedList<Syllabus>(
    current.syllabi,
    delta.syllabi,
    clearMeta,
    new Set(),
    (s) => s.id,
  );
  if (sylMerged.changed) {
    patch.syllabi = sylMerged.next;
    appliedCount += sylMerged.applied;
    dbOps.push({ store: 'meta', op: 'put', key: 'syllabi', value: sylMerged.next });
  }

  const obMerged = mergeKeyedList<OrderBookEntry>(
    current.orderBook,
    delta.orderBook,
    clearMeta,
    new Set(),
    (o) => o.id,
  );
  if (obMerged.changed) {
    patch.orderBook = obMerged.next;
    appliedCount += obMerged.applied;
    dbOps.push({ store: 'meta', op: 'put', key: 'orderbook', value: obMerged.next });
  }

  const saMerged = mergeKeyedList<StockAdjEntry>(
    current.stockAdj,
    delta.stockAdj,
    clearMeta,
    new Set(),
    (a) => a.id,
  );
  if (saMerged.changed) {
    patch.stockAdj = saMerged.next;
    appliedCount += saMerged.applied;
    dbOps.push({ store: 'meta', op: 'put', key: 'stockadj', value: saMerged.next });
  }

  const whMerged = mergeKeyedList<WhStockEntry>(
    current.whStock,
    delta.whStock,
    clearMeta,
    new Set(),
    (w) => w.id,
  );
  if (whMerged.changed) {
    patch.whStock = whMerged.next;
    appliedCount += whMerged.applied;
    dbOps.push({ store: 'meta', op: 'put', key: 'whstock', value: whMerged.next });
  }

  const crMerged = mergeKeyedList<CashRecEntry>(
    current.cashRec,
    delta.cashRec,
    clearMeta,
    new Set(),
    (c) => String(c.id),
  );
  if (crMerged.changed) {
    patch.cashRec = crMerged.next;
    appliedCount += crMerged.applied;
    dbOps.push({ store: 'meta', op: 'put', key: 'cashrec', value: crMerged.next });
  }

  // 3. Structured Meta Objects
  if (delta.recTargets && Object.keys(delta.recTargets).length > 0) {
    const merged: Record<string, Record<string, number>> = { ...(clearMeta ? {} : current.recTargets) };
    for (const [m, map] of Object.entries(delta.recTargets)) {
      merged[m] = { ...(merged[m] || {}), ...map };
    }
    patch.recTargets = merged;
    appliedCount += 1;
    dbOps.push({ store: 'meta', op: 'put', key: 'rectargets', value: merged });
  }

  if (delta.lists) {
    const nextLists = mergeLists(current.lists, delta.lists);
    if (JSON.stringify(nextLists) !== JSON.stringify(current.lists)) {
      patch.lists = nextLists;
      appliedCount += 1;
      dbOps.push({ store: 'meta', op: 'put', key: 'lists', value: nextLists });
    }
  }

  if (delta.ledger && typeof delta.ledger === 'object') {
    const nextLedger = mergeLedgerObject(clearMeta ? null : current.ledger, delta.ledger);
    if (JSON.stringify(nextLedger) !== JSON.stringify(current.ledger)) {
      patch.ledger = nextLedger;
      appliedCount += 1;
      dbOps.push({ store: 'meta', op: 'put', key: 'ledger', value: nextLedger });
    }
  }

  if (delta.auth && JSON.stringify(delta.auth) !== JSON.stringify(current.auth)) {
    patch.auth = delta.auth;
    appliedCount += 1;
    dbOps.push({ store: 'meta', op: 'put', key: 'auth', value: delta.auth });
  }

  if (delta.users && JSON.stringify(delta.users) !== JSON.stringify(current.users)) {
    patch.users = delta.users;
    appliedCount += 1;
    dbOps.push({ store: 'meta', op: 'put', key: 'users', value: delta.users });
  }

  if (delta.prn && JSON.stringify(delta.prn) !== JSON.stringify(current.prn)) {
    patch.prn = delta.prn;
    appliedCount += 1;
    dbOps.push({ store: 'meta', op: 'put', key: 'printer', value: delta.prn });
  }

  if (delta.cashRecLists && JSON.stringify(delta.cashRecLists) !== JSON.stringify(current.cashRecLists)) {
    patch.cashRecLists = delta.cashRecLists;
    appliedCount += 1;
    dbOps.push({ store: 'meta', op: 'put', key: 'cashreclists', value: delta.cashRecLists });
  }

  if (delta.billAlias && JSON.stringify(delta.billAlias) !== JSON.stringify(current.billAlias)) {
    patch.billAlias = delta.billAlias;
    appliedCount += 1;
    dbOps.push({ store: 'meta', op: 'put', key: 'billalias', value: delta.billAlias });
  }

  if (useIdb && dbOps.length > 0) {
    await DB.tx(dbOps, { queueSync: false });
  }

  return { patch, dbOpsCount: dbOps.length, appliedCount };
}
