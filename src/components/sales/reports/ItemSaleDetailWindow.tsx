import React, { useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import type { PosWindow } from '../../../types/pos';
import { esc, fmtDate, fmtM, fmtN, fmtQty, round2, todayISO } from '../../../utils/format';
import { billTypeLabel } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { buildReportHtml, downloadCsv } from '../../../utils/reportExport';

export const ItemSaleDetailWindow: React.FC<{ win: PosWindow }> = () => {
  const { bills, items, itemByCode, lists, curName, prn } = usePos();
  const t = todayISO();

  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);
  const [kind, setKind] = useState<'all' | 'retail' | 'trade'>('all');
  const [company, setCompany] = useState('');
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out: {
      date: string;
      no: number;
      type: string;
      customer: string;
      code: number;
      name: string;
      company: string;
      qty: number;
      rate: number;
      disc: number;
      net: number;
      isReturn: boolean;
    }[] = [];

    bills.forEach((b) => {
      if ((from && b.date < from) || (to && b.date > to)) return;
      if (kind !== 'all' && b.kind !== kind) return;
      const sign = b.isReturn ? -1 : 1;
      const factor = b.net != null && b.gross ? (b.net / ((b.gross - (b.lineDisc || 0)) || b.net)) : 1;

      b.lines.forEach((l) => {
        const it = itemByCode(l.code);
        const comp = it?.company || '';
        if (company && comp !== company) return;
        const name = l.name || it?.itemName || '';
        if (s && !`${l.code} ${name} ${b.no} ${b.customer || b.name || ''}`.toLowerCase().includes(s)) {
          return;
        }
        out.push({
          date: b.date,
          no: b.no,
          type: billTypeLabel(b),
          customer: b.customer || b.name || '',
          code: l.code,
          name,
          company: comp,
          qty: round2(sign * l.qty),
          rate: l.rate,
          disc: l.disc,
          net: round2(sign * l.net * factor),
          isReturn: !!b.isReturn,
        });
      });
    });
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no);
  }, [bills, items, itemByCode, from, to, kind, company, q]);

  const totQty = round2(rows.reduce((s, r) => s + r.qty, 0));
  const totNet = round2(rows.reduce((s, r) => s + r.net, 0));

  const handlePrint = () => {
    const html = buildReportHtml({
      title: 'Item Sale Detail',
      heading: 'Item Sale Detail Report',
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Rows: ${rows.length} · Printed by ${curName()}`,
      theadHtml:
        '<tr><th>Date</th><th>Bill#</th><th>Type</th><th>Customer</th><th>Code</th><th>Item Name</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Disc%</th><th class="n">Net</th></tr>',
      tbodyHtml: rows
        .map(
          (r) =>
            `<tr><td>${fmtDate(r.date, '/')}</td><td>${r.no}</td><td>${esc(r.type)}</td><td>${esc(r.customer)}</td><td>${r.code}</td><td>${esc(r.name)}</td><td class="n">${fmtQty(r.qty)}</td><td class="n">${fmtN(r.rate)}</td><td class="n">${r.disc || ''}</td><td class="n">${fmtM(r.net)}</td></tr>`,
        )
        .join(''),
      tfootHtml: `<tr><td colspan="6">Total</td><td class="n">${fmtQty(totQty)}</td><td colspan="2"></td><td class="n">${fmtM(totNet)}</td></tr>`,
      landscape: true,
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
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="all">Retail &amp; Trade</option>
          <option value="retail">Retail Only</option>
          <option value="trade">Trade Only</option>
        </select>
        <select value={company} onChange={(e) => setCompany(e.target.value)}>
          <option value="">All Companies</option>
          {lists.company.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search code, item, bill# or customer"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
        <button
          type="button"
          className="wbtn sm"
          onClick={() =>
            downloadCsv(`Item_Sale_Detail_${todayISO()}.csv`, [
              ['Date', 'Bill#', 'Type', 'Customer', 'Code', 'Item Name', 'Company', 'Qty', 'Rate', 'Disc%', 'Net'],
              ...rows.map((r) => [r.date, r.no, r.type, r.customer, r.code, r.name, r.company, r.qty, r.rate, r.disc, r.net]),
            ])
          }
        >
          CSV
        </button>
      </div>

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            <tr>
              <th>Date</th>
              <th>Bill#</th>
              <th>Type</th>
              <th>Customer</th>
              <th>Code</th>
              <th>Item Name</th>
              <th className="n">Qty</th>
              <th className="n">Rate</th>
              <th className="n">Disc%</th>
              <th className="n">Net</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={10}>No item sales found.</td>
              </tr>
            ) : (
              rows.slice(0, 1000).map((r, i) => (
                <tr key={i}>
                  <td>{fmtDate(r.date, '/')}</td>
                  <td>{r.no}</td>
                  <td>{r.type}</td>
                  <td>{r.customer}</td>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td className={`n ${r.qty < 0 ? 'neg' : ''}`}>{fmtQty(r.qty)}</td>
                  <td className="n">{fmtN(r.rate)}</td>
                  <td className="n">{r.disc || ''}</td>
                  <td className={`n ${r.net < 0 ? 'neg' : ''}`}>{fmtM(r.net)}</td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6}>Total ({rows.length} lines)</td>
              <td className="n">{fmtQty(totQty)}</td>
              <td colSpan={2} />
              <td className="n">{fmtM(totNet)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
