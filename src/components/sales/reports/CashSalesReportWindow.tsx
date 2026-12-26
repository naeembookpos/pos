import React, { useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import { STORE } from '../../../constants/storeConfig';
import type { Bill, PosWindow } from '../../../types/pos';
import { custKey, esc, fmtDate, fmtN, time12, todayISO } from '../../../utils/format';
import { billHTML } from '../../../utils/billTemplates';
import { billTypeLabel, CASH_KEY, isCreditBill } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';

export const CashSalesReportWindow: React.FC<{ win: PosWindow }> = () => {
  const { bills, billPays, customers, billTemplateCtx, openDocViewer, curName, prn } = usePos();
  const t = todayISO();

  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);
  const [kind, setKind] = useState<'all' | 'retail' | 'trade'>('all');
  const [user, setUser] = useState('*');
  const [rcv, setRcv] = useState<'all' | 'yes' | 'no'>('all');
  const [q, setQ] = useState('');

  const payMap = useMemo(() => new Map(billPays.map((p) => [p.no, p])), [billPays]);

  const isCashSaleBill = (b: Bill) =>
    (b.kind === 'retail' || b.kind === 'trade') &&
    (b.kind === 'trade'
      ? custKey(b.customer) === CASH_KEY
      : !isCreditBill(b, customers));

  const cashUsers = useMemo(() => {
    const names = Array.from(
      new Set(bills.filter(isCashSaleBill).map((b) => b.soldBy || '-')),
    ).sort((x, y) => x.localeCompare(y));
    return names;
  }, [bills, customers]);

  const activeUser = user === '*' || cashUsers.includes(user) ? user : '*';

  const rows = useMemo(() => {
    const f = from || '0000-00-00';
    const tt = to || '9999-99-99';
    const s = q.trim().toLowerCase();
    return bills
      .filter(
        (b) =>
          isCashSaleBill(b) &&
          b.date >= f &&
          b.date <= tt &&
          (kind === 'all' || b.kind === kind) &&
          (activeUser === '*' || (b.soldBy || '-') === activeUser) &&
          (rcv === 'all' || (!b.isReturn && (rcv === 'yes') === !!payMap.get(b.no))) &&
          (!s || [b.no, b.soldBy].join(' ').toLowerCase().includes(s)),
      )
      .slice()
      .sort((a, b) => ((b.createdAt || b.date) > (a.createdAt || a.date) ? 1 : -1));
  }, [bills, customers, from, to, kind, activeUser, rcv, q, payMap]);

  const sumsOf = (list: Bill[]) => {
    const o = { rc: 0, ra: 0, tc: 0, ta: 0, nc: 0, na: 0, vc: 0, vp: 0 };
    list.forEach((b) => {
      if (b.isReturn) {
        o.nc++;
        o.na += b.net;
      } else if (b.kind === 'trade') {
        o.tc++;
        o.ta += b.net;
      } else {
        o.rc++;
        o.ra += b.net;
      }
      if (!b.isReturn) {
        const p = payMap.get(b.no);
        if (p) {
          o.vc++;
          o.vp += p.amount;
        }
      }
    });
    return o;
  };

  const o = useMemo(() => sumsOf(rows), [rows, payMap]);
  const dt = (b: Bill) => `${fmtDate(b.date, '/')} ${time12(b)}`;
  const rcvText = (b: Bill) => {
    if (b.isReturn) return '-';
    const p = payMap.get(b.no);
    return p ? `Received ${time12(p)}` : 'Not received';
  };

  const handlePrint = () => {
    const list = rows.slice().reverse();
    const so = sumsOf(list);
    const range =
      fmtDate(from, '/') + (from === to ? '' : ` to ${fmtDate(to, '/')}`);
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Cash Sale Report</title><style>@page{size:A4;margin:9mm}` +
      `body{font-family:Arial,Helvetica,sans-serif;font-size:11px}h1{margin:0;font-size:17px}h2{margin:2px 0 8px;font-size:13px}` +
      `table{width:100%;border-collapse:collapse}th,td{padding:3px 5px;border:1px solid #000;text-align:left}th{background:#e6e6e6}.n{text-align:right}` +
      `.sum{margin:8px 0;font-size:12px;font-weight:bold}</style></head><body><h1>${esc(STORE.name)}</h1>` +
      `<h2>Retail &amp; Trade Cash Sale Report &middot; ${range}${
        activeUser === '*' ? '' : ` &middot; User: ${esc(activeUser)}`
      }</h2>` +
      `<table><thead><tr><th>Date &amp; Time</th><th>Bill#</th><th class="n">Bill Amount</th><th>Bill Type</th><th>Made By</th><th>Received</th></tr></thead><tbody>` +
      list
        .map(
          (b) =>
            `<tr><td>${dt(b)}</td><td>${b.no}</td><td class="n">${b.isReturn ? '-' : ''}${fmtN(b.net)}</td>` +
            `<td>${billTypeLabel(b)}</td><td>${esc(b.soldBy || '-')}</td><td>${rcvText(b)}</td></tr>`,
        )
        .join('') +
      `</tbody></table><div class="sum">Retail sale: ${so.rc} (${fmtN(so.ra)}) &nbsp; | &nbsp; Trade sale: ${so.tc} (${fmtN(so.ta)}) &nbsp; | &nbsp; Returns: ${so.nc} (${fmtN(so.na)}) &nbsp; | &nbsp; Net: ${fmtN(so.ra + so.ta - so.na)} &nbsp; | &nbsp; Cash received: ${so.vc} (${fmtN(so.vp)})</div>` +
      `<div>Printed by ${esc(curName())} &middot; ${fmtDate(todayISO(), '/')}</div></body></html>`;
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="all">Retail &amp; Trade</option>
          <option value="retail">Retail only</option>
          <option value="trade">Trade only</option>
        </select>
        <select value={activeUser} onChange={(e) => setUser(e.target.value)}>
          <option value="*">All Users</option>
          {cashUsers.map((n) => (
            <option key={n} value={n}>
              {n === '-' ? '(no user saved)' : n}
            </option>
          ))}
        </select>
        <select value={rcv} onChange={(e) => setRcv(e.target.value as typeof rcv)}>
          <option value="all">Received: All</option>
          <option value="yes">Received</option>
          <option value="no">Not Received</option>
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search bill# or user"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div className="il-wrap">
        <table>
          <thead>
            <tr>
              <th>Date &amp; Time</th>
              <th>Bill#</th>
              <th className="n">Bill Amount</th>
              <th>Bill Type</th>
              <th>Made By (User)</th>
              <th>Received</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={6}>No cash bills for these dates.</td>
              </tr>
            ) : (
              rows.map((b) => (
                <tr
                  key={b.no}
                  onDoubleClick={() =>
                    openDocViewer({
                      title: `Bill # ${b.no}`,
                      html: billHTML(b, billTemplateCtx),
                      printKind: 'thermal',
                      bill: b,
                    })
                  }
                >
                  <td>{dt(b)}</td>
                  <td>{b.no}</td>
                  <td className={`n${b.isReturn ? ' neg' : ''}`}>
                    {b.isReturn ? '-' : ''}
                    {fmtN(b.net)}
                  </td>
                  <td>{billTypeLabel(b)}</td>
                  <td>{b.soldBy || '-'}</td>
                  <td>{rcvText(b)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="h-foot">
        {activeUser === '*' ? (
          'All users'
        ) : (
          <b>{activeUser === '-' ? '(no user saved)' : activeUser}</b>
        )}
        {'   ·   '}Retail sale: {o.rc} ({fmtN(o.ra)})
        {'   ·   '}Trade sale: {o.tc} ({fmtN(o.ta)})
        {'   ·   '}Returns: {o.nc} ({fmtN(o.na)})
        {'   ·   '}Net: {fmtN(o.ra + o.ta - o.na)}
        {'   ·   '}Cash received: {o.vc} ({fmtN(o.vp)})
      </div>
    </div>
  );
};
