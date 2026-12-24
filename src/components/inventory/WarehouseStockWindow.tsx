import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow } from '../../types/pos';
import { esc, fmtDate, fmtM, fmtN, fmtQty, round2, todayISO } from '../../utils/format';
import { costOf } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { buildReportHtml } from '../../utils/reportExport';

export const WarehouseStockWindow: React.FC<{ win: PosWindow }> = () => {
  const { items, whStock, itemByCode, canSeeCost, curName, prn } = usePos();
  const seeCost = canSeeCost();

  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'nonzero' | 'all' | 'pos' | 'neg'>('nonzero');

  const rows = useMemo(() => {
    const map = new Map<number, { code: number; name: string; inQ: number; outQ: number }>();
    whStock.forEach((e) => {
      e.lines.forEach((l) => {
        const cur = map.get(l.code) || {
          code: l.code,
          name: itemByCode(l.code)?.itemName || l.name || '',
          inQ: 0,
          outQ: 0,
        };
        if (e.type === 'in') cur.inQ += Number(l.qty || 0);
        else cur.outQ += Number(l.qty || 0);
        map.set(l.code, cur);
      });
    });
    if (filter === 'all') {
      items.forEach((it) => {
        if (!map.has(it.code)) map.set(it.code, { code: it.code, name: it.itemName, inQ: 0, outQ: 0 });
      });
    }
    const s = q.trim().toLowerCase();
    return Array.from(map.values())
      .map((r) => {
        const bal = round2(r.inQ - r.outQ);
        const it = itemByCode(r.code);
        const cost = it ? costOf(it) : 0;
        return {
          ...r,
          company: it?.company || '',
          bal,
          cost,
          val: round2(bal * cost),
        };
      })
      .filter((r) => {
        if (filter === 'nonzero' && r.bal === 0) return false;
        if (filter === 'pos' && r.bal <= 0) return false;
        if (filter === 'neg' && r.bal >= 0) return false;
        if (s && !`${r.code} ${r.name} ${r.company}`.toLowerCase().includes(s)) return false;
        return true;
      })
      .sort((a, b) => a.code - b.code);
  }, [whStock, items, itemByCode, filter, q]);

  const totQty = round2(rows.reduce((s, r) => s + r.bal, 0));
  const totVal = round2(rows.reduce((s, r) => s + r.val, 0));

  const handlePrint = () => {
    const html = buildReportHtml({
      title: 'Warehouse Stock Report',
      heading: 'Warehouse (Godown) Stock Position',
      subline: `As on ${fmtDate(todayISO(), '/')} · Printed by ${curName()}`,
      theadHtml: `<tr><th>Code</th><th>Item Name</th><th>Company</th><th class="n">WH In</th><th class="n">WH Out</th><th class="n">WH Balance</th>${
        seeCost ? '<th class="n">Cost</th><th class="n">Value</th>' : ''
      }</tr>`,
      tbodyHtml: rows
        .map(
          (r) =>
            `<tr><td>${r.code}</td><td>${esc(r.name)}</td><td>${esc(r.company)}</td>` +
            `<td class="n">${fmtQty(r.inQ)}</td><td class="n">${fmtQty(r.outQ)}</td><td class="n">${fmtQty(r.bal)}</td>` +
            `${seeCost ? `<td class="n">${fmtN(r.cost)}</td><td class="n">${fmtN(r.val)}</td>` : ''}</tr>`,
        )
        .join(''),
      tfootHtml: `<tr><td colspan="5">Total (${rows.length} items)</td><td class="n">${fmtQty(totQty)}</td>${
        seeCost ? `<td></td><td class="n">${fmtM(totVal)}</td>` : ''
      }</tr>`,
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="nonzero">Non-Zero Stock</option>
          <option value="pos">Positive Stock (&gt; 0)</option>
          <option value="neg">Negative Stock (&lt; 0)</option>
          <option value="all">All Items</option>
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search item code, name or company"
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
              <th className="n">WH In</th>
              <th className="n">WH Out</th>
              <th className="n">WH Balance</th>
              {seeCost && (
                <>
                  <th className="n">Cost</th>
                  <th className="n">Value</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={seeCost ? 8 : 6}>No warehouse stock records.</td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.code}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.company}</td>
                  <td className="n">{fmtQty(r.inQ)}</td>
                  <td className="n">{fmtQty(r.outQ)}</td>
                  <td className={`n ${r.bal < 0 ? 'neg' : ''}`}>{fmtQty(r.bal)}</td>
                  {seeCost && (
                    <>
                      <td className="n">{fmtN(r.cost)}</td>
                      <td className="n">{fmtN(r.val)}</td>
                    </>
                  )}
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={5}>Total ({rows.length} items)</td>
              <td className="n">{fmtQty(totQty)}</td>
              {seeCost && (
                <>
                  <td></td>
                  <td className="n">{fmtM(totVal)}</td>
                </>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
