import React, { useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { Item, OrderBookEntry, OrderBookLine, PosWindow } from '../../types/pos';
import { cleanText, esc, fmtDate, fmtQty, round2, toNum, todayISO } from '../../utils/format';
import { cartonOf, exactItemMatch, GENERAL_KEY, nextOrderNo, searchItemsList } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { ItemSearchPop } from '../common/ItemSearchPop';

export const ordCtn = (l: Partial<OrderBookLine>) =>
  l.ctn === undefined && l.loose === undefined ? 0 : Number(l.ctn || 0);
export const ordLoose = (l: Partial<OrderBookLine>) =>
  l.ctn === undefined && l.loose === undefined ? Number(l.qty || 0) : Number(l.loose || 0);

export function orderTotals(o: OrderBookEntry) {
  const L = o.lines || [];
  return {
    n: L.length,
    c: round2(L.reduce((a, l) => a + ordCtn(l), 0)),
    l: round2(L.reduce((a, l) => a + ordLoose(l), 0)),
    q: round2(L.reduce((a, l) => a + Number(l.qty || 0), 0)),
  };
}

export function orderHTML(o: OrderBookEntry, supplierCity?: string, supplierPhone?: string): string {
  const t = orderTotals(o);
  const rows = o.lines
    .map(
      (l, i) =>
        `<tr><td class="c">${i + 1}</td><td>${esc(l.name || '')}</td>` +
        `<td class="r">${ordCtn(l) ? fmtQty(ordCtn(l)) : ''}</td>` +
        `<td class="r">${ordLoose(l) ? fmtQty(ordLoose(l)) : ''}</td></tr>`,
    )
    .join('');
  const to = o.supplierName
    ? `<div><b>To:</b> ${esc(o.supplierName)}${supplierCity ? ', ' + esc(supplierCity) : ''}</div>` +
      (supplierPhone ? `<div><b>Phone:</b> ${esc(supplierPhone)}</div>` : '')
    : '';
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Order # ${o.no}</title><style>` +
    `@page{size:A4;margin:12mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#000}` +
    `h1{margin:0;font-size:19px;text-align:center}.ad{text-align:center;font-size:11px;margin:2px 0 8px}h2{margin:6px 0;font-size:16px;text-align:center;border:1px solid #000;padding:4px}` +
    `.inf{display:grid;grid-template-columns:1fr 1fr;gap:3px 20px;margin:8px 0}table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:4px 6px;text-align:left}` +
    `th{background:#e6e6e6}.r{text-align:right}.c{text-align:center}tfoot td{font-weight:bold;background:#f0f0f0}tr{page-break-inside:avoid}thead{display:table-header-group}` +
    `.sig{display:flex;justify-content:space-between;margin-top:50px}.sig div{border-top:1px solid #000;width:30%;text-align:center;padding-top:3px}` +
    `</style></head><body><h1>${esc(STORE.name)}</h1><div class="ad">${esc(STORE.address)}   Ph#: ${esc(STORE.phone)}</div>` +
    `<h2>ORDER # ${o.no}</h2><div class="inf"><div><b>Date:</b> ${fmtDate(o.date, '/')}</div>${to}` +
    `${o.remarks ? `<div><b>Remarks:</b> ${esc(o.remarks)}</div>` : ''}</div>` +
    `<table><thead><tr><th class="c">#</th><th>Item Name</th><th class="r">Ctn Qty</th><th class="r">Loose Qty</th></tr></thead><tbody>${rows}</tbody>` +
    `<tfoot><tr><td colspan="2">Total   (${t.n}${t.n === 1 ? ' item' : ' items'})</td><td class="r">${fmtQty(t.c)}</td><td class="r">${fmtQty(t.l)}</td></tr></tfoot></table>` +
    `<div class="sig"><div>Ordered by</div><div>Supplier</div></div></body></html>`
  );
}

export function orderWhatsAppText(o: OrderBookEntry): string {
  const L = [STORE.name, `ORDER # ${o.no}   Date: ${fmtDate(o.date, '/')}`];
  if (o.supplierName) L.push('To: ' + o.supplierName);
  L.push('');
  o.lines.forEach((l, i) => {
    const parts: string[] = [];
    if (ordCtn(l)) parts.push(`${fmtQty(ordCtn(l))} Ctn`);
    if (ordLoose(l)) parts.push(`${fmtQty(ordLoose(l))} Loose`);
    L.push(`${i + 1}. ${l.name} — ${parts.join(' + ') || '0'}`);
  });
  return L.join('\n');
}

export const OrderBookWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    items,
    suppliers,
    orderBook,
    setOrderBook,
    stockOf,
    findSupplier,
    curName,
    dbTx,
    confirmSave,
    toast,
    openDocViewer,
    openAction,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const orderSups = useMemo(
    () =>
      suppliers
        .filter((s) => s.key !== GENERAL_KEY)
        .slice()
        .sort((a, b) => (a.name || '').localeCompare(b.name || '')),
    [suppliers],
  );

  const nextNo = useMemo(() => nextOrderNo(orderBook), [orderBook]);
  const [date, setDate] = useState(todayISO());
  const [supKey, setSupKey] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<OrderBookLine[]>([]);
  const [itemText, setItemText] = useState('');
  const [ctnText, setCtnText] = useState('');
  const [looseText, setLooseText] = useState('');
  const [selItem, setSelItem] = useState<Item | null>(null);
  const [popOpen, setPopOpen] = useState(false);
  const [popIdx, setPopIdx] = useState(0);

  const itemInpRef = useRef<HTMLInputElement>(null);
  const ctnInpRef = useRef<HTMLInputElement>(null);
  const looseInpRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(
    () => (popOpen ? searchItemsList(items, itemText, 25) : []),
    [items, itemText, popOpen],
  );

  const pick = (it: Item) => {
    setSelItem(it);
    setItemText(`${it.code} · ${it.itemName}`);
    setPopOpen(false);
    setCtnText('');
    setLooseText('');
    setTimeout(() => {
      ctnInpRef.current?.focus();
    }, 0);
  };

  const addLine = () => {
    const it = selItem || exactItemMatch(items, itemText) || matches[0];
    if (!it) {
      toast('Select an item first', true);
      return;
    }
    const ctn = toNum(ctnText) || 0;
    const loose = toNum(looseText) || 0;
    if (ctn <= 0 && loose <= 0) {
      toast('Enter carton or loose quantity', true);
      return;
    }
    const pack = cartonOf(it) || 1;
    const totalQty = round2(ctn * pack + loose);
    setLines((prev) => {
      const idx = prev.findIndex((x) => x.code === it.code);
      if (idx >= 0) {
        const next = prev.slice();
        next[idx] = {
          ...next[idx],
          ctn: round2(next[idx].ctn + ctn),
          loose: round2(next[idx].loose + loose),
          qty: round2(next[idx].qty + totalQty),
        };
        return next;
      }
      return [...prev, { code: it.code, name: it.itemName, ctn, loose, qty: totalQty }];
    });
    setSelItem(null);
    setItemText('');
    setCtnText('');
    setLooseText('');
    setTimeout(() => itemInpRef.current?.focus(), 0);
  };

  const handleSave = (andPrint: boolean) => {
    if (lines.length === 0) {
      toast('Add at least one item to order', true);
      return;
    }
    const sup = supKey ? findSupplier(supKey) : undefined;
    const entry: OrderBookEntry = {
      id: `ord-${nextNo}-${Date.now()}`,
      no: nextNo,
      date,
      createdAt: new Date().toISOString(),
      user: curName(),
      supplierKey: sup?.key || '',
      supplierName: sup?.name || '',
      remarks: cleanText(remarks),
      lines,
    };
    confirmSave(async () => {
      const next = [...orderBook, entry];
      await dbTx([{ store: 'meta', op: 'put', key: 'orderbook', value: next }]);
      setOrderBook(next);
      setLines([]);
      setRemarks('');
      bumpRefresh();
      toast(`Order #${entry.no} saved`);
      if (andPrint) {
        void printHTML(orderHTML(entry, sup?.city, sup?.mobile || sup?.tel), 'doc', prn);
      }
    }, `save Order #${entry.no}`);
  };

  const recent = useMemo(
    () => orderBook.slice().sort((a, b) => b.no - a.no).slice(0, 15),
    [orderBook],
  );

  return (
    <div className="adj">
      <div className="adj-top">
        <div className="adj-no">
          <span>Order Book</span>
          <b># {nextNo}</b>
        </div>
        <label>
          Date <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          Supplier{' '}
          <select value={supKey} onChange={(e) => setSupKey(e.target.value)}>
            <option value="">-- Optional --</option>
            {orderSups.map((s) => (
              <option key={s.key} value={s.key}>
                {s.name}
                {s.city ? ` (${s.city})` : ''}
              </option>
            ))}
          </select>
        </label>
        <label style={{ flex: 1 }}>
          Remarks{' '}
          <input type="text" style={{ width: '100%' }} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </label>
        <button type="button" className="wbtn sm" onClick={() => openAction('openOrderList')}>
          Saved Orders
        </button>
      </div>

      <div className="adj-add">
        <div style={{ flex: 1, position: 'relative' }}>
          <input
            ref={itemInpRef}
            type="text"
            autoFocus
            style={{ width: '100%' }}
            placeholder="Item code, name or barcode..."
            value={itemText}
            onChange={(e) => {
              setItemText(e.target.value);
              setSelItem(null);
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
              } else if (e.key === 'Escape') setPopOpen(false);
            }}
          />
          {popOpen && (
            <ItemSearchPop
              anchorEl={itemInpRef.current}
              items={matches}
              stockOf={stockOf}
              activeIdx={popIdx}
              onSelect={pick}
            />
          )}
        </div>
        <label>
          Ctn{' '}
          <input
            ref={ctnInpRef}
            type="number"
            style={{ width: 70, textAlign: 'right' }}
            value={ctnText}
            onChange={(e) => setCtnText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                looseInpRef.current?.focus();
              }
            }}
          />
        </label>
        <label>
          Loose{' '}
          <input
            ref={looseInpRef}
            type="number"
            style={{ width: 70, textAlign: 'right' }}
            value={looseText}
            onChange={(e) => setLooseText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addLine();
              }
            }}
          />
        </label>
        <button type="button" className="wbtn primary sm" onClick={addLine}>
          Add
        </button>
      </div>

      <div className="adj-split">
        <div className="il-wrap" style={{ flex: 2 }}>
          <table className="il-tbl">
            <thead>
              <tr>
                <th style={{ width: 40 }}>#</th>
                <th style={{ width: 65 }}>Code</th>
                <th>Item Name</th>
                <th className="n" style={{ width: 75 }}>
                  Stock
                </th>
                <th className="n" style={{ width: 80 }}>
                  Ctn Qty
                </th>
                <th className="n" style={{ width: 80 }}>
                  Loose Qty
                </th>
                <th style={{ width: 45 }}></th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr className="empty">
                  <td colSpan={7}>No order lines added yet.</td>
                </tr>
              ) : (
                lines.map((l, i) => (
                  <tr key={l.code}>
                    <td>{i + 1}</td>
                    <td>{l.code}</td>
                    <td>{l.name}</td>
                    <td className="n">{fmtQty(stockOf(l.code))}</td>
                    <td className="n">{l.ctn ? fmtQty(l.ctn) : ''}</td>
                    <td className="n">{l.loose ? fmtQty(l.loose) : ''}</td>
                    <td>
                      <button
                        type="button"
                        className="wbtn sm"
                        onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}
                      >
                        &times;
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="il-wrap" style={{ flex: 1, minWidth: 250 }}>
          <table className="il-tbl">
            <thead>
              <tr>
                <th colSpan={4}>Recent Orders</th>
              </tr>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Supplier</th>
                <th className="n">Items</th>
              </tr>
            </thead>
            <tbody>
              {recent.length === 0 ? (
                <tr className="empty">
                  <td colSpan={4}>No saved orders</td>
                </tr>
              ) : (
                recent.map((o) => {
                  const sup = o.supplierKey ? findSupplier(o.supplierKey) : undefined;
                  return (
                    <tr
                      key={o.id}
                      onDoubleClick={() =>
                        openDocViewer({
                          title: `Order #${o.no}`,
                          html: orderHTML(o, sup?.city, sup?.mobile || sup?.tel),
                          printKind: 'doc',
                        })
                      }
                    >
                      <td>{o.no}</td>
                      <td>{fmtDate(o.date, '/')}</td>
                      <td>{o.supplierName || '(General)'}</td>
                      <td className="n">{o.lines.length}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="adj-bot">
        <span>
          Items: <b>{lines.length}</b> · Ctn: <b>{fmtQty(round2(lines.reduce((s, l) => s + l.ctn, 0)))}</b> · Loose:{' '}
          <b>{fmtQty(round2(lines.reduce((s, l) => s + l.loose, 0)))}</b>
        </span>
        <span className="sp" />
        <button type="button" className="wbtn primary" onClick={() => handleSave(false)}>
          Save Order
        </button>
        <button type="button" className="wbtn" onClick={() => handleSave(true)}>
          Save &amp; Print
        </button>
        <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>
    </div>
  );
};
