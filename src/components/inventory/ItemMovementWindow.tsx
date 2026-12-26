import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { CASH_CUSTOMER, STORE } from '../../constants/storeConfig';
import type { Bill, Item, PosWindow, Purchase, StockAdjEntry } from '../../types/pos';
import {
  cleanText,
  custKey,
  esc,
  fmtDate,
  fmtM,
  fmtQty,
  isoOf,
  numStr,
  round2,
  time12,
  toNum,
  todayISO,
} from '../../utils/format';
import { billHTML, purchaseHTML } from '../../utils/billTemplates';
import { adjEffect, CASH_KEY, retailCust, retailOwn } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { downloadCsv } from '../../utils/reportExport';
import { adjHTML } from './StockAdjustmentWindow';

type ImView = 'date' | 'cust' | 'supp';

const IM_VIEWS: [ImView, string][] = [
  ['date', 'Date Wise Movement'],
  ['cust', 'Customer Wise Sale'],
  ['supp', 'Supplier Wise Purchase'],
];

const IM_PERIODS: [string, string][] = [
  ['month', 'This Month'],
  ['today', 'Today'],
  ['last', 'Last Month'],
  ['year', 'This Year'],
  ['all', 'All Dates'],
  ['custom', 'Custom Dates'],
];

const ADJ_TITLES: Record<'in' | 'out' | 'audit', { title: string; prefix: string }> = {
  in: { title: 'Stock In', prefix: 'IN' },
  out: { title: 'Stock Out', prefix: 'OUT' },
  audit: { title: 'Stock Audit', prefix: 'AUD' },
};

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

export interface ItemMovementProps {
  initCode?: number;
}

export const ItemMovementWindow: React.FC<{
  win: PosWindow;
  props?: ItemMovementProps;
}> = ({ win, props }) => {
  const {
    items,
    bills,
    purchases,
    stockAdj,
    customers,
    findSupplier,
    findCustomer,
    itemByCode,
    stockOf,
    canSeeCost,
    billTemplateCtx,
    openDocViewer,
    registerWinHandlers,
    curName,
    prn,
  } = usePos();
  const cost = canSeeCost();

  const initItem = useMemo(
    () => (props?.initCode != null ? itemByCode(props.initCode) || null : null),
    [props?.initCode, itemByCode],
  );

  const td = todayISO();
  const [cur, setCur] = useState<Item | null>(initItem);
  const [itemText, setItemText] = useState(
    initItem ? `${initItem.code} - ${initItem.itemName || ''}` : '',
  );
  const [period, setPeriod] = useState('month');
  const [from, setFrom] = useState(td.slice(0, 8) + '01');
  const [to, setTo] = useState(td);
  const [view, setView] = useState<ImView>('date');
  const [inc, setInc] = useState<'all' | 'p' | 's' | 'a'>('all');
  const [showMode, setShowMode] = useState<'detail' | 'summary'>('detail');
  const [q, setQ] = useState('');
  const [popOpen, setPopOpen] = useState(false);
  const [popSel, setPopSel] = useState(0);
  const inpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => inpRef.current?.focus(), 0);
  }, []);

  const searchItems = (term: string) => {
    const s = term.trim().toLowerCase();
    if (!s) return [];
    const words = s.split(/\s+/);
    const exact = items.filter(
      (it) =>
        String(it.code) === s ||
        (it.barcodes || []).some((b) => b && b.toLowerCase() === s),
    );
    const rest = items
      .filter(
        (it) =>
          !exact.includes(it) &&
          words.every(
            (wd) =>
              (it.itemName || '').toLowerCase().includes(wd) ||
              String(it.code).startsWith(wd),
          ),
      )
      .sort((a, b) => (a.itemName || '').localeCompare(b.itemName || ''));
    return exact.concat(rest).slice(0, 20);
  };

  const exactItem = (term: string) => {
    const s = term.trim().toLowerCase();
    if (!s) return null;
    return (
      items.find((it) => String(it.code) === s) ||
      items.find((it) => (it.barcodes || []).some((b) => b && b.toLowerCase() === s)) ||
      null
    );
  };

  const popList = useMemo(
    () => (popOpen && itemText.trim() ? searchItems(itemText) : []),
    [popOpen, itemText, items],
  );

  const pick = (it: Item | null) => {
    setCur(it);
    setPopOpen(false);
    setItemText(it ? `${it.code} - ${it.itemName || ''}` : '');
  };

  const applyPeriod = (k: string) => {
    setPeriod(k);
    const d = new Date();
    const t = todayISO();
    if (k === 'today') {
      setFrom(t);
      setTo(t);
    } else if (k === 'month') {
      setFrom(t.slice(0, 8) + '01');
      setTo(t);
    } else if (k === 'last') {
      setFrom(isoOf(new Date(d.getFullYear(), d.getMonth() - 1, 1)));
      setTo(isoOf(new Date(d.getFullYear(), d.getMonth(), 0)));
    } else if (k === 'year') {
      setFrom(t.slice(0, 5) + '01-01');
      setTo(t);
    } else if (k === 'all') {
      setFrom('');
      setTo('');
    }
  };

  const periodText = () =>
    from || to
      ? `${from ? fmtDate(from, '/') : 'Start'} to ${to ? fmtDate(to, '/') : 'Today'}`
      : 'All dates';

  const imCustomer = (b: Bill) => {
    if (b.kind === 'trade') {
      const k = custKey(b.customer);
      const c = findCustomer(k);
      return {
        key: k || CASH_KEY,
        name: (c && c.name) || cleanText(b.customer) || CASH_CUSTOMER.name,
        tel: cleanText(c && c.tel),
        town: cleanText((c && c.town) || b.town),
      };
    }
    if (retailOwn(b, customers)) {
      const k = retailCust(b);
      const c = findCustomer(k);
      return {
        key: k,
        name: (c && c.name) || cleanText(b.name) || 'Customer',
        tel: cleanText(c && c.tel),
        town: cleanText(c && c.town),
      };
    }
    return {
      key: `${CASH_KEY}:walk`,
      name: `${cleanText(b.name) || 'Counter / Walk-in'} (Counter)`,
      tel: '',
      town: '',
    };
  };

  const phonePlace = (e: { tel?: string; place?: string }) =>
    [e.tel, e.place].filter(Boolean).join(', ');

  const out = useMemo(() => {
    const code = cur ? +cur.code : null;
    interface MovEntry {
      src: 'p' | 's' | 'a';
      doc: Purchase | Bill | StockAdjEntry;
      date: string;
      at: string;
      code: number;
      item: string;
      ret: boolean;
      type: string;
      docNo: string;
      inv: string;
      invDate: string;
      pkey: string;
      party: string;
      tel: string;
      place: string;
      qIn: number;
      bon: number;
      qOut: number;
      rq: number;
      eff: number;
      rate: number | null;
      disc: number | null;
      pAmt: number;
      sAmt: number;
    }

    const all: MovEntry[] = [];
    purchases.forEach((p) =>
      (p.lines || []).forEach((l) => {
        if (code !== null && +l.code !== code) return;
        const s = findSupplier(p.supplierKey);
        const qty = +l.qty || 0;
        const bon = +(l.bon ?? 0) || 0;
        const sg = p.isReturn ? -1 : 1;
        all.push({
          src: 'p',
          doc: p,
          date: p.date || '',
          at: p.createdAt || '',
          code: +l.code,
          item: l.name || '',
          ret: !!p.isReturn,
          type: p.isReturn ? 'Purchase Return' : 'Purchase',
          docNo: `P# ${p.no}`,
          inv: cleanText(p.invoiceNo),
          invDate: p.invoiceDate || '',
          pkey: `S:${p.supplierKey}`,
          party: s?.name || p.supplier || '-',
          tel: cleanText(s?.mobile || s?.tel),
          place: cleanText(s?.city),
          qIn: p.isReturn ? 0 : qty,
          bon: p.isReturn ? 0 : bon,
          qOut: p.isReturn ? qty + bon : 0,
          rq: p.isReturn ? qty + bon : 0,
          eff: sg * (qty + bon),
          rate: cost ? toNum(l.rate) : null,
          disc: cost ? toNum(l.disc) : null,
          pAmt: sg * (+l.net || 0),
          sAmt: 0,
        });
      }),
    );

    bills.forEach((b) =>
      (b.lines || []).forEach((l) => {
        if (code !== null && +l.code !== code) return;
        const c = imCustomer(b);
        const qty = +l.qty || 0;
        const sg = b.isReturn ? -1 : 1;
        all.push({
          src: 's',
          doc: b,
          date: b.date || '',
          at: b.createdAt || '',
          code: +l.code,
          item: l.name || '',
          ret: !!b.isReturn,
          type: `${b.kind === 'trade' ? 'Trade' : 'Retail'}${b.isReturn ? ' Return' : ' Sale'}`,
          docNo: `Bill# ${b.no}`,
          inv: '',
          invDate: '',
          pkey: `C:${c.key}`,
          party: c.name,
          tel: c.tel,
          place: c.town,
          qIn: b.isReturn ? qty : 0,
          bon: 0,
          qOut: b.isReturn ? 0 : qty,
          rq: b.isReturn ? qty : 0,
          eff: -sg * qty,
          rate: toNum(l.rate),
          disc: toNum(l.disc),
          pAmt: 0,
          sAmt: sg * (+l.net || 0),
        });
      }),
    );

    stockAdj.forEach((a) =>
      (a.lines || []).forEach((l) => {
        if (code !== null && +l.code !== code) return;
        const eff = adjEffect(a, l);
        all.push({
          src: 'a',
          doc: a,
          date: a.date || '',
          at: a.createdAt || '',
          code: +l.code,
          item: l.name || '',
          ret: false,
          type:
            a.type === 'audit'
              ? `Stock Audit${
                  eff > 0 ? ' (excess)' : eff < 0 ? ' (short)' : ' (no difference)'
                }`
              : ADJ_TITLES[a.type].title,
          docNo: `${ADJ_TITLES[a.type].prefix}# ${a.no}`,
          inv: '',
          invDate: '',
          pkey: `A:${a.type}`,
          party: `${a.reason ? `${a.reason}, ` : ''}by ${a.user || '-'}`,
          tel: '',
          place: '',
          qIn: eff > 0 ? eff : 0,
          bon: 0,
          qOut: eff < 0 ? -eff : 0,
          rq: 0,
          eff,
          rate: null,
          disc: null,
          pAmt: 0,
          sAmt: 0,
        });
      }),
    );

    all.sort((a, b) =>
      a.date < b.date
        ? -1
        : a.date > b.date
          ? 1
          : a.at < b.at
            ? -1
            : a.at > b.at
              ? 1
              : 0,
    );

    const sq = q.trim().toLowerCase();
    const matches = (e: MovEntry) =>
      !sq ||
      [e.party, e.tel, e.place, e.docNo, e.inv, e.code, e.item, e.type]
        .join(' ')
        .toLowerCase()
        .includes(sq);

    const sumUp = (list: Record<string, any>[], keys: string[]) => {
      const tObj: Record<string, any> = {};
      keys.forEach((k) => {
        tObj[k] = 0;
      });
      list.forEach((e) =>
        keys.forEach((k) => {
          tObj[k] = round2(tObj[k] + (+e[k] || 0));
        }),
      );
      return tObj;
    };

    const groups = (
      list: Record<string, any>[],
      keyOf: (e: any) => string,
      mk: (e: any) => Record<string, any>,
    ) => {
      const m = new Map<string, any>();
      list.forEach((e) => {
        const k = keyOf(e);
        let g = m.get(k);
        if (!g) {
          g = { ...mk(e), list: [] };
          m.set(k, g);
        }
        g.list.push(e);
      });
      return Array.from(m.values()).sort((a, b) => a.name.localeCompare(b.name));
    };

    const f = from || '0000-01-01';
    const t = to || '9999-12-31';
    const before = all.filter((e) => e.date < f);
    const inRange = all.filter((e) => e.date >= f && e.date <= t);
    const one = !!cur;
    const keys = ['qIn', 'bon', 'qOut', 'rq', 'pAmt', 'sAmt'];
    const P = inRange.filter((e) => e.src === 'p');
    const S = inRange.filter((e) => e.src === 's');

    const stat = {
      opening: one ? round2(before.reduce((a, e) => a + e.eff, 0)) : null,
      pq: round2(P.filter((e) => !e.ret).reduce((a, e) => a + e.qIn + e.bon, 0)),
      pr: round2(P.filter((e) => e.ret).reduce((a, e) => a + e.qOut, 0)),
      sq: round2(S.filter((e) => !e.ret).reduce((a, e) => a + e.qOut, 0)),
      sr: round2(S.filter((e) => e.ret).reduce((a, e) => a + e.qIn, 0)),
      pa: round2(P.reduce((a, e) => a + e.pAmt, 0)),
      sa: round2(S.reduce((a, e) => a + e.sAmt, 0)),
      pBills: new Set(P.map((e) => e.doc.no)).size,
      sBills: new Set(S.map((e) => e.doc.no)).size,
      aIn: round2(inRange.filter((e) => e.src === 'a').reduce((a, e) => a + e.qIn, 0)),
      aOut: round2(inRange.filter((e) => e.src === 'a').reduce((a, e) => a + e.qOut, 0)),
      closing: null as number | null,
    };
    stat.closing = one
      ? round2(
          stat.opening! + stat.pq - stat.pr - stat.sq + stat.sr + stat.aIn - stat.aOut,
        )
      : null;

    let cols: ColDef[];
    let rows: Record<string, any>[] = [];
    let tot: Record<string, any> = {};

    if (view === 'date' && one) {
      let bal = stat.opening!;
      cols = [
        C('Date', 'date', 'date'),
        C('Time', 'time'),
        C('Type', 'type'),
        C('Bill / Purchase #', 'doc2'),
        C('Customer / Supplier', 'party'),
        C('Phone / Town', 'pp'),
        C('Qty In', 'qIn', 'qty', 1),
        C('Bonus', 'bon', 'qty', 1),
        C('Qty Out', 'qOut', 'qty', 1),
        C('Rate', 'rate', 'money'),
      ];
      if (cost) cols.push(C('Purchase Amount', 'pAmt', 'money', 1));
      cols.push(C('Sale Amount', 'sAmt', 'money', 1), C('Balance', 'bal', 'qty'));
      rows.push({
        _open: true,
        type: `Opening Balance${from ? ` as on ${fmtDate(f, '/')}` : ''}`,
        bal,
      });
      const shown: Record<string, any>[] = [];
      inRange.forEach((e) => {
        bal = round2(bal + e.eff);
        if ((inc !== 'all' && e.src !== inc) || !matches(e)) return;
        shown.push({
          ...e,
          bal,
          time: time12(e.doc),
          pp: phonePlace(e),
          doc2: e.docNo + (e.inv ? `  (Inv ${e.inv})` : ''),
          qIn: e.qIn || null,
          bon: e.bon || null,
          qOut: e.qOut || null,
          pAmt: e.src === 'p' && cost ? e.pAmt : null,
          sAmt: e.src === 's' ? e.sAmt : null,
        });
      });
      rows = rows.concat(shown);
      tot = {
        ...sumUp(shown, keys),
        label: `Total   (Closing Balance: ${fmtQty(stat.closing)})`,
      };
    } else if (view === 'date') {
      const openMap = new Map<number, number>();
      before.forEach((e) =>
        openMap.set(e.code, round2((openMap.get(e.code) || 0) + e.eff)),
      );
      const m = new Map<number, Record<string, any>>();
      inRange.forEach((e) => {
        if ((inc !== 'all' && e.src !== inc) || !matches(e)) return;
        let r = m.get(e.code);
        if (!r) {
          const it = itemByCode(e.code);
          r = {
            code: e.code,
            item: it ? it.itemName : e.item,
            opening: openMap.get(e.code) || 0,
            pq: 0,
            bon: 0,
            pr: 0,
            sq: 0,
            sr: 0,
            adj: 0,
            pAmt: 0,
            sAmt: 0,
          };
          m.set(e.code, r);
        }
        if (e.src === 'p') {
          if (e.ret) r.pr += e.qOut;
          else {
            r.pq += e.qIn;
            r.bon += e.bon;
          }
          r.pAmt = round2(r.pAmt + e.pAmt);
        } else if (e.src === 's') {
          if (e.ret) r.sr += e.qIn;
          else r.sq += e.qOut;
          r.sAmt = round2(r.sAmt + e.sAmt);
        } else {
          r.adj = round2(r.adj + e.eff);
        }
      });
      const net = new Map<number, number>();
      inRange.forEach((e) =>
        net.set(e.code, round2((net.get(e.code) || 0) + e.eff)),
      );
      rows = Array.from(m.values())
        .sort((a, b) => a.code - b.code)
        .map((r) => ({ ...r, closing: round2(r.opening + (net.get(r.code) || 0)) }));
      cols = [
        C('Code', 'code'),
        C('Item Name', 'item'),
        C('Opening', 'opening', 'qty', 1),
        C('Purchased', 'pq', 'qty', 1),
        C('Bonus', 'bon', 'qty', 1),
        C('Purchase Return', 'pr', 'qty', 1),
        C('Sold', 'sq', 'qty', 1),
        C('Sale Return', 'sr', 'qty', 1),
        C('Stock In/Out/Audit', 'adj', 'qty', 1),
        C('Closing', 'closing', 'qty', 1),
      ];
      if (cost) cols.push(C('Purchase Amount', 'pAmt', 'money', 1));
      cols.push(C('Sale Amount', 'sAmt', 'money', 1));
      tot = {
        ...sumUp(rows, ['opening', 'pq', 'bon', 'pr', 'sq', 'sr', 'adj', 'closing', 'pAmt', 'sAmt']),
        label: `Total   (${rows.length} ${rows.length === 1 ? 'item' : 'items'})`,
      };
    } else if (view === 'cust') {
      const list = S.filter(matches).map((e) => ({
        ...e,
        time: time12(e.doc),
        sold: e.ret ? null : e.qOut,
        back: e.ret ? e.qIn : null,
      }));
      const gs = groups(
        list,
        (e) => e.pkey,
        (e) => ({ name: e.party, tel: e.tel, town: e.place }),
      );
      gs.forEach((g) => {
        Object.assign(g, sumUp(g.list, ['sold', 'back', 'sAmt']), {
          bills: new Set(g.list.map((e: any) => e.doc.no)).size,
        });
        g.netQ = round2(g.sold - g.back);
      });
      if (showMode === 'summary') {
        cols = [
          C('S#', 'sn', 'num'),
          C('Customer', 'name'),
          C('Phone', 'tel'),
          C('Town', 'town'),
          C('Bills', 'bills', 'num', 1),
          C('Sold Qty', 'sold', 'qty', 1),
          C('Returned', 'back', 'qty', 1),
          C('Net Qty', 'netQ', 'qty', 1),
          C('Sale Amount', 'sAmt', 'money', 1),
        ];
        rows = gs.map((g, i) => ({ ...g, sn: i + 1 }));
      } else {
        cols = [C('Date', 'date', 'date'), C('Time', 'time'), C('Bill #', 'docNo'), C('Type', 'type')];
        if (!one) cols.push(C('Code', 'code'), C('Item Name', 'item'));
        cols.push(
          C('Sold Qty', 'sold', 'qty', 1),
          C('Returned', 'back', 'qty', 1),
          C('Rate', 'rate', 'money'),
          C('Disc %', 'disc', 'pct'),
          C('Amount', 'sAmt', 'money', 1),
        );
        gs.forEach((g) => {
          rows.push({
            _hdr: true,
            text:
              `Customer: ${g.name}` +
              (g.tel ? `   ·   Phone: ${g.tel}` : '') +
              (g.town ? `   ·   Town: ${g.town}` : '') +
              `   (${g.bills} ${g.bills === 1 ? 'bill' : 'bills'})`,
          });
          g.list.forEach((e: any) => rows.push(e));
          rows.push({ ...g, _sub: true, label: `Total ${g.name}` });
        });
      }
      tot = {
        ...sumUp(gs, ['sold', 'back', 'netQ', 'sAmt']),
        bills: stat.sBills,
        label: `Grand Total   (${gs.length} ${gs.length === 1 ? 'customer' : 'customers'})`,
      };
    } else {
      const list = P.filter(matches).map((e) => ({
        ...e,
        qty: e.ret ? null : e.qIn,
        bon: e.ret ? null : e.bon || null,
        back: e.ret ? e.qOut : null,
        pAmt: cost ? e.pAmt : null,
      }));
      const gs = groups(
        list,
        (e) => e.pkey,
        (e) => ({ name: e.party, tel: e.tel, city: e.place }),
      );
      gs.forEach((g) => {
        Object.assign(g, sumUp(g.list, ['qty', 'bon', 'back', 'pAmt']), {
          purch: new Set(g.list.map((e: any) => e.doc.no)).size,
        });
        g.netQ = round2(g.qty + g.bon - g.back);
        g.avg =
          cost && one && g.qty - (g.back || 0) > 0
            ? round2(g.pAmt / (g.qty - g.back))
            : null;
        const lastBuy = g.list.filter((e: any) => !e.ret).pop();
        g.lastRate = cost && one && lastBuy ? lastBuy.rate : null;
      });
      if (showMode === 'summary') {
        cols = [
          C('S#', 'sn', 'num'),
          C('Supplier', 'name'),
          C('City', 'city'),
          C('Phone', 'tel'),
          C('Purchases', 'purch', 'num', 1),
          C('Qty', 'qty', 'qty', 1),
          C('Bonus', 'bon', 'qty', 1),
          C('Returned', 'back', 'qty', 1),
          C('Net Qty', 'netQ', 'qty', 1),
        ];
        if (cost) {
          cols.push(C('Amount', 'pAmt', 'money', 1));
          if (one) cols.push(C('Avg Rate', 'avg', 'money'), C('Last Rate', 'lastRate', 'money'));
        }
        rows = gs.map((g, i) => ({ ...g, sn: i + 1 }));
      } else {
        cols = [
          C('Date', 'date', 'date'),
          C('Purchase #', 'docNo'),
          C('Supplier Inv #', 'inv'),
          C('Inv. Date', 'invDate', 'date'),
          C('Type', 'type'),
        ];
        if (!one) cols.push(C('Code', 'code'), C('Item Name', 'item'));
        cols.push(
          C('Qty', 'qty', 'qty', 1),
          C('Bonus', 'bon', 'qty', 1),
          C('Returned', 'back', 'qty', 1),
        );
        if (cost) {
          cols.push(
            C('Rate', 'rate', 'money'),
            C('Disc %', 'disc', 'pct'),
            C('Amount', 'pAmt', 'money', 1),
          );
        }
        gs.forEach((g) => {
          rows.push({
            _hdr: true,
            text:
              `Supplier: ${g.name}` +
              (g.city ? `   ·   City: ${g.city}` : '') +
              (g.tel ? `   ·   Phone: ${g.tel}` : '') +
              `   (${g.purch} ${g.purch === 1 ? 'purchase' : 'purchases'})`,
          });
          g.list.forEach((e: any) => rows.push(e));
          rows.push({ ...g, _sub: true, label: `Total ${g.name}` });
        });
      }
      tot = {
        ...sumUp(gs, ['qty', 'bon', 'back', 'netQ', 'pAmt']),
        purch: stat.pBills,
        label: `Grand Total   (${gs.length} ${gs.length === 1 ? 'supplier' : 'suppliers'})`,
      };
    }

    return {
      cols,
      rows,
      tot,
      stat,
      one,
      count: rows.filter((r) => !r._hdr && !r._sub && !r._open).length,
    };
  }, [
    cur,
    purchases,
    bills,
    stockAdj,
    customers,
    findSupplier,
    findCustomer,
    itemByCode,
    cost,
    from,
    to,
    view,
    inc,
    showMode,
    q,
  ]);

  const titleText =
    (IM_VIEWS.find((v) => v[0] === view)?.[1] || '') +
    (view !== 'date' ? (showMode === 'summary' ? ' (Summary)' : ' (Detail)') : '') +
    `   –   ${cur ? `${cur.code} - ${cur.itemName || ''}` : 'All Items'}`;

  const isNum = (c: ColDef) => c.t !== 'text' && c.t !== 'date';
  const cellText = (c: ColDef, v: unknown) => {
    if (v === null || v === undefined || v === '') return '';
    if (c.t === 'money') return fmtM(Number(v));
    if (c.t === 'qty') return fmtQty(v);
    if (c.t === 'pct') return toNum(v) ? numStr(v) : '';
    if (c.t === 'date') return fmtDate(String(v), '/');
    return String(v);
  };

  const s = out.stat;
  const footText = out.one
    ? `Opening ${fmtQty(s.opening)}  +  Purchased ${fmtQty(s.pq)}  −  Purchase Return ${fmtQty(
        s.pr,
      )}  −  Sold ${fmtQty(s.sq)}  +  Sale Return ${fmtQty(s.sr)}${
        s.aIn || s.aOut
          ? `  +  Stock In/Audit ${fmtQty(s.aIn)}  −  Stock Out/Audit ${fmtQty(s.aOut)}`
          : ''
      }  =  Closing ${fmtQty(s.closing)}${
        to && to < todayISO() || !cur ? '' : `   ·   Stock now: ${fmtQty(stockOf(cur.code))}`
      }`
    : 'Double-click an item to see its full movement.';

  const tdHtml = (c: ColDef, v: unknown) => {
    const n = isNum(c) ? toNum(v) : null;
    return `<td class="${isNum(c) ? 'n' : ''}${n !== null && n < 0 ? ' neg' : ''}">${esc(
      cellText(c, v),
    )}</td>`;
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

  const cardHtml = (label: string, big: string, small: string, cls?: string) =>
    `<div class="im-card${cls ? ` ${cls}` : ''}"><span>${label}</span><b>${big}</b>${
      small ? `<small>${small}</small>` : ''
    }</div>`;

  const printIt = () => {
    const cols = out.cols;
    const wide = cols.length > 8;
    const cardsHtml =
      (out.one
        ? cardHtml(
            'Opening Stock',
            fmtQty(s.opening),
            from ? `on ${fmtDate(from, '/')}` : 'start',
          )
        : '') +
      cardHtml(
        'Purchased (incl. bonus)',
        fmtQty(s.pq),
        cost
          ? `Rs ${fmtM(s.pa)}  ·  ${s.pBills} purchase(s)`
          : `${s.pBills} purchase(s)`,
        'in',
      ) +
      cardHtml('Purchase Return', fmtQty(s.pr), '', 'out') +
      cardHtml(
        'Sold',
        fmtQty(s.sq),
        `Rs ${fmtM(s.sa)}  ·  ${s.sBills} bill(s)`,
        'out',
      ) +
      cardHtml('Sale Return', fmtQty(s.sr), '', 'in') +
      (s.aIn || s.aOut
        ? cardHtml(
            'Stock In / Out / Audit',
            `+${fmtQty(s.aIn)}  /  −${fmtQty(s.aOut)}`,
            '',
            'adj',
          )
        : '') +
      (out.one
        ? cardHtml(
            'Closing Stock',
            fmtQty(s.closing),
            to ? `on ${fmtDate(to, '/')}` : 'today',
            'close',
          )
        : '');

    const theadHtml =
      '<tr>' +
      cols
        .map((c) => `<th${isNum(c) ? ' class="n"' : ''}>${esc(c.h)}</th>`)
        .join('') +
      '</tr>';
    const tbodyHtml = out.rows.length
      ? out.rows
          .map((r) => {
            if (r._hdr) return `<tr class="r-hdr"><td colspan="${cols.length}">${esc(r.text)}</td></tr>`;
            if (r._sub) return `<tr class="r-sub">${totalRowHtml(cols, r.label, r)}</tr>`;
            if (r._open) {
              return `<tr class="im-open"><td colspan="${cols.length - 1}">${esc(
                r.type,
              )}</td>${tdHtml(cols[cols.length - 1], r.bal)}</tr>`;
            }
            return `<tr>${cols.map((c) => tdHtml(c, r[c.k])).join('')}</tr>`;
          })
          .join('')
      : `<tr class="empty"><td colspan="${cols.length}">Nothing found for these dates and filters.</td></tr>`;
    const tfootHtml = out.count
      ? `<tr>${totalRowHtml(cols, out.tot.label, out.tot)}</tr>`
      : '';

    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Item Movement</title><style>` +
      `@page{size:A4${wide ? ' landscape' : ''};margin:9mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,Helvetica,sans-serif;font-size:10px}` +
      `h1{margin:0;font-size:17px}h2{margin:2px 0 4px;font-size:14px}.f{margin-bottom:6px;color:#333}` +
      `.cd{display:flex;gap:6px;margin:4px 0 8px}.im-card{flex:1;border:1px solid #999;padding:3px 6px}.im-card span{display:block;font-size:9px;color:#444}.im-card b{font-size:13px}.im-card small{display:block;font-size:9px}` +
      `table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{page-break-inside:avoid}th,td{padding:2px 4px;border:1px solid #000;text-align:left}th{background:#e6e6e6}.n{text-align:right}` +
      `.r-hdr td{background:#eef3fb;font-weight:bold}.r-sub td,.im-open td{background:#f3f3f3;font-weight:bold}tfoot td{font-weight:bold;background:#e6e6e6}.neg{color:#b00000}` +
      `</style></head><body><h1>${esc(STORE.name)}</h1><h2>Item Movement – ${esc(titleText)}</h2>` +
      `<div class="f">${esc(periodText())}${
        q.trim() ? `   ·   Search: ${esc(q.trim())}` : ''
      }   ·   Printed by ${esc(curName())}</div>` +
      `<div class="cd">${cardsHtml}</div>` +
      `<table><thead>${theadHtml}</thead><tbody>${tbodyHtml}</tbody><tfoot>${tfootHtml}</tfoot></table>` +
      `<div class="f" style="margin-top:6px;font-weight:bold">${esc(footText)}</div></body></html>`;
    void printHTML(html, 'report', prn);
  };

  const exportCsv = () => {
    const cols = out.cols;
    const plain = (c: ColDef, v: unknown) => {
      if (v === null || v === undefined || v === '') return '';
      if (c.t === 'money') return round2(Number(v)).toFixed(2);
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
    const lines: unknown[][] = [
      [STORE.name],
      [`Item Movement - ${titleText}`],
      [periodText()],
      [],
      cols.map((c) => c.h),
    ];
    out.rows.forEach((r) => {
      if (r._hdr) lines.push([r.text]);
      else if (r._sub) lines.push(tline(r.label, r));
      else if (r._open) lines.push([r.type, ...Array(cols.length - 2).fill(''), r.bal]);
      else lines.push(cols.map((c) => plain(c, r[c.k])));
    });
    if (out.count) lines.push(tline(out.tot.label, out.tot));
    downloadCsv(
      `Item_Movement_${cur ? cur.code : 'All'}_${view}_${from || 'start'}_${
        to || todayISO()
      }.csv`,
      lines,
    );
  };

  const handlersRef = useRef({
    setItem: (code: number) => {
      const it = itemByCode(code);
      if (it) pick(it);
    },
    print: printIt,
  });
  handlersRef.current = {
    setItem: (code: number) => {
      const it = itemByCode(code);
      if (it) pick(it);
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
        setItem: (code: number) => handlersRef.current.setItem(code),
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
        const n = isNum(c) ? toNum(tObj[c.k]) : null;
        return (
          <td key={c.k} className={`${isNum(c) ? 'n' : ''}${n !== null && n < 0 ? ' neg' : ''}`}>
            {cellText(c, tObj[c.k])}
          </td>
        );
      })}
    </>
  );

  return (
    <div className="ilist rpt im-rpt">
      <div className="il-bar" style={{ position: 'relative' }}>
        <label>
          Item{' '}
          <input
            ref={inpRef}
            type="search"
            className="im-item"
            placeholder="All items (type code, name or barcode)"
            autoComplete="off"
            spellCheck={false}
            value={itemText}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              const v = e.target.value;
              setItemText(v);
              if (!v.trim()) {
                setPopOpen(false);
                if (cur) setCur(null);
              } else {
                setPopSel(0);
                setPopOpen(true);
              }
            }}
            onBlur={() =>
              setTimeout(() => {
                setPopOpen(false);
                setItemText(cur ? `${cur.code} - ${cur.itemName || ''}` : '');
              }, 150)
            }
            onKeyDown={(ev) => {
              if (ev.key === 'ArrowDown' && popOpen && popList.length) {
                setPopSel((p) => Math.min(p + 1, popList.length - 1));
                ev.preventDefault();
              } else if (ev.key === 'ArrowUp' && popOpen && popList.length) {
                setPopSel((p) => Math.max(p - 1, 0));
                ev.preventDefault();
              } else if (ev.key === 'Enter') {
                ev.preventDefault();
                const ex = exactItem(itemText);
                if (ex) pick(ex);
                else if (popOpen && popList[popSel]) pick(popList[popSel]);
                else if (!itemText.trim()) pick(null);
              } else if (ev.key === 'Escape' && popOpen) {
                setPopOpen(false);
                ev.stopPropagation();
              }
            }}
          />
        </label>

        {popOpen && popList.length > 0 && (
          <div className="lb-pop im-pop">
            {popList.map((it, i) => (
              <div
                key={it.code}
                className={i === popSel ? 'on' : undefined}
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  pick(it);
                }}
              >
                <b>{it.code}</b> {it.itemName || ''}
                <span>Stock {fmtQty(stockOf(it.code))}</span>
              </div>
            ))}
          </div>
        )}

        <label>
          Period{' '}
          <select value={period} onChange={(e) => applyPeriod(e.target.value)}>
            {IM_PERIODS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          From{' '}
          <input
            type="date"
            value={from}
            onChange={(e) => {
              const v = e.target.value;
              if (to && v && v > to) {
                setFrom(to);
                setTo(v);
              } else setFrom(v);
              setPeriod('custom');
            }}
          />
        </label>
        <label>
          To{' '}
          <input
            type="date"
            value={to}
            onChange={(e) => {
              const v = e.target.value;
              if (from && v && from > v) {
                setFrom(v);
                setTo(from);
              } else setTo(v);
              setPeriod('custom');
            }}
          />
        </label>
        <span className="sp" />
        <button type="button" className="wbtn sm" onClick={printIt}>
          Print
        </button>
        <button type="button" className="wbtn sm" onClick={exportCsv}>
          Export CSV
        </button>
      </div>

      <div className="il-bar">
        <div className="sp-mode im-view" role="radiogroup" aria-label="Report">
          {IM_VIEWS.map(([v, l]) => {
            const on = view === v;
            return (
              <label key={v} className={on ? 'on' : undefined}>
                <input
                  type="radio"
                  name={`im-view-${win.id}`}
                  value={v}
                  checked={on}
                  onChange={() => setView(v)}
                />
                {l}
              </label>
            );
          })}
        </div>
        {view === 'date' ? (
          <label>
            Show{' '}
            <select value={inc} onChange={(e) => setInc(e.target.value as typeof inc)}>
              <option value="all">Purchases &amp; Sales</option>
              <option value="p">Purchases only</option>
              <option value="s">Sales only</option>
              <option value="a">Stock In / Out / Audit only</option>
            </select>
          </label>
        ) : (
          <label>
            Show{' '}
            <select
              value={showMode}
              onChange={(e) => setShowMode(e.target.value as typeof showMode)}
            >
              <option value="detail">Detail (bills under each)</option>
              <option value="summary">Summary (totals only)</option>
            </select>
          </label>
        )}
        <input
          type="search"
          className="il-q"
          placeholder="Search customer, supplier, phone, bill # or invoice #"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      <div className="im-cards">
        {out.one && (
          <div className="im-card">
            <span>Opening Stock</span>
            <b>{fmtQty(s.opening)}</b>
            <small>{from ? `on ${fmtDate(from, '/')}` : 'start'}</small>
          </div>
        )}
        <div className="im-card in">
          <span>Purchased (incl. bonus)</span>
          <b>{fmtQty(s.pq)}</b>
          <small>
            {cost ? `Rs ${fmtM(s.pa)}  ·  ${s.pBills} purchase(s)` : `${s.pBills} purchase(s)`}
          </small>
        </div>
        <div className="im-card out">
          <span>Purchase Return</span>
          <b>{fmtQty(s.pr)}</b>
        </div>
        <div className="im-card out">
          <span>Sold</span>
          <b>{fmtQty(s.sq)}</b>
          <small>
            Rs {fmtM(s.sa)} &nbsp;&middot;&nbsp; {s.sBills} bill(s)
          </small>
        </div>
        <div className="im-card in">
          <span>Sale Return</span>
          <b>{fmtQty(s.sr)}</b>
        </div>
        {(s.aIn > 0 || s.aOut > 0) && (
          <div className="im-card adj">
            <span>Stock In / Out / Audit</span>
            <b>
              +{fmtQty(s.aIn)} &nbsp;/&nbsp; −{fmtQty(s.aOut)}
            </b>
          </div>
        )}
        {out.one && (
          <div className="im-card close">
            <span>Closing Stock</span>
            <b>{fmtQty(s.closing)}</b>
            <small>{to ? `on ${fmtDate(to, '/')}` : 'today'}</small>
          </div>
        )}
      </div>

      <div className="r-head">
        <b className="r-title">{titleText}</b>
        <span className="r-note">
          {'   ' +
            periodText() +
            (q.trim() ? `   ·   Search: ${q.trim()}` : '')}
        </span>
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
                <td colSpan={out.cols.length}>Nothing found for these dates and filters.</td>
              </tr>
            ) : (
              out.rows.map((r, idx) => {
                if (r._hdr) {
                  return (
                    <tr key={`h-${idx}`} className="r-hdr">
                      <td colSpan={out.cols.length}>{r.text}</td>
                    </tr>
                  );
                }
                if (r._sub) {
                  return (
                    <tr key={`s-${idx}`} className="r-sub">
                      {renderTotalCells(r.label, r)}
                    </tr>
                  );
                }
                if (r._open) {
                  const lastCol = out.cols[out.cols.length - 1];
                  return (
                    <tr key={`o-${idx}`} className="im-open">
                      <td colSpan={out.cols.length - 1}>{r.type}</td>
                      <td className="n">{cellText(lastCol, r.bal)}</td>
                    </tr>
                  );
                }
                return (
                  <tr
                    key={`${r.code ?? idx}-${idx}`}
                    className={r.ret ? 'im-ret' : undefined}
                    onDoubleClick={() => {
                      if (r.src === 's') {
                        const b = r.doc as Bill;
                        openDocViewer({
                          title: `Bill # ${b.no}`,
                          html: billHTML(b, billTemplateCtx),
                          printKind: 'thermal',
                          bill: b,
                        });
                      } else if (r.src === 'p') {
                        if (cost) {
                          const p = r.doc as Purchase;
                          openDocViewer({
                            title: `${p.isReturn ? 'Purchase Return' : 'Purchase'} #${p.no}`,
                            html: purchaseHTML(p),
                            printKind: 'doc',
                          });
                        }
                      } else if (r.src === 'a') {
                        const a = r.doc as StockAdjEntry;
                        openDocViewer({
                          title: `${ADJ_TITLES[a.type].prefix}# ${a.no}`,
                          html: adjHTML(a, cost),
                          printKind: 'doc',
                        });
                      } else if (r.code != null && !r.list) {
                        const it = itemByCode(r.code);
                        if (it) pick(it);
                      }
                    }}
                  >
                    {out.cols.map((c) => {
                      const n = isNum(c) ? toNum(r[c.k]) : null;
                      return (
                        <td
                          key={c.k}
                          className={`${isNum(c) ? 'n' : ''}${
                            n !== null && n < 0 ? ' neg' : ''
                          }`}
                        >
                          {cellText(c, r[c.k])}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
          {out.count > 0 && (
            <tfoot>
              <tr>{renderTotalCells(out.tot.label, out.tot)}</tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="h-foot im-foot">{footText}</div>
    </div>
  );
};
