import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { ITEM_LISTS, STORE } from '../../constants/storeConfig';
import type { Item, PosWindow } from '../../types/pos';
import { esc, fmtN, fmtQty, todayISO } from '../../utils/format';
import { printHTML } from '../../utils/printEngine';

export interface ItemListProps {
  listKind?: string;
}

export const ItemListWindow: React.FC<{ win: PosWindow; props?: ItemListProps }> = ({
  props,
}) => {
  const { items, stockOf, can, canAny, canSeeCost, openAction, toast, prn, curName } = usePos();

  const initialKind = useMemo(() => {
    const k = props?.listKind || 'all';
    const def = ITEM_LISTS.find((x) => x[0] === k);
    if (def) {
      const ok = Array.isArray(def[2]) ? canAny(def[2]) : can(def[2]);
      if (ok) return k;
    }
    const firstAllowed = ITEM_LISTS.find((x) => (Array.isArray(x[2]) ? canAny(x[2]) : can(x[2])));
    return firstAllowed ? firstAllowed[0] : 'all';
  }, [props?.listKind, can, canAny]);

  const [kind, setKind] = useState<string>(initialKind);
  const [q, setQ] = useState('');
  const [company, setCompany] = useState('');
  const [selectedCode, setSelectedCode] = useState<number | null>(null);
  const showCost = canSeeCost();

  const companies = useMemo(() => {
    const s = new Set<string>();
    items.forEach((it) => {
      if (it.company) s.add(it.company);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [items]);

  const allowedKinds = useMemo(
    () => ITEM_LISTS.filter((x) => (Array.isArray(x[2]) ? canAny(x[2]) : can(x[2]))),
    [can, canAny],
  );

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = items.filter((it: Item) => {
      if (kind !== 'all') {
        const fl = it.flags as Record<string, boolean> | undefined;
        if (!fl || !fl[kind]) return false;
      }
      if (company && (it.company || '') !== company) return false;
      if (!term) return true;
      const hay = [it.code, it.itemName, it.printDesc, it.company, it.group, it.category, ...(it.barcodes || [])]
        .join(' ')
        .toLowerCase();
      return hay.includes(term);
    });
    return list.slice().sort((a, b) => a.code - b.code);
  }, [items, kind, company, q]);

  const openEdit = (code: number) => {
    if (!can('inventory.edit_item')) {
      toast('Permission denied: Edit Item', true);
      return;
    }
    openAction('openEditItem', code);
  };

  const handlePrint = () => {
    const title = ITEM_LISTS.find((x) => x[0] === kind)?.[1] || 'Item List';
    const rowsHtml = filtered
      .map(
        (it) =>
          `<tr><td>${it.code}</td><td>${esc(it.itemName)}</td><td>${esc(it.company || '')}</td>` +
          `<td>${esc(it.group || '')}</td><td class="n">${fmtN(it.rp)}</td><td class="n">${fmtN(it.tp)}</td>` +
          `${showCost ? `<td class="n">${fmtN(it.cost)}</td>` : ''}<td class="n">${fmtQty(stockOf(it.code))}</td></tr>`,
      )
      .join('');
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>` +
      `@page{size:A4;margin:9mm}body{font-family:Arial,Helvetica,sans-serif;font-size:11px}` +
      `h1{margin:0;font-size:17px}h2{margin:2px 0 6px;font-size:14px}` +
      `table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:3px 5px}th{background:#e6e6e6}.n{text-align:right}</style></head><body>` +
      `<h1>${esc(STORE.name)}</h1><h2>${esc(title)}</h2>` +
      `<div style="margin-bottom:6px">Date: ${todayISO()} · Count: ${filtered.length} · Printed by ${esc(curName())}</div>` +
      `<table><thead><tr><th>Code</th><th>Item Name</th><th>Company</th><th>Group</th><th class="n">Retail</th><th class="n">Trade</th>${showCost ? '<th class="n">Cost</th>' : ''}<th class="n">Stock</th></tr></thead>` +
      `<tbody>${rowsHtml}</tbody></table></body></html>`;
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {allowedKinds.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select value={company} onChange={(e) => setCompany(e.target.value)}>
          <option value="">All Companies</option>
          {companies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="il-q"
          autoFocus
          placeholder="Search code, name, company or barcode"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="sp" />
        <button
          type="button"
          className="wbtn sm"
          onClick={() => openAction('openNewItem')}
        >
          New Item
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={selectedCode == null}
          onClick={() => selectedCode != null && openEdit(selectedCode)}
        >
          Edit
        </button>
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div className="il-wrap">
        <table className="il-tbl">
          <thead>
            <tr>
              <th style={{ width: 65 }}>Code</th>
              <th>Item Name</th>
              <th style={{ width: 140 }}>Company</th>
              <th style={{ width: 120 }}>Group</th>
              <th className="n" style={{ width: 85 }}>
                Retail
              </th>
              <th className="n" style={{ width: 85 }}>
                Trade
              </th>
              {showCost && (
                <th className="n" style={{ width: 85 }}>
                  Cost
                </th>
              )}
              <th className="n" style={{ width: 75 }}>
                Stock
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="empty">
                <td colSpan={showCost ? 8 : 7}>No items found.</td>
              </tr>
            ) : (
              filtered.map((it) => (
                <tr
                  key={it.code}
                  className={selectedCode === it.code ? 'sel' : ''}
                  onClick={() => setSelectedCode(it.code)}
                  onDoubleClick={() => openEdit(it.code)}
                >
                  <td>{it.code}</td>
                  <td>{it.itemName}</td>
                  <td>{it.company || ''}</td>
                  <td>{it.group || ''}</td>
                  <td className="n">{fmtN(it.rp)}</td>
                  <td className="n">{fmtN(it.tp)}</td>
                  {showCost && <td className="n">{fmtN(it.cost)}</td>}
                  <td className="n">{fmtQty(stockOf(it.code))}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="h-foot">
        Showing {filtered.length} of {items.length} items · Double-click an item to edit
      </div>
    </div>
  );
};
