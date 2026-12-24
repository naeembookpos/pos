import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { OrderBookEntry, PosWindow } from '../../types/pos';
import { fmtDate, fmtQty } from '../../utils/format';
import { printHTML } from '../../utils/printEngine';
import { orderHTML, orderTotals, orderWhatsAppText } from './OrderBookWindow';

export const OrderListWindow: React.FC<{ win: PosWindow }> = () => {
  const { orderBook, findSupplier, openDocViewer, prn, toast } = usePos();
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return orderBook
      .filter((o) => {
        if (!s) return true;
        return [o.no, o.supplierName, o.remarks, ...o.lines.map((l) => l.name)]
          .join(' ')
          .toLowerCase()
          .includes(s);
      })
      .slice()
      .sort((a, b) => b.no - a.no);
  }, [orderBook, q]);

  const selOrder = filtered.find((o) => o.id === selId) || filtered[0];

  const openOrderDoc = (o: OrderBookEntry) => {
    const sup = o.supplierKey ? findSupplier(o.supplierKey) : undefined;
    openDocViewer({
      title: `Order #${o.no}`,
      html: orderHTML(o, sup?.city, sup?.mobile || sup?.tel),
      printKind: 'doc',
    });
  };

  const handlePrint = (o: OrderBookEntry) => {
    const sup = o.supplierKey ? findSupplier(o.supplierKey) : undefined;
    void printHTML(orderHTML(o, sup?.city, sup?.mobile || sup?.tel), 'doc', prn);
  };

  const handleCopyWhatsApp = async (o: OrderBookEntry) => {
    try {
      await navigator.clipboard.writeText(orderWhatsAppText(o));
      toast(`Order #${o.no} copied for WhatsApp`);
    } catch {
      toast('Clipboard copy failed', true);
    }
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <input
          type="search"
          className="il-q"
          placeholder="Search order #, supplier, item..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="sp" />
        <button
          type="button"
          className="wbtn sm"
          disabled={!selOrder}
          onClick={() => selOrder && openOrderDoc(selOrder)}
        >
          View
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!selOrder}
          onClick={() => selOrder && handlePrint(selOrder)}
        >
          Print
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!selOrder}
          onClick={() => selOrder && void handleCopyWhatsApp(selOrder)}
        >
          Copy WhatsApp
        </button>
      </div>
      <div className="il-wrap">
        <table className="il-tbl">
          <thead>
            <tr>
              <th>#</th>
              <th>Date</th>
              <th>Supplier</th>
              <th>Remarks</th>
              <th>By</th>
              <th className="n">Items</th>
              <th className="n">Ctn</th>
              <th className="n">Loose</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="empty">
                <td colSpan={8}>No saved orders.</td>
              </tr>
            ) : (
              filtered.map((o) => {
                const t = orderTotals(o);
                return (
                  <tr
                    key={o.id}
                    className={selOrder?.id === o.id ? 'sel' : ''}
                    onClick={() => setSelId(o.id)}
                    onDoubleClick={() => openOrderDoc(o)}
                  >
                    <td>{o.no}</td>
                    <td>{fmtDate(o.date, '/')}</td>
                    <td>{o.supplierName || '(General)'}</td>
                    <td>{o.remarks || ''}</td>
                    <td>{o.user}</td>
                    <td className="n">{t.n}</td>
                    <td className="n">{t.c ? fmtQty(t.c) : ''}</td>
                    <td className="n">{t.l ? fmtQty(t.l) : ''}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
