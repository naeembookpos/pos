import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import { menuAllowed } from '../../../constants/permissions';
import { CASH_CUSTOMER, STORE } from '../../../constants/storeConfig';
import type { Bill, PosWindow } from '../../../types/pos';
import { cleanText, esc, fmtDate, fmtM, fmtQty, round2, timeOf, toNum, todayISO } from '../../../utils/format';
import { billHTML } from '../../../utils/billTemplates';
import { billTypeLabel, dayNoOf } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { downloadCsv } from '../../../utils/reportExport';

type RetId = 'stock' | 'item' | 'bill';

interface RetReportDef {
  id: RetId;
  no: number;
  menu: string;
  title: string;
}

const RET_REPORTS: RetReportDef[] = [
  { id: 'stock', no: 105, menu: 'Stock Return Summary-105', title: 'Stock Return Summary' },
  { id: 'item', no: 106, menu: 'Item Return Detail-106', title: 'Item Return Detail' },
  { id: 'bill', no: 107, menu: 'Sale Return Detail-107', title: 'Sale Return Detail' },
];

const RET_BY: Record<RetId, [string, string][]> = {
  stock: [
    ['item', 'Item Wise'],
    ['company', 'Company Wise'],
    ['group', 'Group Wise'],
  ],
  item: [
    ['date', 'Date Wise (all lines)'],
    ['item', 'Item Wise'],
    ['company', 'Company Wise'],
    ['group', 'Group Wise'],
    ['customer', 'Customer Wise'],
  ],
  bill: [
    ['bill', 'Bill Wise'],
    ['lines', 'Bill Wise with Items'],
    ['customer', 'Customer Wise (totals)'],
    ['user', 'User Wise (totals)'],
    ['date', 'Date Wise (totals)'],
  ],
};

const RET_DIM: Record<string, [string, string]> = {
  item: ['Item', 'Items'],
  company: ['Company', 'Companies'],
  group: ['Group', 'Groups'],
  customer: ['Customer', 'Customers'],
  user: ['User', 'Users'],
  date: ['Date', 'Dates'],
};

const RET_BLANK: Record<string, string> = {
  company: '(No Company)',
  group: '(No Group)',
};

const SP_NONE = '__none__';
const lower = (v: unknown) => String(v == null ? '' : v).toLowerCase();
const retCustOf = (b: Bill) =>
  cleanText(b.kind === 'trade' ? b.customer : b.name) ||
  (b.kind === 'trade' ? CASH_CUSTOMER.name : 'Counter Sale');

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

export interface ReturnReportsProps {
  mode?: string;
  startTab?: RetId;
}

export const ReturnReportsWindow: React.FC<{
  win: PosWindow;
  props?: ReturnReportsProps;
}> = ({ win, props }) => {
  const {
    items,
    bills,
    lists,
    curUser,
    itemByCode,
    billTemplateCtx,
    openDocViewer,
    registerWinHandlers,
    curName,
    prn,
  } = usePos();

  const reps = useMemo(
    () =>
      RET_REPORTS.filter((r) =>
        menuAllowed(curUser, ['Retail Sale', 'Sale Reports', r.menu]),
      ),
    [curUser],
  );
  const availReps = reps.length ? reps : RET_REPORTS;
  const rawInit = (props?.startTab ||
    (props?.mode === 'summary' ? 'stock' : props?.mode) ||
    availReps[0].id) as RetId;

  const t = todayISO();
  const [repId, setRepId] = useState<RetId>(
    availReps.some((r) => r.id === rawInit) ? rawInit : availReps[0].id,
  );
  const [keepBy, setKeepBy] = useState<Record<RetId, string>>({
    stock: 'item',
    item: 'date',
    bill: 'bill',
  });
  const [view, setView] = useState<'detail' | 'summary'>('detail');
  const [sortVal, setSortVal] = useState<'qty' | 'amt' | 'pct' | 'name'>('qty');
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [kind, setKind] = useState<'all' | 'retail' | 'trade'>('all');
  const [user, setUser] = useState('*');
  const [dimFilters, setDimFilters] = useState<Record<'company' | 'group', string>>({
    company: '',
    group: '',
  });
  const [prod, setProd] = useState('');
  const [cust, setCust] = useState('');

  const byOpts = RET_BY[repId];
  const by = byOpts.some((o) => o[0] === keepBy[repId])
    ? keepBy[repId]
    : byOpts[0][0];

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

  const userNames = useMemo(
    () =>
      Array.from(
        new Set(bills.filter((b) => b.isReturn).map((b) => b.soldBy || '-')),
      ).sort((x, y) => x.localeCompare(y)),
    [bills],
  );
  const activeUser = user === '*' || userNames.includes(user) ? user : '*';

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
      user: activeUser,
      prodCode,
      prodText: prodCode === null ? lower(pv) : '',
      cust: lower(cleanText(cust)),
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
      itemFilter: false,
    };
    f.itemFilter =
      f.company !== null || f.group !== null || f.prodCode !== null || !!f.prodText;

    const billOk = (b: Bill) =>
      (b.kind === 'retail' || b.kind === 'trade') &&
      b.date >= f.from &&
      b.date <= f.to &&
      (f.kind === 'all' || b.kind === f.kind) &&
      (f.user === '*' || (b.soldBy || '-') === f.user) &&
      (!f.cust || lower(retCustOf(b)).includes(f.cust));

    const itemOk = (x: { company: string; group: string; code: number; name: string }) => {
      if (f.company !== null && lower(x.company) !== f.company) return false;
      if (f.group !== null && lower(x.group) !== f.group) return false;
      if (f.prodCode !== null && x.code !== f.prodCode) return false;
      if (f.prodText && !lower(x.name).includes(f.prodText)) return false;
      return true;
    };

    const itemMap = new Map(items.map((it) => [+it.code, it]));
    const byNo = new Map(bills.map((b) => [+b.no, b]));
    const info = (l: { code: number; name?: string }) => {
      const it = itemMap.get(+l.code);
      return {
        code: +l.code,
        name: l.name || it?.itemName || '',
        company: cleanText(it?.company),
        group: cleanText(it?.group),
      };
    };

    interface RetLineFact {
      b: Bill;
      no: number;
      _no: number;
      dayNo: number;
      date: string;
      time: string;
      type: string;
      customer: string;
      user: string;
      against: number | null;
      againstDate: string;
      code: number;
      name: string;
      company: string;
      group: string;
      qty: number;
      rate: number | null;
      disc: number | null;
      amt: number;
    }

    interface RetBillFact {
      b: Bill;
      no: number;
      _no: number;
      dayNo: number;
      date: string;
      time: string;
      type: string;
      customer: string;
      user: string;
      against: number | null;
      againstDate: string;
      items: number;
      qty: number;
      gross: number;
      disc: number;
      net: number;
    }

    const lines: RetLineFact[] = [];
    const rbills: RetBillFact[] = [];
    const sold = new Map<number, number>();

    bills.forEach((b) => {
      if (!billOk(b)) return;
      if (!b.isReturn) {
        (b.lines || []).forEach((l) => {
          const x = info(l);
          if (itemOk(x)) sold.set(x.code, (sold.get(x.code) || 0) + (+l.qty || 0));
        });
        return;
      }
      const has = b.returnOf != null && (b.returnOf as unknown) !== '';
      const orig = has ? byNo.get(+b.returnOf!) : null;
      const base = {
        b,
        no: +b.no,
        _no: +b.no,
        dayNo: dayNoOf(b, bills),
        date: b.date,
        time: timeOf(b),
        type: billTypeLabel(b),
        customer: retCustOf(b),
        user: b.soldBy || '-',
        against: has ? +b.returnOf! : null,
        againstDate: orig ? orig.date : '',
      };
      let any = false;
      (b.lines || []).forEach((l) => {
        const x = {
          ...base,
          ...info(l),
          qty: +l.qty || 0,
          rate: toNum(l.rate),
          disc: toNum(l.disc) || null,
          amt: round2(+l.net || 0),
        };
        if (!itemOk(x)) return;
        any = true;
        lines.push(x);
      });
      if (!any) return;
      const ls = b.lines || [];
      const gross =
        b.gross != null
          ? +b.gross
          : ls.reduce((a, l) => a + (+l.qty || 0) * (+l.rate || 0), 0);
      const net = +b.net || 0;
      rbills.push({
        ...base,
        items: ls.length,
        qty: round2(
          b.totalQty != null
            ? +b.totalQty
            : ls.reduce((a, l) => a + (+l.qty || 0), 0),
        ),
        gross: round2(gross),
        disc: round2(gross - net),
        net: round2(net),
      });
    });

    const byDate = (a: { date: string; no: number }, b: { date: string; no: number }) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : a.no - b.no;
    lines.sort((a, b) => byDate(a, b) || a.code - b.code);
    rbills.sort(byDate);

    const lineTot = (ls: RetLineFact[], soldMap?: Map<number, number>) => {
      const tObj: Record<string, any> = {
        qty: 0,
        amt: 0,
        nos: new Set<number>(),
        codes: new Set<number>(),
        lastDate: '',
        sq: 0,
        pct: null as number | null,
      };
      ls.forEach((x) => {
        tObj.qty += x.qty;
        tObj.amt += x.amt;
        tObj.nos.add(x.no);
        tObj.codes.add(x.code);
        if (x.date > tObj.lastDate) tObj.lastDate = x.date;
      });
      tObj.qty = round2(tObj.qty);
      tObj.amt = round2(tObj.amt);
      tObj.bills = tObj.nos.size;
      tObj.items = tObj.codes.size;
      if (soldMap) {
        tObj.codes.forEach((c: number) => {
          tObj.sq += soldMap.get(c) || 0;
        });
        tObj.sq = round2(tObj.sq);
        tObj.pct = tObj.sq ? (tObj.qty / tObj.sq) * 100 : null;
      }
      tObj.lastTxt = tObj.lastDate ? fmtDate(tObj.lastDate, '/') : '';
      return tObj;
    };

    const billTot = (bs: RetBillFact[]) => {
      const tObj = { n: bs.length, bills: bs.length, items: 0, qty: 0, gross: 0, disc: 0, net: 0 };
      bs.forEach((x) => {
        tObj.items += x.items;
        tObj.qty += x.qty;
        tObj.gross += x.gross;
        tObj.disc += x.disc;
        tObj.net += x.net;
      });
      tObj.qty = round2(tObj.qty);
      tObj.gross = round2(tObj.gross);
      tObj.disc = round2(tObj.disc);
      tObj.net = round2(tObj.net);
      return tObj;
    };

    function groupBy<T extends Record<string, any>>(
      list: T[],
      k: string,
      cmp?: (a: any, b: any) => number,
    ) {
      const m = new Map<
        string,
        { key: string; label: string; _blank: boolean; date: string; code?: number; name?: string; list: T[] }
      >();
      list.forEach((x) => {
        const v = x[k];
        const key = k === 'item' ? String(x.code) : lower(v);
        let g = m.get(key);
        if (!g) {
          const label =
            k === 'item'
              ? `${x.code} - ${x.name}`
              : k === 'date'
                ? fmtDate(x.date, '/')
                : v || RET_BLANK[k] || '-';
          g = {
            key,
            label,
            _blank: !v && k !== 'item',
            date: x.date,
            code: x.code,
            name: x.name,
            list: [],
          };
          m.set(key, g);
        }
        g.list.push(x);
      });
      const gs = Array.from(m.values());
      return gs.sort(
        cmp ||
          (k === 'date'
            ? (a, b) => (a.date < b.date ? -1 : 1)
            : (a, b) =>
                Number(!!a._blank) - Number(!!b._blank) ||
                String(k === 'item' ? a.name : a.label).localeCompare(
                  String(k === 'item' ? b.name : b.label),
                  undefined,
                  { numeric: true },
                )),
      );
    }

    const cnt = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
    let cols: ColDef[];
    const rows: Record<string, any>[] = [];
    let tot: Record<string, any>;
    let note: string;
    const titleBits = [
      `${r.no}. ${r.title}`,
      RET_BY[id].find((o) => o[0] === by)?.[1] || '',
    ];

    if (id === 'stock') {
      const summary = by !== 'item' && view === 'summary';
      const mk = (gl: RetLineFact[]) => lineTot(gl, sold);
      const itemRows = (gl: RetLineFact[]) =>
        groupBy(gl, 'item').map((g) => {
          const tObj = mk(g.list);
          return Object.assign(tObj, {
            code: g.code,
            _code: g.code,
            name: g.name,
            company: g.list[0].company,
            group: g.list[0].group,
            label: g.name,
          });
        });
      const cmp =
        sortVal === 'qty'
          ? (a: any, b: any) =>
              b.qty - a.qty || b.amt - a.amt || String(a.label).localeCompare(String(b.label))
          : sortVal === 'amt'
            ? (a: any, b: any) =>
                b.amt - a.amt || b.qty - a.qty || String(a.label).localeCompare(String(b.label))
            : sortVal === 'pct'
              ? (a: any, b: any) =>
                  (b.pct == null ? -1 : b.pct) - (a.pct == null ? -1 : a.pct) || b.qty - a.qty
              : (a: any, b: any) =>
                  Number(!!a._blank) - Number(!!b._blank) ||
                  String(a.label).localeCompare(String(b.label), undefined, { numeric: true });
      const MC = [
        C('Return Bills', 'bills', 'num', 1),
        C('Return Qty', 'qty', 'qty', 1),
        C('Return Amount', 'amt', 'money', 1),
        C('Sale Qty', 'sq', 'qty', 1),
        C('Return %', 'pct', 'pct', 1),
        C('Last Return', 'lastTxt'),
      ];
      const icols = (skip: string | null) =>
        [C('S#', 'sn', 'num'), C('Code', 'code', 'num'), C('Item Name', 'name')].concat(
          skip === 'company' ? [] : [C('Company', 'company')],
          skip === 'group' ? [] : [C('Group', 'group')],
          MC,
        );

      if (by === 'item') {
        cols = icols(null);
        itemRows(lines)
          .sort(cmp)
          .forEach((x, i) => rows.push({ ...x, sn: i + 1 }));
      } else {
        const gs = groupBy(lines, by)
          .map((g) => Object.assign(g, mk(g.list)))
          .sort(cmp);
        if (summary) {
          cols = [
            C('S#', 'sn', 'num'),
            C(RET_DIM[by][0], 'label'),
            C('Items', 'items', 'num', 1),
            ...MC,
          ];
          gs.forEach((g, i) => rows.push({ ...g, sn: i + 1 }));
        } else {
          cols = icols(by);
          gs.forEach((g) => {
            rows.push({
              _hdr: true,
              text: `${RET_DIM[by][0]}: ${g.label}   ·   ${cnt(g.items, 'item')} returned   ·   Return Qty: ${fmtQty(g.qty)}   ·   Return Amount: ${fmtM(g.amt)}`,
            });
            itemRows(g.list)
              .sort(cmp)
              .forEach((x, i) => rows.push({ ...x, sn: i + 1 }));
            rows.push({ ...g, _sub: true, label: `Total ${g.label}` });
          });
        }
        titleBits[1] += ` – ${summary ? 'Summary' : 'Detail'}`;
      }
      tot = lineTot(lines, sold);
      tot.items = tot.codes.size;
      note =
        'Return Amount = returned line amounts after discount  ·  Sale Qty = sale of the same items in these dates  ·  Return % = Return Qty ÷ Sale Qty × 100 (a return can be of a sale made before these dates)';
    } else if (id === 'item') {
      const all = [
        C('Date', 'date', 'date'),
        C('Time', 'time'),
        C('Return#', 'no', 'num'),
        C('Against Bill#', 'against', 'num'),
        C('Customer', 'customer'),
        C('Type', 'type'),
        C('User', 'user'),
        C('Code', 'code', 'num'),
        C('Item Name', 'name'),
        C('Qty', 'qty', 'qty', 1),
        C('Rate', 'rate', 'money'),
        C('Disc%', 'disc', 'num'),
        C('Amount', 'amt', 'money', 1),
      ];
      const skip =
        by === 'item' ? ['code', 'name'] : by === 'customer' ? ['customer'] : [];
      cols = all.filter((c) => !skip.includes(c.k));
      if (by === 'date') {
        lines.forEach((x) => rows.push(x));
      } else {
        groupBy(lines, by).forEach((g) => {
          const tObj = lineTot(g.list);
          rows.push({
            _hdr: true,
            text:
              `${RET_DIM[by][0]}: ${g.label}   ·   ${cnt(tObj.bills, 'return bill')}` +
              (by === 'item' ? '' : `   ·   ${cnt(tObj.items, 'item')}`) +
              `   ·   Qty: ${fmtQty(tObj.qty)}   ·   Amount: ${fmtM(tObj.amt)}`,
          });
          g.list.forEach((x) => rows.push(x));
          rows.push({ ...tObj, _sub: true, label: `Total ${g.label}` });
        });
      }
      tot = lineTot(lines);
      note =
        'Return# = the sale return bill  ·  Against Bill# = the sale bill it was returned from (blank: returned without a bill)  ·  Amount = line amount after discount  ·  Double-click a line to open its return bill';
    } else {
      const BC = [
        C('Return Bills', 'bills', 'num', 1),
        C('Qty', 'qty', 'qty', 1),
        C('Gross', 'gross', 'money', 1),
        C('Discount', 'disc', 'money', 1),
        C('Bill Net', 'net', 'money', 1),
      ];
      if (by === 'bill') {
        cols = [
          C('Date', 'date', 'date'),
          C('Time', 'time'),
          C('Return#', 'no', 'num'),
          C('Daily#', 'dayNo', 'num'),
          C('Against Bill#', 'against', 'num'),
          C('Bill Date', 'againstDate', 'date'),
          C('Customer', 'customer'),
          C('Type', 'type'),
          C('User', 'user'),
          C('Items', 'items', 'num'),
          C('Qty', 'qty', 'qty', 1),
          C('Gross', 'gross', 'money', 1),
          C('Discount', 'disc', 'money', 1),
          C('Bill Net', 'net', 'money', 1),
        ];
        rbills.forEach((x) => rows.push(x));
        tot = billTot(rbills);
      } else if (by === 'lines') {
        cols = [
          C('Code', 'code', 'num'),
          C('Item Name', 'name'),
          C('Company', 'company'),
          C('Group', 'group'),
          C('Qty', 'qty', 'qty', 1),
          C('Rate', 'rate', 'money'),
          C('Disc%', 'disc', 'num'),
          C('Amount', 'amt', 'money', 1),
        ];
        const byBill = new Map<number, RetLineFact[]>();
        lines.forEach((x) => {
          const arr = byBill.get(x.no) || [];
          arr.push(x);
          byBill.set(x.no, arr);
        });
        rbills.forEach((b) => {
          const ls = byBill.get(b.no) || [];
          const tObj = lineTot(ls);
          rows.push({
            _hdr: true,
            _no: b.no,
            text:
              `Return# ${b.no}   ·   ${fmtDate(b.date, '/')} ${b.time}` +
              (b.against != null
                ? `   ·   Against Bill# ${b.against}${
                    b.againstDate ? ` of ${fmtDate(b.againstDate, '/')}` : ''
                  }`
                : '   ·   Without a sale bill') +
              `   ·   ${b.customer}   ·   ${b.type}   ·   User: ${
                b.user === '-' ? '(no user saved)' : b.user
              }`,
          });
          ls.forEach((x) => rows.push(x));
          rows.push({
            ...tObj,
            _sub: true,
            label:
              `Total Return# ${b.no}` +
              (Math.abs(b.net - tObj.amt) > 0.004 && !f.itemFilter
                ? `   (Bill Net after Less: ${fmtM(b.net)})`
                : ''),
          });
        });
        tot = lineTot(lines);
      } else {
        const gs = groupBy(rbills, by);
        cols = [C('S#', 'sn', 'num'), C(RET_DIM[by][0], 'label'), ...BC];
        gs.forEach((g, i) =>
          rows.push({ sn: i + 1, label: g.label, ...billTot(g.list) }),
        );
        tot = billTot(rbills);
      }
      note =
        'Bill Net = what the return bill came to after its discount and Less  ·  Against Bill# = the sale bill it was returned from (blank: returned without a bill)' +
        (by === 'bill' || by === 'lines' ? '  ·  Double-click a bill to open it' : '') +
        (f.itemFilter
          ? by === 'lines'
            ? '  ·  Only the items that match the filters are listed'
            : '  ·  Bills that have the chosen items are shown with their whole amounts'
          : '');
    }

    const lt = lineTot(lines, sold);
    const bt = billTot(rbills);
    return {
      r,
      f,
      cols,
      rows,
      tot,
      note,
      list: id === 'bill' && by !== 'lines' ? rbills : lines,
      lt,
      bt,
      title: titleBits.join('  –  '),
    };
  }, [
    availReps,
    repId,
    by,
    view,
    sortVal,
    from,
    to,
    kind,
    activeUser,
    dimFilters,
    prod,
    cust,
    items,
    bills,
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
    if (f.kind !== 'all') bits.push(f.kind === 'retail' ? 'Retail only' : 'Trade only');
    if (f.user !== '*') bits.push(`User: ${f.user === '-' ? '(no user saved)' : f.user}`);
    (['company', 'group'] as const).forEach((k) => {
      const v = dimFilters[k];
      if (v) bits.push(`${RET_DIM[k][0]}: ${v === SP_NONE ? RET_BLANK[k] : v}`);
    });
    if (prod.trim()) bits.push(`Item: ${prod.trim()}`);
    if (cust.trim()) bits.push(`Customer: ${cust.trim()}`);
    return bits.join('   ·   ');
  };

  const sumBits = () => {
    const b: [string, string][] = [
      ['Return Bills', String(out.bt.n)],
      ['Items', String(out.lt.items)],
      ['Return Qty', fmtQty(out.lt.qty)],
      ['Return Amount', fmtM(out.lt.amt)],
    ];
    if (out.r.id === 'stock') {
      b.push(
        ['Sale Qty', fmtQty(out.lt.sq)],
        ['Return %', out.lt.pct === null ? '-' : `${round2(out.lt.pct).toFixed(2)}%`],
      );
    } else if (out.r.id === 'bill' || !out.f.itemFilter) {
      b.push(['Bill Net', fmtM(out.bt.net)]);
    }
    return b;
  };

  const emptyText = () =>
    !bills.some((b) => b.isReturn)
      ? 'No sale returns saved yet.'
      : 'No sale returns for these dates and filters.';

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
      ? `<tr>${totalRowHtml(cols, 'Grand Total', out.tot)}</tr>`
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
    if (out.list.length) rowsOut.push(tline('Grand Total', out.tot));
    downloadCsv(
      `${out.r.title.replace(/\s+/g, '_')}_${out.r.no}_${by}_${todayISO()}.csv`,
      rowsOut,
    );
  };

  const handlersRef = useRef({
    setReport: (id: string) => {
      if (availReps.some((r) => r.id === id)) setRepId(id as RetId);
    },
    print: printIt,
  });
  handlersRef.current = {
    setReport: (id: string) => {
      if (availReps.some((r) => r.id === id)) setRepId(id as RetId);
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

  const dlId = `dl-items-ret-${win.id}`;

  return (
    <div className="ilist rpt pl-rpt si-rpt rt-rpt">
      <div className="il-bar">
        <label className="b">
          Report{' '}
          <select value={repId} onChange={(e) => setRepId(e.target.value as RetId)}>
            {availReps.map((r) => (
              <option key={r.id} value={r.id}>
                {r.no}. {r.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Report Wise{' '}
          <select
            value={by}
            onChange={(e) =>
              setKeepBy((p) => ({ ...p, [repId]: e.target.value }))
            }
          >
            {byOpts.map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </label>
        {repId === 'stock' && by !== 'item' && (
          <label>
            Show{' '}
            <select
              value={view}
              onChange={(e) => setView(e.target.value as 'detail' | 'summary')}
            >
              <option value="detail">Detail (items under each)</option>
              <option value="summary">Summary (totals)</option>
            </select>
          </label>
        )}
        {repId === 'stock' && (
          <label>
            Sort{' '}
            <select
              value={sortVal}
              onChange={(e) => setSortVal(e.target.value as typeof sortVal)}
            >
              <option value="qty">Return Qty (high to low)</option>
              <option value="amt">Return Amount (high to low)</option>
              <option value="pct">Return % (high to low)</option>
              <option value="name">Name (A to Z)</option>
            </select>
          </label>
        )}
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
        <label>
          User{' '}
          <select value={activeUser} onChange={(e) => setUser(e.target.value)}>
            <option value="*">All Users</option>
            {userNames.map((n) => (
              <option key={n} value={n}>
                {n === '-' ? '(no user saved)' : n}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="il-bar r-f">
        {(['company', 'group'] as const).map((k) => (
          <label key={k}>
            {RET_DIM[k][0]}{' '}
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
                <option value={SP_NONE}>{RET_BLANK[k]}</option>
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
          Customer{' '}
          <input
            className="rt-cust"
            placeholder="Name or part of it"
            autoComplete="off"
            spellCheck={false}
            value={cust}
            onChange={(e) => setCust(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="wbtn sm"
          onClick={() => {
            setKind('all');
            setUser('*');
            setDimFilters({ company: '', group: '' });
            setProd('');
            setCust('');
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
                    <tr
                      key={`h-${idx}`}
                      className="r-hdr"
                      title={x._no ? 'Double-click to open this return bill' : undefined}
                      onDoubleClick={() => {
                        if (x._no) {
                          const b = bills.find((z) => z.no === +x._no);
                          if (b) {
                            openDocViewer({
                              title: `Bill # ${b.no}`,
                              html: billHTML(b, billTemplateCtx),
                              printKind: 'thermal',
                              bill: b,
                            });
                          }
                        }
                      }}
                    >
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
                    key={`${x._no ?? x._code ?? idx}-${idx}`}
                    title={
                      out.r.id === 'stock'
                        ? x._code != null
                          ? 'Double-click to see every return of this item (106)'
                          : undefined
                        : x._no
                          ? 'Double-click to open this return bill'
                          : undefined
                    }
                    onDoubleClick={() => {
                      if (out.r.id === 'stock') {
                        if (x._code != null) {
                          const it = itemByCode(+x._code);
                          setProd(it ? `${it.code} - ${it.itemName}` : String(x._code));
                          setKeepBy((p) => ({ ...p, item: 'date' }));
                          setRepId('item');
                        }
                      } else if (x._no) {
                        const b = bills.find((z) => z.no === +x._no);
                        if (b) {
                          openDocViewer({
                            title: `Bill # ${b.no}`,
                            html: billHTML(b, billTemplateCtx),
                            printKind: 'thermal',
                            bill: b,
                          });
                        }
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
              <tr>{renderTotalCells('Grand Total', out.tot)}</tr>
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
