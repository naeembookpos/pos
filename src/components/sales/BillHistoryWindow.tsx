import React, { useEffect, useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Bill, PosWindow } from '../../types/pos';
import { fmtDate, fmtM, fmtQty, timeOf, todayISO } from '../../utils/format';
import { a4BillHTML, billHTML, tokenHTML } from '../../utils/billTemplates';
import { billTypeLabel, dayNoOf } from '../../utils/posCalculations';
import { printDocs, printHTML } from '../../utils/printEngine';

export interface BillHistoryProps {
  kindFilter?: 'all' | 'retail' | 'trade';
}

export const BillHistoryWindow: React.FC<{
  win: PosWindow;
  props?: BillHistoryProps;
}> = ({ win, props }) => {
  const { bills, billTemplateCtx, openDocViewer, registerWinHandlers, prn, curName } = usePos();
  const t = todayISO();

  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);
  const [kindFilter, setKindFilter] = useState<'all' | 'retail' | 'trade'>(props?.kindFilter || 'all');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'highest'>('newest');
  const [q, setQ] = useState('');
  const [selNo, setSelNo] = useState<number | null>(null);

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setKind: (k?: string) => {
          if (k === 'retail' || k === 'trade' || k === 'all') setKindFilter(k);
        },
      },
    });
  });

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = bills.filter((b) => {
      if (kindFilter !== 'all' && b.kind !== kindFilter) return false;
      if (from && b.date < from) return false;
      if (to && b.date > to) return false;
      if (s) {
        const hay = [b.no, b.name, b.customer, b.soldBy, b.ref, ...b.lines.map((l) => `${l.code} ${l.name}`)]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    });
    if (sort === 'oldest') return list.slice().sort((a, b) => a.no - b.no);
    if (sort === 'highest') return list.slice().sort((a, b) => b.net - a.net);
    return list.slice().sort((a, b) => b.no - a.no);
  }, [bills, kindFilter, from, to, q, sort]);

  const selected = filtered.find((b) => b.no === selNo) || filtered[0];

  const handleView = (b: Bill) => {
    openDocViewer({
      title: `Bill # ${b.no}`,
      html: billHTML(b, billTemplateCtx),
      printKind: 'thermal',
      bill: b,
    });
  };

  const handlePrintThermal = (b: Bill) => {
    const ctx = billTemplateCtx;
    if (b.kind === 'retail' && !b.isReturn && prn.tokenOn) {
      void printDocs(
        [
          { html: billHTML(b, ctx), kind: 'thermal' },
          { html: tokenHTML(b, curName()), kind: 'token' },
        ],
        prn,
      );
    } else {
      void printHTML(billHTML(b, ctx), 'thermal', prn);
    }
  };

  const handlePrintA4 = (b: Bill) => {
    void printHTML(a4BillHTML(b, true, billTemplateCtx), 'bill', prn);
  };

  const netSum = filtered.reduce((s, b) => s + (b.isReturn ? -b.net : b.net), 0);

  return (
    <div className="ilist">
      <div className="il-bar">
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value as 'all' | 'retail' | 'trade')}>
          <option value="all">All Bills</option>
          <option value="retail">Retail Sale</option>
          <option value="trade">Trade Sale</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="highest">Highest Amount</option>
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search bill#, name or customer"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          type="button"
          className="wbtn sm"
          disabled={!selected}
          onClick={() => selected && handleView(selected)}
        >
          View
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!selected}
          onClick={() => selected && handlePrintThermal(selected)}
        >
          Print
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!selected}
          onClick={() => selected && handlePrintA4(selected)}
        >
          Print A4
        </button>
      </div>

      <div className="il-wrap">
        <table className="il-tbl">
          <thead>
            <tr>
              <th>Bill#</th>
              <th>Day#</th>
              <th>Date</th>
              <th>Time</th>
              <th>Type</th>
              <th>Customer</th>
              <th>Sold By</th>
              <th className="n">Items</th>
              <th className="n">Qty</th>
              <th className="n">Net Payable</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="empty">
                <td colSpan={10}>No bills found.</td>
              </tr>
            ) : (
              filtered.slice(0, 500).map((b) => (
                <tr
                  key={b.no}
                  className={selected?.no === b.no ? 'sel' : ''}
                  onClick={() => setSelNo(b.no)}
                  onDoubleClick={() => handleView(b)}
                >
                  <td>{b.no}</td>
                  <td>{dayNoOf(b, bills)}</td>
                  <td>{fmtDate(b.date, '/')}</td>
                  <td>{timeOf(b)}</td>
                  <td style={{ color: b.isReturn ? '#b91c1c' : undefined }}>{billTypeLabel(b)}</td>
                  <td>{b.customer || b.name || ''}</td>
                  <td>{b.soldBy || ''}</td>
                  <td className="n">{b.lines.length}</td>
                  <td className="n">{fmtQty(b.totalQty)}</td>
                  <td className="n">{fmtM(b.net)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="h-foot">
        Showing {Math.min(500, filtered.length)} of {filtered.length} bills · Net Sales:{' '}
        <b>{fmtM(netSum)}</b> · Double-click to view bill
      </div>
    </div>
  );
};
