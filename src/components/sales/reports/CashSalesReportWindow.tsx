import React, { useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import type { Bill, PosWindow } from '../../../types/pos';
import { fmtDate, fmtM, fmtQty, round2, timeOf, todayISO, esc } from '../../../utils/format';
import { billHTML } from '../../../utils/billTemplates';
import { billTypeLabel, dayNoOf, isCreditBill } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { buildReportHtml } from '../../../utils/reportExport';

export const CashSalesReportWindow: React.FC<{ win: PosWindow }> = () => {
  const { bills, customers, billTemplateCtx, openDocViewer, curName, prn } = usePos();
  const t = todayISO();

  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);
  const [payMode, setPayMode] = useState<'cash' | 'all' | 'credit'>('cash');
  const [kind, setKind] = useState<'all' | 'retail' | 'trade'>('all');
  const [q, setQ] = useState('');

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return bills
      .filter((b) => {
        if (from && b.date < from) return false;
        if (to && b.date > to) return false;
        if (kind !== 'all' && b.kind !== kind) return false;
        const cr = isCreditBill(b, customers);
        if (payMode === 'cash' && cr) return false;
        if (payMode === 'credit' && !cr) return false;
        if (s && !`${b.no} ${b.name || ''} ${b.customer || ''} ${b.soldBy || ''}`.toLowerCase().includes(s)) {
          return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => a.no - b.no);
  }, [bills, customers, from, to, payMode, kind, q]);

  const totals = useMemo(() => {
    let sales = 0;
    let returns = 0;
    let qty = 0;
    filtered.forEach((b) => {
      if (b.isReturn) {
        returns += b.net;
        qty -= b.totalQty;
      } else {
        sales += b.net;
        qty += b.totalQty;
      }
    });
    return {
      sales: round2(sales),
      returns: round2(returns),
      net: round2(sales - returns),
      qty: round2(qty),
    };
  }, [filtered]);

  const viewB = (b: Bill) =>
    openDocViewer({
      title: `Bill # ${b.no}`,
      html: billHTML(b, billTemplateCtx),
      printKind: 'thermal',
      bill: b,
    });

  const handlePrint = () => {
    const html = buildReportHtml({
      title: 'Cash Sales Report',
      heading: `${payMode === 'cash' ? 'Cash' : payMode === 'credit' ? 'Credit' : 'All'} Sales Report`,
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Net Cash: ${fmtM(totals.net)} · Printed by ${curName()}`,
      theadHtml:
        '<tr><th>Bill#</th><th>Day#</th><th>Date</th><th>Time</th><th>Type</th><th>Customer</th><th>Sold By</th><th class="n">Qty</th><th class="n">Amount</th></tr>',
      tbodyHtml: filtered
        .map(
          (b) =>
            `<tr><td>${b.no}</td><td>${dayNoOf(b, bills)}</td><td>${fmtDate(b.date, '/')}</td><td>${timeOf(b)}</td><td>${esc(billTypeLabel(b))}</td><td>${esc(b.customer || b.name || '')}</td><td>${esc(b.soldBy || '')}</td><td class="n">${fmtQty(b.totalQty)}</td><td class="n">${b.isReturn ? '-' : ''}${fmtM(b.net)}</td></tr>`,
        )
        .join(''),
      tfootHtml: `<tr><td colspan="7">Total (${filtered.length} bills)</td><td class="n">${fmtQty(totals.qty)}</td><td class="n">${fmtM(totals.net)}</td></tr>`,
    });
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
        <select value={payMode} onChange={(e) => setPayMode(e.target.value as typeof payMode)}>
          <option value="cash">Cash Bills Only</option>
          <option value="credit">Credit Bills Only</option>
          <option value="all">Cash &amp; Credit</option>
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="all">Retail &amp; Trade</option>
          <option value="retail">Retail Only</option>
          <option value="trade">Trade Only</option>
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search bill#, customer, user..."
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
            <tr>
              <th>Bill#</th>
              <th>Day#</th>
              <th>Date</th>
              <th>Time</th>
              <th>Type</th>
              <th>Customer</th>
              <th>Sold By</th>
              <th className="n">Qty</th>
              <th className="n">Amount</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="empty">
                <td colSpan={9}>No bills match filters.</td>
              </tr>
            ) : (
              filtered.map((b) => (
                <tr key={b.no} onDoubleClick={() => viewB(b)}>
                  <td>{b.no}</td>
                  <td>{dayNoOf(b, bills)}</td>
                  <td>{fmtDate(b.date, '/')}</td>
                  <td>{timeOf(b)}</td>
                  <td>{billTypeLabel(b)}</td>
                  <td>{b.customer || b.name || ''}</td>
                  <td>{b.soldBy || ''}</td>
                  <td className="n">{fmtQty(b.totalQty)}</td>
                  <td className={`n ${b.isReturn ? 'neg' : ''}`}>
                    {b.isReturn ? '-' : ''}
                    {fmtM(b.net)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={7}>
                Bills: {filtered.length} · Gross Sales: {fmtM(totals.sales)} · Returns:{' '}
                {fmtM(totals.returns)}
              </td>
              <td className="n">{fmtQty(totals.qty)}</td>
              <td className="n">{fmtM(totals.net)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
