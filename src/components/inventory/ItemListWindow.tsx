import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { ITEM_LISTS } from '../../constants/storeConfig';
import type { Item, PosWindow } from '../../types/pos';
import { errText, fmtDate, fmtN, fmtQty, toNum } from '../../utils/format';

export interface ItemListProps {
  listKind?: string;
}

const SP_NONE = '\u0001none';

export const ItemListWindow: React.FC<{ win: PosWindow; props?: ItemListProps }> = ({
  win,
  props,
}) => {
  const {
    items,
    setItems,
    bills,
    purchases,
    stockAdj,
    lists,
    stockOf,
    itemByCode,
    can,
    canAny,
    canSeeCost,
    openAction,
    dbTx,
    dialog,
    message,
    toast,
    bumpRefresh,
    closeWin,
    windows,
    registerWinHandlers,
  } = usePos();

  const cost = canSeeCost();
  const canNew = can('inventory.new_item');
  const canEd = can('inventory.edit_item');
  const canDl = can('inventory.delete_item');

  const allowedKinds = useMemo(
    () => ITEM_LISTS.filter((x) => (Array.isArray(x[2]) ? canAny(x[2]) : can(x[2]))),
    [can, canAny],
  );

  const initialKind = useMemo(() => {
    const k = props?.listKind || 'all';
    if (allowedKinds.some((x) => x[0] === k)) return k;
    return allowedKinds[0]?.[0] || 'all';
  }, [props?.listKind, allowedKinds]);

  const [kind, setKind] = useState<string>(initialKind);
  const [company, setCompany] = useState('');
  const [sortBy, setSortBy] = useState<'code' | 'name' | 'qty' | 'tp' | 'rp'>('code');
  const [asc, setAsc] = useState(true);
  const [q, setQ] = useState('');
  const [selCode, setSelCode] = useState<number | null>(null);
  const qRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => qRef.current?.focus(), 0);
  }, []);

  const companies = useMemo(() => {
    const seen = new Map<string, string>();
    (lists.company || []).concat(items.map((it) => it.company || '')).forEach((c) => {
      const v = (c || '').trim();
      if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
    });
    return {
      vals: Array.from(seen.values()).sort((a, b) => a.localeCompare(b)),
      hasBlank: items.some((it) => !(it.company || '').trim()),
    };
  }, [lists.company, items]);

  const activeCompany =
    company === '' ||
    company === SP_NONE ||
    companies.vals.some((v) => v === company)
      ? company
      : '';

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const cv = activeCompany.toLowerCase();
    const coOk = (it: Item) =>
      !cv ||
      (cv === SP_NONE.toLowerCase()
        ? !(it.company || '').trim()
        : (it.company || '').trim().toLowerCase() === cv);
    const inList = (it: Item) =>
      kind === 'all' || !!(it.flags && (it.flags as Record<string, boolean>)[kind]);

    const filtered = items
      .slice()
      .sort((a, b) => a.code - b.code)
      .filter(
        (it) =>
          inList(it) &&
          coOk(it) &&
          (!s ||
            [
              it.code,
              it.itemName,
              it.printDesc,
              it.company,
              it.category,
              it.group,
              it.type,
            ]
              .concat(it.barcodes || [])
              .join(' ')
              .toLowerCase()
              .includes(s)),
      );

    if (sortBy !== 'code' || !asc) {
      const num = (it: Item) =>
        sortBy === 'qty'
          ? stockOf(it.code)
          : toNum((it as unknown as Record<string, unknown>)[sortBy]);
      filtered.sort((a, b) => {
        let r: number;
        if (sortBy === 'name') {
          r = (a.itemName || '').localeCompare(b.itemName || '', undefined, {
            sensitivity: 'base',
            numeric: true,
          });
        } else if (sortBy === 'code') {
          r = a.code - b.code;
        } else {
          const x = num(a);
          const y = num(b);
          if (x === null && y === null) r = 0;
          else if (x === null) return 1;
          else if (y === null) return -1;
          else r = x - y;
        }
        return (asc ? r : -r) || a.code - b.code;
      });
    }
    return filtered;
  }, [items, activeCompany, kind, q, sortBy, asc, stockOf]);

  const activeSel =
    selCode !== null && items.some((it) => it.code === selCode) ? selCode : null;

  const handlersRef = useRef({
    setList: (k: string) => {
      if (allowedKinds.some((x) => x[0] === k)) setKind(k);
    },
  });
  handlersRef.current = {
    setList: (k: string) => {
      if (allowedKinds.some((x) => x[0] === k)) setKind(k);
    },
  };
  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setList: (k: string) => handlersRef.current.setList(k),
      },
    });
  }, [win.id, registerWinHandlers]);

  const handleDelete = () => {
    if (activeSel === null) return;
    const it = itemByCode(activeSel);
    if (!it) return;
    const used =
      bills.filter((b) => b.lines.some((l) => +l.code === it.code)).length +
      purchases.filter((b) => b.lines.some((l) => +l.code === it.code)).length +
      stockAdj.filter((a) => (a.lines || []).some((l) => +l.code === it.code)).length;
    if (used) {
      message(
        'Delete Item',
        `Item ${it.code} is used in ${used} saved bill(s), purchase(s) or stock in / out / audit entries, so it cannot be deleted. Tick "Discontinue" on the item instead.`,
      );
      return;
    }
    dialog({
      title: 'Delete Item',
      html: `Delete item <b>${it.code}</b> &ndash; ${it.itemName}?`,
      buttons: [
        {
          label: 'Yes',
          primary: true,
          onClick: () => {
            void (async () => {
              try {
                await dbTx([{ store: 'items', op: 'delete', key: it.code }]);
              } catch (e) {
                toast(`Could not delete the item: ${errText(e)}`, true);
                return;
              }
              setItems((prev) => prev.filter((x) => x.code !== it.code));
              const ew = windows.find((x) => x.title === `Edit Item ${it.code}`);
              if (ew) closeWin(ew.id, true);
              setSelCode(null);
              bumpRefresh();
              toast(`Item ${it.code} deleted.`);
            })();
          },
        },
        { label: 'No', cancel: true },
      ],
    });
  };

  const dirLabel = asc
    ? `▲ ${sortBy === 'name' ? 'A-Z' : 'Low-High'}`
    : `▼ ${sortBy === 'name' ? 'Z-A' : 'High-Low'}`;

  const emptyMsg = items.length
    ? q.trim() || activeCompany
      ? 'No items match your search.'
      : 'No items in this list.'
    : 'No items saved yet. Use Inventory › Add New Item.';

  const countText =
    q.trim() || activeCompany || kind !== 'all'
      ? `${rows.length} of ${items.length} items`
      : `${items.length}${items.length === 1 ? ' item' : ' items'}`;

  return (
    <div className="ilist">
      <div className="il-bar">
        <input
          ref={qRef}
          type="search"
          className="il-q"
          placeholder="Search by code, name, barcode, company or category"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {!(allowedKinds.length < 2 && kind === 'all') && (
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {allowedKinds.map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        )}
        <select
          className="il-co"
          title="Show only one company"
          value={activeCompany}
          onChange={(e) => setCompany(e.target.value)}
        >
          <option value="">All Companies</option>
          {companies.vals.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
          {companies.hasBlank && <option value={SP_NONE}>(No Company)</option>}
        </select>
        <label>
          Sort:{' '}
          <select
            className="il-sort"
            title="Sort the list"
            value={sortBy}
            onChange={(e) => {
              const sk = e.target.value as typeof sortBy;
              setSortBy(sk);
              setAsc(sk === 'code' || sk === 'name');
            }}
          >
            <option value="code">Code</option>
            <option value="name">A to Z (Item Name)</option>
            <option value="qty">Qty (Balance)</option>
            <option value="tp">TP Rate</option>
            <option value="rp">RP Rate</option>
          </select>
        </label>
        <button
          type="button"
          className="wbtn sm il-dir"
          title="Ascending / Descending"
          onClick={() => setAsc((p) => !p)}
        >
          {dirLabel}
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!canNew}
          onClick={() => openAction('openNewItem')}
        >
          New Item
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={activeSel === null || !canEd}
          onClick={() => activeSel !== null && openAction('openEditItem', activeSel)}
        >
          Edit
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={activeSel === null || !canDl}
          onClick={handleDelete}
        >
          Delete
        </button>
        <span className="il-count">{countText}</span>
      </div>

      <div className="il-wrap">
        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>Item Name</th>
              <th className="n">Qty (Balance)</th>
              <th>Company</th>
              <th>Category</th>
              <th>Packing</th>
              <th className="n">Retail (RP)</th>
              <th className="n">Retail Disc %</th>
              <th className="n">Trade (TP)</th>
              <th className="n">TP Disc %</th>
              <th className="n">Net TP</th>
              {cost && (
                <>
                  <th className="n">Purchase (PP)</th>
                  <th className="n">Cost (Avg)</th>
                </>
              )}
              <th className="n">W/Sale (WP)</th>
              <th className="n">Trade Disc %</th>
              <th>Date Added</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={cost ? 16 : 14}>{emptyMsg}</td>
              </tr>
            ) : (
              rows.map((it) => {
                const tp = toNum(it.tp);
                const netTp = tp === null ? null : tp * (1 - (toNum(it.tpDisc) || 0) / 100);
                const bal = stockOf(it.code);
                return (
                  <tr
                    key={it.code}
                    className={it.code === activeSel ? 'sel' : undefined}
                    onClick={() => setSelCode(it.code)}
                    onDoubleClick={() => canEd && openAction('openEditItem', it.code)}
                  >
                    <td>{it.code}</td>
                    <td>{it.itemName}</td>
                    <td className={`n${bal < 0 ? ' neg' : ''}`}>{fmtQty(bal)}</td>
                    <td>{it.company || ''}</td>
                    <td>{it.category || ''}</td>
                    <td>{it.packing || ''}</td>
                    <td className="n">{fmtN(it.rp)}</td>
                    <td className="n">{it.discount || ''}</td>
                    <td className="n">{fmtN(it.tp)}</td>
                    <td className="n">{it.tpDisc || ''}</td>
                    <td className="n">{netTp === null ? '' : netTp.toFixed(2)}</td>
                    {cost && (
                      <>
                        <td className="n">{fmtN(it.pp)}</td>
                        <td className="n">{fmtN(it.cost)}</td>
                      </>
                    )}
                    <td className="n">{fmtN(it.wp)}</td>
                    <td className="n">{it.wpDisc || ''}</td>
                    <td>{fmtDate(it.createdOn)}</td>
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
