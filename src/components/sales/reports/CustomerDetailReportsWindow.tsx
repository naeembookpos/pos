import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import { menuAllowed } from '../../../constants/permissions';
import { COUNTER_BOOKED_BY, STORE } from '../../../constants/storeConfig';
import type { Bill, CustReceipt, PosWindow } from '../../../types/pos';
import {
  cleanText,
  custKey,
  esc,
  fmtDate,
  fmtM,
  fmtQty,
  round2,
  timeOf,
  toNum,
  todayISO,
} from '../../../utils/format';
import { CVK, billHTML, receiptHTML } from '../../../utils/billTemplates';
import {
  CASH_KEY,
  billCust,
  billTypeLabel,
  dayNoOf,
  retailCust,
  retailOwn,
} from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { downloadCsv } from '../../../utils/reportExport';
import { SuggestPicker, type PickerItem } from '../../common/SuggestPicker';

type CusId = 'bills' | 'receipt' | 'debit' | 'credit' | 'one' | 'company';

interface CusReportDef {
  id: CusId;
  no: number;
  menu: string;
  title: string;
}

const CUS_REPORTS: CusReportDef[] = [
  { id: 'bills', no: 115, menu: 'Customer Sale Bills Detail-115', title: 'Customer Sale Bills Detail' },
  { id: 'receipt', no: 118, menu: 'Customer Cash Receipts Detail-118', title: 'Customer Cash Receipts Detail' },
  { id: 'debit', no: 119, menu: 'Customer Debit Notes Detail-119', title: 'Customer Debit Notes Detail' },
  { id: 'credit', no: 120, menu: 'Customer Credit Notes Detail-120', title: 'Customer Credit Notes Detail' },
  { id: 'one', no: 121, menu: 'One Customer Sale Summary of All Companies-121', title: 'One Customer Sale Summary of All Companies' },
  { id: 'company', no: 123, menu: 'Customer Wise Company Sale Summary-123', title: 'Customer Wise Company Sale Summary' },
];

const CUS_WALKIN = '\u0001walkin';
const SP_NONE = '__none__';
const lower = (v: unknown) => String(v == null ? '' : v).toLowerCase();

const cusBy = (id: CusId): [string, string][] => {
  if (id === 'one') {
    return [
      ['company', 'Company Wise (A to Z)'],
      ['net', 'Company Wise (highest Net Sale first)'],
    ];
  }
  if (id === 'company') {
    return [
      ['town', 'Town Wise (customers under each town)'],
      ['customer', 'Customer Wise (A to Z)'],
      ['company', 'Company Wise (customers under each company)'],
    ];
  }
  if (id === 'bills') {
    return [
      ['bills', 'Bill Wise with Items'],
      ['customer', 'Customer Wise (one line a bill)'],
      ['date', 'Date Wise (all bills)'],
      ['totals', 'Customer Wise (totals)'],
    ];
  }
  const nm = id === 'receipt' ? 'Receipt' : 'Note';
  return [
    ['doc', `${nm} Wise with Details`],
    ['customer', 'Customer Wise'],
    ['date', 'Date Wise (all lines)'],
    ['voucher', `${nm} Wise (one line each)`],
    ['user', 'User Wise (Login)'],
    ['town', 'Town Wise'],
    ['totals', 'Customer Wise (totals)'],
  ];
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

interface OneBox {
  sale: number;
  ret: number;
  net: number;
  rec: number;
  slip: number;
  cash: number;
  cn: number;
  dn: number;
}

export interface CustomerReportsProps {
  mode?: string;
  startId?: CusId;
}

export const CustomerDetailReportsWindow: React.FC<{
  win: PosWindow;
  props?: CustomerReportsProps;
}> = ({ win, props }) => {
  const {
    items,
    bills,
    billPays,
    receipts,
    custNotes,
    customers,
    lists,
    curUser,
    can,
    custBalance,
    itemByCode,
    billTemplateCtx,
    openDocViewer,
    registerWinHandlers,
    toast,
    curName,
    prn,
  } = usePos();

  const seeBal = can('sales.rpt.customer_balances');
  const reps = useMemo(
    () =>
      CUS_REPORTS.filter((r) =>
        menuAllowed(curUser, [
          'Retail Sale',
          'Sale Reports',
          'Customer Reports',
          r.menu,
        ]),
      ),
    [curUser],
  );
  const availReps = reps.length ? reps : CUS_REPORTS;
  const rawInit = (props?.startId ||
    (props?.mode === 'activity' || props?.mode === 'balances' ? 'bills' : props?.mode) ||
    availReps[0].id) as CusId;
  const initId = availReps.some((r) => r.id === rawInit) ? rawInit : availReps[0].id;

  const td = todayISO();
  const [repId, setRepId] = useState<CusId>(initId);
  const [keepBy, setKeepBy] = useState<Record<CusId, string>>({
    bills: 'bills',
    receipt: 'doc',
    debit: 'customer',
    credit: 'customer',
    one: 'company',
    company: 'town',
  });
  const [from, setFrom] = useState(
    initId === 'one' ? td.slice(0, 5) + '01-01' : td.slice(0, 8) + '01',
  );
  const [to, setTo] = useState(td);
  const [kind, setKind] = useState<'all' | 'retail' | 'trade'>('all');
  const [which, setWhich] = useState<'all' | 'sales' | 'returns'>('all');
  const [user, setUser] = useState('*');
  const [comp, setComp] = useState('');
  const [custInput, setCustInput] = useState('');
  const [town, setTown] = useState('');
  const [sm, setSm] = useState('');
  const [walk, setWalk] = useState(false);

  const byOpts = cusBy(repId);
  const by = byOpts.some((o) => o[0] === keepBy[repId])
    ? keepBy[repId]
    : byOpts[0][0];

  const isBills = repId === 'bills' || repId === 'company';
  const collOf = (id: CusId): CustReceipt[] =>
    id === 'one'
      ? receipts.concat(custNotes)
      : id === 'receipt'
        ? receipts
        : custNotes.filter((v) => v.kind === id);

  const uniq = (arr: (string | undefined)[]) => {
    const m = new Map<string, string>();
    arr.map(cleanText).filter(Boolean).forEach((v) => {
      if (!m.has(v.toLowerCase())) m.set(v.toLowerCase(), v);
    });
    return Array.from(m.values()).sort((a, b) => a.localeCompare(b));
  };

  const vsForFilter = useMemo(
    () => (isBills ? [] : collOf(repId)),
    [isBills, repId, receipts, custNotes],
  );

  const townOpts = useMemo(
    () =>
      uniq([
        ...(lists.town || []),
        ...customers.map((c) => c.town),
        ...bills.map((b) => (b.kind === 'trade' ? b.town : '')),
        ...vsForFilter.flatMap((v) => v.lines.map((l) => l.town)),
      ]),
    [lists, customers, bills, vsForFilter],
  );

  const compOpts = useMemo(
    () => ({
      vals: uniq([...(lists.company || []), ...items.map((it) => it.company)]),
      blank: items.some((it) => !cleanText(it.company)),
    }),
    [lists, items],
  );

  const smOpts = useMemo(
    () =>
      uniq(
        [
          ...(lists.salesman || []),
          ...bills.map((b) => (b.kind === 'trade' ? b.bookedBy : b.salesman)),
        ].filter((s) => s !== COUNTER_BOOKED_BY),
      ),
    [lists, bills],
  );

  const userOpts = useMemo(() => {
    if (repId === 'one') {
      return uniq([...bills.map((b) => b.soldBy || ''), ...vsForFilter.map((v) => v.by || '')]);
    }
    return isBills
      ? uniq(bills.map((b) => b.soldBy || ''))
      : uniq(vsForFilter.map((v) => v.by || ''));
  }, [repId, isBills, bills, vsForFilter]);

  const activeUser = user === '*' || userOpts.includes(user) ? user : '*';

  const custPickerItems = useMemo<PickerItem[]>(() => {
    const have = new Set(customers.map((c) => c.key));
    const extra = new Map<string, PickerItem>();
    const add = (key: string, name: unknown, townNm: unknown) => {
      const nm = cleanText(name);
      if (!key || !nm || key === CASH_KEY || have.has(key) || extra.has(key)) return;
      extra.set(key, {
        name: nm,
        sub: [cleanText(townNm), '(not in customers list)']
          .filter(Boolean)
          .join('  ·  '),
      });
    };
    bills.forEach((b) => {
      if (b.kind === 'trade') add(custKey(b.customer), b.customer, b.town);
      else if (retailOwn(b, customers)) add(retailCust(b), b.name, '');
    });
    receipts.concat(custNotes).forEach((v) =>
      (v.lines || []).forEach((l) => add(l.key, l.name, l.town)),
    );
    const saved: PickerItem[] = customers
      .filter((c) => c.key !== CASH_KEY)
      .map((c) => ({
        name: c.name,
        sub: [c.town, c.tel].filter(Boolean).join('  ·  '),
      }));
    return saved
      .concat(Array.from(extra.values()))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [customers, bills, receipts, custNotes]);

  const payMap = useMemo(() => new Map(billPays.map((p) => [p.no, p])), [billPays]);

  const setRange = (r: 'today' | 'month' | 'year' | 'all') => {
    const now = todayISO();
    if (r === 'today') {
      setFrom(now);
      setTo(now);
    } else if (r === 'month') {
      setFrom(now.slice(0, 8) + '01');
      setTo(now);
    } else if (r === 'year') {
      setFrom(now.slice(0, 5) + '01-01');
      setTo(now);
    } else {
      setFrom('');
      setTo('');
    }
  };

  const out = useMemo(() => {
    const r = availReps.find((x) => x.id === repId) || availReps[0];
    const id = r.id;
    const cv = cleanText(custInput);
    const ck = custKey(cv);
    const exact =
      !!cv &&
      (customers.some((c) => c.key === ck) ||
        bills.some((b) => custKey(billCust(b)) === ck));
    const f = {
      from: from || '0000-00-00',
      to: to || '9999-99-99',
      kind,
      which,
      user: activeUser,
      custKey: exact ? ck : null,
      custWords: exact ? [] : lower(cv).split(' ').filter(Boolean),
      town: town ? lower(town) : null,
      sm: sm ? lower(sm) : null,
      walk,
      company: comp ? (comp === SP_NONE ? '' : lower(comp)) : null,
    };

    const custOk = (key: string, name: string, townNm: string) =>
      (f.custKey !== null
        ? key === f.custKey
        : f.custWords.every((wd) => lower(`${name} ${townNm}`).includes(wd))) &&
      (f.town === null || lower(townNm) === f.town);

    const cMap = new Map(customers.map((c) => [c.key, c]));
    const itemMap = new Map(items.map((it) => [+it.code, it]));

    const billRows = () => {
      const list: any[] = [];
      bills.forEach((b: Bill) => {
        if (
          (b.kind !== 'retail' && b.kind !== 'trade') ||
          b.date < f.from ||
          b.date > f.to ||
          (f.kind !== 'all' && b.kind !== f.kind)
        ) {
          return;
        }
        if ((f.which === 'sales' && b.isReturn) || (f.which === 'returns' && !b.isReturn)) {
          return;
        }
        if (f.user !== '*' && (b.soldBy || '') !== f.user) return;
        const T = b.kind === 'trade';
        const isWalk = T ? custKey(b.customer) === CASH_KEY : !retailOwn(b, customers);
        if (isWalk && !f.walk) return;
        const key = isWalk ? CUS_WALKIN : T ? custKey(b.customer) : retailCust(b);
        const c = isWalk ? null : cMap.get(key) || null;
        const name = isWalk ? 'Walk-in / Counter Sale' : c ? c.name : cleanText(billCust(b));
        const townNm = isWalk ? '' : cleanText((c && c.town) || (T ? b.town : ''));
        const smRaw = cleanText(T ? b.bookedBy : b.salesman);
        const smNm = smRaw === COUNTER_BOOKED_BY ? '' : smRaw;
        if (!custOk(key, name, townNm) || (f.sm !== null && lower(smNm) !== f.sm)) return;
        const s = b.isReturn ? -1 : 1;
        const ls = b.lines || [];
        const gross =
          b.gross != null
            ? +b.gross
            : ls.reduce((a, l) => a + (+l.qty || 0) * (+l.rate || 0), 0);
        const net = +b.net || 0;
        const qty =
          b.totalQty != null
            ? +b.totalQty
            : ls.reduce((a, l) => a + (+l.qty || 0), 0);
        const p = b.isReturn ? null : payMap.get(b.no);
        const addr = isWalk
          ? ''
          : cleanText(c ? [c.address, c.address2].filter(Boolean).join(', ') : T ? b.address : '');
        list.push({
          b,
          _no: +b.no,
          key,
          name,
          town: townNm,
          addr,
          tel: c ? cleanText(c.tel) : '',
          walk: isWalk,
          sm: smNm,
          date: b.date,
          time: timeOf(b),
          no: +b.no,
          dayNo: dayNoOf(b, bills),
          type: billTypeLabel(b),
          pay: T ? (isWalk ? 'Cash' : 'Credit') : b.saleType || 'Counter Sale',
          user: b.soldBy || '',
          items: ls.length,
          isRet: !!b.isReturn,
          qty: round2(s * qty),
          gross: round2(s * gross),
          disc: round2(s * (gross - net)),
          net: round2(s * net),
          paid: p ? round2(+p.amount || 0) : 0,
        });
      });
      return list.sort((a, b) =>
        a.date < b.date ? -1 : a.date > b.date ? 1 : a.no - b.no,
      );
    };

    const companyRows = () => {
      const m = new Map<
        string,
        { key: string; name: string; town: string; walk: boolean; company: string; sale: number; ret: number; nos: Set<number> }
      >();
      bills.forEach((b) => {
        if (
          (b.kind !== 'retail' && b.kind !== 'trade') ||
          b.date < f.from ||
          b.date > f.to ||
          (f.kind !== 'all' && b.kind !== f.kind)
        ) {
          return;
        }
        if (f.user !== '*' && (b.soldBy || '') !== f.user) return;
        const T = b.kind === 'trade';
        const isWalk = T ? custKey(b.customer) === CASH_KEY : !retailOwn(b, customers);
        if (isWalk && !f.walk) return;
        const key = isWalk ? CUS_WALKIN : T ? custKey(b.customer) : retailCust(b);
        const c = isWalk ? null : cMap.get(key) || null;
        const name = isWalk ? 'Walk-in / Counter Sale' : c ? c.name : cleanText(billCust(b));
        const townNm = isWalk ? '' : cleanText((c && c.town) || (T ? b.town : ''));
        const smRaw = cleanText(T ? b.bookedBy : b.salesman);
        const smNm = smRaw === COUNTER_BOOKED_BY ? '' : smRaw;
        if (!custOk(key, name, townNm) || (f.sm !== null && lower(smNm) !== f.sm)) return;
        const ls = b.lines || [];
        const lineSum = ls.reduce((a, l) => a + (+l.net || 0), 0);
        const factor = lineSum ? (+b.net || 0) / lineSum : 1;
        ls.forEach((l) => {
          const company = cleanText(itemMap.get(+l.code)?.company);
          if (f.company !== null && lower(company) !== f.company) return;
          const mk = `${key}\u0002${lower(company)}`;
          let o = m.get(mk);
          if (!o) {
            o = { key, name, town: townNm, walk: isWalk, company, sale: 0, ret: 0, nos: new Set() };
            m.set(mk, o);
          }
          const amt = (+l.net || 0) * factor;
          if (b.isReturn) o.ret += amt;
          else o.sale += amt;
          o.nos.add(b.no);
        });
      });
      return Array.from(m.values());
    };

    const oneRows = () => {
      interface OneCust {
        key: string;
        name: string;
        town: string;
        walk: boolean;
        tel: string;
        addrs: string[];
        comps: Map<string, { company: string; sale: number; ret: number }>;
        sale: number;
        ret: number;
        rec: number;
        slip: number;
        cn: number;
        dn: number;
        nSale: number;
        nRet: number;
        lines?: { company: string; _blank: boolean; sale: number; ret: number; net: number }[];
        box?: OneBox;
      }
      const m = new Map<string, OneCust | null>();
      const custOf = (key: string, nameIn: string, townIn: string) => {
        if (m.has(key)) return m.get(key) || null;
        const c = cMap.get(key) || null;
        const name = c ? c.name : cleanText(nameIn);
        const townNm = cleanText((c && c.town) || townIn || '');
        const o: OneCust | null = custOk(key, name, townNm)
          ? {
              key,
              name,
              town: townNm,
              walk: false,
              tel: c ? cleanText(c.tel) : '',
              addrs: c ? [c.address, c.address2].map(cleanText).filter(Boolean) : [],
              comps: new Map(),
              sale: 0,
              ret: 0,
              rec: 0,
              slip: 0,
              cn: 0,
              dn: 0,
              nSale: 0,
              nRet: 0,
            }
          : null;
        m.set(key, o);
        return o;
      };
      bills.forEach((b) => {
        if (b.kind !== 'retail' && b.kind !== 'trade') return;
        const T = b.kind === 'trade';
        if (T ? custKey(b.customer) === CASH_KEY : !retailOwn(b, customers)) return;
        const key = T ? custKey(b.customer) : retailCust(b);
        const p = payMap.get(b.no);
        const pDate = p ? p.date || b.date : '';
        const pIn =
          !!p &&
          !!(+p.amount) &&
          pDate >= f.from &&
          pDate <= f.to &&
          (f.user === '*' || (p.cashier || '') === f.user);
        const bIn =
          b.date >= f.from && b.date <= f.to && (f.user === '*' || (b.soldBy || '') === f.user);
        if (!pIn && !bIn) return;
        const o = custOf(key, billCust(b), T ? b.town || '' : '');
        if (!o) return;
        if (pIn && p) o.slip += +p.amount || 0;
        if (!bIn) return;
        if (b.isReturn) o.nRet++;
        else o.nSale++;
        const ls = b.lines || [];
        const lineSum = ls.reduce((a, l) => a + (+l.net || 0), 0);
        const factor = lineSum ? (+b.net || 0) / lineSum : 1;
        ls.forEach((l) => {
          const company = cleanText(itemMap.get(+l.code)?.company);
          const ck2 = lower(company);
          let x = o.comps.get(ck2);
          if (!x) {
            x = { company, sale: 0, ret: 0 };
            o.comps.set(ck2, x);
          }
          const amt = (+l.net || 0) * factor;
          if (b.isReturn) {
            x.ret += amt;
            o.ret += amt;
          } else {
            x.sale += amt;
            o.sale += amt;
          }
        });
        if (!ls.length) {
          if (b.isReturn) o.ret += +b.net || 0;
          else o.sale += +b.net || 0;
        }
      });
      receipts.concat(custNotes).forEach((v) => {
        if (v.date < f.from || v.date > f.to || (f.user !== '*' && (v.by || '') !== f.user)) return;
        (v.lines || []).forEach((l) => {
          const amt = +l.amount || 0;
          if (!amt) return;
          const o = custOf(l.key, l.name, l.town || '');
          if (!o) return;
          if (v.kind === 'debit') o.dn += amt;
          else if (v.kind === 'credit') o.cn += amt;
          else o.rec += amt;
        });
      });
      if (f.custKey !== null && f.custKey !== CASH_KEY && !m.has(f.custKey)) {
        custOf(f.custKey, custInput, '');
      }
      return Array.from(m.values())
        .filter((x): x is OneCust => !!x)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    };

    const voucherRows = (vid: CusId) => {
      const list: any[] = [];
      collOf(vid).forEach((v) => {
        if (v.date < f.from || v.date > f.to || (f.user !== '*' && (v.by || '') !== f.user)) return;
        (v.lines || []).forEach((l, i) => {
          const c = cMap.get(l.key) || null;
          const name = c ? c.name : cleanText(l.name);
          const townNm = cleanText(l.town || (c && c.town));
          if (!custOk(l.key, name, townNm)) return;
          const amt = round2(+l.amount || 0);
          const before = toNum((l as unknown as { balBefore?: number }).balBefore);
          list.push({
            v,
            _vno: +v.no,
            key: l.key,
            name,
            town: townNm,
            tel: c ? cleanText(c.tel) : '',
            date: v.date,
            time: timeOf(v),
            no: +v.no,
            line: i,
            ref: v.ref || '',
            by: v.by || '',
            desc: l.desc || '',
            amt,
            before,
            after: before === null ? null : round2(before + (vid === 'debit' ? amt : -amt)),
          });
        });
      });
      return list.sort((a, b) =>
        a.date < b.date ? -1 : a.date > b.date ? 1 : a.no - b.no || a.line - b.line,
      );
    };

    function groupBy<T>(list: T[], keyFn: (x: T) => string, init: (x: T) => Record<string, any>) {
      const m = new Map<string, any>();
      list.forEach((x) => {
        const key = keyFn(x);
        let g = m.get(key);
        if (!g) {
          g = { ...init(x), list: [] as T[] };
          m.set(key, g);
        }
        g.list.push(x);
      });
      return Array.from(m.values());
    }

    const byLabel = (a: any, b: any) =>
      Number(!!a._last) - Number(!!b._last) ||
      String(a.label).localeCompare(String(b.label), undefined, { numeric: true });

    const balNow = (g: { walk?: boolean; key: string; name: string }) =>
      seeBal && !g.walk && g.key !== CUS_WALKIN ? custBalance(g.name) : null;

    const billTot = (ls: any[]) => {
      const tObj: Record<string, number> = {
        n: ls.length,
        sales: 0,
        rets: 0,
        salesAmt: 0,
        retAmt: 0,
        qty: 0,
        gross: 0,
        disc: 0,
        net: 0,
        paid: 0,
        items: 0,
      };
      ls.forEach((x) => {
        if (x.isRet) {
          tObj.rets++;
          tObj.retAmt -= x.net;
        } else {
          tObj.sales++;
          tObj.salesAmt += x.net;
        }
        tObj.qty += x.qty;
        tObj.gross += x.gross;
        tObj.disc += x.disc;
        tObj.net += x.net;
        tObj.paid += x.paid;
        tObj.items += x.items;
      });
      (['salesAmt', 'retAmt', 'qty', 'gross', 'disc', 'net', 'paid'] as const).forEach((k2) => {
        tObj[k2] = round2(tObj[k2]);
      });
      return tObj;
    };

    const vTot = (ls: any[]) => {
      const nos = new Set<number>();
      const keys = new Set<string>();
      let amt = 0;
      let lastDate = '';
      ls.forEach((x) => {
        amt += x.amt;
        nos.add(x.no);
        keys.add(x.key);
        if (x.date > lastDate) lastDate = x.date;
      });
      return {
        n: ls.length,
        amt: round2(amt),
        vouchers: nos.size,
        custs: keys.size,
        lastDate,
      };
    };

    const cnt = (n: number, one: string, many?: string) =>
      `${n} ${n === 1 ? one : many || `${one}s`}`;
    const custHead = (g: any) =>
      `Customer: ${g.label}${g.town ? `  (${g.town})` : ''}${
        g.tel ? `   ·   Ph: ${g.tel}` : ''
      }`;
    const custGroups = (ls: any[]) =>
      groupBy(ls, (x) => x.key, (x) => ({
        key: x.key,
        label: x.name,
        town: x.town,
        addr: x.addr,
        tel: x.tel,
        walk: x.key === CUS_WALKIN,
        _last: x.key === CUS_WALKIN,
        name: x.name,
      })).sort(byLabel);

    const k = by;
    const K = id === 'bills' ? null : id === 'one' ? null : CVK[id as 'receipt' | 'debit' | 'credit'];
    let cols: ColDef[];
    const rows: Record<string, any>[] = [];
    let tot: Record<string, any>;
    let note: string;
    let list: any[];
    let noHead = false;
    let noFoot = false;
    let grand = 'Grand Total';
    const title = `${r.no}. ${r.title}  –  ${cusBy(id).find((o) => o[0] === k)?.[1] || ''}`;

    if (id === 'one') {
      list = oneRows();
      const blank0 = (v: number) => (Math.abs(v) < 0.005 ? null : v);
      cols = [
        C('Sr#', 'sn', 'num'),
        C('Company Name', 'name'),
        C('Sale', 'sale', 'money', 1),
        C('Return', 'ret', 'money', 1),
        C('Net Sale', 'net', 'money', 1),
      ];
      tot = { custs: list.length, sale: 0, ret: 0, net: 0, rec: 0, slip: 0, cash: 0, cn: 0, dn: 0 };
      list.forEach((o) => {
        o.lines = Array.from(o.comps.values())
          .map((x: any) => ({
            company: x.company || '(No Company)',
            _blank: !x.company,
            sale: round2(x.sale),
            ret: round2(x.ret),
            net: round2(x.sale - x.ret),
          }))
          .sort(
            k === 'net'
              ? (a: any, b: any) => b.net - a.net || a.company.localeCompare(b.company)
              : (a: any, b: any) =>
                  Number(a._blank) - Number(b._blank) ||
                  a.company.localeCompare(b.company, undefined, { numeric: true }),
          );
        const box: OneBox = {
          sale: round2(o.sale),
          ret: round2(o.ret),
          net: round2(o.sale - o.ret),
          rec: round2(o.rec),
          slip: round2(o.slip),
          cash: round2(o.rec + o.slip),
          cn: round2(o.cn),
          dn: round2(o.dn),
        };
        o.box = box;
        (Object.keys(box) as (keyof OneBox)[]).forEach((k2) => {
          tot[k2] += box[k2];
        });
        const bal = balNow(o);
        rows.push({
          _cust: true,
          name: o.name,
          addr: o.addrs.join(', '),
          town: o.town,
          tel: o.tel,
          info:
            cnt(o.nSale, 'sale bill') +
            (o.nRet ? `, ${cnt(o.nRet, 'return')}` : '') +
            `   ·   ${cnt(o.lines.length, 'company', 'companies')}` +
            (bal === null ? '' : `   ·   Balance now: ${fmtM(bal)}`),
        });
        const idle = !o.lines.length && !box.cash && !box.cn && !box.dn && !box.sale && !box.ret;
        if (!o.lines.length) {
          rows.push({
            _hdr: true,
            text: idle
              ? `No bills, receipts or notes of this customer from ${
                  from ? fmtDate(from, '/') : 'start'
                } to ${fmtDate(to || todayISO(), '/')}   ·   Try This Year or All Dates`
              : 'No sale or return bills for these dates',
          });
        }
        o.lines.forEach((x: any, i: number) =>
          rows.push({
            sn: i + 1,
            _cname: o.name,
            name: x.company,
            sale: x.sale,
            ret: blank0(x.ret),
            net: blank0(x.net),
          }),
        );
        rows.push({ _sub: true, label: 'Totals>>>', sale: box.sale, ret: box.ret, net: box.net });
        rows.push({ _box: true, name: o.name, box });
      });
      (['sale', 'ret', 'net', 'rec', 'slip', 'cash', 'cn', 'dn'] as const).forEach((k2) => {
        tot[k2] = round2(tot[k2]);
      });
      noFoot = list.length < 2;
      grand = `Grand Totals (${cnt(list.length, 'customer')})>>>`;
      note =
        "Sale and Return = the customer's bills, company wise, after discount and the bill's Less  ·  Net Sale = Sale − Return  ·  Cash Received = cash receipts + Bill Payment Slips  ·  Credit / Debit Note = the customer's notes for these dates  ·  Walk-in / counter sales are not in this report" +
        (f.custKey === null && list.length > 1 ? '  ·  Pick one customer above to see only that customer' : '') +
        "  ·  Double-click a company line to see the customer's bills (115)";
    } else if (id === 'company') {
      list = companyRows();
      const sum3 = (ls: any[]) => {
        const tObj = { sale: 0, ret: 0, net: 0 };
        ls.forEach((x) => {
          tObj.sale += x.sale;
          tObj.ret += x.ret;
        });
        tObj.sale = round2(tObj.sale);
        tObj.ret = round2(tObj.ret);
        tObj.net = round2(tObj.sale - tObj.ret);
        return tObj;
      };
      const blank0 = (v: number) => (Math.abs(v) < 0.005 ? null : v);
      const perCust = (ls: any[]) =>
        groupBy(ls, (x) => x.key, (x) => ({
          key: x.key,
          name: x.name,
          town: x.town,
          _last: x.walk,
          label: x.name,
        }))
          .sort(byLabel)
          .map((g) => {
            const tObj = sum3(g.list);
            return {
              _cname: g.name,
              name: g.name,
              town: g.town,
              sale: blank0(tObj.sale),
              ret: blank0(tObj.ret),
              net: blank0(tObj.net),
            };
          });
      tot = { ...sum3(list), custs: new Set(list.map((x) => x.key)).size };
      cols = [
        C('Sr#', 'sn', 'num'),
        C('Customer Name', 'name'),
        ...(k === 'customer' ? [C('Town', 'town')] : []),
        C('Sale', 'sale', 'money', 1),
        C('Return', 'ret', 'money', 1),
        C('Net Sale', 'net', 'money', 1),
      ];
      let sn = 0;
      if (k === 'customer') {
        perCust(list).forEach((x) => rows.push({ ...x, sn: ++sn }));
      } else {
        const gk = k === 'town' ? 'town' : 'company';
        const blankLbl = k === 'town' ? '(No Town)' : '(No Company)';
        groupBy(
          list,
          (x) => (x.walk && gk === 'town' ? '\u0003' : lower(x[gk])),
          (x) => ({
            label: x.walk && gk === 'town' ? 'Walk-in / Counter Sale' : x[gk] || blankLbl,
            _last: !x[gk],
          }),
        )
          .sort(byLabel)
          .forEach((g) => {
            const cs = perCust(g.list);
            rows.push({ _hdr: true, _grp: g.label, text: `${g.label}   ·   ${cnt(cs.length, 'customer')}` });
            cs.forEach((x) => rows.push({ ...x, sn: ++sn }));
            rows.push({
              ...sum3(g.list),
              _sub: true,
              label: `${k === 'town' ? 'Town' : 'Company'} Totals>>>`,
            });
          });
      }
      grand = 'Grand Totals>>>';
      note =
        `Sale and Return = the ${
          f.company === null ? "customer's bills" : "chosen company's items on the customer's bills"
        }, after discount and the bill's Less  ·  Net Sale = Sale − Return  ·  Double-click a customer to see its bills (115)` +
        (f.walk ? '' : '  ·  Walk-in / counter sales are left out');
    } else if (id === 'bills') {
      list = billRows();
      tot = billTot(list);
      const BC = [
        C('Items', 'items', 'num'),
        C('Qty', 'qty', 'qty', 1),
        C('Gross', 'gross', 'money', 1),
        C('Discount', 'disc', 'money', 1),
        C('Net Amount', 'net', 'money', 1),
        C('Paid at Counter', 'paid', 'money', 1),
      ];
      const head = [
        C('Date', 'date', 'date'),
        C('Time', 'time'),
        C('Bill#', 'no', 'num'),
        C('Daily#', 'dayNo', 'num'),
        C('Type', 'type'),
        C('Pay Type', 'pay'),
        C('Salesman', 'sm'),
        C('User', 'user'),
      ];
      if (k === 'date') {
        cols = head
          .slice(0, 4)
          .concat([C('Customer', 'name'), C('Town', 'town')], head.slice(4), BC);
        list.forEach((x) => rows.push(x));
      } else if (k === 'customer') {
        cols = head.concat(BC);
        custGroups(list).forEach((g) => {
          const tObj = billTot(g.list);
          const bal = balNow(g);
          rows.push({
            _hdr: true,
            text:
              `${custHead(g)}   ·   ${cnt(tObj.sales, 'sale bill')}` +
              (tObj.rets ? `, ${cnt(tObj.rets, 'return')}` : '') +
              `   ·   Net: ${fmtM(tObj.net)}` +
              (bal === null ? '' : `   ·   Balance now: ${fmtM(bal)}`),
          });
          g.list.forEach((x: any) => rows.push(x));
          rows.push({ ...tObj, _sub: true, label: `Total ${g.label}` });
        });
      } else if (k === 'bills') {
        cols = [
          C('Item Name', 'iname'),
          C('Rate', 'rate', 'money'),
          C('Units', 'qty', 'qty'),
          C('Total', 'gross', 'money', 1),
          C('Disc%', 'dpct', 'pct'),
          C('Value', 'disc', 'money', 1),
          C('Net', 'net', 'money', 1),
          C('Running Total', 'run', 'money'),
        ];
        noHead = true;
        const G = { gross: 0, disc: 0, net: 0 };
        custGroups(list).forEach((g) => {
          const tObj = billTot(g.list);
          const bal = balNow(g);
          const C_ = { gross: 0, disc: 0, net: 0 };
          rows.push({
            _cust: true,
            name: g.label,
            addr: g.addr,
            town: g.town,
            tel: g.tel,
            info:
              cnt(tObj.sales, 'sale bill') +
              (tObj.rets ? `, ${cnt(tObj.rets, 'return')}` : '') +
              (bal === null ? '' : `   ·   Balance now: ${fmtM(bal)}`),
          });
          let run = 0;
          g.list.forEach((x: any) => {
            const s = x.isRet ? -1 : 1;
            const bt = { gross: 0, disc: 0, net: 0 };
            rows.push({
              _bar: true,
              _no: x.no,
              no: x.no,
              dayNo: x.dayNo,
              date: x.date,
              isRet: x.isRet,
              type: x.type,
              sm: x.sm,
              pay: x.pay,
            });
            rows.push({ _colh: true });
            (x.b.lines || []).forEach((l: any) => {
              const it = itemByCode(l.code);
              const qty = +l.qty || 0;
              const rate = toNum(l.rate) || 0;
              const gross = round2(s * qty * rate);
              const net = round2(s * (+l.net || 0));
              const disc = round2(gross - net);
              run = round2(run + net);
              bt.gross += gross;
              bt.disc += disc;
              bt.net += net;
              rows.push({
                _no: x.no,
                iname: l.name || it?.itemName || '',
                rate,
                qty: s * qty,
                gross,
                dpct: toNum(l.disc) || null,
                disc: Math.abs(disc) > 0.004 ? disc : null,
                net,
                run,
              });
            });
            const less = round2(bt.net - x.net);
            if (Math.abs(less) > 0.004) {
              run = round2(run - less);
              bt.net -= less;
              rows.push({
                _no: x.no,
                iname: `Less${+x.b.lessPct ? ` ${round2(+x.b.lessPct).toFixed(2)}%` : ''}`,
                net: -less,
                run,
              });
            }
            (['gross', 'disc', 'net'] as const).forEach((k2) => {
              bt[k2] = round2(bt[k2]);
              C_[k2] += bt[k2];
            });
            rows.push({ ...bt, _sub: true, _bt: true, label: `${x.isRet ? 'Return' : 'Bill'} Total` });
          });
          (['gross', 'disc', 'net'] as const).forEach((k2) => {
            C_[k2] = round2(C_[k2]);
            G[k2] += C_[k2];
          });
          rows.push({
            ...C_,
            _sub: true,
            label: `Total ${g.label}   (${cnt(g.list.length, 'bill')})`,
          });
        });
        tot = { ...tot, gross: round2(G.gross), disc: round2(G.disc), net: round2(G.net) };
      } else {
        cols = [
          C('S#', 'sn', 'num'),
          C('Customer', 'label'),
          C('Town', 'town'),
          C('Sale Bills', 'sales', 'num', 1),
          C('Returns', 'rets', 'num', 1),
          C('Sale Amount', 'salesAmt', 'money', 1),
          C('Return Amount', 'retAmt', 'money', 1),
          C('Net Amount', 'net', 'money', 1),
          C('Paid at Counter', 'paid', 'money', 1),
        ];
        if (seeBal) cols.push(C('Balance Now', 'bal', 'money', 1));
        custGroups(list).forEach((g, i) =>
          rows.push({ sn: i + 1, label: g.label, town: g.town, bal: balNow(g), ...billTot(g.list) }),
        );
        if (seeBal) tot.bal = round2(rows.reduce((a, x) => a + (x.bal || 0), 0));
      }
      note =
        'Net Amount = bill amount after discount and Less (returns minus)  ·  Paid at Counter = received on the Bill Payment Slip  ·  Double-click a bill to open it' +
        (k === 'bills'
          ? "  ·  Black bar = Total Bill#, Today Bill#, Date  ·  Total = Rate × Units  ·  Value = discount  ·  Running Total = the customer's bills added up, after any Less"
          : '') +
        (f.walk ? '' : '  ·  Walk-in / counter sales are left out');
    } else {
      list = voucherRows(id);
      tot = vTot(list);
      const no = C(`${K!.short}#`, 'no', 'num');
      const byC = C(K!.sign, 'by');
      const amtC = C('Amount', 'amt', 'money', 1);
      const balC = seeBal
        ? [C('Balance Before', 'before', 'money'), C('Balance After', 'after', 'money')]
        : [];
      if (k === 'doc') {
        cols = [C('Customer Name', 'name'), C('Town', 'town'), C('Description', 'desc'), amtC];
        noHead = true;
        groupBy(list, (x) => String(x.no), (x) => ({
          no: x.no,
          date: x.date,
          time: x.time,
          ref: x.ref,
          by: x.by,
        }))
          .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.no - b.no))
          .forEach((g) => {
            rows.push({
              _doc: true,
              _vno: g.no,
              no: g.no,
              date: g.date,
              time: g.time,
              ref: g.ref,
              by: g.by,
            });
            rows.push({ _colh: true });
            g.list.forEach((x: any) => rows.push(x));
            rows.push({ ...vTot(g.list), _sub: true, _bt: true, label: 'Sub. Total' });
          });
      } else if (k === 'user') {
        cols = [
          C('Date', 'date', 'date'),
          C('Time', 'time'),
          no,
          C('Ref#', 'ref'),
          C('Customer', 'name'),
          C('Town', 'town'),
          C('Description', 'desc'),
          amtC,
        ];
        groupBy(list, (x) => lower(x.by), (x) => ({
          label: x.by || '(no user saved)',
          _last: !x.by,
        }))
          .sort(byLabel)
          .forEach((g) => {
            const tObj = vTot(g.list);
            rows.push({
              _hdr: true,
              text: `User (Login): ${g.label}   ·   ${cnt(tObj.vouchers, K!.name.toLowerCase())}   ·   ${cnt(
                tObj.n,
                'entry',
                'entries',
              )}   ·   ${cnt(tObj.custs, 'customer')}   ·   Total: ${fmtM(tObj.amt)}`,
            });
            g.list.forEach((x: any) => rows.push(x));
            rows.push({ ...tObj, _sub: true, label: `Total of ${g.label}` });
          });
      } else if (k === 'date') {
        cols = [
          C('Date', 'date', 'date'),
          C('Time', 'time'),
          no,
          C('Ref#', 'ref'),
          C('Customer', 'name'),
          C('Town', 'town'),
          C('Description', 'desc'),
          byC,
          amtC,
          ...balC,
        ];
        list.forEach((x) => rows.push(x));
      } else if (k === 'customer' || k === 'town') {
        const gs =
          k === 'customer'
            ? custGroups(list)
            : groupBy(list, (x) => lower(x.town), (x) => ({
                label: x.town || '(No Town)',
                _last: !x.town,
              })).sort(byLabel);
        cols = [
          C('Date', 'date', 'date'),
          C('Time', 'time'),
          no,
          C('Ref#', 'ref'),
          ...(k === 'town' ? [C('Customer', 'name')] : []),
          C('Description', 'desc'),
          byC,
          amtC,
          ...(k === 'customer' ? balC : []),
        ];
        gs.forEach((g) => {
          const tObj = vTot(g.list);
          const bal = k === 'customer' ? balNow(g) : null;
          rows.push({
            _hdr: true,
            text:
              `${
                k === 'customer'
                  ? custHead(g)
                  : `Town: ${g.label}   ·   ${cnt(tObj.custs, 'customer')}`
              }   ·   ${cnt(tObj.n, 'entry', 'entries')}   ·   Total: ${fmtM(tObj.amt)}` +
              (bal === null ? '' : `   ·   Balance now: ${fmtM(bal)}`),
          });
          g.list.forEach((x: any) => rows.push(x));
          rows.push({ ...tObj, _sub: true, label: `Total ${g.label}` });
        });
      } else if (k === 'voucher') {
        cols = [
          no,
          C('Date', 'date', 'date'),
          C('Time', 'time'),
          C('Ref#', 'ref'),
          C('Customers', 'names'),
          C('Lines', 'n', 'num', 1),
          byC,
          amtC,
        ];
        groupBy(list, (x) => String(x.no), (x) => ({
          _vno: x.no,
          no: x.no,
          date: x.date,
          time: x.time,
          ref: x.ref,
          by: x.by,
        }))
          .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.no - b.no))
          .forEach((g) => {
            const tObj = vTot(g.list);
            const nm = g.list.map((x: any) => x.name);
            rows.push({
              ...g,
              ...tObj,
              names: `${nm.slice(0, 3).join(', ')}${
                nm.length > 3 ? ` +${nm.length - 3} more` : ''
              }`,
            });
          });
      } else {
        cols = [
          C('S#', 'sn', 'num'),
          C('Customer', 'label'),
          C('Town', 'town'),
          C('Entries', 'n', 'num', 1),
          C('Amount', 'amt', 'money', 1),
          C('Last Entry', 'lastTxt'),
          ...(seeBal ? [C('Balance Now', 'bal', 'money', 1)] : []),
        ];
        custGroups(list).forEach((g, i) => {
          const tObj = vTot(g.list);
          rows.push({
            sn: i + 1,
            label: g.label,
            town: g.town,
            bal: balNow(g),
            lastTxt: fmtDate(tObj.lastDate, '/'),
            ...tObj,
          });
        });
        if (seeBal) tot.bal = round2(rows.reduce((a, x) => a + (x.bal || 0), 0));
      }
      note =
        (id === 'receipt'
          ? 'Cash received from customers'
          : id === 'debit'
            ? 'Debit notes add to what the customer owes'
            : 'Credit notes reduce what the customer owes') +
        (seeBal && (k === 'date' || k === 'customer')
          ? "  ·  Balance Before / After = the customer's balance when the entry was saved"
          : '') +
        `  ·  Double-click a line to open the ${K!.name.toLowerCase()}`;
    }

    return { r, id, f, k, cols, rows, tot, list, note, title, noHead, noFoot, grand, K };
  }, [
    availReps,
    repId,
    by,
    from,
    to,
    kind,
    which,
    activeUser,
    comp,
    custInput,
    town,
    sm,
    walk,
    customers,
    items,
    bills,
    receipts,
    custNotes,
    payMap,
    seeBal,
    custBalance,
    itemByCode,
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

  const oneBoxHTML = (b: OneBox, head: string, rng: string) => {
    const line = (label: string, v: number, cls?: string) =>
      `<div class="ob-l${cls ? ` ${cls}` : ''}"><span>${esc(label)}</span><b>${fmtM(v)}</b></div>`;
    return (
      `<div class="cu-box"><div class="ob-h"><span>${esc(head)}</span><span class="ob-r">${esc(rng)}</span></div>` +
      `<div class="ob-g"><div class="ob-c">${line('Total Business (Sale)', b.sale)}${line('Return', b.ret)}${line('Net Sale', b.net, 'ob-k')}</div>` +
      `<div class="ob-c">${line('Cash Received', b.cash, 'ob-k')}${line('Credit Note', b.cn)}${line('Debit Note', b.dn)}</div></div>` +
      `${b.slip ? `<div class="ob-n">Cash Received = Cash Receipts ${fmtM(b.rec)} + Bill Payment Slips ${fmtM(b.slip)}</div>` : ''}</div>`
    );
  };

  const renderOneBox = (b: OneBox, head: string, rng: string) => (
    <div className="cu-box">
      <div className="ob-h">
        <span>{head}</span>
        <span className="ob-r">{rng}</span>
      </div>
      <div className="ob-g">
        <div className="ob-c">
          <div className="ob-l">
            <span>Total Business (Sale)</span>
            <b>{fmtM(b.sale)}</b>
          </div>
          <div className="ob-l">
            <span>Return</span>
            <b>{fmtM(b.ret)}</b>
          </div>
          <div className="ob-l ob-k">
            <span>Net Sale</span>
            <b>{fmtM(b.net)}</b>
          </div>
        </div>
        <div className="ob-c">
          <div className="ob-l ob-k">
            <span>Cash Received</span>
            <b>{fmtM(b.cash)}</b>
          </div>
          <div className="ob-l">
            <span>Credit Note</span>
            <b>{fmtM(b.cn)}</b>
          </div>
          <div className="ob-l">
            <span>Debit Note</span>
            <b>{fmtM(b.dn)}</b>
          </div>
        </div>
      </div>
      {b.slip ? (
        <div className="ob-n">
          Cash Received = Cash Receipts {fmtM(b.rec)} + Bill Payment Slips {fmtM(b.slip)}
        </div>
      ) : null}
    </div>
  );

  const describe = () => {
    const f = out.f;
    const bits = [
      `Dates: ${from ? fmtDate(from, '/') : 'start'} to ${to ? fmtDate(to, '/') : 'today'}`,
    ];
    if (out.id === 'company') {
      bits.push(
        `Company: ${
          comp ? (comp === SP_NONE ? '(No Company)' : comp) : 'All Companies'
        }`,
      );
    }
    if (out.id === 'bills' || out.id === 'company') {
      if (f.kind !== 'all') bits.push(f.kind === 'retail' ? 'Retail only' : 'Trade only');
      if (out.id === 'bills' && f.which !== 'all') {
        bits.push(f.which === 'sales' ? 'Sales only' : 'Returns only');
      }
      if (sm) bits.push(`Salesman: ${sm}`);
      if (f.walk) bits.push('With walk-in sales');
    }
    if (f.user !== '*') bits.push(`${isBills ? 'User: ' : 'User (Login): '}${f.user}`);
    if (custInput.trim()) bits.push(`Customer: ${custInput.trim()}`);
    if (town) bits.push(`Town: ${town}`);
    return bits.join('   ·   ');
  };

  const sumBits = (): [string, string][] => {
    const tObj = out.tot;
    if (out.id === 'one') {
      return [
        ['Customers', String(tObj.custs)],
        ['Total Business', fmtM(tObj.sale)],
        ['Return', fmtM(tObj.ret)],
        ['Net Sale', fmtM(tObj.net)],
        ['Cash Received', fmtM(tObj.cash)],
        ['Credit Notes', fmtM(tObj.cn)],
        ['Debit Notes', fmtM(tObj.dn)],
      ];
    }
    if (out.id === 'company') {
      return [
        ['Customers', String(tObj.custs)],
        ['Sale', fmtM(tObj.sale)],
        ['Return', fmtM(tObj.ret)],
        ['Net Sale', fmtM(tObj.net)],
      ];
    }
    if (out.id === 'bills') {
      return [
        ['Customers', String(new Set(out.list.map((x) => x.key)).size)],
        ['Sale Bills', String(tObj.sales)],
        ['Sales', fmtM(tObj.salesAmt)],
        ['Returns', `${tObj.rets} (${fmtM(tObj.retAmt)})`],
        ['Net', fmtM(tObj.net)],
        ['Paid at Counter', fmtM(tObj.paid)],
      ];
    }
    return [
      ['Customers', String(tObj.custs)],
      [`${out.K!.name}s`, String(tObj.vouchers)],
      ['Entries', String(tObj.n)],
      ['Users', String(new Set(out.list.map((x) => x.by)).size)],
      ['Total Amount', fmtM(tObj.amt)],
    ];
  };

  const emptyText = () => {
    if (out.id === 'one') {
      return !bills.length && !receipts.length && !custNotes.length
        ? 'No bills saved yet.'
        : 'No sales, receipts or notes of a customer for these dates and filters.';
    }
    if (out.id === 'company') {
      return !bills.length
        ? 'No bills saved yet.'
        : `No sales for these dates and filters.${out.f.walk ? '' : ' (Walk-in sales are left out.)'}`;
    }
    if (out.id === 'bills') {
      return !bills.length
        ? 'No bills saved yet.'
        : `No customer bills for these dates and filters.${
            out.f.walk ? '' : ' (Walk-in sales are left out: tick "Include walk-in / counter sales" to see them.)'
          }`;
    }
    return !collOf(out.id).length
      ? `No ${out.K!.name.toLowerCase()}s saved yet.`
      : `No ${out.K!.name.toLowerCase()}s for these dates and filters.`;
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
    if (out.id === 'one') {
      if (!out.list.length) {
        toast('Nothing to print for these dates and filters.', true);
        return;
      }
      const d2 = (iso: string) => fmtDate(iso, '/').replace(/\/\d\d(\d\d)$/, '/$1');
      const rng = `From ${from ? d2(from) : 'start'} to ${d2(to || todayISO())}`;
      const cg =
        '<colgroup><col style="width:6%"><col style="width:46%"><col style="width:16%"><col style="width:16%"><col style="width:16%"></colgroup>';
      const m0 = (v: number | null | undefined) =>
        v === null || v === undefined || Math.abs(v) < 0.005 ? '' : fmtM(v);
      const head =
        `<div class="hd"><div class="pd">${d2(todayISO())}</div><div class="t1">One Customer Company Wise Sales</div><div></div></div>` +
        `<div class="rg">${esc(rng)}</div>`;
      const pages = out.list
        .map((o: any, i: number) => {
          const lines = [o.name, ...o.addrs];
          if (o.town && !o.addrs.some((a: string) => lower(a).includes(lower(o.town)))) {
            lines.push(o.town);
          }
          const body_ = o.lines.length
            ? o.lines
                .map(
                  (x: any, j: number) =>
                    `<tr><td>${j + 1}</td><td>${esc(x.company)}</td><td class="n">${fmtM(x.sale)}</td><td class="n">${m0(
                      x.ret,
                    )}</td><td class="n">${m0(x.net)}</td></tr>`,
                )
                .join('')
            : '<tr><td></td><td colspan="4">No sale or return bills for these dates</td></tr>';
          return (
            `<section${i ? ' class="pb"' : ''}>${head}` +
            `<div class="cu"><div class="cl">${lines.map((s) => `<div>${esc(s)}</div>`).join('')}</div><div class="rn">${out.r.no}</div></div>` +
            `<table>${cg}<thead><tr><th>Sr#</th><th>Company Name</th><th class="n">Sale</th><th class="n">Return</th><th class="n">Net Sale</th></tr></thead>` +
            `<tbody>${body_}</tbody><tfoot><tr><td></td><td class="n">Totals&gt;&gt;&gt;</td><td class="n">${fmtM(
              o.box.sale,
            )}</td><td class="n">${fmtM(o.box.ret)}</td><td class="n">${fmtM(o.box.net)}</td></tr></tfoot></table>` +
            `${oneBoxHTML(o.box, 'Business Summary', rng)}</section>`
          );
        })
        .join('');
      const all =
        out.list.length > 1
          ? `<section class="pb">${head}${oneBoxHTML(
              out.tot as OneBox,
              `Business Summary  ·  All ${out.list.length} customers`,
              rng,
            )}</section>`
          : '';
      const html =
        `<!DOCTYPE html><html><head><meta charset="utf-8"><title>One Customer Company Wise Sales</title><style>` +
        `@page{size:A4;margin:9mm 10mm 10mm;@top-right{content:"Page " counter(page);font:italic 11px Arial}}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
        `body{margin:0;font-family:Arial,Helvetica,sans-serif;font-size:11px}.pb{page-break-before:always}` +
        `.hd{display:grid;grid-template-columns:1fr auto 1fr;align-items:end;border-bottom:1px solid #000;padding-bottom:1px}` +
        `.pd{font-family:"Courier New",monospace;font-weight:bold;font-size:12px}.t1{font-size:19px;font-weight:bold;text-align:center}.rg{text-align:center;font-weight:bold;font-size:12px;margin-top:2px}` +
        `.cu{display:flex;justify-content:space-between;align-items:flex-end;margin-top:6px;padding-bottom:2px;border-bottom:1px solid #000}.cl{font-size:13px;font-weight:bold;line-height:1.3;text-transform:uppercase}` +
        `.rn{font-family:"Times New Roman",serif;font-size:22px;font-weight:bold;text-decoration:underline;padding-right:40px}` +
        `table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px}th{padding:3px 4px;text-align:left;font-size:12px;border-bottom:1px solid #000}` +
        `td{padding:1px 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.n{text-align:right}` +
        `tfoot td{font-weight:bold;font-size:12px;padding:3px 4px;border-top:1px solid #000;border-bottom:1px solid #000}` +
        `.cu-box{margin-top:14px;border:1.5px solid #000;page-break-inside:avoid}.cu-box .ob-h{display:flex;justify-content:space-between;padding:4px 8px;background:#e6e6e6;border-bottom:1.5px solid #000;font-weight:bold;font-size:12px}` +
        `.cu-box .ob-g{display:grid;grid-template-columns:1fr 1fr}.cu-box .ob-c+.ob-c{border-left:1.5px solid #000}` +
        `.cu-box .ob-l{display:flex;justify-content:space-between;padding:4px 8px;font-size:12px;border-bottom:1px dotted #888}.cu-box .ob-l:last-child{border-bottom:0}` +
        `.cu-box .ob-l b{font-variant-numeric:tabular-nums}.cu-box .ob-l.ob-k{font-weight:bold;background:#f4f4f4}.cu-box .ob-l.ob-k span{font-weight:bold}` +
        `.cu-box .ob-n{padding:3px 8px;font-size:10px;color:#333;border-top:1px solid #000}.ft{margin-top:10px;color:#333;font-size:10px}` +
        `</style></head><body>${pages}${all}` +
        `<div class="ft">${esc(describe())}   ·   ${esc(STORE.name)}   ·   Printed by ${esc(curName())}</div></body></html>`;
      void printHTML(html, 'report', prn);
      return;
    }

    if (out.id === 'company') {
      const byCust = out.k === 'customer';
      const W = byCust ? [6, 34, 16, 12, 10, 11, 11] : [6, 40, 13, 11, 13, 17];
      const cg = `<colgroup>${W.map((x) => `<col style="width:${x}%">`).join('')}</colgroup>`;
      const m = (v: number | null | undefined) => (v === null || v === undefined ? '' : fmtM(v));
      const lead = byCust ? 3 : 2;
      let body_ = '';
      out.rows.forEach((x) => {
        if (x._hdr) {
          body_ += `<tr class="g"><td></td><td${byCust ? ' colspan="2"' : ''}>${esc(x._grp)}</td><td></td><td></td><td></td><td class="cash"></td></tr>`;
        } else if (x._sub) {
          body_ += `<tr class="tt"><td colspan="${lead}" class="n">${esc(x.label)}</td><td class="n">${m(
            x.sale,
          )}</td><td class="n">${m(x.ret)}</td><td class="n">${m(x.net)}</td><td class="cash"></td></tr>`;
        } else {
          body_ += `<tr><td>${x.sn}</td><td>${esc(x.name)}</td>${
            byCust ? `<td>${esc(x.town)}</td>` : ''
          }<td class="n">${m(x.sale)}</td><td class="n">${m(x.ret)}</td><td class="n">${m(
            x.net,
          )}</td><td class="cash"></td></tr>`;
        }
      });
      const t = out.tot;
      const grandHtml = out.list.length
        ? `<tr class="gt"><td colspan="${lead}" class="n">Grand Totals&gt;&gt;&gt;</td><td class="n">${fmtM(
            t.sale,
          )}</td><td class="n">${fmtM(t.ret)}</td><td class="n">${fmtM(
            t.net,
          )}</td><td class="cash"></td></tr>`
        : '';
      const rng = `From ${from ? fmtDate(from, '/') : 'start'} to ${
        to ? fmtDate(to, '/') : fmtDate(todayISO(), '/')
      }`;
      const compTxt = comp
        ? comp === SP_NONE
          ? '(No Company)'
          : comp
        : 'All Companies';
      const html =
        `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Customer Wise Company Sales</title><style>` +
        `@page{size:A4;margin:9mm 9mm 10mm;@top-right{content:"Page " counter(page);font:italic 11px Arial}}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
        `body{margin:0;font-family:Arial,Helvetica,sans-serif;font-size:10.5px}.hd{display:grid;grid-template-columns:1fr auto 1fr;align-items:end}` +
        `.pd{font-family:"Courier New",monospace;font-weight:bold;font-size:12px}.t1{font-size:19px;font-weight:bold;text-align:center}.rg{text-align:center;font-weight:bold;font-size:12px}` +
        `.sub{display:flex;justify-content:space-between;align-items:flex-end;margin:4px 0 4px}.cm{font-size:13px;font-weight:bold}.rn{font-family:"Times New Roman",serif;font-size:22px;font-weight:bold;text-decoration:underline}` +
        `table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10.5px}th{padding:3px 4px;text-align:left;border:1px solid #000;border-bottom:2px solid #000}` +
        `td{padding:2px 4px;border-left:1px solid #000;border-right:1px solid #000;border-bottom:1px dotted #888;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}` +
        `.n{text-align:right}th.n{text-align:center}tr.g td{font-weight:bold}tr.tt td,tr.gt td{font-weight:bold;border-top:2px solid #000;border-bottom:2px solid #000;padding:3px 4px}` +
        `tr.gt td{border-bottom:3px double #000}td.cash{border:1px solid #000;background:#fff}tbody tr:last-child td{border-bottom:1px solid #000}.ft{margin-top:8px;color:#333}` +
        `</style></head><body><div class="hd"><div class="pd">${fmtDate(todayISO(), '/')}</div><div class="t1">Customer Wise Company Sales</div><div></div></div>` +
        `<div class="rg">${esc(rng)}</div><div class="sub"><div class="cm">${esc(compTxt)}${
          town ? `<br>Town: ${esc(town)}` : ''
        }</div><div class="rn">${out.r.no}</div></div>` +
        `<table>${cg}<thead><tr><th>Sr#</th><th>Customer Name</th>${
          byCust ? '<th>Town</th>' : ''
        }<th class="n">Sale</th><th class="n">Return</th><th class="n">Net Sale</th><th class="n">Cash</th></tr></thead>` +
        `<tbody>${body_}</tbody><tfoot>${grandHtml}</tfoot></table>` +
        `<div class="ft">${esc(describe())}   ·   ${esc(STORE.name)}   ·   Printed by ${esc(curName())}</div></body></html>`;
      void printHTML(html, 'report', prn);
      return;
    }

    if (out.id === 'bills' && out.k === 'bills') {
      const cols = out.cols;
      const W = [30, 9, 6, 12, 7, 10, 12, 14];
      const cg = `<colgroup>${W.map((x) => `<col style="width:${x}%">`).join('')}</colgroup>`;
      const ths = `<tr>${cols
        .map((c) => `<th${isNum(c) ? ' class="n"' : ''}>${esc(c.h)}</th>`)
        .join('')}</tr>`;
      const tcells = (x: any, label: string) =>
        `<td colspan="3">${esc(label || '')}</td>${cols
          .slice(3)
          .map((c) => `<td class="n">${c.sum ? esc(cellText(c, x[c.k])) : ''}</td>`)
          .join('')}`;
      let h = '';
      let open = false;
      let nCust = 0;
      const close = () => {
        if (open) {
          h += '</tbody></table>';
          open = false;
        }
      };
      out.rows.forEach((x) => {
        if (x._cust) {
          close();
          h +=
            `<div class="cust${nCust++ ? ' pb' : ''}"><div><div class="cn">${esc(
              x.name,
            )}</div>${x.addr ? `<div class="ca">${esc(x.addr)}</div>` : ''}<div class="ca">${esc(
              [x.town, x.tel && `Ph: ${x.tel}`].filter(Boolean).join('   '),
            )}</div></div><div class="rn">${out.r.no}</div></div>`;
        } else if (x._bar) {
          close();
          h +=
            `<div class="bar"><span>${x.no}</span><span>${x.dayNo}</span><span>${fmtDate(
              x.date,
              '/',
            )}</span><span>${x.isRet ? 'RETURN' : ''}</span></div>` +
            `<table>${cg}<thead>${ths}</thead><tbody>`;
          open = true;
        } else if (x._sub && x._bt) {
          h += `<tr class="bt">${tcells(x, '')}</tr>`;
          close();
        } else if (x._sub) {
          close();
          h += `<table class="ct">${cg}<tr>${tcells(x, x.label)}</tr></table>`;
        } else if (!x._colh) {
          h += `<tr>${cols.map((c) => tdHtml(c, x[c.k])).join('')}</tr>`;
        }
      });
      close();
      if (out.list.length) {
        h += `<table class="ct gt">${cg}<tr>${tcells(out.tot, 'Grand Total')}</tr></table>`;
      }
      const rng = `${from ? fmtDate(from, '/') : 'start'}..to..${
        to ? fmtDate(to, '/') : fmtDate(todayISO(), '/')
      }`;
      const html =
        `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Customer Sale Bill Detail</title><style>` +
        `@page{size:A4;margin:10mm 9mm;@top-right{content:"Page " counter(page);font:10px Arial}}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
        `body{margin:0;font-family:Arial,Helvetica,sans-serif;font-size:10.5px}.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:1px solid #000}` +
        `.t1{font-size:20px;font-weight:bold}.pd{font-style:italic}.rng{display:flex;justify-content:space-between;margin:3px 0 8px;font-weight:bold}` +
        `.cust{display:flex;justify-content:space-between;align-items:flex-end;margin-top:6px}.cn{font-size:14px;font-weight:bold}.ca{font-size:13px;font-weight:bold}` +
        `.rn{font-family:"Times New Roman",serif;font-size:22px;font-weight:bold;text-decoration:underline}.pb{page-break-before:always}` +
        `.bar{display:flex;width:38%;margin-top:8px;padding:3px 6px;background:#000;color:#fff;font-weight:bold}.bar span{flex:1}` +
        `table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10.5px}th{padding:3px 4px;text-align:left;border-top:1px solid #000;border-bottom:1px solid #000}` +
        `td{padding:1px 4px;white-space:nowrap}td:first-child{overflow:hidden;text-overflow:ellipsis}.n{text-align:right}.neg{color:#b00000}` +
        `tr.bt td{font-weight:bold;border-top:1px solid #000;padding-top:2px}.ct td{font-weight:bold;padding:4px;border-top:1px solid #000;border-bottom:1px solid #000;background:#f0f0f0}` +
        `.gt td{border-top:2px solid #000;border-bottom:2px solid #000;background:#e0e0e0}.ft{margin-top:8px;color:#333}` +
        `</style></head><body><div class="top"><div class="t1">CUSTOMER SALE BILL DETAIL</div><div class="pd">${fmtDate(
          todayISO(),
          '/',
        )}</div></div>` +
        `<div class="rng"><span>From..${rng}</span><span>${esc(STORE.name)}</span></div>${h}` +
        `<div class="ft">${esc(describe())}   ·   Printed by ${esc(curName())}</div></body></html>`;
      void printHTML(html, 'report', prn);
      return;
    }

    if (!isBills && out.k === 'doc') {
      const cols = out.cols;
      const cg =
        '<colgroup><col style="width:34%"><col style="width:22%"><col style="width:28%"><col style="width:16%"></colgroup>';
      const ths = `<tr>${cols
        .map((c) => `<th${isNum(c) ? ' class="n"' : ''}>${esc(c.h)}</th>`)
        .join('')}</tr>`;
      const head =
        out.id === 'receipt' ? 'Customer Cash Collection Detail' : out.r.title;
      let h = '';
      let open = false;
      out.rows.forEach((x) => {
        if (x._doc) {
          h +=
            `<div class="doc"><span>Doc# ${x.no}</span><span>Date ${fmtDate(
              x.date,
              '/',
            )}</span><span>Ref# ${esc(x.ref)}</span><span class="lg">Login ${esc(
              x.by || '-',
            )}</span></div>` + `<table>${cg}<thead>${ths}</thead><tbody>`;
          open = true;
        } else if (x._sub) {
          h += `</tbody></table><table class="st">${cg}<tr><td></td><td></td><td class="n">Sub. Total:</td><td class="n">${fmtM(
            x.amt,
          )}</td></tr></table>`;
          open = false;
        } else if (!x._colh) {
          h += `<tr><td>${esc(x.name)}</td><td>${esc(x.town)}</td><td>${esc(
            x.desc,
          )}</td><td class="n">${fmtM(x.amt)}</td></tr>`;
        }
      });
      if (open) h += '</tbody></table>';
      if (out.list.length) {
        h += `<table class="gt">${cg}<tr><td colspan="2">Grand Total   (${
          out.tot.vouchers
        } ${out.tot.vouchers === 1 ? 'doc' : 'docs'}, ${out.tot.n} ${
          out.tot.n === 1 ? 'entry' : 'entries'
        })</td><td class="n">Total:</td><td class="n">${fmtM(out.tot.amt)}</td></tr></table>`;
      }
      const now = new Date();
      const tm = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      const html =
        `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(head)}</title><style>` +
        `@page{size:A4;margin:10mm 9mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{margin:0;font-family:Arial,Helvetica,sans-serif;font-size:10px}` +
        `.mono,.top,.doc,th,.st,.gt{font-family:"Courier New",Courier,monospace;font-weight:bold}.top{display:flex;justify-content:space-between;align-items:baseline}` +
        `.t1{font-size:19px}.pt{font-size:11px;font-style:italic;font-weight:normal}.sub{display:flex;justify-content:space-between;align-items:flex-end;font-family:"Courier New",monospace;font-weight:bold;font-size:13px}` +
        `.rn{font-family:"Times New Roman",serif;font-size:22px;text-decoration:underline}.us{font-size:12px}` +
        `.doc{display:flex;gap:28px;margin-top:8px;padding:2px 0;font-size:12px;border-top:1px solid #000}.doc .lg{margin-left:auto;margin-right:18%}` +
        `table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px}th{padding:2px 3px;text-align:left;font-size:12px;border-top:1px solid #000;border-bottom:1px solid #000}` +
        `td{padding:2px 3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-bottom:1px dotted #777}.n{text-align:right}` +
        `.st td{border:0;border-top:1px solid #000;border-bottom:1px solid #000;font-size:11px}.gt td{border:0;border-top:2px solid #000;border-bottom:2px solid #000;font-size:12px;padding:4px 3px;margin-top:6px}` +
        `.ft{margin-top:8px;color:#333}</style></head><body>` +
        `<div class="top"><span class="t1">${esc(head)}</span><span class="pt">Print Time: ${esc(
          tm,
        )}    Print Date: ${fmtDate(todayISO(), '/')}</span></div>` +
        `<div class="sub"><div>Date to Date<br><span style="font-size:12px">From ${
          from ? fmtDate(from, '/') : 'start'
        }    to ${to ? fmtDate(to, '/') : fmtDate(todayISO(), '/')}</span>${
          out.f.user !== '*' ? `<br><span class="us">User (Login): ${esc(out.f.user)}</span>` : ''
        }</div><div class="rn">${out.r.no}</div></div>${h}` +
        `<div class="ft">${esc(describe())}   ·   ${esc(STORE.name)}   ·   Printed by ${esc(curName())}</div></body></html>`;
      void printHTML(html, 'report', prn);
      return;
    }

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
    const tfootHtml =
      out.list.length && !out.noFoot
        ? `<tr>${totalRowHtml(cols, out.grand, out.tot)}</tr>`
        : '';
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(out.r.title)}</title><style>` +
      `@page{size:A4${wide ? ' landscape' : ''};margin:9mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px}` +
      `h1{margin:0;font-size:17px}h2{margin:2px 0 4px;font-size:14px}.f{margin-bottom:6px;color:#333}` +
      `table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{page-break-inside:avoid}th,td{padding:3px 4px;border:1px solid #000;text-align:left}` +
      `th{background:#e6e6e6}.n{text-align:right}.neg{color:#b00000}.r-hdr td{background:#eef3fb;font-weight:bold}.r-sub td{background:#f3f3f3;font-weight:bold}` +
      `tfoot td{font-weight:bold;background:#e6e6e6}.sum{margin-top:6px;font-size:12px;font-weight:bold}</style></head><body>` +
      `<h1>${esc(STORE.name)}</h1><h2>Customer Reports &middot; ${esc(out.title)}</h2>` +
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
      [`Customer Reports - ${out.title}`],
      [describe()],
      [],
      ...(out.noHead ? [] : [cols.map((c) => c.h)]),
    ];
    out.rows.forEach((x) => {
      if (x._hdr) rowsOut.push([x.text]);
      else if (x._cust) {
        rowsOut.push(
          [],
          [x.name],
          [x.addr || ''],
          [[x.town, x.tel && `Ph: ${x.tel}`].filter(Boolean).join('  ')],
        );
      } else if (x._bar) {
        rowsOut.push([], [`Total Bill# ${x.no}`, `Today Bill# ${x.dayNo}`, fmtDate(x.date, '/'), x.type]);
      } else if (x._doc) {
        rowsOut.push(
          [],
          [`Doc# ${x.no}`, `Date ${fmtDate(x.date, '/')} ${x.time}`, `Ref# ${x.ref}`, `Login ${x.by || '-'}`],
        );
      } else if (x._colh) {
        rowsOut.push(cols.map((c) => c.h));
      } else if (x._sub) {
        rowsOut.push(tline(x.label, x));
      } else if (x._box) {
        const bx = x.box as OneBox;
        const m2 = (v: number) => round2(+v || 0).toFixed(2);
        rowsOut.push(
          [],
          ['Business Summary'],
          ['Total Business (Sale)', m2(bx.sale), 'Cash Received', m2(bx.cash)],
          ['Return', m2(bx.ret), 'Credit Note', m2(bx.cn)],
          ['Net Sale', m2(bx.net), 'Debit Note', m2(bx.dn)],
        );
        if (bx.slip) {
          rowsOut.push([
            `Cash Received = Cash Receipts ${m2(bx.rec)} + Bill Payment Slips ${m2(bx.slip)}`,
          ]);
        }
      } else {
        rowsOut.push(cols.map((c) => plain(c, x[c.k])));
      }
    });
    if (out.list.length && !out.noFoot) {
      rowsOut.push(tline(out.id === 'one' ? out.grand : 'Grand Total', out.tot));
    }
    downloadCsv(
      `${out.r.title.replace(/\s+/g, '_')}_${out.r.no}_${by}_${todayISO()}.csv`,
      rowsOut,
    );
  };

  const handlersRef = useRef({
    setReport: (id: string) => {
      if (availReps.some((r) => r.id === id)) setRepId(id as CusId);
    },
    print: printIt,
  });
  handlersRef.current = {
    setReport: (id: string) => {
      if (availReps.some((r) => r.id === id)) setRepId(id as CusId);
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

  return (
    <div className="ilist rpt pl-rpt si-rpt cu-rpt">
      <div className="il-bar">
        <label className="b">
          Report{' '}
          <select value={repId} onChange={(e) => setRepId(e.target.value as CusId)}>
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
        {(repId === 'bills' || repId === 'company') && (
          <label>
            Type{' '}
            <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="all">Retail &amp; Trade</option>
              <option value="retail">Retail only</option>
              <option value="trade">Trade only</option>
            </select>
          </label>
        )}
        {repId === 'bills' && (
          <label>
            Bills{' '}
            <select value={which} onChange={(e) => setWhich(e.target.value as typeof which)}>
              <option value="all">Sales &amp; Returns</option>
              <option value="sales">Sales only</option>
              <option value="returns">Returns only</option>
            </select>
          </label>
        )}
        <label>
          User (Login){' '}
          <select value={activeUser} onChange={(e) => setUser(e.target.value)}>
            <option value="*">All Users</option>
            {userOpts.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="il-bar r-f">
        {repId === 'company' && (
          <label>
            Company{' '}
            <select
              className="si-d cu-comp"
              value={comp}
              onChange={(e) => setComp(e.target.value)}
            >
              <option value="">All Companies</option>
              {compOpts.vals.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
              {compOpts.blank && <option value={SP_NONE}>(No Company)</option>}
            </select>
          </label>
        )}
        <label>
          Customer{' '}
          <SuggestPicker
            className="pl-cust cu-cust"
            value={custInput}
            onChange={setCustInput}
            items={custPickerItems}
            freshText="(search names that have this text)"
            emptyText="No customers saved yet."
            placeholder="Click, or type name / town / phone"
          />
        </label>
        <label>
          Town{' '}
          <select
            className="si-d cu-town"
            value={town}
            onChange={(e) => setTown(e.target.value)}
          >
            <option value="">All</option>
            {townOpts.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        {(repId === 'bills' || repId === 'company') && (
          <>
            <label>
              Salesman{' '}
              <select
                className="si-d cu-sm"
                value={sm}
                onChange={(e) => setSm(e.target.value)}
              >
                <option value="">All</option>
                {smOpts.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label title="Bills of the counter (walk-in) customer and retail bills without a saved customer">
              <input
                type="checkbox"
                className="si-disc cu-walk"
                checked={walk}
                onChange={(e) => setWalk(e.target.checked)}
              />{' '}
              Include walk-in / counter sales
            </label>
          </>
        )}
        <button
          type="button"
          className="wbtn sm"
          onClick={() => {
            setKind('all');
            setWhich('all');
            setUser('*');
            setCustInput('');
            setTown('');
            setSm('');
            setWalk(false);
            setComp('');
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
          {!(out.noHead && out.rows.length > 0) && (
            <thead>
              <tr>
                {out.cols.map((c) => (
                  <th key={c.k} className={isNum(c) ? 'n' : undefined}>
                    {c.h}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {out.rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={out.cols.length}>{emptyText()}</td>
              </tr>
            ) : (
              out.rows.map((x, idx) => {
                if (x._cust) {
                  return (
                    <tr key={`cu-${idx}`} className="cu-custrow">
                      <td colSpan={out.cols.length}>
                        <div className="cn">{x.name}</div>
                        {x.addr && <div>{x.addr}</div>}
                        <div>{[x.town, x.tel && `Ph: ${x.tel}`].filter(Boolean).join('   ·   ')}</div>
                        <div className="ci">{x.info}</div>
                      </td>
                    </tr>
                  );
                }
                if (x._bar) {
                  return (
                    <tr
                      key={`br-${idx}`}
                      className="cu-bar"
                      title="Double-click to open this bill"
                      onDoubleClick={() => {
                        const b = bills.find((z) => z.no === +x.no);
                        if (b) {
                          openDocViewer({
                            title: `Bill # ${b.no}`,
                            html: billHTML(b, billTemplateCtx),
                            printKind: 'thermal',
                            bill: b,
                          });
                        }
                      }}
                    >
                      <td colSpan={out.cols.length}>
                        <div className="bar">
                          <span>{x.no}</span>
                          <span>{x.dayNo}</span>
                          <span>{fmtDate(x.date, '/')}</span>
                          <span className="bt">
                            {x.type}
                            {x.sm ? `  ·  ${x.sm}` : ''}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                }
                if (x._doc) {
                  return (
                    <tr
                      key={`dc-${idx}`}
                      className="cu-doc"
                      title={`Double-click to open this ${out.K!.name.toLowerCase()}`}
                      onDoubleClick={() => {
                        const v = collOf(repId).find((z) => z.no === +x.no);
                        if (v) {
                          openDocViewer({
                            title: `${out.K!.view}${v.no}`,
                            html: receiptHTML(v),
                            printKind: 'doc',
                          });
                        }
                      }}
                    >
                      <td colSpan={out.cols.length}>
                        <div className="cu-dh">
                          <span>
                            Doc# <b>{x.no}</b>
                          </span>
                          <span>
                            Date <b>{fmtDate(x.date, '/')}</b>
                          </span>
                          <span>
                            Time <b>{x.time}</b>
                          </span>
                          <span>
                            Ref# <b>{x.ref}</b>
                          </span>
                          <span className="lg">
                            Login <b>{x.by || '-'}</b>
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                }
                if (x._colh) {
                  return (
                    <tr key={`ch-${idx}`} className="cu-colh">
                      {out.cols.map((c) => (
                        <td key={c.k} className={isNum(c) ? 'n' : undefined}>
                          {c.h}
                        </td>
                      ))}
                    </tr>
                  );
                }
                if (x._box) {
                  return (
                    <tr key={`bx-${idx}`} className="cu-boxrow">
                      <td colSpan={out.cols.length}>
                        {renderOneBox(
                          x.box,
                          `Business Summary  ·  ${x.name}`,
                          `From ${from ? fmtDate(from, '/') : 'start'} to ${fmtDate(
                            to || todayISO(),
                            '/',
                          )}`,
                        )}
                      </td>
                    </tr>
                  );
                }
                if (x._hdr) {
                  return (
                    <tr key={`hd-${idx}`} className="r-hdr">
                      <td colSpan={out.cols.length}>{x.text}</td>
                    </tr>
                  );
                }
                if (x._sub) {
                  return (
                    <tr key={`sb-${idx}`} className="r-sub">
                      {renderTotalCells(x.label, x)}
                    </tr>
                  );
                }
                return (
                  <tr
                    key={`rw-${idx}`}
                    title={
                      x._cname
                        ? "Double-click to see the bills of this customer (115)"
                        : x._no
                          ? 'Double-click to open this bill'
                          : x._vno
                            ? `Double-click to open this ${out.K!.name.toLowerCase()}`
                            : undefined
                    }
                    onDoubleClick={() => {
                      if (x._cname) {
                        setCustInput(x._cname);
                        setKeepBy((p) => ({ ...p, bills: 'bills' }));
                        setRepId('bills');
                        return;
                      }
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
                        return;
                      }
                      if (x._vno) {
                        const v = collOf(repId).find((z) => z.no === +x._vno);
                        if (v) {
                          openDocViewer({
                            title: `${out.K!.view}${v.no}`,
                            html: receiptHTML(v),
                            printKind: 'doc',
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
          {out.list.length > 0 && !out.noFoot && (
            <tfoot>
              <tr>{renderTotalCells(out.grand, out.tot)}</tr>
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
