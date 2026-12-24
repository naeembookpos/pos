import React, { useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import type { PosWindow } from '../../../types/pos';
import { esc, fmtDate, fmtM, fmtQty, round2, todayISO } from '../../../utils/format';
import { printHTML } from '../../../utils/printEngine';
import { buildReportHtml } from '../../../utils/reportExport';

export interface SoldItemsProps {
  mode?: 'max' | 'min' | 'unsold';
}

export const SoldItemsReportsWindow: React.FC<{
  win: PosWindow;
  props?: SoldItemsProps;
}> = ({ props }) => {
  const { items, bills, stockOf, lists, curName, prn } = usePos();
  const t = todayISO();

  const [mode, setMode] = useState<'max' | 'min' | 'unsold'>(props?.mode || 'max');
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [company, setCompany] = useState('');
  const [q, setQ] = useState('');

  const rows = useMemo(() => {
    const soldMap = new Map<number, { qty: number; net: number }>();
    bills.forEach((b) => {
      if ((from && b.date < from) || (to && b.date > to)) return;
      const sign = b.isReturn ? -1 : 1;
      b.lines.forEach((l) => {
        const cur = soldMap.get(l.code) || { qty: 0, net: 0 };
        cur.qty = round2(cur.qty + sign * l.qty);
        cur.net = round2(cur.net + sign * l.net);
        soldMap.set(l.code, cur);
      });
    });

    const s = q.trim().toLowerCase();
    const list = items
      .filter((it) => {
        if (company && (it.company || '') !== company) return false;
        if (s && !`${it.code} ${it.itemName} ${it.company || ''}`.toLowerCase().includes(s)) return false;
        const stat = soldMap.get(it.code);
        const qty = stat ? stat.qty : 0;
        if (mode === 'unsold') return qty <= 0;
        return qty > 0;
      })
      .map((it) => {
        const stat = soldMap.get(it.code) || { qty: 0, net: 0 };
        return {
          code: it.code,
          name: it.itemName,
          company: it.company || '',
          stock: stockOf(it.code),
          soldQty: stat.qty,
          soldAmt: stat.net,
        };
      });

    if (mode === 'max') list.sort((a, b) => b.soldQty - a.soldQty);
    else if (mode === 'min') list.sort((a, b) => a.soldQty - b.soldQty);
    else list.sort((a, b) => b.stock - a.stock || a.code - b.code);

    return list;
  }, [items, bills, stockOf, from, to, company, q, mode]);

  const titles = {
    max: 'Maximum Sold Items',
    min: 'Minimum Sold Items',
    unsold: 'Unsold Items List',
  };

  const handlePrint = () => {
    const html = buildReportHtml({
      title: titles[mode],
      heading: titles[mode],
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Items: ${rows.length} · Printed by ${curName()}`,
      theadHtml:
        '<tr><th>Code</th><th>Item Name</th><th>Company</th><th class="n">Stock</th><th class="n">Sold Qty</th><th class="n">Sale Value</th></tr>',
      tbodyHtml: rows
        .slice(0, 500)
        .map(
          (r) =>
            `<tr><td>${r.code}</td><td>${esc(r.name)}</td><td>${esc(r.company)}</td><td class="n">${fmtQty(r.stock)}</td><td class="n">${fmtQty(r.soldQty)}</td><td class="n">${fmtM(r.soldAmt)}</td></tr>`,
        )
        .join(''),
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="max">Maximum Sold Items</option>
          <option value="min">Minimum Sold Items</option>
          <option value="unsold">Unsold Items</option>
        </select>
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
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
          placeholder="Search code, item, company..."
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
              <th>Code</th>
              <th>Item Name</th>
              <th>Company</th>
              <th className="n">Live Stock</th>
              <th className="n">Sold Qty</th>
              <th className="n">Sale Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={6}>No items match filters.</td>
              </tr>
            ) : (
              rows.slice(0, 500).map((r) => (
                <tr key={r.code}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.company}</td>
                  <td className="n">{fmtQty(r.stock)}</td>
                  <td className="n">
                    <b>{fmtQty(r.soldQty)}</b>
                  </td>
                  <td className="n">{fmtM(r.soldAmt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
