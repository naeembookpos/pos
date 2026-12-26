import React, { useEffect, useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import { STORE } from '../../../constants/storeConfig';
import type { Bill, PosWindow } from '../../../types/pos';
import { cleanText, esc, fmtDate, fmtN, fmtQty, round2, timeOf, todayISO } from '../../../utils/format';
import { billHTML } from '../../../utils/billTemplates';
import { billTypeLabel } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';

export type SbsMode = 'date' | 'time' | 'bill' | 'user' | 'dated' | 'section';

export const SBS_MODES: Record<SbsMode, { title: string; label: string }> = {
  date: { title: 'Sale Bill Summary (Date to Date)', label: '108* Date to Date' },
  time: { title: 'Sale Bill Summary (Time to Time)', label: '108.1* Time to Time' },
  bill: { title: 'Sale Bill Summary (Bill to Bill)', label: '108.2* Bill to Bill' },
  user: { title: 'Sale Bill Summary (User Wise)', label: '108.3* User Wise' },
  dated: { title: 'Sale Bill Summary (Date Wise)', label: '108.4* Date Wise' },
  section: { title: 'Sale Bill Summary (Section Wise)', label: '108.5* Section Wise' },
};

export interface SaleSummaryProps {
  startMode?: SbsMode;
}

export const SaleSummaryReportWindow: React.FC<{
  win: PosWindow;
  props?: SaleSummaryProps;
}> = ({ win, props }) => {
  const { bills, itemByCode, billTemplateCtx, openDocViewer, registerWinHandlers, prn, curName } = usePos();
  const t = todayISO();
  const maxNo = useMemo(
    () => bills.reduce((m, b) => Math.max(m, +b.no || 0), 0) || 1,
    [bills],
  );

  const [mode, setMode] = useState<SbsMode>(props?.startMode || 'date');
  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);
  const [tf, setTf] = useState('00:00');
  const [tt, setTt] = useState('23:59');
  const [billFrom, setBillFrom] = useState('1');
  const [billTo, setBillTo] = useState(String(maxNo));
  const [billToTouched, setBillToTouched] = useState(false);
  const [kind, setKind] = useState<'all' | 'retail' | 'trade'>('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!billToTouched) setBillTo(String(maxNo));
  }, [maxNo, billToTouched]);

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setMode: (m?: string) => {
          if (m && m in SBS_MODES) setMode(m as SbsMode);
        },
      },
    });
  });

  const listMode = mode === 'date' || mode === 'time' || mode === 'bill';
  const M = SBS_MODES[mode];

  const ms = (d: string, tm: string, dflt: number) =>
    d ? new Date(d + 'T' + tm).getTime() : dflt;

  const data = useMemo(() => {
    const inRange = (b: Bill) => {
      if (mode === 'bill') {
        const a = +billFrom || 0;
        const z = +billTo || Infinity;
        return +b.no >= a && +b.no <= z;
      }
      if (mode === 'time') {
        const a = ms(from, (tf || '00:00') + ':00', -Infinity);
        const z = ms(to, (tt || '23:59') + ':59', Infinity);
        const c = new Date(b.createdAt).getTime();
        return !Number.isNaN(c) && c >= a && c <= z;
      }
      return b.date >= (from || '0000-00-00') && b.date <= (to || '9999-99-99');
    };

    const s = q.trim().toLowerCase();
    const list = bills
      .filter(
        (b) =>
          inRange(b) &&
          (kind === 'all' || b.kind === kind) &&
          (!listMode ||
            !s ||
            [b.no, b.name, b.customer, b.soldBy, b.salesman, b.bookedBy]
              .join(' ')
              .toLowerCase()
              .includes(s)),
      )
      .slice()
      .sort((a, b) => a.no - b.no);

    let sales = 0;
    let rets = 0;
    list.forEach((b) => {
      if (b.isReturn) rets += b.net;
      else sales += b.net;
    });
    const sum = {
      n: list.length,
      sales: round2(sales),
      rets: round2(rets),
      net: round2(sales - rets),
    };

    if (listMode) {
      const cols: [string, boolean?][] = [
        ['Bill#'],
        ['Date'],
        ['Time'],
        ['Type'],
        ['Name / Customer'],
        ['User'],
        ['Qty', true],
        ['Amount', true],
      ];
      const rows: { bill?: Bill; bold?: boolean; cells: string[] }[] = list.map((b) => ({
        bill: b,
        cells: [
          String(b.no),
          fmtDate(b.date, '/'),
          timeOf(b),
          billTypeLabel(b),
          (b.kind === 'trade' ? b.customer : b.name) || '',
          b.soldBy || '-',
          fmtQty(b.totalQty),
          (b.isReturn ? '-' : '') + fmtN(b.net),
        ],
      }));
      return { sum, cols, rows, isTotalAtEnd: false };
    }

    const g = new Map<
      string,
      { key: string; nos: Set<number>; sq: number; rq: number; sa: number; ra: number }
    >();
    const add = (key: string, b: Bill, qty: number, amt: number) => {
      let o = g.get(key);
      if (!o) {
        o = { key, nos: new Set(), sq: 0, rq: 0, sa: 0, ra: 0 };
        g.set(key, o);
      }
      o.nos.add(b.no);
      if (b.isReturn) {
        o.rq += qty;
        o.ra += amt;
      } else {
        o.sq += qty;
        o.sa += amt;
      }
    };
    list.forEach((b) => {
      if (mode === 'section') {
        b.lines.forEach((l) => {
          const it = itemByCode(l.code);
          add(cleanText(it && it.group) || '(No Section)', b, l.qty || 0, l.net || 0);
        });
      } else {
        add(mode === 'user' ? b.soldBy || '-' : b.date, b, b.totalQty || 0, b.net || 0);
      }
    });

    const arr = Array.from(g.values()).sort((a, b) =>
      String(a.key).localeCompare(String(b.key)),
    );
    const labelOf = (o: { key: string }) =>
      mode === 'dated'
        ? fmtDate(o.key, '/')
        : o.key === '-'
          ? '(no user saved)'
          : o.key;
    const T = { n: 0, sq: 0, rq: 0, sa: 0, ra: 0 };
    const rows: { bill?: Bill; bold?: boolean; cells: string[] }[] = arr.map((o) => {
      T.n += o.nos.size;
      T.sq += o.sq;
      T.rq += o.rq;
      T.sa += o.sa;
      T.ra += o.ra;
      return {
        cells: [
          labelOf(o),
          String(o.nos.size),
          fmtQty(o.sq),
          fmtQty(o.rq),
          fmtN(o.sa),
          fmtN(o.ra),
          fmtN(o.sa - o.ra),
        ],
      };
    });
    if (rows.length) {
      rows.push({
        bold: true,
        cells: [
          'Total',
          mode === 'section' ? '' : String(T.n),
          fmtQty(T.sq),
          fmtQty(T.rq),
          fmtN(T.sa),
          fmtN(T.ra),
          fmtN(T.sa - T.ra),
        ],
      });
    }
    const cols: [string, boolean?][] = [
      [mode === 'user' ? 'User' : mode === 'dated' ? 'Date' : 'Section (Item Group)'],
      ['Bills', true],
      ['Sale Qty', true],
      ['Return Qty', true],
      ['Sales', true],
      ['Returns', true],
      ['Net', true],
    ];
    return { sum, cols, rows, isTotalAtEnd: rows.length > 0 };
  }, [bills, itemByCode, mode, listMode, from, to, tf, tt, billFrom, billTo, kind, q]);

  const handlePrint = () => {
    const rangeTxt =
      mode === 'bill'
        ? `Bill# ${billFrom || 1} to ${billTo || maxNo}`
        : fmtDate(from, '/') +
          (mode === 'time' ? ' ' + (tf || '00:00') : '') +
          ' to ' +
          fmtDate(to, '/') +
          (mode === 'time' ? ' ' + (tt || '23:59') : '');
    const theadHtml =
      '<tr>' +
      data.cols.map((c) => `<th${c[1] ? ' class="n"' : ''}>${esc(c[0])}</th>`).join('') +
      '</tr>';
    const tbodyHtml = data.rows
      .map(
        (r) =>
          '<tr>' +
          r.cells
            .map(
              (v, i) =>
                `<td${data.cols[i][1] ? ' class="n"' : ''}>${
                  r.bold ? `<b>${esc(v)}</b>` : esc(v)
                }</td>`,
            )
            .join('') +
          '</tr>',
      )
      .join('');
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(M.title)}</title><style>` +
      `@page{size:A4;margin:9mm}body{font-family:Arial,Helvetica,sans-serif;font-size:11px}` +
      `h1{margin:0;font-size:17px}h2{margin:2px 0 8px;font-size:13px}` +
      `table{width:100%;border-collapse:collapse}th,td{padding:3px 5px;border:1px solid #000;text-align:left}th{background:#e6e6e6}.n{text-align:right}` +
      `.sum{margin:8px 0;font-size:12px;font-weight:bold}</style></head><body>` +
      `<h1>${esc(STORE.name)}</h1><h2>${esc(M.title)} &middot; ${esc(rangeTxt)}</h2>` +
      `<table><thead>${theadHtml}</thead><tbody>${tbodyHtml}</tbody></table>` +
      `<div class="sum">${data.sum.n} bills &nbsp;|&nbsp; Sales: ${fmtN(data.sum.sales)} &nbsp;|&nbsp; Returns: ${fmtN(data.sum.rets)} &nbsp;|&nbsp; Net: ${fmtN(data.sum.net)}</div>` +
      `<div>Printed by ${esc(curName())} &middot; ${fmtDate(todayISO(), '/')}</div></body></html>`;
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={mode} onChange={(e) => setMode(e.target.value as SbsMode)}>
          {(Object.keys(SBS_MODES) as SbsMode[]).map((k) => (
            <option key={k} value={k}>
              {SBS_MODES[k].title}
            </option>
          ))}
        </select>

        {mode === 'bill' ? (
          <>
            <label>
              Bill# From{' '}
              <input
                type="number"
                min={1}
                value={billFrom}
                onChange={(e) => setBillFrom(e.target.value)}
              />
            </label>
            <label>
              To{' '}
              <input
                type="number"
                min={1}
                value={billTo}
                onChange={(e) => {
                  setBillToTouched(true);
                  setBillTo(e.target.value);
                }}
              />
            </label>
          </>
        ) : mode === 'time' ? (
          <>
            <label>
              From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />{' '}
              <input type="time" value={tf} onChange={(e) => setTf(e.target.value)} />
            </label>
            <label>
              To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />{' '}
              <input type="time" value={tt} onChange={(e) => setTt(e.target.value)} />
            </label>
          </>
        ) : (
          <>
            <label>
              From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </>
        )}

        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="all">All Bills</option>
          <option value="retail">Retail Sale</option>
          <option value="trade">Trade Sale</option>
        </select>

        {listMode && (
          <input
            type="search"
            className="il-q"
            placeholder="Search bill#, name or user"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        )}

        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div className="il-wrap">
        <table>
          <thead>
            <tr>
              {data.cols.map((c) => (
                <th key={c[0]} className={c[1] ? 'n' : undefined}>
                  {c[0]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={data.cols.length}>No bills found.</td>
              </tr>
            ) : (
              data.rows.map((r, idx) => (
                <tr
                  key={r.bill ? r.bill.no : `g-${idx}`}
                  onDoubleClick={() => {
                    if (r.bill) {
                      openDocViewer({
                        title: `Bill # ${r.bill.no}`,
                        html: billHTML(r.bill, billTemplateCtx),
                        printKind: 'thermal',
                        bill: r.bill,
                      });
                    }
                  }}
                >
                  {r.cells.map((v, i) => (
                    <td key={i} className={data.cols[i][1] ? 'n' : undefined}>
                      {r.bold ? <b>{v}</b> : v}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="h-foot">
        {data.sum.n} {data.sum.n === 1 ? 'bill' : 'bills'} &nbsp;&middot;&nbsp; Sales:{' '}
        {fmtN(data.sum.sales)} &nbsp;&middot;&nbsp; Returns: {fmtN(data.sum.rets)}{' '}
        &nbsp;&middot;&nbsp; Net: {fmtN(data.sum.net)}
      </div>
    </div>
  );
};
