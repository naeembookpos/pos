import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import { STORE } from '../../../constants/storeConfig';
import type { Bill, BillLine, Item, PosWindow } from '../../../types/pos';
import { esc, fmtDate, fmtN, fmtQty, numStr, time12, todayISO } from '../../../utils/format';
import { billHTML } from '../../../utils/billTemplates';
import { billTypeLabel, dayNoOf, exactItemMatch, searchItemsList } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';

export interface ItemSaleDetailProps {
  initCode?: number;
  initFrom?: string;
  initTo?: string;
  initKind?: 'all' | 'retail' | 'trade';
}

export const ItemSaleDetailWindow: React.FC<{
  win: PosWindow;
  props?: ItemSaleDetailProps;
}> = ({ win, props }) => {
  const { items, bills, itemByCode, billTemplateCtx, openDocViewer, registerWinHandlers, toast, curName, prn } =
    usePos();

  const initialItem = useMemo(
    () => (props?.initCode != null ? itemByCode(props.initCode) || null : null),
    [props?.initCode, itemByCode],
  );

  const [cur, setCur] = useState<Item | null>(initialItem);
  const [itemText, setItemText] = useState(
    initialItem ? `${initialItem.code} - ${initialItem.itemName || ''}` : '',
  );
  const [from, setFrom] = useState(props?.initFrom || '');
  const [to, setTo] = useState(props?.initTo || '');
  const [kind, setKind] = useState<'all' | 'retail' | 'trade'>(props?.initKind || 'all');
  const [user, setUser] = useState('*');
  const [q, setQ] = useState('');
  const [popOpen, setPopOpen] = useState(false);
  const [popSel, setPopSel] = useState(0);
  const inpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => inpRef.current?.focus(), 50);
  }, []);

  const pick = (it: Item) => {
    setCur(it);
    setItemText(`${it.code} - ${it.itemName || ''}`);
    setPopOpen(false);
  };

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        pickItem: (code: number, o?: { from?: string; to?: string; kind?: 'all' | 'retail' | 'trade' }) => {
          const it = itemByCode(code);
          if (!it) {
            toast(`Item ${code} is not in the item list.`, true);
            return;
          }
          if (o?.from !== undefined) setFrom(o.from || '');
          if (o?.to !== undefined) setTo(o.to || '');
          if (o?.kind) setKind(o.kind);
          pick(it);
        },
      },
    });
  });

  const popList = useMemo(
    () => (popOpen ? searchItemsList(items, itemText, 20) : []),
    [items, itemText, popOpen],
  );

  const userNames = useMemo(
    () => Array.from(new Set(bills.map((b) => b.soldBy || '-'))).sort((x, y) => x.localeCompare(y)),
    [bills],
  );
  const activeUser = user === '*' || userNames.includes(user) ? user : '*';

  const custOf = (b: Bill) => (b.kind === 'trade' ? b.customer : b.name) || '-';

  const entries = useMemo(() => {
    if (!cur) return [] as { b: Bill; l: BillLine }[];
    const f = from || '0000-00-00';
    const tt = to || '9999-99-99';
    const s = q.trim().toLowerCase();
    const out: { b: Bill; l: BillLine }[] = [];
    bills.forEach((b) => {
      if (
        !(b.kind === 'retail' || b.kind === 'trade') ||
        b.date < f ||
        b.date > tt ||
        (kind !== 'all' && b.kind !== kind)
      ) {
        return;
      }
      if (activeUser !== '*' && (b.soldBy || '-') !== activeUser) return;
      if (s && ![custOf(b), b.no, dayNoOf(b, bills)].join(' ').toLowerCase().includes(s)) return;
      (b.lines || []).forEach((l) => {
        if (String(l.code) === String(cur.code)) out.push({ b, l });
      });
    });
    return out.sort((x, y) =>
      (y.b.createdAt || y.b.date) > (x.b.createdAt || x.b.date) ? 1 : -1,
    );
  }, [cur, bills, from, to, kind, activeUser, q]);

  const sumsOf = (list: { b: Bill; l: BillLine }[]) => {
    const o = { sq: 0, sa: 0, rq: 0, ra: 0, n: new Set<number>() };
    list.forEach((e) => {
      o.n.add(e.b.no);
      if (e.b.isReturn) {
        o.rq += +e.l.qty || 0;
        o.ra += +e.l.net || 0;
      } else {
        o.sq += +e.l.qty || 0;
        o.sa += +e.l.net || 0;
      }
    });
    return o;
  };

  const o = useMemo(() => sumsOf(entries), [entries]);

  const handlePrint = () => {
    if (!cur) {
      toast('Select an item first.');
      return;
    }
    const list = entries.slice().reverse();
    const so = sumsOf(list);
    const rowsHtml = list
      .map((e) => {
        const b = e.b;
        const l = e.l;
        const sg = b.isReturn ? '-' : '';
        return (
          `<tr><td>${fmtDate(b.date, '/')}</td><td>${esc(time12(b))}</td><td>${dayNoOf(b, bills)}</td>` +
          `<td>${b.no}</td><td>${esc(custOf(b))}</td><td>${billTypeLabel(b)}</td><td>${esc(b.soldBy || '-')}</td>` +
          `<td class="n">${sg}${fmtQty(l.qty)}</td><td class="n">${fmtN(l.rate)}</td><td class="n">${sg}${fmtN(l.net)}</td></tr>`
        );
      })
      .join('');
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Item Sale Detail</title><style>@page{size:A4 landscape;margin:9mm}` +
      `body{font-family:Arial,Helvetica,sans-serif;font-size:11px}h1{margin:0;font-size:17px}h2{margin:2px 0 8px;font-size:13px}` +
      `table{width:100%;border-collapse:collapse}th,td{padding:3px 5px;border:1px solid #000;text-align:left}th{background:#e6e6e6}.n{text-align:right}` +
      `.sum{margin:8px 0;font-size:12px;font-weight:bold}</style></head><body><h1>${esc(STORE.name)}</h1>` +
      `<h2>Item Sale Detail &middot; ${esc(`${cur.code} - ${cur.itemName || ''}`)}</h2>` +
      `<table><thead><tr><th>Date</th><th>Time</th><th>Today Bill#</th><th>Total Bill#</th><th>Customer</th><th>Type</th><th>User</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Net</th></tr></thead><tbody>${rowsHtml}</tbody></table>` +
      `<div class="sum">Sold: ${fmtQty(so.sq)} (${fmtN(so.sa)}) | Returned: ${fmtQty(so.rq)} (${fmtN(so.ra)}) | Net: ${fmtQty(so.sq - so.rq)} (${fmtN(so.sa - so.ra)})</div>` +
      `<div>Printed by ${esc(curName())} &middot; ${fmtDate(todayISO(), '/')}</div></body></html>`;
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar" style={{ position: 'relative' }}>
        <label>
          Item{' '}
          <input
            ref={inpRef}
            type="search"
            style={{ width: 260 }}
            placeholder="Item code / name / barcode"
            autoComplete="off"
            spellCheck={false}
            value={itemText}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              setItemText(e.target.value);
              setPopSel(0);
              setPopOpen(true);
            }}
            onBlur={() => setTimeout(() => setPopOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && popOpen && popList.length) {
                setPopSel((p) => Math.min(p + 1, popList.length - 1));
                e.preventDefault();
              } else if (e.key === 'ArrowUp' && popOpen && popList.length) {
                setPopSel((p) => Math.max(p - 1, 0));
                e.preventDefault();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const ex = exactItemMatch(items, itemText);
                if (ex) pick(ex);
                else if (popOpen && popList[popSel]) pick(popList[popSel]);
              } else if (e.key === 'Escape') {
                setPopOpen(false);
              }
            }}
          />
        </label>

        {popOpen && popList.length > 0 && (
          <div
            className="isd-pop"
            style={{
              position: 'absolute',
              left: 40,
              top: '100%',
              zIndex: 50,
              background: '#fff',
              color: '#000',
              border: '1px solid #666',
              maxHeight: 240,
              overflow: 'auto',
              minWidth: 380,
              boxShadow: '0 3px 8px rgba(0,0,0,.3)',
            }}
          >
            {popList.map((it, i) => (
              <div
                key={it.code}
                style={{
                  padding: '4px 8px',
                  cursor: 'pointer',
                  background: i === popSel ? '#cde' : undefined,
                }}
                onMouseDown={(ev) => {
                  ev.preventDefault();
                  pick(it);
                }}
              >
                {it.code} - {it.itemName || ''}
              </div>
            ))}
          </div>
        )}

        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="all">Retail &amp; Trade</option>
          <option value="retail">Retail only</option>
          <option value="trade">Trade only</option>
        </select>
        <select value={activeUser} onChange={(e) => setUser(e.target.value)}>
          <option value="*">All Users</option>
          {userNames.map((n) => (
            <option key={n} value={n}>
              {n === '-' ? '(no user saved)' : n}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search customer / bill#"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div className="isd-title" style={{ padding: '4px 8px', fontWeight: 'bold' }}>
        {cur ? `${cur.code} - ${cur.itemName || ''}` : ''}
      </div>

      <div className="il-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Time</th>
              <th>Today Bill#</th>
              <th>Total Bill#</th>
              <th>Customer Name</th>
              <th>Bill Type</th>
              <th>User</th>
              <th className="n">Qty</th>
              <th className="n">Rate</th>
              <th className="n">Disc%</th>
              <th className="n">Net Amount</th>
            </tr>
          </thead>
          <tbody>
            {!cur ? (
              <tr className="empty">
                <td colSpan={11}>Select an item to see its sale history.</td>
              </tr>
            ) : entries.length === 0 ? (
              <tr className="empty">
                <td colSpan={11}>No sales of this item for these filters.</td>
              </tr>
            ) : (
              entries.map((e, idx) => {
                const b = e.b;
                const l = e.l;
                const neg = b.isReturn ? ' neg' : '';
                const sg = b.isReturn ? '-' : '';
                return (
                  <tr
                    key={`${b.no}-${idx}`}
                    onDoubleClick={() =>
                      openDocViewer({
                        title: `Bill # ${b.no}`,
                        html: billHTML(b, billTemplateCtx),
                        printKind: 'thermal',
                        bill: b,
                      })
                    }
                  >
                    <td>{fmtDate(b.date, '/')}</td>
                    <td>{time12(b)}</td>
                    <td>{dayNoOf(b, bills)}</td>
                    <td>{b.no}</td>
                    <td>{custOf(b)}</td>
                    <td>{billTypeLabel(b)}</td>
                    <td>{b.soldBy || '-'}</td>
                    <td className={`n${neg}`}>
                      {sg}
                      {fmtQty(l.qty)}
                    </td>
                    <td className="n">{fmtN(l.rate)}</td>
                    <td className="n">{l.disc ? numStr(l.disc) : ''}</td>
                    <td className={`n${neg}`}>
                      {sg}
                      {fmtN(l.net)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="h-foot">
        {cur
          ? `Bills: ${o.n.size}   ·   Sold qty: ${fmtQty(o.sq)} (${fmtN(o.sa)})   ·   Returned qty: ${fmtQty(o.rq)} (${fmtN(o.ra)})   ·   Net qty: ${fmtQty(o.sq - o.rq)}   ·   Net amount: ${fmtN(o.sa - o.ra)}`
          : ''}
      </div>
    </div>
  );
};
