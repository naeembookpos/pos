import React, { useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { Item, Kit, KitLine, PosWindow } from '../../types/pos';
import { cleanText, esc, fmtM, fmtN, fmtQty, round2, toNum, todayISO } from '../../utils/format';
import { exactItemMatch, searchItemsList } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { ItemSearchPop } from '../common/ItemSearchPop';

export const KitMasterWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    items,
    kits,
    setKits,
    itemByCode,
    stockOf,
    dbTx,
    confirmSave,
    dialog,
    toast,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const [selId, setSelId] = useState<string | null>(kits[0]?.id || null);
  const [school, setSchool] = useState(kits[0]?.school || '');
  const [cls, setCls] = useState(kits[0]?.cls || '');
  const [lines, setLines] = useState<KitLine[]>(kits[0]?.lines || []);
  const [q, setQ] = useState('');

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

  const loadKit = (k: Kit) => {
    setSelId(k.id);
    setSchool(k.school);
    setCls(k.cls);
    setLines(k.lines.map((l) => ({ ...l })));
  };

  const newKit = () => {
    setSelId(null);
    setSchool('');
    setCls('');
    setLines([]);
  };

  const addLine = () => {
    const it = selItem || exactItemMatch(items, itemText) || matches[0];
    if (!it) {
      toast('Select an item first', true);
      return;
    }
    const qty = Math.max(1, toNum(qtyText) || 1);
    setLines((prev) => {
      const idx = prev.findIndex((x) => x.code === it.code);
      if (idx >= 0) {
        const next = prev.slice();
        next[idx] = { ...next[idx], qty: round2(next[idx].qty + qty) };
        return next;
      }
      return [...prev, { code: it.code, qty }];
    });
    setSelItem(null);
    setItemText('');
    setQtyText('1');
    setTimeout(() => itemInpRef.current?.focus(), 0);
  };

  const filteredKits = useMemo(() => {
    const s = q.trim().toLowerCase();
    return kits
      .filter((k) => !s || `${k.school} ${k.cls}`.toLowerCase().includes(s))
      .slice()
      .sort((a, b) => a.school.localeCompare(b.school) || a.cls.localeCompare(b.cls));
  }, [kits, q]);

  const kitTotals = (kLines: KitLine[]) => {
    let tQty = 0;
    let rVal = 0;
    let tVal = 0;
    kLines.forEach((l) => {
      const it = itemByCode(l.code);
      const rp = it ? toNum(it.rp) || 0 : 0;
      const tp = it ? toNum(it.tp) || rp : 0;
      tQty += l.qty;
      rVal += l.qty * rp;
      tVal += l.qty * tp;
    });
    return { tQty: round2(tQty), rVal: round2(rVal), tVal: round2(tVal) };
  };

  const curTotals = useMemo(() => kitTotals(lines), [lines, itemByCode]);

  const handleSave = () => {
    const sc = cleanText(school);
    const cl = cleanText(cls);
    if (!sc || !cl) {
      toast('School Name and Class are required', true);
      return;
    }
    if (lines.length === 0) {
      toast('Add at least one book/item to this kit', true);
      return;
    }
    const id = selId || `kit-${Date.now()}`;
    const rec: Kit = { id, school: sc, cls: cl, lines, updatedOn: todayISO() };
    confirmSave(async () => {
      const next = selId
        ? kits.map((k) => (k.id === id ? rec : k))
        : [...kits, rec];
      await dbTx([{ store: 'meta', op: 'put', key: 'kits', value: next }]);
      setKits(next);
      setSelId(id);
      bumpRefresh();
      toast(`Kit "${sc} — ${cl}" saved`);
    }, `save kit "${sc} — ${cl}"`);
  };

  const handleDelete = () => {
    if (!selId) return;
    dialog({
      title: 'Delete Kit Set',
      text: `Delete kit "${school} — ${cls}"?`,
      buttons: [
        { label: 'Cancel', value: 'no' },
        {
          label: 'Delete',
          primary: true,
          value: 'yes',
          onClick: () => {
            void (async () => {
              const next = kits.filter((k) => k.id !== selId);
              await dbTx([{ store: 'meta', op: 'put', key: 'kits', value: next }]);
              setKits(next);
              newKit();
              bumpRefresh();
              toast('Kit deleted');
            })();
          },
        },
      ],
    });
  };

  const handlePrint = () => {
    if (lines.length === 0) return;
    const rows = lines
      .map((l, i) => {
        const it = itemByCode(l.code);
        const rp = it ? toNum(it.rp) || 0 : 0;
        return (
          `<tr><td class="c">${i + 1}</td><td>${l.code}</td><td>${esc(it?.itemName || '')}</td>` +
          `<td class="r">${fmtQty(l.qty)}</td><td class="r">${fmtN(rp)}</td><td class="r">${fmtN(l.qty * rp)}</td></tr>`
        );
      })
      .join('');
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kit Set</title><style>` +
      `@page{size:A4;margin:10mm}body{font-family:Arial,sans-serif;font-size:12px}h1{margin:0;text-align:center;font-size:18px}` +
      `h2{text-align:center;font-size:15px;border:1px solid #000;padding:4px;margin:8px 0}` +
      `table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:4px 6px}th{background:#e6e6e6}.r{text-align:right}.c{text-align:center}tfoot td{font-weight:bold;background:#f0f0f0}` +
      `</style></head><body><h1>${esc(STORE.name)}</h1><h2>${esc(school)} — ${esc(cls)}</h2>` +
      `<table><thead><tr><th class="c">#</th><th>Code</th><th>Book / Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody>` +
      `<tfoot><tr><td colspan="3">Total (${lines.length} items)</td><td class="r">${fmtQty(curTotals.tQty)}</td><td></td><td class="r">${fmtM(curTotals.rVal)}</td></tr></tfoot></table></body></html>`;
    void printHTML(html, 'doc', prn);
  };

  return (
    <div className="kt-wrap">
      <div className="kt-left">
        <div className="il-bar">
          <input
            type="search"
            className="il-q"
            placeholder="Search school or class..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button type="button" className="wbtn sm primary" onClick={newKit}>
            + New
          </button>
        </div>
        <div className="il-wrap">
          <table className="il-tbl">
            <thead>
              <tr>
                <th>School</th>
                <th>Class</th>
                <th className="n">Items</th>
              </tr>
            </thead>
            <tbody>
              {filteredKits.length === 0 ? (
                <tr className="empty">
                  <td colSpan={3}>No kits saved yet.</td>
                </tr>
              ) : (
                filteredKits.map((k) => (
                  <tr
                    key={k.id}
                    className={selId === k.id ? 'sel' : ''}
                    onClick={() => loadKit(k)}
                  >
                    <td>{k.school}</td>
                    <td>{k.cls}</td>
                    <td className="n">{k.lines.length}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="kt-right">
        <div className="adj-top">
          <label style={{ flex: 2 }}>
            School Name{' '}
            <input
              type="text"
              style={{ width: '100%' }}
              value={school}
              onChange={(e) => setSchool(e.target.value)}
            />
          </label>
          <label style={{ flex: 1 }}>
            Class{' '}
            <input
              type="text"
              style={{ width: '100%' }}
              value={cls}
              onChange={(e) => setCls(e.target.value)}
            />
          </label>
        </div>

        <div className="adj-add">
          <div style={{ flex: 1, position: 'relative' }}>
            <input
              ref={itemInpRef}
              type="text"
              style={{ width: '100%' }}
              placeholder="Add book / item by code, name or barcode..."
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
                  const chosen = matches[popIdx] || ex;
                  if (chosen) {
                    setSelItem(chosen);
                    setItemText(`${chosen.code} · ${chosen.itemName}`);
                    setPopOpen(false);
                    qtyInpRef.current?.focus();
                    qtyInpRef.current?.select();
                  }
                } else if (e.key === 'Escape') setPopOpen(false);
              }}
            />
            {popOpen && (
              <ItemSearchPop
                anchorEl={itemInpRef.current}
                items={matches}
                stockOf={stockOf}
                activeIdx={popIdx}
                onSelect={(it) => {
                  setSelItem(it);
                  setItemText(`${it.code} · ${it.itemName}`);
                  setPopOpen(false);
                  qtyInpRef.current?.focus();
                  qtyInpRef.current?.select();
                }}
              />
            )}
          </div>
          <label>
            Qty{' '}
            <input
              ref={qtyInpRef}
              type="number"
              min={1}
              style={{ width: 70, textAlign: 'right' }}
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
          <button type="button" className="wbtn sm primary" onClick={addLine}>
            Add
          </button>
        </div>

        <div className="il-wrap" style={{ flex: 1 }}>
          <table className="il-tbl">
            <thead>
              <tr>
                <th style={{ width: 40 }}>#</th>
                <th style={{ width: 65 }}>Code</th>
                <th>Item Name</th>
                <th className="n" style={{ width: 70 }}>
                  Qty
                </th>
                <th className="n" style={{ width: 80 }}>
                  Retail
                </th>
                <th className="n" style={{ width: 80 }}>
                  Trade
                </th>
                <th className="n" style={{ width: 85 }}>
                  Value
                </th>
                <th style={{ width: 35 }}></th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr className="empty">
                  <td colSpan={8}>No books added to this kit yet.</td>
                </tr>
              ) : (
                lines.map((l, i) => {
                  const it = itemByCode(l.code);
                  const rp = it ? toNum(it.rp) || 0 : 0;
                  const tp = it ? toNum(it.tp) || rp : 0;
                  return (
                    <tr key={l.code}>
                      <td>{i + 1}</td>
                      <td>{l.code}</td>
                      <td>{it?.itemName || `(Unknown #${l.code})`}</td>
                      <td className="n">
                        <input
                          type="number"
                          min={1}
                          style={{ width: 60, textAlign: 'right' }}
                          value={l.qty}
                          onChange={(e) => {
                            const v = Math.max(1, Number(e.target.value) || 1);
                            setLines((prev) => prev.map((x, j) => (j === i ? { ...x, qty: v } : x)));
                          }}
                        />
                      </td>
                      <td className="n">{fmtN(rp)}</td>
                      <td className="n">{fmtN(tp)}</td>
                      <td className="n">{fmtN(l.qty * rp)}</td>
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

        <div className="adj-bot">
          <span>
            Items: <b>{lines.length}</b> · Total Qty: <b>{fmtQty(curTotals.tQty)}</b> · Retail Value:{' '}
            <b>{fmtM(curTotals.rVal)}</b> · Trade Value: <b>{fmtM(curTotals.tVal)}</b>
          </span>
          <span className="sp" />
          <button type="button" className="wbtn primary" onClick={handleSave}>
            Save Kit
          </button>
          <button type="button" className="wbtn" onClick={handlePrint} disabled={lines.length === 0}>
            Print
          </button>
          {selId && (
            <button type="button" className="wbtn" onClick={handleDelete}>
              Delete
            </button>
          )}
          <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
