import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Item, LabelSizeConfig, PosWindow } from '../../types/pos';
import { fmtN, toNum } from '../../utils/format';
import {
  LABEL_DEFAULTS,
  LABEL_FIELDS,
  LABEL_LAYOUTS,
  SHEET_PRESETS,
  labelCfg,
  labelData,
  labelOpt,
  labelsHTML,
  rollWidth,
  type LabelCell,
} from '../../utils/barcode';
import { exactItemMatch, searchItemsList } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { ItemSearchPop } from '../common/ItemSearchPop';

export interface BarcodeLabelsProps {
  layout?: 'one' | 'two' | 'three' | 'sheet';
}

interface QueueRow {
  item: Item;
  qty: number;
  price: boolean;
  title: boolean;
  exp: string;
}

export const BarcodeLabelsWindow: React.FC<{
  win: PosWindow;
  props?: BarcodeLabelsProps;
}> = ({ win, props }) => {
  const { items, purchases, stockOf, prn, savePrn, toast, registerWinHandlers, closeWin } = usePos();

  const [layout, setLayout] = useState<'one' | 'two' | 'three' | 'sheet'>(props?.layout || 'one');

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setLayout: (l: string) => {
          if (l === 'one' || l === 'two' || l === 'three' || l === 'sheet') setLayout(l);
        },
      },
    });
  }, [win.id, registerWinHandlers]);
  const [queue, setQueue] = useState<QueueRow[]>([]);
  const [itemText, setItemText] = useState('');
  const [qtyText, setQtyText] = useState('1');
  const [purNoText, setPurNoText] = useState('');
  const [skipCells, setSkipCells] = useState('0');
  const [selItem, setSelItem] = useState<Item | null>(null);
  const [popOpen, setPopOpen] = useState(false);
  const [popIdx, setPopIdx] = useState(0);

  const itemInpRef = useRef<HTMLInputElement>(null);
  const qtyInpRef = useRef<HTMLInputElement>(null);

  const cfg: LabelSizeConfig = useMemo(() => labelCfg(prn, layout), [prn, layout]);
  const opt = useMemo(() => labelOpt(prn), [prn]);
  const matches = useMemo(
    () => (popOpen ? searchItemsList(items, itemText, 25) : []),
    [items, itemText, popOpen],
  );

  const addItemToQueue = (it: Item, qty = 1) => {
    const st = it.sticker || {};
    setQueue((prev) => {
      const idx = prev.findIndex((r) => r.item.code === it.code);
      if (idx >= 0) {
        const next = prev.slice();
        next[idx] = { ...next[idx], qty: next[idx].qty + qty };
        return next;
      }
      return [
        ...prev,
        {
          item: it,
          qty,
          price: st.price !== false,
          title: st.title !== false,
          exp: '',
        },
      ];
    });
  };

  const handleAddSingle = () => {
    const it = selItem || exactItemMatch(items, itemText) || matches[0];
    if (!it) {
      toast('Select an item first', true);
      return;
    }
    const q = Math.max(1, Math.round(toNum(qtyText) || 1));
    addItemToQueue(it, q);
    setSelItem(null);
    setItemText('');
    setQtyText('1');
    setTimeout(() => itemInpRef.current?.focus(), 0);
  };

  const handleLoadPurchase = () => {
    const pno = toNum(purNoText);
    if (!pno) return;
    const pur = purchases.find((p) => p.no === pno && !p.isReturn);
    if (!pur) {
      toast(`Purchase #${pno} not found`, true);
      return;
    }
    let added = 0;
    pur.lines.forEach((l) => {
      const it = items.find((x) => x.code === l.code);
      const q = Math.max(0, Math.round(Number(l.qty || 0)));
      if (it && q > 0) {
        addItemToQueue(it, q);
        added++;
      }
    });
    if (added) toast(`Added ${added} items from Purchase #${pno}`);
  };

  const updateCfg = (patch: Partial<LabelSizeConfig>) => {
    const nextLabels = {
      ...(prn.labels || {}),
      size: {
        ...((prn.labels && prn.labels.size) || {}),
        [layout]: { ...cfg, ...patch },
      },
    };
    void savePrn({ ...prn, labels: nextLabels });
  };

  const updateOpt = (digits: boolean) => {
    const nextLabels = {
      ...(prn.labels || {}),
      opt: { digits },
    };
    void savePrn({ ...prn, labels: nextLabels });
  };

  const cells = useMemo<(LabelCell | null)[]>(() => {
    const list: (LabelCell | null)[] = [];
    const skip = layout === 'sheet' ? Math.max(0, Math.round(toNum(skipCells) || 0)) : 0;
    for (let i = 0; i < skip; i++) list.push(null);
    queue.forEach((r) => {
      const d = labelData(r.item, { price: r.price, title: r.title, exp: r.exp });
      for (let i = 0; i < Math.max(1, r.qty); i++) list.push(d);
    });
    return list;
  }, [queue, layout, skipCells]);

  const previewHtml = useMemo(() => {
    if (cells.length === 0) {
      return '<html><body style="font-family:Arial,sans-serif;padding:18px;color:#555;text-align:center">Add items to preview barcode labels.</body></html>';
    }
    const extraCss =
      'html{background:#cbd5e1;padding:10px}.pg{background:#fff;margin:0 auto 10px;box-shadow:0 2px 8px rgba(0,0,0,.22)}.lb{outline:1px dashed #cbd5e1}';
    return labelsHTML(layout, cfg, cells, opt, extraCss);
  }, [layout, cfg, cells, opt]);

  const totalLabels = queue.reduce((s, r) => s + Math.max(1, r.qty), 0);

  const handlePrint = () => {
    if (cells.length === 0) {
      toast('Add items first', true);
      return;
    }
    const html = labelsHTML(layout, cfg, cells, opt);
    void printHTML(html, layout === 'sheet' ? 'sheet' : 'label', prn);
  };

  return (
    <div className="lb-win">
      <div className="il-bar">
        <label>
          Layout{' '}
          <select
            value={layout}
            onChange={(e) => setLayout(e.target.value as typeof layout)}
          >
            {LABEL_LAYOUTS.map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </label>
        <label>
          Load Purchase#{' '}
          <input
            type="number"
            style={{ width: 75 }}
            value={purNoText}
            onChange={(e) => setPurNoText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleLoadPurchase();
            }}
          />
          <button type="button" className="wbtn sm" onClick={handleLoadPurchase}>
            Load
          </button>
        </label>
        <label>
          <input
            type="checkbox"
            checked={opt.digits}
            onChange={(e) => updateOpt(e.target.checked)}
          />{' '}
          Print Barcode Digits
        </label>
        {layout === 'sheet' && (
          <label>
            Skip First{' '}
            <input
              type="number"
              min={0}
              style={{ width: 55 }}
              value={skipCells}
              onChange={(e) => setSkipCells(e.target.value)}
            />
          </label>
        )}
        <span className="sp" />
        <button type="button" className="wbtn primary sm" onClick={handlePrint}>
          Print Labels ({totalLabels})
        </button>
        <button type="button" className="wbtn sm" onClick={() => setQueue([])}>
          Clear
        </button>
        <button type="button" className="wbtn sm" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>

      <div className="lb-body">
        <div className="lb-left">
          <div className="adj-add" style={{ marginBottom: 6 }}>
            <div style={{ flex: 1, position: 'relative' }}>
              <input
                ref={itemInpRef}
                type="text"
                autoFocus
                style={{ width: '100%' }}
                placeholder="Search item code, name or barcode..."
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
                    if (matches[popIdx]) {
                      setSelItem(matches[popIdx]);
                      setItemText(`${matches[popIdx].code} · ${matches[popIdx].itemName}`);
                      setPopOpen(false);
                      qtyInpRef.current?.focus();
                      qtyInpRef.current?.select();
                    } else if (ex) {
                      setSelItem(ex);
                      setItemText(`${ex.code} · ${ex.itemName}`);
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
                    setTimeout(() => {
                      qtyInpRef.current?.focus();
                      qtyInpRef.current?.select();
                    }, 0);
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
                style={{ width: 65, textAlign: 'right' }}
                value={qtyText}
                onChange={(e) => setQtyText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSingle();
                  }
                }}
              />
            </label>
            <button type="button" className="wbtn sm primary" onClick={handleAddSingle}>
              Add
            </button>
          </div>

          <div className="il-wrap" style={{ flex: 1 }}>
            <table className="il-tbl">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Item</th>
                  <th className="n">Rate</th>
                  <th className="n" style={{ width: 60 }}>
                    Qty
                  </th>
                  <th style={{ width: 45 }}>Price</th>
                  <th style={{ width: 45 }}>Title</th>
                  <th style={{ width: 70 }}>Expiry</th>
                  <th style={{ width: 32 }}></th>
                </tr>
              </thead>
              <tbody>
                {queue.length === 0 ? (
                  <tr className="empty">
                    <td colSpan={8}>Queue is empty.</td>
                  </tr>
                ) : (
                  queue.map((r, i) => (
                    <tr key={r.item.code}>
                      <td>{r.item.code}</td>
                      <td>{r.item.itemName}</td>
                      <td className="n">{fmtN(r.item.rp)}</td>
                      <td className="n">
                        <input
                          type="number"
                          min={1}
                          style={{ width: 52, textAlign: 'right' }}
                          value={r.qty}
                          onChange={(e) => {
                            const v = Math.max(1, Number(e.target.value) || 1);
                            setQueue((prev) => prev.map((x, j) => (j === i ? { ...x, qty: v } : x)));
                          }}
                        />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={r.price}
                          onChange={(e) =>
                            setQueue((prev) =>
                              prev.map((x, j) => (j === i ? { ...x, price: e.target.checked } : x)),
                            )
                          }
                        />
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={r.title}
                          onChange={(e) =>
                            setQueue((prev) =>
                              prev.map((x, j) => (j === i ? { ...x, title: e.target.checked } : x)),
                            )
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          style={{ width: 64 }}
                          placeholder="MM/YY"
                          value={r.exp}
                          onChange={(e) =>
                            setQueue((prev) =>
                              prev.map((x, j) => (j === i ? { ...x, exp: e.target.value } : x)),
                            )
                          }
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="wbtn sm"
                          onClick={() => setQueue((prev) => prev.filter((_, j) => j !== i))}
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

          {/* Label size settings */}
          <fieldset className="if-box" style={{ marginTop: 6 }}>
            <legend>
              Size Setup ({layout === 'sheet' ? 'A4 Sheet' : `Roll Width: ${rollWidth(cfg)} mm`})
            </legend>
            {layout === 'sheet' && (
              <div style={{ marginBottom: 6 }}>
                <label>
                  Preset{' '}
                  <select
                    value=""
                    onChange={(e) => {
                      const p = SHEET_PRESETS.find((x) => x[0] === e.target.value);
                      if (p) updateCfg(p[2]);
                    }}
                  >
                    <option value="">-- Choose A4 Sheet Preset --</option>
                    {SHEET_PRESETS.map(([id, lbl]) => (
                      <option key={id} value={id}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <div className="lb-cfg-grid">
              {(layout === 'sheet'
                ? ['w', 'h', 'cols', 'rows', 'gx', 'gy', 'top', 'left']
                : ['w', 'h', 'cols', 'gx']
              ).map((fk) => {
                const [min, max, label] = LABEL_FIELDS[fk];
                return (
                  <label key={fk}>
                    <span>{label} (mm)</span>
                    <input
                      type="number"
                      step="0.1"
                      min={min}
                      max={max}
                      value={(cfg as unknown as Record<string, number>)[fk] ?? 0}
                      onChange={(e) => {
                        const v = toNum(e.target.value);
                        if (v !== null) updateCfg({ [fk]: Math.max(min, Math.min(max, v)) });
                      }}
                    />
                  </label>
                );
              })}
              <button
                type="button"
                className="wbtn sm"
                onClick={() => updateCfg(LABEL_DEFAULTS[layout])}
              >
                Reset Size
              </button>
            </div>
          </fieldset>
        </div>

        <div className="lb-right">
          <iframe className="lb-prev" title="Barcode Preview" srcDoc={previewHtml} />
        </div>
      </div>
    </div>
  );
};
