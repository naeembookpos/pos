import React, { useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import { STORE } from '../../../constants/storeConfig';
import type { Bill, BillPayment, PosWindow } from '../../../types/pos';
import { adminUser } from '../../../utils/auth';
import { custKey, esc, fmtDate, fmtN, fmtQty, numStr, round2, timeOf, todayISO } from '../../../utils/format';
import { billHTML } from '../../../utils/billTemplates';
import { billCust, CASH_KEY, isCreditBill, retailOwn } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';

type UssKey = 'retail' | 'trade' | 'ret' | 'cash';

const USS_TYPES: [UssKey, string][] = [
  ['retail', 'Retail Sale'],
  ['trade', 'Trade Sale'],
  ['ret', 'Sale Return'],
  ['cash', 'Cash Detail'],
];

interface CashEntry {
  type: 'Bill Payment' | 'Customer Receipt' | 'Cash Refund';
  date: string;
  at?: string;
  ref: string;
  no: number | null;
  cust: string;
  by: string;
  got?: number;
  chg?: number;
  amt: number;
}

interface UserGroup {
  key: string;
  name: string;
  retail: Bill[];
  trade: Bill[];
  ret: Bill[];
  cash: CashEntry[];
}

export const UserSaleSummaryWindow: React.FC<{ win: PosWindow }> = () => {
  const {
    bills,
    billPays,
    receipts,
    customers,
    users,
    auth,
    billTemplateCtx,
    openDocViewer,
    toast,
    curName,
    prn,
  } = usePos();
  const t = todayISO();

  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);
  const [userKey, setUserKey] = useState('*');
  const [types, setTypes] = useState<Record<UssKey, boolean>>({
    retail: true,
    trade: true,
    ret: true,
    cash: true,
  });
  const [det, setDet] = useState(true);
  const [showItems, setShowItems] = useState(false);

  const MAX_ROWS = 2000;
  const money = (v: number) => (v < 0 ? '-' : '') + fmtN(Math.abs(round2(v)));
  const uName = (s: unknown) => String(s || '').trim() || '(no user saved)';
  const uKey = (s: unknown) => uName(s).toLowerCase();
  const who = (b: Bill) => billCust(b) || (b.kind === 'trade' ? '' : 'Counter Sale');
  const sumOf = <T,>(list: T[], fn: (x: T) => number) =>
    round2(list.reduce((a, x) => a + (+fn(x) || 0), 0));
  const refundInCash = (b: Bill) =>
    b.isReturn &&
    (b.kind === 'trade'
      ? custKey(b.customer) === CASH_KEY
      : !retailOwn(b, customers));

  const payMap = useMemo(() => new Map<number, BillPayment>(billPays.map((p) => [p.no, p])), [billPays]);

  const collected = useMemo<UserGroup[]>(() => {
    const a0 = from || '0000-00-00';
    const b0 = to || '9999-99-99';
    const [a, z] = a0 <= b0 ? [a0, b0] : [b0, a0];
    const g = new Map<string, UserGroup>();
    const byNo = new Map(bills.map((b) => [b.no, b]));
    const inR = (d: string) => d >= a && d <= z;
    const of = (s: unknown): UserGroup => {
      const k = uKey(s);
      let hit = g.get(k);
      if (!hit) {
        hit = { key: k, name: uName(s), retail: [], trade: [], ret: [], cash: [] };
        g.set(k, hit);
      }
      return hit;
    };

    bills.forEach((b) => {
      if ((b.kind !== 'retail' && b.kind !== 'trade') || !inR(b.date)) return;
      const u = of(b.soldBy);
      if (b.isReturn) {
        u.ret.push(b);
        if (refundInCash(b)) {
          u.cash.push({
            type: 'Cash Refund',
            date: b.date,
            at: b.createdAt,
            ref: `Return# ${b.no}`,
            no: b.no,
            cust: who(b),
            by: uName(b.soldBy),
            amt: -b.net,
          });
        }
      } else {
        u[b.kind].push(b);
      }
    });

    billPays.forEach((p) => {
      if (!inR(p.date)) return;
      const b = byNo.get(p.no);
      of(p.cashier).cash.push({
        type: 'Bill Payment',
        date: p.date,
        at: p.createdAt,
        ref: `Bill# ${p.no}`,
        no: b ? p.no : null,
        cust: b ? who(b) : '',
        by: b ? uName(b.soldBy) : '',
        got: p.cash,
        chg: p.change,
        amt: +p.amount || 0,
      });
    });

    receipts.forEach((v) => {
      if (!inR(v.date)) return;
      v.lines.forEach((l) =>
        of(v.by).cash.push({
          type: 'Customer Receipt',
          date: v.date,
          at: v.createdAt,
          ref: `Receipt# ${v.no}`,
          no: null,
          cust: l.name,
          by: '',
          amt: +l.amount || 0,
        }),
      );
    });

    g.forEach((u) => {
      [u.retail, u.trade, u.ret].forEach((l) => l.sort((x, y) => x.no - y.no));
      u.cash.sort((x, y) => (String(x.at || x.date) < String(y.at || y.date) ? -1 : 1));
    });
    return Array.from(g.values()).sort((x, y) => x.name.localeCompare(y.name));
  }, [bills, billPays, receipts, customers, from, to]);

  const userOptions = useMemo(() => {
    const names = new Map<string, string>();
    const adm = adminUser(auth);
    users
      .concat([{ key: adm.key, user: adm.name, hash: '', perms: {}, createdOn: '' }])
      .forEach((x) => {
        if (x.user) names.set(uKey(x.user), uName(x.user));
      });
    collected.forEach((u) => names.set(u.key, u.name));
    if (userKey !== '*' && !names.has(userKey)) names.set(userKey, userKey);
    return Array.from(names.entries()).sort((x, y) => x[1].localeCompare(y[1]));
  }, [users, auth, collected, userKey]);

  interface ColSpec {
    h: string;
    int?: boolean;
    fn: (u: UserGroup) => number;
  }

  const cols = useMemo<ColSpec[]>(() => {
    const cashOf = (u: UserGroup, ty: CashEntry['type']) =>
      sumOf(
        u.cash.filter((c) => c.type === ty),
        (c) => c.amt,
      );
    const sales = (u: UserGroup) =>
      (types.retail ? u.retail : []).concat(types.trade ? u.trade : []);
    const out: ColSpec[] = [];
    const add = (h: string, fn: (u: UserGroup) => number, int?: boolean) =>
      out.push({ h, fn, int });
    if (types.retail) {
      add('Retail Bills', (u) => u.retail.length, true);
      add('Retail Sale', (u) => sumOf(u.retail, (b) => b.net));
    }
    if (types.trade) {
      add('Trade Bills', (u) => u.trade.length, true);
      add('Trade Sale', (u) => sumOf(u.trade, (b) => b.net));
    }
    if (types.ret) {
      add('Returns', (u) => u.ret.length, true);
      add('Return Amount', (u) => sumOf(u.ret, (b) => b.net));
    }
    if (types.retail || types.trade) {
      if (types.ret) {
        if (types.retail && types.trade) {
          add('Net Sale', (u) => sumOf(sales(u), (b) => b.net) - sumOf(u.ret, (b) => b.net));
        }
      } else if (types.retail && types.trade) {
        add('Total Sale', (u) => sumOf(sales(u), (b) => b.net));
      }
      add('Credit Sale', (u) =>
        sumOf(
          sales(u).filter((b) => !payMap.get(b.no) && isCreditBill(b, customers)),
          (b) => b.net,
        ),
      );
      add('Not Received', (u) =>
        sumOf(
          sales(u).filter((b) => !payMap.get(b.no) && !isCreditBill(b, customers)),
          (b) => b.net,
        ),
      );
    }
    if (types.cash) {
      add('Bill Payments', (u) => cashOf(u, 'Bill Payment'));
      add('Customer Receipts', (u) => cashOf(u, 'Customer Receipt'));
      add('Cash Refund', (u) => -cashOf(u, 'Cash Refund'));
      add('Net Cash', (u) => sumOf(u.cash, (c) => c.amt));
    }
    return out;
  }, [types, payMap, customers]);

  const list = useMemo(() => {
    const has = (u: UserGroup) => USS_TYPES.some(([k]) => types[k] && u[k].length > 0);
    return collected.filter((u) => (userKey === '*' || u.key === userKey) && has(u));
  }, [collected, userKey, types]);

  const tot = useMemo(
    () => cols.map((c) => round2(list.reduce((a, u) => a + c.fn(u), 0))),
    [cols, list],
  );

  const payTxt = (b: Bill) => {
    const p = payMap.get(b.no);
    if (p) {
      return `Received ${p.date === b.date ? '' : fmtDate(p.date, '/') + ' '}${timeOf(p)} (${p.cashier})`;
    }
    return isCreditBill(b, customers) ? 'Credit Sale' : 'Not received';
  };

  const renderScreenCap = useMemo(() => {
    let drawn = 0;
    const take = <T,>(arr: T[]): { part: T[]; cut: boolean } => {
      if (!arr.length) return { part: [], cut: false };
      const room = Math.max(0, MAX_ROWS - drawn);
      const part = arr.length > room ? arr.slice(0, room) : arr;
      drawn += part.length;
      return { part, cut: part.length < arr.length };
    };
    let anyCut = false;
    const slices = list.map((u) => {
      const retail = types.retail && det ? take(u.retail) : { part: [], cut: false };
      const trade = types.trade && det ? take(u.trade) : { part: [], cut: false };
      const ret = types.ret && det ? take(u.ret) : { part: [], cut: false };
      const cash = types.cash && det ? take(u.cash) : { part: [], cut: false };
      if (retail.cut || trade.cut || ret.cut || cash.cut) anyCut = true;
      return { u, retail: retail.part, trade: trade.part, ret: ret.part, cash: cash.part };
    });
    return { slices, anyCut };
  }, [list, types, det]);

  const buildPrintHtmlString = () => {
    const cellHtml = (c: ColSpec, v: number) =>
      `<td class="n${v < 0 ? ' neg' : ''}">${c.int ? v : money(v)}</td>`;
    let h =
      `<table class="us-sum"><thead><tr><th>User</th>${cols
        .map((c) => `<th class="n">${esc(c.h)}</th>`)
        .join('')}</tr></thead><tbody>` +
      list
        .map(
          (u) =>
            `<tr><td><b>${esc(u.name)}</b></td>${cols
              .map((c) => cellHtml(c, c.fn(u)))
              .join('')}</tr>`,
        )
        .join('') +
      `<tr class="us-t"><td>Total</td>${cols
        .map((c, i) => cellHtml(c, tot[i]))
        .join('')}</tr></tbody></table>`;

    if (det) {
      const itemRow = (b: Bill, n: number) =>
        !showItems
          ? ''
          : `<tr class="us-it"><td></td><td colspan="${n - 1}">${b.lines
              .map(
                (l) =>
                  `<div><span>${l.code}</span><span>${esc(l.name)}</span><span>${fmtQty(l.qty)} x ${fmtN(l.rate)}${
                    +l.disc ? ` -${numStr(l.disc)}%` : ''
                  }</span><span>${fmtN(l.net)}</span></div>`,
              )
              .join('')}</td></tr>`;

      const section = <T,>(
        title: string,
        heads: [string, boolean?, string?][],
        rows: T[],
        rowFn: (x: T, i: number) => string,
        totalRow: string,
      ) => {
        if (!rows.length) return '';
        return (
          `<h4>${esc(title)} (${rows.length})</h4><table><thead><tr>${heads
            .map(
              (x) =>
                `<th${x[1] ? ' class="n"' : ''}${x[2] ? ` style="width:${x[2]}"` : ''}>${esc(x[0])}</th>`,
            )
            .join('')}</tr></thead><tbody>${rows.map(rowFn).join('')}${totalRow}</tbody></table>`
        );
      };

      const dt: [string, boolean?, string?][] = [
        ['Sr#', false, '4%'],
        ['Date', false, '9%'],
        ['Time', false, '6%'],
        ['Bill#', false, '8%'],
      ];
      const amt: [string, boolean?, string?][] = [
        ['Qty', true, '7%'],
        ['Gross', true, '10%'],
        ['Discount', true, '9%'],
        ['Net Amount', true, '11%'],
      ];
      const lead = (b: Bill, i: number) =>
        `<tr><td>${i + 1}</td><td>${fmtDate(b.date, '/')}</td><td>${timeOf(b)}</td><td>${b.no}</td><td class="w">${esc(who(b))}</td>`;
      const nums = (b: Bill) => {
        const gr = +(b.gross ?? 0) || 0;
        return `<td class="n">${fmtQty(b.totalQty)}</td><td class="n">${fmtN(gr)}</td><td class="n">${money(gr - b.net)}</td><td class="n"><b>${fmtN(b.net)}</b></td>`;
      };
      const totalsRow = (l: Bill[]) =>
        `<tr class="us-t"><td colspan="5">Total</td><td class="n">${fmtQty(
          sumOf(l, (b) => b.totalQty),
        )}</td><td class="n">${fmtN(sumOf(l, (b) => +(b.gross ?? 0) || 0))}</td><td class="n">${money(
          sumOf(l, (b) => (+(b.gross ?? 0) || 0) - b.net),
        )}</td><td class="n">${fmtN(sumOf(l, (b) => b.net))}</td><td></td></tr>`;

      list.forEach((u) => {
        h += `<h3>User: ${esc(u.name)}</h3>`;
        (['retail', 'trade'] as const).forEach((k) => {
          if (types[k]) {
            h += section(
              k === 'retail' ? 'Retail Sale Bills' : 'Trade Sale Bills',
              dt.concat([['Customer']], amt, [['Payment', false, '17%']]),
              u[k],
              (b, i) =>
                `${lead(b, i)}${nums(b)}<td class="w">${esc(payTxt(b))}</td></tr>${itemRow(b, 10)}`,
              totalsRow(u[k]),
            );
          }
        });
        if (types.ret) {
          h += section(
            'Sale Returns',
            dt.concat([['Customer']], amt, [['Return Of', false, '17%']]),
            u.ret,
            (b, i) =>
              `${lead(b, i)}${nums(b)}<td class="w">${b.kind === 'trade' ? 'Trade' : 'Retail'}${
                b.returnOf ? ` Bill# ${b.returnOf}` : ''
              }${refundInCash(b) ? ' (cash)' : ' (ledger)'}</td></tr>${itemRow(b, 10)}`,
            totalsRow(u.ret),
          );
        }
        if (types.cash) {
          h += section(
            'Cash Collection Detail',
            [
              ['Sr#', false, '4%'],
              ['Date', false, '9%'],
              ['Time', false, '6%'],
              ['Type', false, '13%'],
              ['Bill / Receipt#', false, '12%'],
              ['Customer'],
              ['Bill By', false, '11%'],
              ['Cash Given', true, '10%'],
              ['Change', true, '9%'],
              ['Amount', true, '11%'],
            ],
            u.cash,
            (c, i) =>
              `<tr><td>${i + 1}</td><td>${fmtDate(c.date, '/')}</td><td>${timeOf({
                createdAt: c.at,
              })}</td><td>${esc(c.type)}</td><td>${esc(c.ref)}</td><td class="w">${esc(c.cust)}</td><td>${esc(c.by)}</td><td class="n">${
                c.got != null ? fmtN(c.got) : ''
              }</td><td class="n">${c.chg != null ? fmtN(c.chg) : ''}</td><td class="n${
                c.amt < 0 ? ' neg' : ''
              }"><b>${money(c.amt)}</b></td></tr>`,
            `<tr class="us-t"><td colspan="9">Net Cash</td><td class="n">${money(
              sumOf(u.cash, (c) => c.amt),
            )}</td></tr>`,
          );
        }
      });
    }
    return h;
  };

  const handlePrint = () => {
    if (!cols.length || !list.length) {
      toast('Nothing to print for these dates and filters.', true);
      return;
    }
    const on = USS_TYPES.filter(([k]) => types[k]).map(([, lbl]) => lbl);
    const d = (x: string) => (x ? fmtDate(x, '/') : '');
    const rng =
      !from && !to
        ? 'All dates'
        : from === to
          ? d(from)
          : `${d(from) || 'Start'} to ${d(to) || 'today'}`;
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>User Sale Summary</title><style>@page{size:A4 landscape;margin:9mm}` +
      `body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px;color:#000}h1{margin:0;font-size:17px}h2{margin:2px 0 8px;font-size:12.5px}` +
      `h3{margin:14px 0 2px;padding:3px 6px;font-size:13px;background:#ddd}h4{margin:8px 0 3px;font-size:11.5px}h3,h4{break-after:avoid}` +
      `table{width:100%;border-collapse:collapse}tr{break-inside:avoid}th,td{padding:2px 4px;border:1px solid #000;text-align:left}th{background:#eee}.n{text-align:right;white-space:nowrap}` +
      `.us-t td{font-weight:bold;background:#f3f3f3}.us-it div{display:grid;grid-template-columns:60px 1fr 150px 90px;gap:8px}.us-it span:nth-child(n+3){text-align:right}.ft{margin-top:8px}` +
      `</style></head><body><h1>${esc(STORE.name)}</h1>` +
      `<h2>User Sale Summary &middot; ${esc(rng)} &middot; ${
        userKey === '*' ? 'All Users' : `User: ${esc(list[0].name)}`
      } &middot; ${on.join(', ')}</h2>` +
      buildPrintHtmlString() +
      `<div class="ft">Printed by ${esc(curName())} &middot; ${fmtDate(todayISO(), '/')}</div></body></html>`;
    void printHTML(html, 'report', prn);
  };

  const openBill = (no: number | null) => {
    if (!no) return;
    const b = bills.find((x) => x.no === no);
    if (b) {
      openDocViewer({
        title: `Bill # ${b.no}`,
        html: billHTML(b, billTemplateCtx),
        printKind: 'thermal',
        bill: b,
      });
    }
  };

  const renderTotalsRow = (l: Bill[]) => (
    <tr className="us-t">
      <td colSpan={5}>Total</td>
      <td className="n">{fmtQty(sumOf(l, (b) => b.totalQty))}</td>
      <td className="n">{fmtN(sumOf(l, (b) => +(b.gross ?? 0) || 0))}</td>
      <td className="n">{money(sumOf(l, (b) => (+(b.gross ?? 0) || 0) - b.net))}</td>
      <td className="n">{fmtN(sumOf(l, (b) => b.net))}</td>
      <td />
    </tr>
  );

  const renderBillSection = (
    title: string,
    fullCount: number,
    rows: Bill[],
    isReturnSection: boolean,
  ) => {
    if (!fullCount) return null;
    return (
      <>
        <h4>
          {title} ({fullCount})
        </h4>
        <table>
          <thead>
            <tr>
              <th style={{ width: '4%' }}>Sr#</th>
              <th style={{ width: '9%' }}>Date</th>
              <th style={{ width: '6%' }}>Time</th>
              <th style={{ width: '8%' }}>Bill#</th>
              <th>Customer</th>
              <th className="n" style={{ width: '7%' }}>Qty</th>
              <th className="n" style={{ width: '10%' }}>Gross</th>
              <th className="n" style={{ width: '9%' }}>Discount</th>
              <th className="n" style={{ width: '11%' }}>Net Amount</th>
              <th style={{ width: '17%' }}>
                {isReturnSection ? 'Return Of' : 'Payment'}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b, i) => {
              const gr = +(b.gross ?? 0) || 0;
              return (
                <React.Fragment key={b.no}>
                  <tr data-no={b.no} onDoubleClick={() => openBill(b.no)}>
                    <td>{i + 1}</td>
                    <td>{fmtDate(b.date, '/')}</td>
                    <td>{timeOf(b)}</td>
                    <td>{b.no}</td>
                    <td className="w">{who(b)}</td>
                    <td className="n">{fmtQty(b.totalQty)}</td>
                    <td className="n">{fmtN(gr)}</td>
                    <td className="n">{money(gr - b.net)}</td>
                    <td className="n">
                      <b>{fmtN(b.net)}</b>
                    </td>
                    <td className="w">
                      {isReturnSection
                        ? `${b.kind === 'trade' ? 'Trade' : 'Retail'}${
                            b.returnOf ? ` Bill# ${b.returnOf}` : ''
                          }${refundInCash(b) ? ' (cash)' : ' (ledger)'}`
                        : payTxt(b)}
                    </td>
                  </tr>
                  {showItems && (
                    <tr className="us-it">
                      <td />
                      <td colSpan={9}>
                        {b.lines.map((l, li) => (
                          <div key={li}>
                            <span>{l.code}</span>
                            <span>{l.name}</span>
                            <span>
                              {fmtQty(l.qty)} x {fmtN(l.rate)}
                              {+l.disc ? ` -${numStr(l.disc)}%` : ''}
                            </span>
                            <span>{fmtN(l.net)}</span>
                          </div>
                        ))}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {renderTotalsRow(rows)}
          </tbody>
        </table>
      </>
    );
  };

  return (
    <div className="ilist uss">
      <div className="il-bar">
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label>
          User{' '}
          <select value={userKey} onChange={(e) => setUserKey(e.target.value)}>
            <option value="*">All Users</option>
            {userOptions.map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="us-types">
          {USS_TYPES.map(([k, lbl]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={types[k]}
                onChange={(e) => setTypes((p) => ({ ...p, [k]: e.target.checked }))}
              />
              {lbl}
            </label>
          ))}
        </span>
        <span className="us-types">
          <label title="List every bill under each user">
            <input
              type="checkbox"
              checked={det}
              onChange={(e) => setDet(e.target.checked)}
            />
            Bill Wise
          </label>
          <label title="List the items of every bill">
            <input
              type="checkbox"
              checked={showItems}
              disabled={!det}
              onChange={(e) => setShowItems(e.target.checked)}
            />
            Items
          </label>
        </span>
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div className="il-wrap us-out">
        {!cols.length ? (
          <div className="us-none">
            Tick Retail Sale, Trade Sale, Sale Return or Cash Detail.
          </div>
        ) : !list.length ? (
          <div className="us-none">Nothing found for these dates and filters.</div>
        ) : (
          <>
            <table className="us-sum">
              <thead>
                <tr>
                  <th>User</th>
                  {cols.map((c) => (
                    <th key={c.h} className="n">
                      {c.h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map((u) => (
                  <tr
                    key={u.key}
                    title="Click to see only this user"
                    onClick={() => setUserKey((prev) => (prev === u.key ? '*' : u.key))}
                  >
                    <td>
                      <b>{u.name}</b>
                    </td>
                    {cols.map((c) => {
                      const v = c.fn(u);
                      return (
                        <td key={c.h} className={`n${v < 0 ? ' neg' : ''}`}>
                          {c.int ? v : money(v)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr className="us-t">
                  <td>Total</td>
                  {cols.map((c, i) => {
                    const v = tot[i];
                    return (
                      <td key={c.h} className={`n${v < 0 ? ' neg' : ''}`}>
                        {c.int ? v : money(v)}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>

            {det && (
              <>
                {renderScreenCap.slices.map(({ u, retail, trade, ret, cash }) => (
                  <React.Fragment key={u.key}>
                    <h3>User: {u.name}</h3>
                    {types.retail && renderBillSection('Retail Sale Bills', u.retail.length, retail, false)}
                    {types.trade && renderBillSection('Trade Sale Bills', u.trade.length, trade, false)}
                    {types.ret && renderBillSection('Sale Returns', u.ret.length, ret, true)}
                    {types.cash && u.cash.length > 0 && (
                      <>
                        <h4>Cash Collection Detail ({u.cash.length})</h4>
                        <table>
                          <thead>
                            <tr>
                              <th style={{ width: '4%' }}>Sr#</th>
                              <th style={{ width: '9%' }}>Date</th>
                              <th style={{ width: '6%' }}>Time</th>
                              <th style={{ width: '13%' }}>Type</th>
                              <th style={{ width: '12%' }}>Bill / Receipt#</th>
                              <th>Customer</th>
                              <th style={{ width: '11%' }}>Bill By</th>
                              <th className="n" style={{ width: '10%' }}>Cash Given</th>
                              <th className="n" style={{ width: '9%' }}>Change</th>
                              <th className="n" style={{ width: '11%' }}>Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {cash.map((c, i) => (
                              <tr
                                key={`${c.ref}-${i}`}
                                onDoubleClick={() => openBill(c.no)}
                              >
                                <td>{i + 1}</td>
                                <td>{fmtDate(c.date, '/')}</td>
                                <td>{timeOf({ createdAt: c.at })}</td>
                                <td>{c.type}</td>
                                <td>{c.ref}</td>
                                <td className="w">{c.cust}</td>
                                <td>{c.by}</td>
                                <td className="n">
                                  {c.got != null ? fmtN(c.got) : ''}
                                </td>
                                <td className="n">
                                  {c.chg != null ? fmtN(c.chg) : ''}
                                </td>
                                <td className={`n${c.amt < 0 ? ' neg' : ''}`}>
                                  <b>{money(c.amt)}</b>
                                </td>
                              </tr>
                            ))}
                            <tr className="us-t">
                              <td colSpan={9}>Net Cash</td>
                              <td className="n">
                                {money(sumOf(u.cash, (c) => c.amt))}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </>
                    )}
                  </React.Fragment>
                ))}
                {renderScreenCap.anyCut && (
                  <div className="us-none">
                    Only the first {MAX_ROWS} lines are shown here. Totals are complete, and Print has every line.
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>

      <div className="h-foot">
        {list.length > 0 &&
          `${list.length} ${list.length === 1 ? 'user' : 'users'}${cols
            .map((c, i) => (c.int ? '' : `   ·   ${c.h}: ${money(tot[i])}`))
            .join('')}`}
      </div>
    </div>
  );
};
