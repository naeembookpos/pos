import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow, Purchase } from '../../types/pos';
import { fmtDate, fmtM, fmtQty, todayISO } from '../../utils/format';
import { oldItemNamesMap, oldPurchase, purchaseHTML } from '../../utils/billTemplates';
import { printHTML } from '../../utils/printEngine';

export const PurchaseRegisterWindow: React.FC<{ win: PosWindow }> = () => {
  const { purchases, suppliers, items, billTemplateCtx, openDocViewer, prn } = usePos();
  const t = todayISO();

  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);
  const [kind, setKind] = useState<'all' | 'p' | 'r'>('all');
  const [supFilter, setSupFilter] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'highest'>('newest');
  const [q, setQ] = useState('');
  const [selNo, setSelNo] = useState<string | null>(null);

  const allPurchases = useMemo(() => {
    const names = oldItemNamesMap(items, suppliers);
    const oldList: Purchase[] = [];
    suppliers.forEach((s) => {
      (s.history || []).forEach((h) => {
        if (h[1] === 'E' || h[1] === 'F') {
          oldList.push(oldPurchase(s, h, names));
        }
      });
    });
    return [...purchases, ...oldList];
  }, [purchases, suppliers, items]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = allPurchases.filter((p) => {
      if (kind === 'p' && p.isReturn) return false;
      if (kind === 'r' && !p.isReturn) return false;
      if (from && p.date < from) return false;
      if (to && p.date > to) return false;
      if (supFilter && p.supplierKey !== supFilter) return false;
      if (s) {
        const hay = [p.no, p.supplier, p.invoiceNo, p.remarks, ...p.lines.map((l) => `${l.code} ${l.name}`)]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(s)) return false;
      }
      return true;
    });
    if (sort === 'oldest') return list.slice().sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no);
    if (sort === 'highest') return list.slice().sort((a, b) => b.net - a.net);
    return list.slice().sort((a, b) => b.date.localeCompare(a.date) || b.no - a.no);
  }, [allPurchases, kind, from, to, supFilter, q, sort]);

  const selKey = (p: Purchase) => `${p.old ? 'old' : 'new'}-${p.no}-${p.supplierKey}`;
  const selected = filtered.find((p) => selKey(p) === selNo) || filtered[0];

  const openView = (p: Purchase) => {
    openDocViewer({
      title: `${p.isReturn ? 'Purchase Return' : 'Purchase'} #${p.no}`,
      html: purchaseHTML(p),
      printKind: 'doc',
    });
  };

  const handlePrint = (p: Purchase) => {
    void printHTML(purchaseHTML(p), 'doc', prn);
  };

  const totalNet = filtered.reduce((s, p) => s + (p.isReturn ? -p.net : p.net), 0);

  return (
    <div className="ilist">
      <div className="il-bar">
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <select value={kind} onChange={(e) => setKind(e.target.value as 'all' | 'p' | 'r')}>
          <option value="all">All Purchases</option>
          <option value="p">Purchase Only</option>
          <option value="r">Purchase Returns</option>
        </select>
        <select value={supFilter} onChange={(e) => setSupFilter(e.target.value)}>
          <option value="">All Suppliers</option>
          {suppliers
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((s) => (
              <option key={s.key} value={s.key}>
                {s.name}
              </option>
            ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as 'newest' | 'oldest' | 'highest')}>
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="highest">Highest Amount</option>
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search #, supplier, invoice#, item"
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
              <th>#</th>
              <th>Date</th>
              <th>Type</th>
              <th>Supplier</th>
              <th>Invoice#</th>
              <th className="n">Qty</th>
              <th className="n">Net Amount</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="empty">
                <td colSpan={7}>No purchases found for these filters.</td>
              </tr>
            ) : (
              filtered.slice(0, 500).map((p) => {
                const k = selKey(p);
                return (
                  <tr
                    key={k}
                    className={selected && selKey(selected) === k ? 'sel' : ''}
                    onClick={() => setSelNo(k)}
                    onDoubleClick={() => openView(p)}
                  >
                    <td>{p.no}</td>
                    <td>{fmtDate(p.date, '/')}</td>
                    <td>{p.isReturn ? 'Return' : 'Purchase'}</td>
                    <td>{p.supplier}</td>
                    <td>{p.invoiceNo || ''}</td>
                    <td className="n">{fmtQty(p.totalQty)}</td>
                    <td className="n">{fmtM(p.net)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="h-foot">
        Showing {Math.min(500, filtered.length)} of {filtered.length} records · Net Total: {fmtM(totalNet)} · Double-click to view
      </div>
    </div>
  );
};
