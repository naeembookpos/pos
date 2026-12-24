import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { CustReceipt, PosWindow } from '../../types/pos';
import { CVK, receiptHTML } from '../../utils/billTemplates';
import { fmtDate, fmtM, timeOf, todayISO } from '../../utils/format';
import { printHTML } from '../../utils/printEngine';

export interface ReceiptSheetProps {
  kind: 'receipt' | 'debit' | 'credit';
}

export const ReceiptSheetWindow: React.FC<{
  win: PosWindow;
  props: ReceiptSheetProps;
}> = ({ props }) => {
  const { kind } = props;
  const K = CVK[kind];
  const { receipts, custNotes, openDocViewer, prn } = usePos();
  const t = todayISO();

  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);
  const [q, setQ] = useState('');
  const [selNo, setSelNo] = useState<number | null>(null);

  const coll = kind === 'receipt' ? receipts : custNotes.filter((n) => n.kind === kind);

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return coll
      .filter((v) => {
        if (from && v.date < from) return false;
        if (to && v.date > to) return false;
        if (s && !`${v.no} ${v.ref || ''} ${v.lines.map((l) => l.name).join(' ')}`.toLowerCase().includes(s)) {
          return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => b.no - a.no);
  }, [coll, from, to, q]);

  const selected = rows.find((r) => r.no === selNo) || rows[0];
  const sum = rows.reduce((s, r) => s + r.total, 0);

  const openView = (v: CustReceipt) => {
    openDocViewer({
      title: `${K.view}${v.no}`,
      html: receiptHTML(v),
      printKind: 'doc',
    });
  };

  const handlePrint = (v: CustReceipt) => {
    void printHTML(receiptHTML(v), 'doc', prn);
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
        <input
          type="search"
          className="il-q"
          placeholder="Search customer, number or ref#"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          type="button"
          className="wbtn sm"
          disabled={!selected}
          onClick={() => selected && openView(selected)}
        >
          View
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!selected}
          onClick={() => selected && handlePrint(selected)}
        >
          Print
        </button>
      </div>

      <div className="il-wrap">
        <table className="il-tbl">
          <thead>
            <tr>
              <th>{K.short}#</th>
              <th>Date</th>
              <th>Time</th>
              <th>Ref#</th>
              <th>Customers</th>
              <th>{K.sign}</th>
              <th className="n">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={7}>Nothing for these dates.</td>
              </tr>
            ) : (
              rows.map((v) => {
                const names = v.lines.map((l) => l.name);
                return (
                  <tr
                    key={v.no}
                    className={selected?.no === v.no ? 'sel' : ''}
                    onClick={() => setSelNo(v.no)}
                    onDoubleClick={() => openView(v)}
                  >
                    <td>{v.no}</td>
                    <td>{fmtDate(v.date, '/')}</td>
                    <td>{timeOf(v)}</td>
                    <td>{v.ref || ''}</td>
                    <td>
                      {names.slice(0, 3).join(', ')}
                      {names.length > 3 ? ` +${names.length - 3} more` : ''}
                    </td>
                    <td>{v.by || ''}</td>
                    <td className="n">{fmtM(v.total)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="h-foot">
        {rows.length} {K.name.toLowerCase()}
        {rows.length === 1 ? '' : 's'} · Total: <b>{fmtM(sum)}</b>
      </div>
    </div>
  );
};
