import React, { useEffect, useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { Item, PosWindow } from '../../types/pos';
import { cleanText, esc, fmtDate, fmtM, fmtN, fmtQty, round2, toNum, todayISO } from '../../utils/format';
import { costOf } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { buildReportHtml, downloadCsv } from '../../utils/reportExport';

export interface StockPositionProps {
  filter?: string;
  mode?: string;
  value?: boolean;
}

const SP_MODES = [
  ['item', 'Item Wise'],
  ['company', 'Company Wise'],
  ['group', 'Group Wise'],
  ['type', 'Item Type Wise'],
] as const;

const SP_DIM = {
  company: ['Company', '(No Company)'],
  group: ['Group', '(No Group)'],
  category: ['Category', '(No Category)'],
  type: ['Type', '(No Type)'],
} as const;

const SP_NONE = '__none__';

interface ColDef {
  k: string;
  h: string;
  t?: 'num' | 'money' | 'code';
  sum?: boolean;
}

interface FlatRow {
  it: Item;
  code: number;
  name: string;
  company: string;
  group: string;
  category: string;
  type: string;
  lvl: number | null;
  bal: number;
  cost: number;
  rp: number;
  tp: number;
  value: number;
  tvalue: number;
  rvalue: number;
}

interface DisplayRow {
  _hdr?: boolean;
  _sub?: boolean;
  text?: string;
  label?: string;
  it?: Item;
  code?: number;
  [k: string]: unknown;
}

export const StockPositionWindow: React.FC<{
  win: PosWindow;
  props?: StockPositionProps;
}> = ({ win, props }) => {
  const { items, lists, stockOf, can, prn, curName, openAction, registerWinHandlers } = usePos();

  const canVal = can('inventory.rpt.stock_position_with_values');
  const canTotalVal = can('inventory.qry.total_stock_value');

  const [mode, setMode] = useState<string>(props?.mode || 'item');
  const [view, setView] = useState<'detail' | 'summary'>('detail');
  const [withVal, setWithVal] = useState<boolean>(!!(canVal && props?.value));
  const [dimFilters, setDimFilters] = useState<Record<string, string>>({
    company: '',
    group: '',
    category: '',
    type: '',
  });
  const [stockFlt, setStockFlt] = useState<string>(props?.filter || 'all');
  const [sortBy, setSortBy] = useState<string>('code');
  const [q, setQ] = useState('');

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setFilter: (f?: string, o?: { mode?: string; value?: boolean }) => {
          if (f) setStockFlt(f);
          if (o?.mode) setMode(o.mode);
          if (canVal && o?.value != null) setWithVal(!!o.value);
        },
      },
    });
  });

  const stockOpts = [
    ['all', 'All Stock'],
    ['pos', 'In Stock (> 0)'],
    ['zero', 'Zero Stock (= 0)'],
    ['neg', 'Negative Stock (< 0)'],
    ['low', 'Below Min Level'],
  ];

  const dimOptions = useMemo(() => {
    const uniq = (arr: string[]) => Array.from(new Set(arr.filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const inv = items.filter((it) => !it.flags?.nonInventory);
    const out: Record<string, { vals: string[]; hasBlank: boolean }> = {};
    (Object.keys(SP_DIM) as (keyof typeof SP_DIM)[]).forEach((k) => {
      const listArr = ((lists[k] as string[]) || []).concat(inv.map((it) => cleanText(it[k])));
      out[k] = {
        vals: uniq(listArr),
        hasBlank: inv.some((it) => !cleanText(it[k])),
      };
    });
    return out;
  }, [items, lists]);

  const flatRows = useMemo<FlatRow[]>(() => {
    const s = q.trim().toLowerCase();
    return items
      .filter((it) => !it.flags?.nonInventory)
      .map((it) => {
        const bal = stockOf(it.code);
        const cost = costOf(it);
        const rp = toNum(it.rp) || 0;
        const tp = toNum(it.tp) || 0;
        const lvl = toNum(it.stockLevel);
        return {
          it,
          code: it.code,
          name: it.itemName || '',
          company: cleanText(it.company),
          group: cleanText(it.group),
          category: cleanText(it.category),
          type: cleanText(it.type),
          lvl,
          bal,
          cost,
          rp,
          tp,
          value: round2(bal * cost),
          tvalue: round2(bal * tp),
          rvalue: round2(bal * rp),
        };
      })
      .filter((r) => {
        for (const k of Object.keys(dimFilters)) {
          if (!dimFilters[k]) continue;
          const target = dimFilters[k] === SP_NONE ? '' : dimFilters[k];
          if ((r[k as keyof FlatRow] as string) !== target) return false;
        }
        if (s) {
          const hay = [r.code, r.name, r.it.printDesc, r.company, r.group, r.category, r.type]
            .concat(r.it.barcodes || [])
            .join(' ')
            .toLowerCase();
          if (!hay.includes(s)) return false;
        }
        if (stockFlt === 'pos') return r.bal > 0;
        if (stockFlt === 'zero') return r.bal === 0;
        if (stockFlt === 'neg') return r.bal < 0;
        if (stockFlt === 'low') return r.lvl !== null && r.lvl > 0 && r.bal <= r.lvl;
        return true;
      });
  }, [items, stockOf, dimFilters, q, stockFlt]);

  const report = useMemo(() => {
    const v = canVal && withVal;
    const sumCols = (list: FlatRow[]) => ({
      n: list.length,
      bal: round2(list.reduce((a, r) => a + r.bal, 0)),
      value: round2(list.reduce((a, r) => a + r.value, 0)),
      tvalue: round2(list.reduce((a, r) => a + r.tvalue, 0)),
      rvalue: round2(list.reduce((a, r) => a + r.rvalue, 0)),
      nNeg: list.filter((r) => r.bal < 0).length,
    });

    const sortList = (list: FlatRow[]) => {
      const c = list.slice();
      if (sortBy === 'name') return c.sort((a, b) => a.name.localeCompare(b.name));
      if (sortBy === 'bal') return c.sort((a, b) => b.bal - a.bal || a.code - b.code);
      if (sortBy === 'val') return c.sort((a, b) => b.value - a.value || a.code - b.code);
      return c.sort((a, b) => a.code - b.code);
    };

    const sorted = sortList(flatRows);
    const tot = sumCols(flatRows);

    const valCols: ColDef[] = v
      ? [
          { k: 'cost', h: 'Cost', t: 'money' },
          { k: 'value', h: 'Stock Value', t: 'money', sum: true },
          { k: 'tp', h: 'Trade', t: 'money' },
          { k: 'tvalue', h: 'Trade Value', t: 'money', sum: true },
          { k: 'rp', h: 'Retail', t: 'money' },
          { k: 'rvalue', h: 'Retail Value', t: 'money', sum: true },
        ]
      : [
          { k: 'tp', h: 'Trade', t: 'money' },
          { k: 'rp', h: 'Retail', t: 'money' },
        ];

    if (mode === 'item') {
      const cols: ColDef[] = [
        { k: 'code', h: 'Code', t: 'code' },
        { k: 'name', h: 'Item Name' },
        { k: 'company', h: 'Company' },
        { k: 'group', h: 'Group' },
        { k: 'lvl', h: 'Min', t: 'num' },
        { k: 'bal', h: 'Balance', t: 'num', sum: true },
        ...valCols,
      ];
      return { cols, rows: sorted as unknown as DisplayRow[], tot, list: flatRows, v };
    }

    const dk = mode as keyof typeof SP_DIM;
    const noneLabel = SP_DIM[dk][1];
    const groups = new Map<string, FlatRow[]>();
    sorted.forEach((r) => {
      const gName = (r[dk] as string) || noneLabel;
      const arr = groups.get(gName);
      if (arr) arr.push(r);
      else groups.set(gName, [r]);
    });
    const keys = Array.from(groups.keys()).sort((a, b) => {
      if (a === noneLabel) return 1;
      if (b === noneLabel) return -1;
      return a.localeCompare(b);
    });

    if (view === 'summary') {
      const cols: ColDef[] = [
        { k: 'gname', h: SP_DIM[dk][0] },
        { k: 'n', h: 'Items', t: 'num', sum: true },
        { k: 'bal', h: 'Stock Qty', t: 'num', sum: true },
        ...(v
          ? [
              { k: 'value', h: 'Stock Value', t: 'money', sum: true } as ColDef,
              { k: 'tvalue', h: 'Trade Value', t: 'money', sum: true } as ColDef,
              { k: 'rvalue', h: 'Retail Value', t: 'money', sum: true } as ColDef,
            ]
          : []),
      ];
      const rows: DisplayRow[] = keys.map((gk) => {
        const list = groups.get(gk)!;
        return { gname: gk, ...sumCols(list) };
      });
      if (sortBy === 'bal') rows.sort((a, b) => Number(b.bal) - Number(a.bal));
      else if (sortBy === 'val') rows.sort((a, b) => Number(b.value) - Number(a.value));
      return { cols, rows, tot, list: flatRows, v };
    }

    const cols: ColDef[] = [
      { k: 'code', h: 'Code', t: 'code' },
      { k: 'name', h: 'Item Name' },
      { k: 'lvl', h: 'Min', t: 'num' },
      { k: 'bal', h: 'Balance', t: 'num', sum: true },
      ...valCols,
    ];
    const rows: DisplayRow[] = [];
    keys.forEach((gk) => {
      const list = groups.get(gk)!;
      const st = sumCols(list);
      rows.push({ _hdr: true, text: `${gk} (${list.length} items)` });
      list.forEach((r) => rows.push(r as unknown as DisplayRow));
      rows.push({ _sub: true, label: `Subtotal · ${gk}`, ...st });
    });
    return { cols, rows, tot, list: flatRows, v };
  }, [flatRows, mode, view, withVal, canVal, sortBy]);

  const titleText = () => {
    const mName = SP_MODES.find((x) => x[0] === mode)?.[1] || 'Item Wise';
    const fName = stockOpts.find((x) => x[0] === stockFlt)?.[1] || '';
    return `Stock Position — ${mName}${mode !== 'item' && view === 'summary' ? ' (Summary)' : ''}${
      stockFlt !== 'all' ? ' · ' + fName : ''
    }`;
  };

  const describeFilters = () => {
    const parts: string[] = [];
    (Object.keys(SP_DIM) as (keyof typeof SP_DIM)[]).forEach((k) => {
      if (dimFilters[k]) {
        parts.push(SP_DIM[k][0] + ': ' + (dimFilters[k] === SP_NONE ? SP_DIM[k][1] : dimFilters[k]));
      }
    });
    if (q.trim()) parts.push(`Search: "${q.trim()}"`);
    return parts.join('   ·   ');
  };

  const fmtCell = (c: ColDef, val: unknown): string => {
    if (val === null || val === undefined || val === '') return '';
    if (c.t === 'money') return fmtM(Number(val));
    if (c.t === 'num') return fmtQty(Number(val));
    return String(val);
  };

  const firstSumIdx = Math.max(1, report.cols.findIndex((c) => c.sum));

  const renderTotalCells = (label: string, t: Record<string, unknown>) =>
    report.cols.map((c, idx) => {
      if (idx === 0) return <td key={c.k} colSpan={firstSumIdx}>{label}</td>;
      if (idx < firstSumIdx) return null;
      return (
        <td key={c.k} className={c.t ? 'n' : ''}>
          {c.sum ? fmtCell(c, t[c.k]) : ''}
        </td>
      );
    });

  const handlePrint = () => {
    const theadHtml =
      '<tr>' +
      report.cols.map((c) => `<th${c.t ? ' class="n"' : ''}>${esc(c.h)}</th>`).join('') +
      '</tr>';
    const totRowHtml = (label: string, t: Record<string, unknown>) =>
      `<td colspan="${firstSumIdx}">${esc(label)}</td>` +
      report.cols
        .slice(firstSumIdx)
        .map((c) => `<td${c.t ? ' class="n"' : ''}>${c.sum ? esc(fmtCell(c, t[c.k])) : ''}</td>`)
        .join('');
    const tbodyHtml = report.rows.length
      ? report.rows
          .map((r) => {
            if (r._hdr) return `<tr class="r-hdr"><td colspan="${report.cols.length}">${esc(String(r.text || ''))}</td></tr>`;
            if (r._sub) return `<tr class="r-sub">${totRowHtml(String(r.label || ''), r)}</tr>`;
            return (
              '<tr>' +
              report.cols
                .map((c) => {
                  const v = r[c.k];
                  const cls = c.t ? ' class="n' + (c.k === 'bal' && Number(v) < 0 ? ' neg' : '') + '"' : '';
                  return `<td${cls}>${esc(fmtCell(c, v))}</td>`;
                })
                .join('') +
              '</tr>'
            );
          })
          .join('')
      : `<tr class="empty"><td colspan="${report.cols.length}">No items to show.</td></tr>`;

    const tfootHtml = report.list.length ? `<tr>${totRowHtml('Grand Total', report.tot)}</tr>` : '';
    const html = buildReportHtml({
      title: 'Stock Position',
      heading: titleText(),
      subline: `As on ${fmtDate(todayISO(), '/')}${describeFilters() ? '   ·   ' + describeFilters() : ''}   ·   Printed by ${curName()}`,
      theadHtml,
      tbodyHtml,
      tfootHtml,
      landscape: report.cols.length > 8,
    });
    void printHTML(html, 'report', prn);
  };

  const handleExportCsv = () => {
    const plain = (c: ColDef, v: unknown) => {
      if (v === null || v === undefined || v === '') return '';
      if (c.t === 'money') return round2(Number(v)).toFixed(2);
      return v;
    };
    const tline = (label: string, t: Record<string, unknown>) =>
      [label, ...Array(firstSumIdx - 1).fill(''), ...report.cols.slice(firstSumIdx).map((c) => (c.sum ? plain(c, t[c.k]) : ''))];
    const lines: unknown[][] = [
      [STORE.name],
      [titleText()],
      [`As on ${fmtDate(todayISO(), '/')}${describeFilters() ? '  ·  ' + describeFilters() : ''}`],
      [],
      report.cols.map((c) => c.h),
    ];
    report.rows.forEach((r) => {
      if (r._hdr) lines.push([r.text]);
      else if (r._sub) lines.push(tline(String(r.label || ''), r));
      else lines.push(report.cols.map((c) => plain(c, r[c.k])));
    });
    if (report.list.length) lines.push(tline('Grand Total', report.tot));
    downloadCsv(`Stock_Position_${mode}_${todayISO()}.csv`, lines);
  };

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: { 'alt+p': handlePrint, 'ctrl+p': handlePrint },
    });
  });

  const showTV = canTotalVal && (canVal ? report.v : true);

  return (
    <div className="ilist">
      <div className="il-bar">
        <div className="sp-mode" role="radiogroup" aria-label="Stock position report">
          {SP_MODES.map(([k, lbl]) => (
            <label key={k} className={mode === k ? 'on' : ''}>
              <input
                type="radio"
                name={`sp-mode-${win.id}`}
                value={k}
                checked={mode === k}
                onChange={() => setMode(k)}
              />
              {lbl}
            </label>
          ))}
        </div>
        <label>
          Show{' '}
          <select
            value={view}
            disabled={mode === 'item'}
            onChange={(e) => setView(e.target.value as 'detail' | 'summary')}
          >
            <option value="detail">Detail (items under each)</option>
            <option value="summary">Summary (totals only)</option>
          </select>
        </label>
        {canVal && (
          <label className="sp-val">
            <input
              type="checkbox"
              checked={withVal}
              onChange={(e) => {
                setWithVal(e.target.checked);
                if (!e.target.checked && sortBy === 'val') setSortBy('code');
              }}
            />
            With Value
          </label>
        )}
        <span className="sp" />
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
        <button type="button" className="wbtn sm" onClick={handleExportCsv}>
          Export CSV
        </button>
      </div>

      <div className="il-bar r-f">
        {(Object.keys(SP_DIM) as (keyof typeof SP_DIM)[]).map((k) => (
          <label key={k}>
            {SP_DIM[k][0]}{' '}
            <select
              value={dimFilters[k]}
              onChange={(e) => setDimFilters((prev) => ({ ...prev, [k]: e.target.value }))}
            >
              <option value="">All</option>
              {dimOptions[k]?.vals.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
              {dimOptions[k]?.hasBlank && <option value={SP_NONE}>{SP_DIM[k][1]}</option>}
            </select>
          </label>
        ))}
        <label>
          Stock{' '}
          <select value={stockFlt} onChange={(e) => setStockFlt(e.target.value)}>
            {stockOpts.map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sort{' '}
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="code">Item Code</option>
            <option value="name">Item Name</option>
            <option value="bal">Balance (high to low)</option>
            {canVal && withVal && <option value="val">Stock Value (high to low)</option>}
          </select>
        </label>
        <input
          type="search"
          className="il-q"
          autoFocus
          placeholder="Search code, name or barcode"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          type="button"
          className="wbtn sm"
          onClick={() => {
            setDimFilters({ company: '', group: '', category: '', type: '' });
            setStockFlt('all');
            setQ('');
          }}
        >
          Clear Filters
        </button>
      </div>

      <div className="r-head">
        <b className="r-title">{titleText()}</b>
        <span className="r-note">
          {'   As on ' + fmtDate(todayISO(), '/')}
          {report.v ? '   ·   Stock value at average cost' : ''}
          {describeFilters() ? '   ·   ' + describeFilters() : ''}
        </span>
      </div>

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            <tr>
              {report.cols.map((c) => (
                <th key={c.k} className={c.t ? 'n' : ''}>
                  {c.h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={report.cols.length}>No items to show for these filters.</td>
              </tr>
            ) : (
              report.rows.map((r, i) => {
                if (r._hdr) {
                  return (
                    <tr key={`h-${i}`} className="r-hdr">
                      <td colSpan={report.cols.length}>{String(r.text)}</td>
                    </tr>
                  );
                }
                if (r._sub) {
                  return (
                    <tr key={`s-${i}`} className="r-sub">
                      {renderTotalCells(String(r.label), r)}
                    </tr>
                  );
                }
                return (
                  <tr
                    key={`${r.code || 'g'}-${i}`}
                    onDoubleClick={() => {
                      if (r.code && can('inventory.edit_item')) {
                        openAction('openEditItem', r.code);
                      }
                    }}
                  >
                    {report.cols.map((c) => {
                      const val = r[c.k];
                      const isNegBal = c.k === 'bal' && Number(val) < 0;
                      const isLow = c.k === 'bal' && r.lvl != null && Number(r.lvl) > 0 && Number(val) <= Number(r.lvl);
                      return (
                        <td
                          key={c.k}
                          className={`${c.t ? 'n' : ''}${isNegBal ? ' neg' : isLow ? ' low' : ''}`}
                        >
                          {fmtCell(c, val)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
          {report.list.length > 0 && (
            <tfoot>
              <tr>{renderTotalCells('Grand Total', report.tot)}</tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="h-foot sp-foot">
        {report.tot.n} {report.tot.n === 1 ? 'item' : 'items'} · Total Qty: {fmtQty(report.tot.bal)}
        {showTV && (
          <>
            {' '}
            · Total Stock Value (at cost):{' '}
            <span style={{ fontSize: 15 }}>{fmtM(report.tot.value)}</span> · Trade Value:{' '}
            {fmtM(report.tot.tvalue)} · Retail Value: {fmtM(report.tot.rvalue)}
          </>
        )}
        {report.tot.nNeg > 0 && (
          <span style={{ color: '#b00000' }}>
            {' '}
            · {report.tot.nNeg} item(s) with negative stock
          </span>
        )}
      </div>
    </div>
  );
};
