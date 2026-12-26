import {
  Bill,
  BillPayment,
  Customer,
  CustReceipt,
  Item,
  ItemSlab,
  Purchase,
  StockAdjEntry,
  StockAdjLine,
  Supplier,
  SupplierVoucher,
} from '../types/pos';
import {
  CASH_CUSTOMER,
  FIRST_BILL_NO,
  FIRST_ITEM_CODE,
  FIRST_PAYMENT_NO,
  FIRST_PURCHASE_NO,
  GENERAL_SUPPLIER,
} from '../constants/storeConfig';
import { custKey, round2, todayISO, toNum } from './format';
import { nextTerminalSeq } from './terminal';

export const GENERAL_KEY = custKey(GENERAL_SUPPLIER.name);
export const CASH_KEY = custKey(CASH_CUSTOMER.name);

export const costOf = (it: Item | null | undefined): number => {
  if (!it) return 0;
  const c = toNum(it.cost);
  return c !== null ? c : toNum(it.pp) || 0;
};

export const cartonOf = (it: Item | null | undefined): number =>
  Math.max(1, toNum(it && it.cartonQty) || 1);

export const printRateOf = (it: Item | null | undefined): number => {
  const c = toNum(it && it.companyRate);
  return c !== null && c > 0 ? c : toNum(it && it.rp) || 0;
};

export const tradeRateOf = (it: Item | null | undefined): number => {
  const wp = toNum(it && it.wp);
  const tp = toNum(it && it.tp);
  return wp !== null && wp > 0 ? wp : tp !== null ? tp : toNum(it && it.rp) || 0;
};

export const adjEffect = (a: StockAdjEntry, l: StockAdjLine): number =>
  a.type === 'in' ? +l.qty! || 0 : a.type === 'out' ? -(+l.qty! || 0) : +l.diff! || 0;

export const retailCust = (b: Bill): string =>
  b.custKey != null ? b.custKey : custKey(b.name);

export const retailOwn = (b: Bill, customers: Customer[]): boolean =>
  b.kind === 'retail' &&
  (b.custKey != null
    ? !!b.custKey
    : customers.some((c) => c.key === custKey(b.name) && c.key !== CASH_KEY));

export const isCreditBill = (b: Bill, customers: Customer[]): boolean =>
  b.kind === 'trade'
    ? custKey(b.customer) !== CASH_KEY
    : b.saleType === 'Credit Sale' && retailOwn(b, customers);

export const showsBalance = (b: Bill, customers: Customer[]): boolean =>
  b.kind === 'trade' ? custKey(b.customer) !== CASH_KEY : retailOwn(b, customers);

export const isSaleBill = (b: Bill): boolean =>
  (b.kind === 'retail' || b.kind === 'trade') && !b.isReturn;

export const billCust = (b: Bill): string =>
  (b.kind === 'trade' ? b.customer : b.name) || '';

export const billTypeLabel = (b: Bill): string =>
  (b.kind === 'trade' ? 'Trade' : 'Retail') + (b.isReturn ? ' Return' : '');

export const billOfCustomer = (b: Bill, key: string): boolean =>
  (b.kind === 'trade' ? custKey(b.customer) : retailCust(b)) === key;

export const billCost = (b: Bill, itemMap: Map<number, Item>): number =>
  b.lines.reduce(
    (a, l) => a + (+l.qty || 0) * (l.cost != null ? +l.cost : costOf(itemMap.get(+l.code))),
    0
  );

export function dayNoOf(b: Bill, bills: Bill[]): number {
  if (b.dayNo) return b.dayNo;
  return (
    bills.filter((x) => x.date === b.date && (+x.no || 0) <= (+b.no || 0)).length || 1
  );
}

export function nextDayNo(bills: Bill[]): number {
  const t = todayISO();
  return (
    bills.reduce((m, b) => (b.date === t ? Math.max(m, dayNoOf(b, bills)) : m), 0) + 1
  );
}

export const nextCode = (items: Item[]): number =>
  nextTerminalSeq(items.map((it) => +it.code || 0), FIRST_ITEM_CODE);

export const nextBillNo = (bills: Bill[]): number =>
  nextTerminalSeq(bills.map((b) => +b.no || 0), FIRST_BILL_NO);

export const nextNoteNo = (notes: SupplierVoucher[], kind: string): number =>
  nextTerminalSeq(
    notes.filter((n) => n.kind === kind).map((b) => +b.no || 0),
    1,
  );

export const nextPaymentNo = (payments: SupplierVoucher[]): number =>
  nextTerminalSeq(payments.map((b) => +b.no || 0), FIRST_PAYMENT_NO);

export const nextPurchaseNo = (purchases: Purchase[], suppliers: Supplier[]): number => {
  const nums: number[] = purchases.map((b) => +b.no || 0);
  suppliers.forEach((x) => {
    (x.history || []).forEach((h) => {
      if (h[1] === 'E') nums.push(+h[2] || 0);
    });
  });
  return nextTerminalSeq(nums, FIRST_PURCHASE_NO);
};

export const nextOrderNo = (orderBook: { no: number }[]): number =>
  nextTerminalSeq(orderBook.map((o) => +o.no || 0), 1);

export function searchItemsList(items: Item[], q: string, limit = 20): Item[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const words = s.split(/\s+/);
  const exact = items.filter(
    (it) =>
      String(it.code) === s ||
      (it.barcodes || []).some((b) => b && b.toLowerCase() === s)
  );
  const rest = items
    .filter(
      (it) =>
        !exact.includes(it) &&
        words.every(
          (wd) =>
            (it.itemName || '').toLowerCase().includes(wd) ||
            String(it.code).startsWith(wd)
        )
    )
    .sort((a, b) => (a.itemName || '').localeCompare(b.itemName || ''));
  return exact.concat(rest).slice(0, limit);
}

export function exactItemMatch(items: Item[], q: string): Item | null {
  const s = q.trim().toLowerCase();
  if (!s) return null;
  return (
    items.find((it) => String(it.code) === s) ||
    items.find((it) => (it.barcodes || []).some((b) => b && b.toLowerCase() === s)) ||
    null
  );
}

export function barcodeQty(it: Item | null | undefined, q: string): number {
  const s = String(q || '').trim().toLowerCase();
  if (!it || !s || String(it.code) === s) return 1;
  const i = (it.barcodes || []).findIndex((b) => b && b.toLowerCase() === s);
  if (i < 0) return 1;
  const n = toNum((it.barcodeQtys || [])[i]);
  return n !== null && n > 0 ? n : 1;
}

export function slabPick(
  slabs: ItemSlab[] | undefined,
  qty: number,
  fn?: (s: ItemSlab) => void
): { rate?: number; disc?: number } | null {
  let best: ItemSlab | null = null;
  let bestQ = 0;
  (slabs || []).forEach((s) => {
    const sq = toNum(s && s.qty);
    if (sq !== null && sq > 0 && qty >= sq && sq > bestQ) {
      best = s;
      bestQ = sq;
    }
  });
  if (!best) return null;
  const picked = best as ItemSlab;
  if (fn) fn(picked);
  const r = toNum(picked.rate);
  const d = toNum(picked.disc);
  return {
    ...(r !== null ? { rate: r } : {}),
    ...(d !== null ? { disc: d } : {}),
  };
}

export interface CustomerEntry {
  date: string;
  at: string;
  type: string;
  ref: string;
  desc: string;
  dr: number;
  cr: number;
  bill?: Bill;
  voucher?: CustReceipt;
}

export function computeCustomerEntries(
  key: string,
  bills: Bill[],
  billPays: BillPayment[],
  receipts: CustReceipt[],
  custNotes: CustReceipt[]
): CustomerEntry[] {
  const out: CustomerEntry[] = [];
  const itemsLabel = (b: Bill) =>
    b.lines.length + (b.lines.length === 1 ? ' item' : ' items');
  const payMap = new Map(billPays.map((p) => [p.no, p]));

  bills.forEach((b) => {
    if (!billOfCustomer(b, key) || (b.kind === 'retail' && key === CASH_KEY)) return;
    const n = +b.net || 0;
    const at = b.createdAt || b.date;
    if (b.kind === 'trade') {
      out.push({
        date: b.date,
        at,
        type: b.isReturn ? 'Trade Return' : 'Trade Sale',
        ref: 'Bill# ' + b.no,
        desc: itemsLabel(b) + (b.note ? '   ·   ' + b.note : ''),
        dr: b.isReturn ? 0 : n,
        cr: b.isReturn ? n : 0,
        bill: b,
      });
      return;
    }
    const p = payMap.get(b.no);
    out.push({
      date: b.date,
      at,
      type: b.isReturn ? 'Retail Return' : 'Retail Sale',
      ref: 'Bill# ' + b.no,
      desc: itemsLabel(b) + '   ·   ' + (b.saleType || 'Counter Sale'),
      dr: b.isReturn ? 0 : n,
      cr: b.isReturn ? n : 0,
      bill: b,
    });
    if (p) {
      out.push({
        date: p.date,
        at: p.createdAt || p.date,
        type: 'Payment',
        ref: 'Bill# ' + b.no,
        desc: 'Received by Bill Payment Slip',
        dr: 0,
        cr: +p.amount || 0,
        bill: b,
      });
    }
  });

  receipts.concat(custNotes).forEach((v) =>
    v.lines.forEach((l) => {
      if (l.key !== key) return;
      const deb = v.kind === 'debit';
      const name =
        v.kind === 'debit'
          ? 'Debit note'
          : v.kind === 'credit'
          ? 'Credit note'
          : 'Cash Receipt';
      const short = v.kind === 'debit' ? 'DN' : v.kind === 'credit' ? 'CN' : 'Receipt';
      out.push({
        date: v.date,
        at: v.createdAt || v.date,
        type: v.kind ? name : 'Cash Receipt',
        ref: short + '# ' + v.no,
        desc: [l.desc, v.ref && 'Ref# ' + v.ref].filter(Boolean).join('   ·   '),
        dr: deb ? +l.amount || 0 : 0,
        cr: deb ? 0 : +l.amount || 0,
        voucher: v,
      });
    })
  );

  return out.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.at < b.at ? -1 : a.at > b.at ? 1 : 0
  );
}

export const HIST_TYPES: Record<string, string> = {
  E: 'Old Purchase',
  F: 'Old Purchase Return',
  B: 'Old Payment',
  C: 'Old Debit Note',
  D: 'Old Credit Note',
};

export interface SupplierEntry {
  date: string;
  ord: number;
  no: number;
  type: string;
  ref: string;
  inv: string;
  desc: string;
  dr: number;
  cr: number;
}

export function computeSupplierEntries(
  key: string,
  suppliers: Supplier[],
  purchases: Purchase[],
  payments: SupplierVoucher[],
  notes: SupplierVoucher[]
): SupplierEntry[] {
  const out: SupplierEntry[] = [];
  const sup = suppliers.find((s) => s.key === key);
  ((sup && sup.history) || []).forEach((h) =>
    out.push({
      date: h[0],
      ord: 0,
      no: h[2],
      type: HIST_TYPES[h[1]] || h[1],
      ref: (h[1] === 'E' ? 'P# ' : h[1] === 'F' ? 'PR# ' : 'Old# ') + h[2],
      inv: '',
      desc: h[3],
      dr: h[4],
      cr: h[5],
    })
  );
  purchases
    .filter((p) => p.supplierKey === key)
    .forEach((p) =>
      out.push({
        date: p.invoiceDate || p.date,
        ord: 1,
        no: p.no,
        type: p.isReturn ? 'Purchase Return' : 'Purchase',
        ref: 'P# ' + p.no,
        inv: p.invoiceNo || '',
        desc:
          p.remarks ||
          p.lines.length + (p.lines.length === 1 ? ' item' : ' items'),
        dr: p.isReturn ? +p.net || 0 : 0,
        cr: p.isReturn ? 0 : +p.net || 0,
      })
    );
  payments.forEach((v) =>
    v.lines.forEach((l) => {
      if (l.supplierKey !== key) return;
      out.push({
        date: v.date,
        ord: 2,
        no: v.no,
        type: 'Payment (' + (v.mode || 'Cash') + ')',
        ref: 'PV# ' + v.no,
        inv: v.ref || '',
        desc: l.desc || '',
        dr: +l.amount || 0,
        cr: 0,
      });
    })
  );
  notes.forEach((n) =>
    n.lines.forEach((l) => {
      if (l.supplierKey !== key) return;
      const deb = n.kind === 'debit';
      out.push({
        date: n.date,
        ord: 3,
        no: n.no,
        type: deb ? 'Debit Note' : 'Credit Note',
        ref: (deb ? 'DN# ' : 'CN# ') + n.no,
        inv: n.ref || '',
        desc: l.desc || '',
        dr: deb ? +l.amount || 0 : 0,
        cr: deb ? 0 : +l.amount || 0,
      });
    })
  );
  return out.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.ord - b.ord || a.no - b.no
  );
}

export function computeCaches(data: {
  bills: Bill[];
  billPays: BillPayment[];
  purchases: Purchase[];
  stockAdj: StockAdjEntry[];
  payments: SupplierVoucher[];
  notes: SupplierVoucher[];
  suppliers: Supplier[];
  customers: Customer[];
  receipts: CustReceipt[];
  custNotes: CustReceipt[];
}) {
  const stockMap = new Map<number, number>();
  const custBalMap = new Map<string, number>();
  const supBalMap = new Map<string, number>();
  const payMap = new Map(data.billPays.map((p) => [p.no, p]));

  data.bills.forEach((b) => {
    const s = b.isReturn ? 1 : -1;
    b.lines.forEach((l) =>
      stockMap.set(+l.code, (stockMap.get(+l.code) || 0) + s * (+l.qty || 0))
    );
    if (b.kind === 'trade') {
      const k = custKey(b.customer);
      const tp = payMap.get(b.no);
      custBalMap.set(
        k,
        (custBalMap.get(k) || 0) +
          (b.isReturn ? -1 : 1) * (+b.net || 0) -
          (tp ? +tp.amount || 0 : 0)
      );
    } else if (retailOwn(b, data.customers)) {
      const k = retailCust(b);
      const p = payMap.get(b.no);
      custBalMap.set(
        k,
        (custBalMap.get(k) || 0) +
          (b.isReturn ? -1 : 1) * (+b.net || 0) -
          (p ? +p.amount || 0 : 0)
      );
    }
  });

  data.purchases.forEach((p) => {
    const s = p.isReturn ? -1 : 1;
    p.lines.forEach((l) =>
      stockMap.set(
        +l.code,
        (stockMap.get(+l.code) || 0) + s * ((+l.qty || 0) + (+(l.bon ?? 0)))
      )
    );
    supBalMap.set(
      p.supplierKey,
      (supBalMap.get(p.supplierKey) || 0) - s * (+p.net || 0)
    );
  });

  data.stockAdj.forEach((a) => {
    (a.lines || []).forEach((l) =>
      stockMap.set(+l.code, (stockMap.get(+l.code) || 0) + adjEffect(a, l))
    );
  });

  data.payments.concat(data.notes).forEach((v) => {
    const s = v.kind === 'credit' ? -1 : 1;
    v.lines.forEach((l) =>
      supBalMap.set(
        l.supplierKey,
        (supBalMap.get(l.supplierKey) || 0) + s * (+l.amount || 0)
      )
    );
  });

  data.suppliers.forEach((x) =>
    (x.history || []).forEach((h) =>
      supBalMap.set(x.key, (supBalMap.get(x.key) || 0) + h[4] - h[5])
    )
  );

  data.receipts.concat(data.custNotes).forEach((v) => {
    const s = v.kind === 'debit' ? 1 : -1;
    v.lines.forEach((l) =>
      custBalMap.set(l.key, (custBalMap.get(l.key) || 0) + s * (+l.amount || 0))
    );
  });

  return { stockMap, custBalMap, supBalMap };
}
