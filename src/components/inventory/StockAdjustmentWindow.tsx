import React, { useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { Item, PosWindow, StockAdjEntry, StockAdjLine } from '../../types/pos';
import { cleanText, esc, fmtDate, fmtM, fmtN, fmtQty, round2, toNum, todayISO } from '../../utils/format';
import { adjEffect, costOf, exactItemMatch, searchItemsList } from '../../utils/posCalculations';
import { nextTerminalSeq } from '../../utils/terminal';
import { printHTML } from '../../utils/printEngine';
import { ItemSearchPop } from '../common/ItemSearchPop';

export interface StockAdjProps {
  adjType: 'in' | 'out' | 'audit';
}

const ADJ_DEF = {
  out: {
    title: 'Stock Transfer Out',
    right: 'inventory.transfer_out',
    qtyLabel: 'Out Qty',
    reasons: ['Damaged / Broken', 'Expired', 'Lost / Theft', 'Sample / Gift', 'Sent to Branch', 'Other'],
  },
  in: {
    title: 'Stock Transfer In',
    right: 'inventory.transfer_in',
    qtyLabel: 'In Qty',
    reasons: ['Opening / Found', 'From Branch', 'Replaced by Supplier', 'Excess Count', 'Other'],
  },
  audit: {
    title: 'Stock Audit Sheet',
    right: 'inventory.stock_audit_sheet',
    qtyLabel: 'Physical Count',
    reasons: ['Physical Count', 'Shelf Check', 'Year End Audit', 'Other'],
  },
} as const;

export function adjHTML(a: StockAdjEntry, seeCost: boolean): string {
  const def = ADJ_DEF[a.type];
  const rows = a.lines
    .map((l, i) => {
      if (a.type === 'audit') {
        const diff = Number(l.diff || 0);
        const val = round2(diff * Number(l.cost || 0));
        return (
          `<tr><td class="c">${i + 1}</td><td>${l.code}</td><td>${esc(l.name)}</td>` +
          `<td class="r">${fmtQty(Number(l.system || 0))}</td><td class="r">${fmtQty(Number(l.counted || 0))}</td>` +
          `<td class="r ${diff < 0 ? 'neg' : diff > 0 ? 'pos' : ''}">${diff > 0 ? '+' : ''}${fmtQty(diff)}</td>` +
          (seeCost ? `<td class="r">${fmtN(l.cost)}</td><td class="r">${fmtN(val)}</td>` : '') +
          '</tr>'
        );
      }
      const qty = Number(l.qty || 0);
      const val = round2(qty * Number(l.cost || 0));
      return (
        `<tr><td class="c">${i + 1}</td><td>${l.code}</td><td>${esc(l.name)}</td>` +
        `<td class="r">${fmtQty(qty)}</td>` +
        (seeCost ? `<td class="r">${fmtN(l.cost)}</td><td class="r">${fmtN(val)}</td>` : '') +
        '</tr>'
      );
    })
    .join('');
  const totalQty = round2(
    a.lines.reduce((s, l) => s + Number(a.type === 'audit' ? l.diff || 0 : l.qty || 0), 0),
  );
  const totalVal = round2(
    a.lines.reduce(
      (s, l) => s + Number(a.type === 'audit' ? l.diff || 0 : l.qty || 0) * Number(l.cost || 0),
      0,
    ),
  );
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(def.title)} # ${a.no}</title><style>` +
    `@page{size:A4;margin:10mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#000}` +
    `h1{margin:0;font-size:18px;text-align:center}.ad{text-align:center;font-size:11px;margin-bottom:6px}` +
    `h2{margin:6px 0;font-size:15px;text-align:center;border:1px solid #000;padding:4px}` +
    `.inf{display:grid;grid-template-columns:1fr 1fr;gap:3px 20px;margin:8px 0}table{width:100%;border-collapse:collapse}` +
    `th,td{border:1px solid #000;padding:4px 6px;text-align:left}th{background:#e6e6e6}.r{text-align:right}.c{text-align:center}` +
    `.neg{color:#b00000}.pos{color:#1b6e1b}tfoot td{font-weight:bold;background:#f0f0f0}</style></head><body>` +
    `<h1>${esc(STORE.name)}</h1><div class="ad">${esc(STORE.address)}   Ph#: ${esc(STORE.phone)}</div>` +
    `<h2>${esc(def.title.toUpperCase())} # ${a.no}</h2>` +
    `<div class="inf"><div><b>Date:</b> ${fmtDate(a.date, '/')}</div><div><b>User:</b> ${esc(a.user)}</div>` +
    `<div><b>Reason:</b> ${esc(a.reason || '')}</div>${a.remarks ? `<div><b>Remarks:</b> ${esc(a.remarks)}</div>` : ''}</div>` +
    `<table><thead><tr><th class="c">#</th><th>Code</th><th>Item Name</th>` +
    (a.type === 'audit'
      ? '<th class="r">System Stock</th><th class="r">Counted</th><th class="r">Diff</th>'
      : `<th class="r">${esc(def.qtyLabel)}</th>`) +
    (seeCost ? '<th class="r">Cost</th><th class="r">Value</th>' : '') +
    `</tr></thead><tbody>${rows}</tbody><tfoot><tr><td colspan="${a.type === 'audit' ? 5 : 3}">Total (${a.lines.length} items)</td>` +
    `<td class="r">${a.type === 'audit' && totalQty > 0 ? '+' : ''}${fmtQty(totalQty)}</td>` +
    (seeCost ? `<td></td><td class="r">${fmtM(totalVal)}</td>` : '') +
    `</tr></tfoot></table></body></html>`
  );
}

interface DraftLine {
  code: number;
  name: string;
  system: number;
  qty: number; // for audit, this holds counted physical qty; for in/out, holds transfer qty
  cost: number;
}

export const StockAdjustmentWindow: React.FC<{ win: PosWindow; props: StockAdjProps }> = ({
  win,
  props,
}) => {
  const { adjType } = props;
  const def = ADJ_DEF[adjType];
  const {
    items,
    stockAdj,
    setStockAdj,
    stockOf,
    itemByCode,
    curName,
    canSeeCost,
    dbTx,
    confirmSave,
    toast,
    openDocViewer,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const seeCost = canSeeCost();
  const nextNo = useMemo(
    () => nextTerminalSeq(stockAdj.filter((a) => a.type === adjType).map((a) => +a.no || 0), 1),
    [stockAdj, adjType],
  );

  const [date, setDate] = useState(todayISO());
  const [reason, setReason] = useState<string>(def.reasons[0]);
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [itemText, setItemText] = useState('');
  const [qtyText, setQtyText] = useState('1');
  const [selItem, setSelItem] = useState<Item | null>(null);
  const [popOpen, setPopOpen] = useState(false);
  const [popIdx, setPopIdx] = useState(0);

  const itemInputRef = useRef<HTMLInputElement>(null);
  const qtyInputRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(
    () => (popOpen ? searchItemsList(items, itemText, 30) : []),
    [items, itemText, popOpen],
  );

  const pickItem = (it: Item) => {
    setSelItem(it);
    setItemText(`${it.code} · ${it.itemName}`);
    setPopOpen(false);
    setQtyText(adjType === 'audit' ? String(stockOf(it.code)) : '1');
    setTimeout(() => {
      qtyInputRef.current?.focus();
      qtyInputRef.current?.select();
    }, 0);
  };

  const addLine = () => {
    const it = selItem || exactItemMatch(items, itemText) || matches[0];
    if (!it) {
      toast('Select an item first', true);
      return;
    }
    const qVal = toNum(qtyText);
    if (qVal === null || (adjType !== 'audit' && qVal <= 0) || (adjType === 'audit' && qVal < 0)) {
      toast(adjType === 'audit' ? 'Enter a valid physical count (>= 0)' : 'Enter a valid quantity (> 0)', true);
      return;
    }
    const sys = stockOf(it.code);
    const cost = costOf(it);
    setLines((prev) => {
      const idx = prev.findIndex((x) => x.code === it.code);
      if (idx >= 0) {
        const next = prev.slice();
        next[idx] = {
          ...next[idx],
          qty: adjType === 'audit' ? qVal : round2(next[idx].qty + qVal),
        };
        return next;
      }
      return [...prev, { code: it.code, name: it.itemName, system: sys, qty: qVal, cost }];
    });
    setSelItem(null);
    setItemText('');
    setQtyText(adjType === 'audit' ? '0' : '1');
    setTimeout(() => itemInputRef.current?.focus(), 0);
  };

  const handleSave = (andPrint: boolean) => {
    if (lines.length === 0) {
      toast('Add at least one item', true);
      return;
    }
    const entryLines: StockAdjLine[] = lines.map((l) => {
      if (adjType === 'audit') {
        const diff = round2(l.qty - l.system);
        return { code: l.code, name: l.name, system: l.system, counted: l.qty, diff, cost: l.cost };
      }
      return { code: l.code, name: l.name, qty: l.qty, cost: l.cost };
    });
    const entry: StockAdjEntry = {
      id: `${adjType}-${nextNo}-${Date.now()}`,
      no: nextNo,
      type: adjType,
      date,
      createdAt: new Date().toISOString(),
      user: curName(),
      reason: cleanText(reason),
      remarks: cleanText(remarks),
      lines: entryLines,
    };
    confirmSave(async () => {
      const next = [...stockAdj, entry];
      await dbTx([{ store: 'meta', op: 'put', key: 'stockadj', value: next }]);
      setStockAdj(next);
      setLines([]);
      setRemarks('');
      bumpRefresh();
      toast(`${def.title} #${entry.no} saved`);
      if (andPrint) {
        void printHTML(adjHTML(entry, seeCost), 'doc', prn);
      }
    }, `save ${def.title} #${entry.no}`);
  };

  const recent = useMemo(
    () =>
      stockAdj
        .filter((a) => a.type === adjType)
        .slice()
        .sort((a, b) => b.no - a.no)
        .slice(0, 20),
    [stockAdj, adjType],
  );

  const totals = useMemo(() => {
    let q = 0;
    let v = 0;
    lines.forEach((l) => {
      const eff = adjType === 'audit' ? l.qty - l.system : l.qty;
      q += eff;
      v += eff * l.cost;
    });
    return { qty: round2(q), val: round2(v) };
  }, [lines, adjType]);

  return (
    <div className="adj">
      <div className="adj-top">
        <div className="adj-no">
          <span>{def.title}</span>
          <b># {nextNo}</b>
        </div>
        <label>
          Date <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label>
          Reason{' '}
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            {def.reasons.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label style={{ flex: 1 }}>
          Remarks{' '}
          <input
            type="text"
            style={{ width: '100%' }}
            placeholder="Optional remarks..."
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </label>
      </div>

      <div className="adj-add">
        <div style={{ flex: 1, position: 'relative' }}>
          <input
            ref={itemInputRef}
            type="text"
            autoFocus
            style={{ width: '100%' }}
            placeholder="Type item code, name or scan barcode..."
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
                if (ex && !popOpen) {
                  pickItem(ex);
                } else if (matches[popIdx]) {
                  pickItem(matches[popIdx]);
                } else if (ex) {
                  pickItem(ex);
                }
              } else if (e.key === 'Escape') {
                setPopOpen(false);
              }
            }}
          />
          {popOpen && (
            <ItemSearchPop
              anchorEl={itemInputRef.current}
              items={matches}
              stockOf={stockOf}
              activeIdx={popIdx}
              onSelect={pickItem}
            />
          )}
        </div>
        <label>
          {def.qtyLabel}{' '}
          <input
            ref={qtyInputRef}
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
          Add Line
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
                  System
                </th>
                <th className="n" style={{ width: 95 }}>
                  {def.qtyLabel}
                </th>
                {adjType === 'audit' && (
                  <th className="n" style={{ width: 75 }}>
                    Diff
                  </th>
                )}
                {seeCost && (
                  <>
                    <th className="n" style={{ width: 80 }}>
                      Cost
                    </th>
                    <th className="n" style={{ width: 90 }}>
                      Value
                    </th>
                  </>
                )}
                <th style={{ width: 50 }}></th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr className="empty">
                  <td colSpan={adjType === 'audit' ? (seeCost ? 9 : 7) : seeCost ? 8 : 6}>
                    No items added yet.
                  </td>
                </tr>
              ) : (
                lines.map((l, i) => {
                  const diff = adjType === 'audit' ? round2(l.qty - l.system) : l.qty;
                  const val = round2(diff * l.cost);
                  return (
                    <tr key={l.code}>
                      <td>{i + 1}</td>
                      <td>{l.code}</td>
                      <td>{l.name}</td>
                      <td className="n">{fmtQty(l.system)}</td>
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
                      {adjType === 'audit' && (
                        <td className={`n ${diff < 0 ? 'neg' : diff > 0 ? 'pos' : ''}`}>
                          {diff > 0 ? '+' : ''}
                          {fmtQty(diff)}
                        </td>
                      )}
                      {seeCost && (
                        <>
                          <td className="n">{fmtN(l.cost)}</td>
                          <td className="n">{fmtN(val)}</td>
                        </>
                      )}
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
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="il-wrap" style={{ flex: 1, minWidth: 260 }}>
          <table className="il-tbl">
            <thead>
              <tr>
                <th colSpan={4}>Recent {def.title}</th>
              </tr>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Reason</th>
                <th className="n">Items</th>
              </tr>
            </thead>
            <tbody>
              {recent.length === 0 ? (
                <tr className="empty">
                  <td colSpan={4}>None saved yet</td>
                </tr>
              ) : (
                recent.map((a) => (
                  <tr
                    key={a.id}
                    onDoubleClick={() =>
                      openDocViewer({
                        title: `${def.title} #${a.no}`,
                        html: adjHTML(a, seeCost),
                        printKind: 'doc',
                      })
                    }
                  >
                    <td>{a.no}</td>
                    <td>{fmtDate(a.date, '/')}</td>
                    <td>{a.reason || ''}</td>
                    <td className="n">{a.lines.length}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="adj-bot">
        <span>
          Items: <b>{lines.length}</b> · Net Effect: <b>{totals.qty > 0 && adjType === 'audit' ? '+' : ''}{fmtQty(totals.qty)}</b>
          {seeCost && (
            <>
              {' '}
              · Value: <b>{fmtM(totals.val)}</b>
            </>
          )}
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
