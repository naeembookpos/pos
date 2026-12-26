import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import { menuAllowed } from '../../../constants/permissions';
import { STORE } from '../../../constants/storeConfig';
import type { Bill, Item, PosWindow } from '../../../types/pos';
import { cleanText, esc, fmtDate, fmtM, fmtQty, round2, toNum, todayISO } from '../../../utils/format';
import { costOf } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { downloadCsv } from '../../../utils/reportExport';

type SoldId = 'max' | 'min' | 'unsold';
type SoldBy = 'item' | 'company' | 'group';

interface SoldReportDef {
  id: SoldId;
  no: number;
  menu: string;
  title: string;
}

const SOLD_REPORTS: SoldReportDef[] = [
  { id: 'max', no: 101, menu: 'Maximum Sold Items-101', title: 'Maximum Sold Items' },
  { id: 'min', no: 102, menu: 'Minimum Sold Items-102', title: 'Minimum Sold Items' },
  { id: 'unsold', no: 103, menu: 'Unsold Items-103', title: 'Unsold Items' },
];

const SOLD_DIM: Record<'company' | 'group', [string, string, string]> = {
  company: ['Company', '(No Company)', 'Companies'],
  group: ['Group', '(No Group)', 'Groups'],
};

const SP_NONE = '__none__';
const lower = (v: unknown) => String(v == null ? '' : v).toLowerCase();
const isoDays = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

interface ColDef {
  h: string;
  k: string;
  t: 'text' | 'num' | 'qty' | 'money' | 'pct' | 'date';
  sum: boolean;
}

const C = (
  h: string,
  k: string,
  t: ColDef['t'] = 'text',
  sum = 0,
): ColDef => ({ h, k, t, sum: !!sum });

export interface SoldItemsProps {
  mode?: SoldId;
  startId?: SoldId;
}

export const SoldItemsReportsWindow: React.FC<{
  win: PosWindow;
  props?: SoldItemsProps;
}> = ({ win, props }) => {
  const { items, bills, lists, curUser, stockOf, canSeeCost, openAction, curName, prn, registerWinHandlers } =
    usePos();
  const seeCost = canSeeCost();

  const reps = useMemo(
    () =>
      SOLD_REPORTS.filter((r) =>
        menuAllowed(curUser, ['Retail Sale', 'Sale Reports', r.menu]),
      ),
    [curUser],
  );
  const availReps = reps.length ? reps : SOLD_REPORTS;
  const initId = (props?.startId || props?.mode || availReps[0].id) as SoldId;

  const t = todayISO();
  const [repId, setRepId] = useState<SoldId>(
    availReps.some((r) => r.id === initId) ? initId : availReps[0].id,
  );
  const [by, setBy] = useState<SoldBy>('item');
  const [view, setView] = useState<'detail' | 'summary'>('detail');
  const [keepTop, setKeepTop] = useState<Record<SoldId, string>>({
    max: '20',
    min: '20',
    unsold: '0',
  });
  const [keepSort, setKeepSort] = useState<Record<string, string>>({});
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [kind, setKind] = useState<'all' | 'retail' | 'trade'>('all');
  const [dimFilters, setDimFilters] = useState<Record<'company' | 'group', string>>({
    company: '',
    group: '',
  });
  const [prod, setProd] = useState('');
  const [stockFlt, setStockFlt] = useState<'all' | 'in' | 'out'>('all');
  const [hideDisc, setHideDisc] = useState(false);

  const grouped = by !== 'item';
  const summary = grouped && view === 'summary';
  const sortKey = `${repId}${summary ? ':s' : ''}`;

  const sortOpts = (id: SoldId, sumMode: boolean): [string, string][] => {
    if (id === 'max') {
      return [
        ['qty', 'Net Qty (high to low)'],
        ['amt', 'Amount (high to low)'],
      ];
    }
    if (id === 'min') {
      return [
        ['qty', 'Net Qty (low to high)'],
        ['amt', 'Amount (low to high)'],
      ];
    }
    return sumMode
      ? [
          ['count', 'Unsold Items (most first)'],
          ['pct', 'Unsold % (high to low)'],
          ['stock', 'Stock Qty (high to low)'],
          ['value', 'Retail Value (high to low)'],
          ['name', 'Name (A to Z)'],
        ]
      : [
          ['stock', 'Stock Qty (high to low)'],
          ['value', 'Retail Value (high to low)'],
          ['last', 'Last Sale (oldest first)'],
          ['name', 'Item Name (A to Z)'],
          ['code', 'Item Code'],
        ];
  };

  const activeOpts = sortOpts(repId, summary);
  const sortVal = activeOpts.some((o) => o[0] === keepSort[sortKey])
    ? keepSort[sortKey]
    : activeOpts[0][0];
  const topVal = keepTop[repId];

  const dimOptions = useMemo(() => {
    const uniq = (arr: (string | undefined)[]) => {
      const m = new Map<string, string>();
      arr.map(cleanText).filter(Boolean).forEach((v) => {
        if (!m.has(v.toLowerCase())) m.set(v.toLowerCase(), v);
      });
      return Array.from(m.values()).sort((a, b) => a.localeCompare(b));
    };
    const out: Record<'company' | 'group', { vals: string[]; blank: boolean }> = {
      company: { vals: [], blank: false },
      group: { vals: [], blank: false },
    };
    (['company', 'group'] as const).forEach((k) => {
      out[k] = {
        vals: uniq((lists[k] || []).concat(items.map((it) => it[k] || ''))),
        blank: items.some((it) => !cleanText(it[k])),
      };
    });
    return out;
  }, [lists, items]);

  const dlItems = useMemo(
    () => items.slice().sort((a, b) => a.code - b.code),
    [items],
  );

  const setRange = (r: 'today' | 'month' | 'year' | 'all') => {
    const td = todayISO();
    if (r === 'today') {
      setFrom(td);
      setTo(td);
    } else if (r === 'month') {
      setFrom(td.slice(0, 8) + '01');
      setTo(td);
    } else if (r === 'year') {
      setFrom(td.slice(0, 5) + '01-01');
      setTo(td);
    } else {
      setFrom('');
      setTo('');
    }
  };

  const out = useMemo(() => {
    const r = availReps.find((x) => x.id === repId) || availReps[0];
    const id = r.id;
    const pv = prod.trim();
    const mCode = pv.match(/^(\d+)\s*-/);
    const prodCode = mCode ? +mCode[1] : /^\d+$/.test(pv) ? +pv : null;
    const f = {
      from: from || '0000-00-00',
      to: to || '9999-99-99',
      kind,
      prodCode,
      prodText: prodCode === null ? lower(pv) : '',
      stock: stockFlt,
      hideDisc,
      company: dimFilters.company
        ? dimFilters.company === SP_NONE
          ? ''
          : lower(dimFilters.company)
        : null,
      group: dimFilters.group
        ? dimFilters.group === SP_NONE
          ? ''
          : lower(dimFilters.group)
        : null,
    };

    const st = new Map<
      number,
      { sq: number; rq: number; sa: number; ra: number; nos: Set<number>; name: string }
    >();
    const lastSale = new Map<number, string>();
    bills.forEach((b: Bill) => {
      if (
        (b.kind !== 'retail' && b.kind !== 'trade') ||
        (f.kind !== 'all' && b.kind !== f.kind) ||
        b.date > f.to
      ) {
        return;
      }
      const inRange = b.date >= f.from;
      (b.lines || []).forEach((l) => {
        const code = +l.code;
        if (!b.isReturn) {
          const d = lastSale.get(code);
          if (!d || b.date > d) lastSale.set(code, b.date);
        }
        if (!inRange) return;
        let s = st.get(code);
        if (!s) {
          s = { sq: 0, rq: 0, sa: 0, ra: 0, nos: new Set(), name: '' };
          st.set(code, s);
        }
        const qty = +l.qty || 0;
        const amt = +l.net || 0;
        if (!s.name && l.name) s.name = l.name;
        if (b.isReturn) {
          s.rq += qty;
          s.ra += amt;
        } else {
          s.sq += qty;
          s.sa += amt;
          s.nos.add(b.no);
        }
      });
    });

    const td = todayISO();
    const end = f.to < td ? f.to : td;
    const inListSet = new Set(items.map((it) => +it.code));
    const base: { it: Item | null; code: number; name: string }[] = items.map((it) => ({
      it,
      code: +it.code,
      name: it.itemName || '',
    }));
    st.forEach((s, code) => {
      if (!inListSet.has(code)) {
        base.push({ it: null, code, name: s.name || `(Item ${code})` });
      }
    });

    const all = base
      .map((x) => {
        const it = x.it;
        const s = st.get(x.code);
        const fl = it?.flags;
        const stock = x.it && !fl?.nonInventory ? stockOf(x.code) : null;
        const rp = x.it ? toNum(it?.rp) : null;
        const cost = x.it ? costOf(it) : null;
        const sq = s ? s.sq : 0;
        const rq = s ? s.rq : 0;
        const amt = s ? round2(s.sa - s.ra) : 0;
        const nq = round2(sq - rq);
        const ls = lastSale.get(x.code) || '';
        return {
          code: x.code,
          _code: x.code,
          name: x.name,
          company: cleanText(it?.company),
          group: cleanText(it?.group),
          disc: !!fl?.discontinue,
          inList: !!x.it,
          sold: !!s && s.nos.size > 0,
          nos: s ? s.nos : null,
          bills: s ? s.nos.size : 0,
          sq,
          rq,
          nq,
          amt,
          rate: nq ? round2(amt / nq) : null,
          stock,
          rp,
          cost,
          rvalue: stock !== null && rp !== null ? round2(stock * rp) : null,
          cvalue: stock !== null && cost !== null ? round2(stock * cost) : null,
          lastSale: ls,
          lastTxt: ls ? fmtDate(ls, '/') : 'Never',
          days: ls ? Math.max(0, isoDays(ls, end)) : null,
          share: null as number | null,
        };
      })
      .filter((o) => {
        if (f.company !== null && lower(o.company) !== f.company) return false;
        if (f.group !== null && lower(o.group) !== f.group) return false;
        if (f.prodCode !== null && o.code !== f.prodCode) return false;
        if (f.prodText && !lower(o.name).includes(f.prodText)) return false;
        if (f.stock === 'in' && !(o.stock !== null && o.stock > 0)) return false;
        if (f.stock === 'out' && !(o.stock !== null && o.stock <= 0)) return false;
        if (f.hideDisc && o.disc) return false;
        return true;
      });

    type ItemFact = (typeof all)[number];

    const totalsOf = (ls: ItemFact[]) => {
      const tObj: Record<string, any> = {
        n: ls.length,
        sq: 0,
        rq: 0,
        amt: 0,
        stock: 0,
        rvalue: 0,
        cvalue: 0,
        nos: new Set<number>(),
      };
      ls.forEach((o) => {
        tObj.sq += o.sq;
        tObj.rq += o.rq;
        tObj.amt += o.amt;
        if (o.stock !== null) tObj.stock += o.stock;
        if (o.rvalue !== null) tObj.rvalue += o.rvalue;
        if (o.cvalue !== null) tObj.cvalue += o.cvalue;
        if (o.nos) o.nos.forEach((n) => tObj.nos.add(n));
      });
      ['sq', 'rq', 'amt', 'stock', 'rvalue', 'cvalue'].forEach((k) => {
        tObj[k] = round2(tObj[k]);
      });
      tObj.nq = round2(tObj.sq - tObj.rq);
      tObj.bills = tObj.nos.size;
      return tObj;
    };

    const list = id === 'unsold' ? all.filter((o) => o.inList && !o.sold) : all.filter((o) => o.sold);
    const tot = totalsOf(list);
    const metric = sortVal === 'amt' ? 'amt' : 'nq';
    const shareOf = (v: number) =>
      id !== 'unsold' && Math.abs(tot[metric]) > 0.004 ? (v / tot[metric]) * 100 : null;
    list.forEach((o) => {
      o.share = shareOf(o[metric]);
    });
    tot.share = id !== 'unsold' && list.length ? 100 : null;

    const top = +topVal || 0;
    const cut = <T,>(arr: T[]) => (top && arr.length > top ? arr.slice(0, top) : arr);
    const withTotals = (tObj: Record<string, any>, ls: ItemFact[]) =>
      Object.assign(tObj, {
        share: ls.length
          ? id === 'unsold'
            ? null
            : round2(ls.reduce((a, o) => a + (o.share || 0), 0))
          : null,
      });

    const byName = (a: ItemFact, b: ItemFact) =>
      String(a.name).localeCompare(String(b.name), undefined, { numeric: true }) ||
      a.code - b.code;
    const byLabel = (a: { _blank?: boolean; label: string }, b: { _blank?: boolean; label: string }) =>
      Number(!!a._blank) - Number(!!b._blank) ||
      String(a.label).localeCompare(String(b.label), undefined, { numeric: true });

    const itemCmp = (id0: SoldId, sk0: string) => {
      if (id0 !== 'unsold') {
        const m = sk0 === 'amt' ? 'amt' : 'nq';
        const m2 = m === 'amt' ? 'nq' : 'amt';
        const d = id0 === 'max' ? -1 : 1;
        return (a: ItemFact, b: ItemFact) =>
          d * (a[m] - b[m]) || d * (a[m2] - b[m2]) || byName(a, b);
      }
      const num = (v: number | null) => (v === null ? -1e18 : v);
      if (sk0 === 'stock') return (a: ItemFact, b: ItemFact) => num(b.stock) - num(a.stock) || byName(a, b);
      if (sk0 === 'value') return (a: ItemFact, b: ItemFact) => num(b.rvalue) - num(a.rvalue) || byName(a, b);
      if (sk0 === 'last') {
        return (a: ItemFact, b: ItemFact) =>
          (a.lastSale < b.lastSale ? -1 : a.lastSale > b.lastSale ? 1 : 0) || byName(a, b);
      }
      if (sk0 === 'code') return (a: ItemFact, b: ItemFact) => a.code - b.code;
      return byName;
    };

    const groupCmp = (id0: SoldId, sk0: string) => {
      if (id0 !== 'unsold') {
        const m = sk0 === 'amt' ? 'amt' : 'nq';
        const m2 = m === 'amt' ? 'nq' : 'amt';
        const d = id0 === 'max' ? -1 : 1;
        return (a: any, b: any) => d * (a[m] - b[m]) || d * (a[m2] - b[m2]) || byLabel(a, b);
      }
      if (sk0 === 'count') return (a: any, b: any) => b.unsoldN - a.unsoldN || byLabel(a, b);
      if (sk0 === 'pct') return (a: any, b: any) => b.upct - a.upct || b.unsoldN - a.unsoldN || byLabel(a, b);
      if (sk0 === 'stock') return (a: any, b: any) => b.stock - a.stock || byLabel(a, b);
      if (sk0 === 'value') return (a: any, b: any) => b.rvalue - a.rvalue || byLabel(a, b);
      return byLabel;
    };

    const U = id === 'unsold';
    const itemCols = (skip: SoldBy | null): ColDef[] => {
      const c: ColDef[] = [
        C(U ? 'S#' : 'Rank', 'sn', 'num'),
        C('Code', 'code', 'num'),
        C('Item Name', 'name'),
      ];
      if (skip !== 'company') c.push(C('Company', 'company'));
      if (skip !== 'group') c.push(C('Group', 'group'));
      if (U) {
        c.push(
          C('Stock', 'stock', 'qty', 1),
          C('Retail Price', 'rp', 'money'),
          C('Retail Value', 'rvalue', 'money', 1),
        );
        if (seeCost) {
          c.push(C('Avg Cost', 'cost', 'money'), C('Cost Value', 'cvalue', 'money', 1));
        }
        c.push(C('Last Sale', 'lastTxt'), C('Days Since Sale', 'days', 'num'));
      } else {
        c.push(
          C('Bills', 'bills', 'num', 1),
          C('Sale Qty', 'sq', 'qty', 1),
          C('Return Qty', 'rq', 'qty', 1),
          C('Net Qty', 'nq', 'qty', 1),
          C('Avg Rate', 'rate', 'money'),
          C('Amount', 'amt', 'money', 1),
          C('Share %', 'share', 'pct', 1),
          C('Stock', 'stock', 'qty'),
          C('Last Sale', 'lastTxt'),
        );
      }
      return c;
    };

    let cols: ColDef[];
    const rows: Record<string, any>[] = [];
    let shown = list.length;
    let extraTotal: Record<string, any> | null = null;
    const D = by !== 'item' ? SOLD_DIM[by] : null;

    if (!grouped || !D) {
      cols = itemCols(null);
      const sorted = list.slice().sort(itemCmp(id, sortVal));
      const part = cut(sorted);
      part.forEach((o, i) => rows.push({ ...o, sn: i + 1 }));
      shown = part.length;
      if (part.length < sorted.length) extraTotal = withTotals(totalsOf(part), part);
    } else {
      const gm = new Map<string, { label: string; _blank: boolean; all: number; list: ItemFact[] }>();
      const gOf = (o: ItemFact) => {
        const key = lower(o[by]);
        let g = gm.get(key);
        if (!g) {
          g = { label: o[by] || D[1], _blank: !o[by], all: 0, list: [] };
          gm.set(key, g);
        }
        return g;
      };
      all.forEach((o) => {
        if (o.inList) gOf(o).all++;
      });
      list.forEach((o) => gOf(o).list.push(o));
      const groups = Array.from(gm.values())
        .filter((g) => g.list.length)
        .map((g) => {
          const tObj = totalsOf(g.list);
          return Object.assign(g, tObj, {
            total: g.all,
            soldN: U ? g.all - g.list.length : g.list.length,
            unsoldN: U ? g.list.length : g.all - g.list.length,
            upct: g.all
              ? ((U ? g.list.length : g.all - g.list.length) / g.all) * 100
              : 0,
            share: shareOf(tObj[metric]),
          });
        })
        .sort(groupCmp(id, sortVal));

      if (summary) {
        cols = [
          C(U ? 'S#' : 'Rank', 'sn', 'num'),
          C(D[0], 'label'),
          C('Total Items', 'total', 'num', 1),
        ];
        if (U) {
          cols.push(
            C('Unsold Items', 'unsoldN', 'num', 1),
            C('Unsold %', 'upct', 'pct', 1),
            C('Stock', 'stock', 'qty', 1),
            C('Retail Value', 'rvalue', 'money', 1),
          );
          if (seeCost) cols.push(C('Cost Value', 'cvalue', 'money', 1));
        } else {
          cols.push(
            C('Sold Items', 'soldN', 'num', 1),
            C('Unsold Items', 'unsoldN', 'num', 1),
            C('Bills', 'bills', 'num', 1),
            C('Sale Qty', 'sq', 'qty', 1),
            C('Return Qty', 'rq', 'qty', 1),
            C('Net Qty', 'nq', 'qty', 1),
            C('Amount', 'amt', 'money', 1),
            C('Share %', 'share', 'pct', 1),
          );
        }
        const part = cut(groups);
        part.forEach((g, i) => rows.push({ ...g, sn: i + 1 }));
        shown = part.reduce((a, g) => a + g.list.length, 0);
        const sumG = (gs: typeof groups, kk: string) =>
          gs.reduce((a, g) => a + Number((g as any)[kk] || 0), 0);
        tot.total = sumG(groups, 'total');
        tot.soldN = sumG(groups, 'soldN');
        tot.unsoldN = sumG(groups, 'unsoldN');
        tot.upct = tot.total ? (tot.unsoldN / tot.total) * 100 : null;
        if (part.length < groups.length) {
          const pl = part.flatMap((g) => g.list);
          const pt = withTotals(totalsOf(pl), pl);
          pt.total = sumG(part, 'total');
          pt.soldN = sumG(part, 'soldN');
          pt.unsoldN = sumG(part, 'unsoldN');
          pt.upct = pt.total ? (pt.unsoldN / pt.total) * 100 : null;
          if (!U) pt.share = round2(sumG(part, 'share'));
          extraTotal = pt;
        }
      } else {
        cols = itemCols(by);
        shown = 0;
        groups.forEach((g) => {
          const sorted = g.list.slice().sort(itemCmp(id, sortVal));
          const part = cut(sorted);
          shown += part.length;
          rows.push({
            _hdr: true,
            text:
              `${D[0]}: ${g.label}   ·   ` +
              (U
                ? `${g.list.length} of ${g.all} ${g.all === 1 ? 'item' : 'items'} unsold   ·   Stock: ${fmtQty(g.stock)}   ·   Retail Value: ${fmtM(g.rvalue)}`
                : `${g.list.length} ${g.list.length === 1 ? 'item' : 'items'} sold (of ${g.all})   ·   Net Qty: ${fmtQty(g.nq)}   ·   Amount: ${fmtM(g.amt)}`),
          });
          part.forEach((o, i) => rows.push({ ...o, sn: i + 1 }));
          rows.push({
            ...g,
            _sub: true,
            label:
              `Total ${g.label}` +
              (part.length < sorted.length
                ? `  (all ${sorted.length} items; top ${part.length} shown)`
                : ''),
          });
        });
      }
    }

    const titleBits = [
      `${r.no}. ${r.title}`,
      !D ? 'Item Wise' : `${D[0]} Wise – ${summary ? 'Summary' : 'Detail'}`,
    ];
    if (top && D) {
      titleBits.push(
        summary
          ? `Top ${top} ${D[2].toLowerCase()}`
          : `Top ${top} items per ${D[0].toLowerCase()}`,
      );
    } else if (top) {
      titleBits.push(`Top ${top} items`);
    }

    const note = U
      ? 'Unsold = in the item list but on no sale bill in these dates  ·  Last Sale = its last sale before these dates (Never = no sale saved)  ·  Retail Value = Stock × Retail Price'
      : 'Sold = on at least one sale bill in these dates  ·  Net Qty = sold less returned  ·  Amount = bill line amounts, returns minus  ·  Share % = part of the total of all sold items';

    return {
      r,
      f,
      cols,
      rows,
      tot,
      list,
      all,
      grouped,
      summary,
      note,
      shown,
      extraTotal,
      top,
      title: titleBits.join('  –  '),
    };
  }, [
    availReps,
    repId,
    prod,
    from,
    to,
    kind,
    stockFlt,
    hideDisc,
    dimFilters,
    bills,
    items,
    stockOf,
    sortVal,
    topVal,
    by,
    grouped,
    summary,
    seeCost,
  ]);

  const isNum = (c: ColDef) => c.t !== 'text' && c.t !== 'date';
  const cellText = (c: ColDef, v: unknown) => {
    if (v === null || v === undefined || v === '') return '';
    if (c.t === 'money') return fmtM(Number(v));
    if (c.t === 'qty') return fmtQty(v);
    if (c.t === 'pct') return toNum(v) === null ? '' : `${round2(Number(v)).toFixed(2)}%`;
    if (c.t === 'date') return fmtDate(String(v), '/');
    return String(v);
  };

  const describe = () => {
    const f = out.f;
    const bits = [
      `Dates: ${from ? fmtDate(from, '/') : 'start'} to ${to ? fmtDate(to, '/') : 'today'}`,
    ];
    if (f.kind !== 'all') {
      bits.push(f.kind === 'retail' ? 'Retail only' : 'Trade only');
    }
    (['company', 'group'] as const).forEach((k) => {
      const v = dimFilters[k];
      if (v) {
        bits.push(`${SOLD_DIM[k][0]}: ${v === SP_NONE ? SOLD_DIM[k][1] : v}`);
      }
    });
    if (prod.trim()) bits.push(`Item: ${prod.trim()}`);
    if (f.stock !== 'all') {
      bits.push(`Stock: ${f.stock === 'in' ? 'In Stock only' : 'Zero / Minus Stock'}`);
    }
    if (f.hideDisc) bits.push('Discontinue items left out');
    return bits.join('   ·   ');
  };

  const sumBits = () => {
    const tObj = out.tot;
    const sold = out.all.filter((o) => o.sold).length;
    const unsold = out.all.filter((o) => o.inList && !o.sold).length;
    const inList = out.all.filter((o) => o.inList).length;
    if (out.r.id === 'unsold') {
      return [
        ['Unsold Items', `${unsold} of ${inList}`],
        ['Stock', fmtQty(tObj.stock)],
        ['Retail Value', fmtM(tObj.rvalue)],
        ...(seeCost ? [['Cost Value', fmtM(tObj.cvalue)]] : []),
      ];
    }
    return [
      ['Sold Items', String(sold)],
      ['Bills', String(tObj.bills)],
      ['Net Qty', fmtQty(tObj.nq)],
      ['Amount', fmtM(tObj.amt)],
      ['Unsold Items', String(unsold)],
    ];
  };

  const emptyText = () => {
    if (out.r.id === 'unsold') {
      return !items.length
        ? 'No items in the item list.'
        : 'No unsold items: every item that matches these filters was sold in these dates.';
    }
    if (!bills.length) return 'No bills saved yet.';
    return 'No items sold for these dates and filters.';
  };

  const countLbl = (n: number, w_: string) => `${n} ${w_}${n === 1 ? '' : 's'}`;
  const groupCount = () => {
    if (!out.summary || by === 'item') return '';
    const D = SOLD_DIM[by];
    const n = new Set(out.list.map((o) => lower(o[by]))).size;
    return `, ${n} ${(n === 1 ? D[0] : D[2]).toLowerCase()}`;
  };

  const tdHtml = (c: ColDef, v: unknown) => {
    const n = toNum(v);
    return `<td class="${isNum(c) ? 'n' : ''}${
      isNum(c) && n !== null && n < -0.004 ? ' neg' : ''
    }">${esc(cellText(c, v))}</td>`;
  };
  const totalRowHtml = (cols: ColDef[], label: string, tObj: Record<string, any>) => {
    const first = Math.max(
      1,
      cols.findIndex((c) => c.sum),
    );
    return (
      `<td colspan="${first}">${esc(label)}</td>` +
      cols
        .slice(first)
        .map((c) => (c.sum ? tdHtml(c, tObj[c.k]) : '<td></td>'))
        .join('')
    );
  };

  const printIt = () => {
    const cols = out.cols;
    const wide = cols.length > 8;
    const theadHtml =
      '<tr>' +
      cols
        .map((c) => `<th${isNum(c) ? ' class="n"' : ''}>${esc(c.h)}</th>`)
        .join('') +
      '</tr>';
    const tbodyHtml = out.rows.length
      ? out.rows
          .map((x) => {
            if (x._hdr) {
              return `<tr class="r-hdr"><td colspan="${cols.length}">${esc(x.text)}</td></tr>`;
            }
            if (x._sub) {
              return `<tr class="r-sub">${totalRowHtml(cols, x.label, x)}</tr>`;
            }
            return `<tr>${cols.map((c) => tdHtml(c, x[c.k])).join('')}</tr>`;
          })
          .join('')
      : `<tr class="empty"><td colspan="${cols.length}">${esc(emptyText())}</td></tr>`;
    const tfootHtml = out.list.length
      ? (out.extraTotal
          ? `<tr class="r-sub si-toprow">${totalRowHtml(cols, `Total of Top ${out.top} shown`, out.extraTotal)}</tr>`
          : '') +
        `<tr>${totalRowHtml(
          cols,
          `Grand Total${
            out.extraTotal || out.shown < out.list.length
              ? `  (all ${countLbl(out.list.length, 'item')}${groupCount()})`
              : ''
          }`,
          out.tot,
        )}</tr>`
      : '';
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(out.r.title)}</title><style>` +
      `@page{size:A4${wide ? ' landscape' : ''};margin:9mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px}` +
      `h1{margin:0;font-size:17px}h2{margin:2px 0 4px;font-size:14px}.f{margin-bottom:6px;color:#333}` +
      `table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{page-break-inside:avoid}th,td{padding:3px 4px;border:1px solid #000;text-align:left}` +
      `th{background:#e6e6e6}.n{text-align:right}.neg{color:#b00000}.r-hdr td{background:#eef3fb;font-weight:bold}.r-sub td{background:#f3f3f3;font-weight:bold}` +
      `tfoot td{font-weight:bold;background:#e6e6e6}.sum{margin-top:6px;font-size:12px;font-weight:bold}</style></head><body>` +
      `<h1>${esc(STORE.name)}</h1><h2>Sale Reports &middot; ${esc(out.title)}</h2>` +
      `<div class="f">${esc(describe())}   ·   Printed by ${esc(curName())} on ${fmtDate(todayISO(), '/')}</div>` +
      `<table><thead>${theadHtml}</thead><tbody>${tbodyHtml}</tbody><tfoot>${tfootHtml}</tfoot></table>` +
      `<div class="sum">${esc(sumBits().map((b) => `${b[0]}: ${b[1]}`).join('   ·   '))}</div>` +
      `<div class="f" style="margin-top:4px">${esc(out.note)}</div></body></html>`;
    void printHTML(html, 'report', prn);
  };

  const exportCsv = () => {
    const cols = out.cols;
    const plain = (c: ColDef, v: unknown) => {
      if (v === null || v === undefined || v === '') return '';
      if (c.t === 'money' || c.t === 'pct') return round2(Number(v)).toFixed(2);
      if (c.t === 'qty') return fmtQty(v);
      if (c.t === 'date') return fmtDate(String(v), '/');
      return v;
    };
    const first = Math.max(
      1,
      cols.findIndex((c) => c.sum),
    );
    const tline = (label: string, tObj: Record<string, any>) => [
      label,
      ...Array(first - 1).fill(''),
      ...cols.slice(first).map((c) => (c.sum ? plain(c, tObj[c.k]) : '')),
    ];
    const rowsOut: unknown[][] = [
      [STORE.name],
      [`Sale Reports - ${out.title}`],
      [describe()],
      [],
      cols.map((c) => c.h),
    ];
    out.rows.forEach((x) => {
      if (x._hdr) rowsOut.push([x.text]);
      else if (x._sub) rowsOut.push(tline(x.label, x));
      else rowsOut.push(cols.map((c) => plain(c, x[c.k])));
    });
    if (out.list.length) {
      if (out.extraTotal) rowsOut.push(tline(`Total of Top ${out.top} shown`, out.extraTotal));
      rowsOut.push(tline('Grand Total', out.tot));
    }
    downloadCsv(
      `${out.r.title.replace(/\s+/g, '_')}_${out.r.no}_${by}_${todayISO()}.csv`,
      rowsOut,
    );
  };

  const handlersRef = useRef({
    setReport: (id: string) => {
      if (availReps.some((r) => r.id === id)) setRepId(id as SoldId);
    },
    print: printIt,
  });
  handlersRef.current = {
    setReport: (id: string) => {
      if (availReps.some((r) => r.id === id)) setRepId(id as SoldId);
    },
    print: printIt,
  };
  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+p': () => handlersRef.current.print(),
        'ctrl+p': () => handlersRef.current.print(),
      },
      api: {
        setReport: (id: string) => handlersRef.current.setReport(id),
        setTab: (id: string) => handlersRef.current.setReport(id),
      },
    });
  }, [win.id, registerWinHandlers]);

  const firstSumIdx = Math.max(
    1,
    out.cols.findIndex((c) => c.sum),
  );
  const renderTotalCells = (label: string, tObj: Record<string, any>) => (
    <>
      <td colSpan={firstSumIdx}>{label}</td>
      {out.cols.slice(firstSumIdx).map((c) => {
        if (!c.sum) return <td key={c.k} />;
        const n = toNum(tObj[c.k]);
        return (
          <td
            key={c.k}
            className={`${isNum(c) ? 'n' : ''}${
              isNum(c) && n !== null && n < -0.004 ? ' neg' : ''
            }`}
          >
            {cellText(c, tObj[c.k])}
          </td>
        );
      })}
    </>
  );

  const dlId = `dl-items-sold-${win.id}`;
  const D = by !== 'item' ? SOLD_DIM[by] : null;

  return (
    <div className="ilist rpt pl-rpt si-rpt">
      <div className="il-bar">
        <label className="b">
          Report{' '}
          <select value={repId} onChange={(e) => setRepId(e.target.value as SoldId)}>
            {availReps.map((r) => (
              <option key={r.id} value={r.id}>
                {r.no}. {r.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Report Wise{' '}
          <select value={by} onChange={(e) => setBy(e.target.value as SoldBy)}>
            <option value="item">Item Wise</option>
            <option value="company">Company Wise</option>
            <option value="group">Group Wise</option>
          </select>
        </label>
        <label>
          Show{' '}
          <select
            value={view}
            disabled={!grouped}
            title={grouped ? '' : 'Used in Company Wise and Group Wise'}
            onChange={(e) => setView(e.target.value as 'detail' | 'summary')}
          >
            <option value="detail">Detail (items under each)</option>
            <option value="summary">Summary (totals)</option>
          </select>
        </label>
        <label>
          <span>{repId === 'unsold' ? 'Sort' : 'Rank by'}</span>{' '}
          <select
            value={sortVal}
            onChange={(e) =>
              setKeepSort((p) => ({ ...p, [sortKey]: e.target.value }))
            }
          >
            {activeOpts.map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>
            {!D ? 'Top' : summary ? `Top ${D[2]}` : `Top / ${D[0]}`}
          </span>{' '}
          <select
            value={topVal}
            onChange={(e) =>
              setKeepTop((p) => ({ ...p, [repId]: e.target.value }))
            }
          >
            <option value="10">10</option>
            <option value="20">20</option>
            <option value="25">25</option>
            <option value="50">50</option>
            <option value="100">100</option>
            <option value="0">All</option>
          </select>
        </label>
        <span className="sp" />
        <button type="button" className="wbtn sm" title="Alt+P" onClick={printIt}>
          Print
        </button>
        <button type="button" className="wbtn sm" onClick={exportCsv}>
          Export CSV
        </button>
      </div>

      <div className="il-bar r-f">
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button type="button" className="wbtn sm" onClick={() => setRange('today')}>
          Today
        </button>
        <button type="button" className="wbtn sm" onClick={() => setRange('month')}>
          This Month
        </button>
        <button type="button" className="wbtn sm" onClick={() => setRange('year')}>
          This Year
        </button>
        <button type="button" className="wbtn sm" onClick={() => setRange('all')}>
          All Dates
        </button>
        <label>
          Type{' '}
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="all">Retail &amp; Trade</option>
            <option value="retail">Retail only</option>
            <option value="trade">Trade only</option>
          </select>
        </label>
      </div>

      <div className="il-bar r-f">
        {(['company', 'group'] as const).map((k) => (
          <label key={k}>
            {SOLD_DIM[k][0]}{' '}
            <select
              className="si-d"
              value={dimFilters[k]}
              onChange={(e) =>
                setDimFilters((p) => ({ ...p, [k]: e.target.value }))
              }
            >
              <option value="">All</option>
              {dimOptions[k].vals.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
              {dimOptions[k].blank && (
                <option value={SP_NONE}>{SOLD_DIM[k][1]}</option>
              )}
            </select>
          </label>
        ))}
        <label>
          Item{' '}
          <input
            className="r-prod"
            list={dlId}
            placeholder="Code or name"
            autoComplete="off"
            value={prod}
            onChange={(e) => setProd(e.target.value)}
          />
        </label>
        <datalist id={dlId}>
          {dlItems.map((i) => (
            <option key={i.code} value={`${i.code} - ${i.itemName}`} />
          ))}
        </datalist>
        <label>
          Stock{' '}
          <select
            value={stockFlt}
            onChange={(e) => setStockFlt(e.target.value as typeof stockFlt)}
          >
            <option value="all">All Items</option>
            <option value="in">In Stock only</option>
            <option value="out">Zero / Minus Stock</option>
          </select>
        </label>
        <label title="Leave out the items marked Discontinue">
          <input
            type="checkbox"
            className="si-disc"
            checked={hideDisc}
            onChange={(e) => setHideDisc(e.target.checked)}
          />{' '}
          Hide Discontinue items
        </label>
        <button
          type="button"
          className="wbtn sm"
          onClick={() => {
            setKind('all');
            setDimFilters({ company: '', group: '' });
            setProd('');
            setStockFlt('all');
            setHideDisc(false);
          }}
        >
          Clear Filters
        </button>
      </div>

      <div className="r-head">
        <b className="r-title">{out.title}</b>
        <span className="r-note">{'   ' + out.note}</span>
      </div>

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            <tr>
              {out.cols.map((c) => (
                <th key={c.k} className={isNum(c) ? 'n' : undefined}>
                  {c.h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {out.rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={out.cols.length}>{emptyText()}</td>
              </tr>
            ) : (
              out.rows.map((x, idx) => {
                if (x._hdr) {
                  return (
                    <tr key={`h-${idx}`} className="r-hdr">
                      <td colSpan={out.cols.length}>{x.text}</td>
                    </tr>
                  );
                }
                if (x._sub) {
                  return (
                    <tr key={`s-${idx}`} className="r-sub">
                      {renderTotalCells(x.label, x)}
                    </tr>
                  );
                }
                return (
                  <tr
                    key={`${x._code ?? idx}-${idx}`}
                    title={
                      x._code != null
                        ? 'Double-click to see the sale history of this item'
                        : undefined
                    }
                    onDoubleClick={() => {
                      if (x._code != null) {
                        openAction('openItemSaleDetail', {
                          code: x._code,
                          from,
                          to,
                          kind,
                        });
                      }
                    }}
                  >
                    {out.cols.map((c) => {
                      const n = toNum(x[c.k]);
                      return (
                        <td
                          key={c.k}
                          className={`${isNum(c) ? 'n' : ''}${
                            isNum(c) && n !== null && n < -0.004 ? ' neg' : ''
                          }`}
                        >
                          {cellText(c, x[c.k])}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
          {out.list.length > 0 && (
            <tfoot>
              {out.extraTotal && (
                <tr className="r-sub si-toprow">
                  {renderTotalCells(`Total of Top ${out.top} shown`, out.extraTotal)}
                </tr>
              )}
              <tr>
                {renderTotalCells(
                  `Grand Total${
                    out.extraTotal || out.shown < out.list.length
                      ? `  (all ${countLbl(out.list.length, 'item')}${groupCount()})`
                      : ''
                  }`,
                  out.tot,
                )}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="h-foot r-foot">
        <div className="pl-sum">
          <span>{describe()}</span>
          {sumBits().map(([k, v]) => (
            <span key={k}>
              {k}: <b>{v}</b>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
