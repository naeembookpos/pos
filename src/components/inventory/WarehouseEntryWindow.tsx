import React, { useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { Item, PosWindow, WhStockEntry, WhStockLine } from '../../types/pos';
import { cleanText, esc, fmtDate, fmtQty, round2, toNum, todayISO } from '../../utils/format';
import { exactItemMatch, searchItemsList } from '../../utils/posCalculations';
import { nextTerminalSeq } from '../../utils/terminal';
import { printHTML } from '../../utils/printEngine';
import { ItemSearchPop } from '../common/ItemSearchPop';

export interface WarehouseEntryProps {
  whType: 'in' | 'out';
}

export function whA4HTML(w: WhStockEntry): string {
  const label = w.type === 'in' ? 'Warehouse Stock IN' : 'Warehouse Stock OUT';
  const rows = w.lines
    .map(
      (l, i) =>
        `<tr><td class="c">${i + 1}</td><td>${l.code}</td><td>${esc(l.name)}</td><td class="r">${fmtQty(l.qty)}</td></tr>`,
    )
    .join('');
  const tot = round2(w.lines.reduce((s, l) => s + (+l.qty || 0), 0));
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${label} # ${w.no}</title><style>` +
    `@page{size:A4;margin:10mm}body{font-family:Arial,Helvetica,sans-serif;font-size:12px}` +
    `h1{margin:0;font-size:18px;text-align:center}.ad{text-align:center;font-size:11px;margin-bottom:6px}` +
    `h2{margin:6px 0;font-size:15px;text-align:center;border:1px solid #000;padding:4px}` +
    `.inf{display:grid;grid-template-columns:1fr 1fr;gap:3px 20px;margin:8px 0}table{width:100%;border-collapse:collapse}` +
    `th,td{border:1px solid #000;padding:4px 6px;text-align:left}th{background:#e6e6e6}.r{text-align:right}.c{text-align:center}` +
    `tfoot td{font-weight:bold;background:#f0f0f0}</style></head><body>` +
    `<h1>${esc(STORE.name)}</h1><div class="ad">${esc(STORE.address)} · Ph#: ${esc(STORE.phone)}</div>` +
    `<h2>${label.toUpperCase()} # ${w.no}</h2>` +
    `<div class="inf"><div><b>Date:</b> ${fmtDate(w.date, '/')}</div><div><b>User:</b> ${esc(w.user)}</div>` +
    `${w.party ? `<div><b>Party:</b> ${esc(w.party)}</div>` : ''}${w.remarks ? `<div><b>Remarks:</b> ${esc(w.remarks)}</div>` : ''}</div>` +
    `<table><thead><tr><th class="c">#</th><th>Code</th><th>Item Name</th><th class="r">Qty</th></tr></thead>` +
    `<tbody>${rows}</tbody><tfoot><tr><td colspan="3">Total (${w.lines.length} items)</td><td class="r">${fmtQty(tot)}</td></tr></tfoot></table></body></html>`
  );
}

export const WarehouseEntryWindow: React.FC<{
  win: PosWindow;
  props: WarehouseEntryProps;
}> = ({ win, props }) => {
  const { whType } = props;
  const {
    items,
    whStock,
    setWhStock,
    stockOf,
    curName,
    dbTx,
    confirmSave,
    toast,
    openDocViewer,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const title = whType === 'in' ? 'Warehouse Stock IN' : 'Warehouse Stock OUT';
  const nextNo = useMemo(
    () => nextTerminalSeq(whStock.filter((e) => e.type === whType).map((e) => +e.no || 0), 1),
    [whStock, whType],
  );

  const [date, setDate] = useState(todayISO());
  const [party, setParty] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<WhStockLine[]>([]);
  const [itemText, setItemText] = useState('');
  const [qtyText, setQtyText] = useState('1');
  const [selItem, setSelItem] = useState<Item | null>(null);
  const [popOpen, setPopOpen] = useState(false);
  const [popIdx, setPopIdx] = useState(0);

  const itemInpRef = useRef<HTMLInputElement>(null);
  const qtyInpRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(
    () => (popOpen ? searchItemsList(items, itemText, 25) : []),
    [items, itemText, popOpen],
  );

  const pick = (it: Item) => {
    setSelItem(it);
    setItemText(`${it.code} · ${it.itemName}`);
    setPopOpen(false);
    setQtyText('1');
    setTimeout(() => {
      qtyInpRef.current?.focus();
      qtyInpRef.current?.select();
    }, 0);
  };

  const addLine = () => {
    const it = selItem || exactItemMatch(items, itemText) || matches[0];
    if (!it) {
      toast('Select an item first', true);
      return;
    }
    const q = toNum(qtyText);
    if (q === null || q <= 0) {
      toast('Enter a positive quantity', true);
      return;
    }
    setLines((prev) => {
      const idx = prev.findIndex((x) => x.code === it.code);
      if (idx >= 0) {
        const next = prev.slice();
        next[idx] = { ...next[idx], qty: round2(next[idx].qty + q) };
        return next;
      }
      return [...prev, { code: it.code, name: it.itemName, qty: q }];
    });
    setSelItem(null);
    setItemText('');
    setQtyText('1');
    setTimeout(() => itemInpRef.current?.focus(), 0);
  };

  const handleSave = (andPrint: boolean) => {
    if (lines.length === 0) {
      toast('Add at least one item', true);
      return;
    }
    const entry: WhStockEntry = {
      id: `wh-${whType}-${nextNo}-${Date.now()}`,
      no: nextNo,
      type: whType,
      date,
      createdAt: new Date().toISOString(),
      user: curName(),
      party: cleanText(party),
      remarks: cleanText(remarks),
      lines,
    };
    confirmSave(async () => {
      const next = [...whStock, entry];
      await dbTx([{ store: 'meta', op: 'put', key: 'whstock', value: next }]);
      setWhStock(next);
      setLines([]);
      setParty('');
      setRemarks('');
      bumpRefresh();
      toast(`${title} #${entry.no} saved`);
      if (andPrint) {
        void printHTML(whA4HTML(entry), 'doc', prn);
      }
    }, `save ${title} #${entry.no}`);
  };

  const recent = useMemo(
    () =>
      whStock
        .filter((e) => e.type === whType)
        .slice()
        .sort((a, b) => b.no - a.no)
        .slice(0, 20),
    [whStock, whType],
  );

  const totQty = round2(lines.reduce((s, l) => s + l.qty, 0));

  return (
    <div className="adj">
      <div className="adj-top">
        <div className="adj-no">
          <span>{title}</span>
          <b># {nextNo}</b>
        </div>
        <label>
          Date <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          From / To Party{' '}
          <input type="text" placeholder="Godown / Supplier" value={party} onChange={(e) => setParty(e.target.value)} />
        </label>
        <label style={{ flex: 1 }}>
          Remarks{' '}
          <input type="text" style={{ width: '100%' }} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </label>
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
          Qty{' '}
          <input
            ref={qtyInpRef}
            type="number"
            style={{ width: 90, textAlign: 'right' }}
            value={qtyText}
            onChange={(e) => setQtyText(e.target.value)}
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
                <th style={{ width: 45 }}>#</th>
                <th style={{ width: 70 }}>Code</th>
                <th>Item Name</th>
                <th className="n" style={{ width: 90 }}>
                  Qty
                </th>
                <th style={{ width: 50 }}></th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr className="empty">
                  <td colSpan={5}>No items added yet.</td>
                </tr>
              ) : (
                lines.map((l, i) => (
                  <tr key={l.code}>
                    <td>{i + 1}</td>
                    <td>{l.code}</td>
                    <td>{l.name}</td>
                    <td className="n">
                      <input
                        type="number"
                        style={{ width: 75, textAlign: 'right' }}
                        value={l.qty}
                        onChange={(e) => {
                          const v = Number(e.target.value) || 0;
                          setLines((prev) =>
                            prev.map((x, j) => (j === i ? { ...x, qty: v } : x)),
                          );
                        }}
                      />
                    </td>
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

        <div className="il-wrap" style={{ flex: 1, minWidth: 240 }}>
          <table className="il-tbl">
            <thead>
              <tr>
                <th colSpan={4}>Recent {title}</th>
              </tr>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Party</th>
                <th className="n">Items</th>
              </tr>
            </thead>
            <tbody>
              {recent.length === 0 ? (
                <tr className="empty">
                  <td colSpan={4}>None yet</td>
                </tr>
              ) : (
                recent.map((e) => (
                  <tr
                    key={e.id}
                    onDoubleClick={() =>
                      openDocViewer({
                        title: `${title} #${e.no}`,
                        html: whA4HTML(e),
                        printKind: 'doc',
                      })
                    }
                  >
                    <td>{e.no}</td>
                    <td>{fmtDate(e.date, '/')}</td>
                    <td>{e.party || ''}</td>
                    <td className="n">{e.lines.length}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="adj-bot">
        <span>
          Items: <b>{lines.length}</b> · Total Qty: <b>{fmtQty(totQty)}</b>
        </span>
        <span className="sp" />
        <button type="button" className="wbtn primary" onClick={() => handleSave(false)}>
          Save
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
