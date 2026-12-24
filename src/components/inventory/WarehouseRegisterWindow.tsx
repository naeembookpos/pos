import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow } from '../../types/pos';
import { fmtDate, fmtQty, round2, todayISO } from '../../utils/format';
import { whA4HTML } from './WarehouseEntryWindow';

export const WarehouseRegisterWindow: React.FC<{ win: PosWindow }> = () => {
  const { whStock, openDocViewer } = usePos();
  const t = todayISO();

  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [kind, setKind] = useState<'all' | 'in' | 'out'>('all');
  const [q, setQ] = useState('');

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return whStock
      .filter((w) => {
        if (kind !== 'all' && w.type !== kind) return false;
        if (from && w.date < from) return false;
        if (to && w.date > to) return false;
        if (s) {
          const hay = [w.no, w.party, w.remarks, w.user, ...w.lines.map((l) => `${l.code} ${l.name}`)]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(s)) return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  }, [whStock, from, to, kind, q]);

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={kind} onChange={(e) => setKind(e.target.value as 'all' | 'in' | 'out')}>
          <option value="all">All (In &amp; Out)</option>
          <option value="in">Warehouse IN</option>
          <option value="out">Warehouse OUT</option>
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
          placeholder="Search #, party, item..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      <div className="il-wrap">
        <table className="il-tbl">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th className="n">#</th>
              <th>Party</th>
              <th>Remarks</th>
              <th>User</th>
              <th className="n">Items</th>
              <th className="n">Total Qty</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="empty">
                <td colSpan={8}>No warehouse entries found.</td>
              </tr>
            ) : (
              filtered.map((w) => {
                const tot = round2(w.lines.reduce((s, l) => s + Number(l.qty || 0), 0));
                return (
                  <tr
                    key={w.id}
                    onDoubleClick={() =>
                      openDocViewer({
                        title: `Warehouse ${w.type.toUpperCase()} #${w.no}`,
                        html: whA4HTML(w),
                        printKind: 'doc',
                      })
                    }
                  >
                    <td>{fmtDate(w.date, '/')}</td>
                    <td>{w.type === 'in' ? 'WH IN' : 'WH OUT'}</td>
                    <td className="n">{w.no}</td>
                    <td>{w.party || ''}</td>
                    <td>{w.remarks || ''}</td>
                    <td>{w.user}</td>
                    <td className="n">{w.lines.length}</td>
                    <td className="n">{fmtQty(tot)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="h-foot">{filtered.length} entries · Double-click a row to view / print</div>
    </div>
  );
};
