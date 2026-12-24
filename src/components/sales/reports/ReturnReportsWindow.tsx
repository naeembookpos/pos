import React, { useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import type { PosWindow } from '../../../types/pos';
import { esc, fmtDate, fmtM, fmtN, fmtQty, round2, todayISO } from '../../../utils/format';
import { billHTML } from '../../../utils/billTemplates';
import { billTypeLabel } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { buildReportHtml } from '../../../utils/reportExport';

export interface ReturnReportsProps {
  mode?: 'summary' | 'item' | 'bill';
}

export const ReturnReportsWindow: React.FC<{
  win: PosWindow;
  props?: ReturnReportsProps;
}> = ({ props }) => {
  const { bills, billTemplateCtx, openDocViewer, curName, prn } = usePos();
  const t = todayISO();

  const [mode, setMode] = useState<'summary' | 'item' | 'bill'>(props?.mode || 'summary');
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [q, setQ] = useState('');

  const retBills = useMemo(() => {
    const s = q.trim().toLowerCase();
    return bills
      .filter((b) => {
        if (!b.isReturn) return false;
        if (from && b.date < from) return false;
        if (to && b.date > to) return false;
        if (s && !`${b.no} ${b.returnOf || ''} ${b.customer || b.name || ''} ${b.lines.map((l) => `${l.code} ${l.name}`).join(' ')}`.toLowerCase().includes(s)) {
          return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => b.no - a.no);
  }, [bills, from, to, q]);

  const itemRows = useMemo(() => {
    const map = new Map<number, { code: number; name: string; bills: number; qty: number; amt: number }>();
    retBills.forEach((b) => {
      b.lines.forEach((l) => {
        const cur = map.get(l.code) || { code: l.code, name: l.name, bills: 0, qty: 0, amt: 0 };
        cur.bills++;
        cur.qty = round2(cur.qty + l.qty);
        cur.amt = round2(cur.amt + l.net);
        map.set(l.code, cur);
      });
    });
    return Array.from(map.values()).sort((a, b) => b.amt - a.amt);
  }, [retBills]);

  const detailLines = useMemo(() => {
    const out: {
      no: number;
      returnOf: number | undefined;
      date: string;
      customer: string;
      code: number;
      name: string;
      qty: number;
      rate: number;
      net: number;
    }[] = [];
    retBills.forEach((b) => {
      b.lines.forEach((l) => {
        out.push({
          no: b.no,
          returnOf: b.returnOf,
          date: b.date,
          customer: b.customer || b.name || 'Counter Sale',
          code: l.code,
          name: l.name,
          qty: l.qty,
          rate: l.rate,
          net: l.net,
        });
      });
    });
    return out;
  }, [retBills]);

  const totAmt = round2(retBills.reduce((s, b) => s + b.net, 0));
  const totQty = round2(retBills.reduce((s, b) => s + b.totalQty, 0));

  const handlePrint = () => {
    const heading =
      mode === 'summary'
        ? 'Stock Return Summary'
        : mode === 'item'
          ? 'Item Wise Return Detail'
          : 'Sale Return Bill Detail';
    const theadHtml =
      mode === 'summary'
        ? '<tr><th>Return#</th><th>Against Bill#</th><th>Date</th><th>Type</th><th>Customer</th><th class="n">Qty</th><th class="n">Amount</th></tr>'
        : mode === 'item'
          ? '<tr><th>Code</th><th>Item Name</th><th class="n">Count</th><th class="n">Return Qty</th><th class="n">Return Amount</th></tr>'
          : '<tr><th>Return#</th><th>Against#</th><th>Date</th><th>Customer</th><th>Code</th><th>Item Name</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Amount</th></tr>';
    const tbodyHtml =
      mode === 'summary'
        ? retBills
            .map(
              (b) =>
                `<tr><td>${b.no}</td><td>${b.returnOf || ''}</td><td>${fmtDate(b.date, '/')}</td><td>${esc(billTypeLabel(b))}</td><td>${esc(b.customer || b.name || '')}</td><td class="n">${fmtQty(b.totalQty)}</td><td class="n">${fmtM(b.net)}</td></tr>`,
            )
            .join('')
        : mode === 'item'
          ? itemRows
              .map(
                (r) =>
                  `<tr><td>${r.code}</td><td>${esc(r.name)}</td><td class="n">${r.bills}</td><td class="n">${fmtQty(r.qty)}</td><td class="n">${fmtM(r.amt)}</td></tr>`,
              )
              .join('')
          : detailLines
              .map(
                (r) =>
                  `<tr><td>${r.no}</td><td>${r.returnOf || ''}</td><td>${fmtDate(r.date, '/')}</td><td>${esc(r.customer)}</td><td>${r.code}</td><td>${esc(r.name)}</td><td class="n">${fmtQty(r.qty)}</td><td class="n">${fmtN(r.rate)}</td><td class="n">${fmtM(r.net)}</td></tr>`,
              )
              .join('');
    const html = buildReportHtml({
      title: heading,
      heading,
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Total Returns: ${fmtM(totAmt)} · Printed by ${curName()}`,
      theadHtml,
      tbodyHtml,
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="summary">Stock Return Summary (Bills)</option>
          <option value="item">Item Return Detail</option>
          <option value="bill">Sale Return Detail (Line by Line)</option>
        </select>
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <input
          type="search"
          className="il-q"
          placeholder="Search return#, customer, item..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="sp" />
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            {mode === 'summary' && (
              <tr>
                <th>Return#</th>
                <th>Orig Bill#</th>
                <th>Date</th>
                <th>Type</th>
                <th>Customer</th>
                <th>Sold By</th>
                <th className="n">Qty</th>
                <th className="n">Net Refund</th>
              </tr>
            )}
            {mode === 'item' && (
              <tr>
                <th>Code</th>
                <th>Item Name</th>
                <th className="n">Occurrences</th>
                <th className="n">Return Qty</th>
                <th className="n">Return Value</th>
              </tr>
            )}
            {mode === 'bill' && (
              <tr>
                <th>Return#</th>
                <th>Orig#</th>
                <th>Date</th>
                <th>Customer</th>
                <th>Code</th>
                <th>Item Name</th>
                <th className="n">Qty</th>
                <th className="n">Rate</th>
                <th className="n">Amount</th>
              </tr>
            )}
          </thead>
          <tbody>
            {retBills.length === 0 ? (
              <tr className="empty">
                <td colSpan={9}>No sale return bills found in this date range.</td>
              </tr>
            ) : mode === 'summary' ? (
              retBills.map((b) => (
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
                  <td>{b.no}</td>
                  <td>{b.returnOf || ''}</td>
                  <td>{fmtDate(b.date, '/')}</td>
                  <td>{billTypeLabel(b)}</td>
                  <td>{b.customer || b.name || ''}</td>
                  <td>{b.soldBy || ''}</td>
                  <td className="n">{fmtQty(b.totalQty)}</td>
                  <td className="n neg">{fmtM(b.net)}</td>
                </tr>
              ))
            ) : mode === 'item' ? (
              itemRows.map((r) => (
                <tr key={r.code}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td className="n">{r.bills}</td>
                  <td className="n">{fmtQty(r.qty)}</td>
                  <td className="n neg">{fmtM(r.amt)}</td>
                </tr>
              ))
            ) : (
              detailLines.map((r, i) => (
                <tr key={i}>
                  <td>{r.no}</td>
                  <td>{r.returnOf || ''}</td>
                  <td>{fmtDate(r.date, '/')}</td>
                  <td>{r.customer}</td>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td className="n">{fmtQty(r.qty)}</td>
                  <td className="n">{fmtN(r.rate)}</td>
                  <td className="n neg">{fmtM(r.net)}</td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={mode === 'item' ? 3 : mode === 'summary' ? 6 : 6}>
                Total ({retBills.length} return bills)
              </td>
              <td className="n">{fmtQty(totQty)}</td>
              {mode === 'bill' && <td />}
              <td className="n">{fmtM(totAmt)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
