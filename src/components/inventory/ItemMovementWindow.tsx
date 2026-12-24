import React, { useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Item, PosWindow } from '../../types/pos';
import { fmtDate, fmtQty, round2, todayISO, esc } from '../../utils/format';
import { adjEffect, exactItemMatch, searchItemsList } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { buildReportHtml } from '../../utils/reportExport';
import { ItemSearchPop } from '../common/ItemSearchPop';

interface MoveEntry {
  date: string;
  at: string;
  kind: string;
  doc: string;
  party: string;
  inQty: number;
  outQty: number;
  rate: string;
  bal?: number;
}

export const ItemMovementWindow: React.FC<{ win: PosWindow }> = () => {
  const { items, bills, purchases, stockAdj, stockOf, curName, prn } = usePos();
  const t = todayISO();

  const [itemText, setItemText] = useState('');
  const [selItem, setSelItem] = useState<Item | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(t);
  const [popOpen, setPopOpen] = useState(false);
  const [popIdx, setPopIdx] = useState(0);
  const inpRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(
    () => (popOpen ? searchItemsList(items, itemText, 25) : []),
    [items, itemText, popOpen],
  );

  const pick = (it: Item) => {
    setSelItem(it);
    setItemText(`${it.code} · ${it.itemName}`);
    setPopOpen(false);
  };

  const movement = useMemo(() => {
    if (!selItem) return { opening: 0, rows: [] as MoveEntry[], closing: 0 };
    const code = selItem.code;
    const evs: MoveEntry[] = [];

    purchases.forEach((p) => {
      p.lines.forEach((l) => {
        if (l.code !== code) return;
        const q = Number(l.qty || 0) + Number(l.bon || 0);
        if (!q) return;
        evs.push({
          date: p.date,
          at: p.createdAt || p.date,
          kind: p.isReturn ? 'Purchase Return' : 'Purchase',
          doc: `#${p.no}`,
          party: p.supplier || '',
          inQty: p.isReturn ? 0 : q,
          outQty: p.isReturn ? q : 0,
          rate: String(l.rate || ''),
        });
      });
    });

    bills.forEach((b) => {
      b.lines.forEach((l) => {
        if (l.code !== code) return;
        const q = Number(l.qty || 0);
        if (!q) return;
        evs.push({
          date: b.date,
          at: b.createdAt || b.date,
          kind: b.isReturn
            ? b.kind === 'trade'
              ? 'Trade Return'
              : 'Sale Return'
            : b.kind === 'trade'
              ? 'Trade Sale'
              : 'Retail Sale',
          doc: `#${b.no}`,
          party: b.customer || b.name || '',
          inQty: b.isReturn ? q : 0,
          outQty: b.isReturn ? 0 : q,
          rate: String(l.rate || ''),
        });
      });
    });

    stockAdj.forEach((a) => {
      a.lines.forEach((l) => {
        if (l.code !== code) return;
        const eff = adjEffect(a, l);
        if (!eff) return;
        evs.push({
          date: a.date,
          at: a.createdAt || a.date,
          kind: a.type === 'in' ? 'Stock In' : a.type === 'out' ? 'Stock Out' : 'Audit Diff',
          doc: `#${a.no}`,
          party: a.reason || '',
          inQty: eff > 0 ? eff : 0,
          outQty: eff < 0 ? -eff : 0,
          rate: '',
        });
      });
    });

    evs.sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at));

    let running = 0;
    let opening = 0;
    const rows: MoveEntry[] = [];
    evs.forEach((ev) => {
      if (from && ev.date < from) {
        running = round2(running + ev.inQty - ev.outQty);
        opening = running;
        return;
      }
      if (to && ev.date > to) return;
      running = round2(running + ev.inQty - ev.outQty);
      rows.push({ ...ev, bal: running });
    });

    return { opening, rows, closing: running };
  }, [selItem, purchases, bills, stockAdj, from, to]);

  const handlePrint = () => {
    if (!selItem) return;
    const html = buildReportHtml({
      title: `Stock Movement — ${selItem.code} ${selItem.itemName}`,
      heading: `Stock Movement / Item Ledger`,
      subline: `[${selItem.code}] ${selItem.itemName} · Opening: ${fmtQty(movement.opening)} · Current Stock: ${fmtQty(stockOf(selItem.code))} · Printed by ${curName()}`,
      theadHtml:
        '<tr><th>Date</th><th>Type</th><th>Doc#</th><th>Party / Reason</th><th class="n">In</th><th class="n">Out</th><th class="n">Balance</th></tr>',
      tbodyHtml: movement.rows
        .map(
          (r) =>
            `<tr><td>${fmtDate(r.date, '/')}</td><td>${esc(r.kind)}</td><td>${esc(r.doc)}</td><td>${esc(r.party)}</td>` +
            `<td class="n">${r.inQty ? fmtQty(r.inQty) : ''}</td><td class="n">${r.outQty ? fmtQty(r.outQty) : ''}</td><td class="n">${fmtQty(r.bal || 0)}</td></tr>`,
        )
        .join(''),
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <div style={{ flex: 1, minWidth: 260, position: 'relative' }}>
          <input
            ref={inpRef}
            type="text"
            autoFocus
            style={{ width: '100%' }}
            placeholder="Search item code, name or barcode..."
            value={itemText}
            onChange={(e) => {
              setItemText(e.target.value);
              setPopOpen(true);
              setPopIdx(0);
            }}
            onFocus={() => setPopOpen(true)}
            onBlur={() => setTimeout(() => setPopOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setPopOpen(true);
                setPopIdx((i) => Math.min(i + 1, Math.max(0, matches.length - 1)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setPopIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const ex = exactItemMatch(items, itemText);
                if (matches[popIdx]) pick(matches[popIdx]);
                else if (ex) pick(ex);
              } else if (e.key === 'Escape') {
                setPopOpen(false);
              }
            }}
          />
          {popOpen && (
            <ItemSearchPop
              anchorEl={inpRef.current}
              items={matches}
              stockOf={stockOf}
              activeIdx={popIdx}
              onSelect={pick}
            />
          )}
        </div>
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <button type="button" className="wbtn sm" disabled={!selItem} onClick={handlePrint}>
          Print
        </button>
      </div>

      {selItem && (
        <div className="r-head">
          <b className="r-title">
            [{selItem.code}] {selItem.itemName}
          </b>
          <span className="r-note">
            Opening: {fmtQty(movement.opening)} · Closing: {fmtQty(movement.closing)} · Live Stock:{' '}
            {fmtQty(stockOf(selItem.code))}
          </span>
        </div>
      )}

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            <tr>
              <th style={{ width: 95 }}>Date</th>
              <th style={{ width: 130 }}>Type</th>
              <th style={{ width: 85 }}>Doc#</th>
              <th>Party / Reason</th>
              <th className="n" style={{ width: 80 }}>
                In
              </th>
              <th className="n" style={{ width: 80 }}>
                Out
              </th>
              <th className="n" style={{ width: 90 }}>
                Balance
              </th>
            </tr>
          </thead>
          <tbody>
            {!selItem ? (
              <tr className="empty">
                <td colSpan={7}>Select an item above to view its movement history.</td>
              </tr>
            ) : movement.rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={7}>No stock movement recorded in this period.</td>
              </tr>
            ) : (
              movement.rows.map((r, i) => (
                <tr key={i}>
                  <td>{fmtDate(r.date, '/')}</td>
                  <td>{r.kind}</td>
                  <td>{r.doc}</td>
                  <td>{r.party}</td>
                  <td className="n pos">{r.inQty ? fmtQty(r.inQty) : ''}</td>
                  <td className="n neg">{r.outQty ? fmtQty(r.outQty) : ''}</td>
                  <td className="n">{fmtQty(r.bal || 0)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
