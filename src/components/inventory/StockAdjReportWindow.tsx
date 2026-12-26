import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { PosWindow, StockAdjEntry, StockAdjLine } from '../../types/pos';
import { errText, esc, fmtDate, fmtM, fmtQty, isoOf, round2, time12, toNum, todayISO } from '../../utils/format';
import { printHTML } from '../../utils/printEngine';
import { downloadCsv } from '../../utils/reportExport';
import { adjHTML } from './StockAdjustmentWindow';

type AdjType = 'in' | 'out' | 'audit';
type AdjView = 'sum' | 'det' | 'item';

const ADJ_META: Record<AdjType, { title: string; prefix: string; qtyHead: string }> = {
  in: { title: 'Stock In', prefix: 'IN', qtyHead: 'Qty In' },
  out: { title: 'Stock Out', prefix: 'OUT', qtyHead: 'Qty Out' },
  audit: { title: 'Stock Audit', prefix: 'AUD', qtyHead: 'Difference' },
};

const adjNo = (a: StockAdjEntry) => `${ADJ_META[a.type].prefix}# ${a.no}`;

const IM_PERIODS: [string, string][] = [
  ['month', 'This Month'],
  ['today', 'Today'],
  ['last', 'Last Month'],
  ['year', 'This Year'],
  ['all', 'All Dates'],
  ['custom', 'Custom Dates'],
];

const VIEWS: [AdjView, string][] = [
  ['sum', 'Entry Wise'],
  ['det', 'Detail (items of each entry)'],
  ['item', 'Item Wise'],
];

interface ColDef {
  h: string;
  k: string;
  t: 'text' | 'num' | 'qty' | 'money' | 'date';
  sum: boolean;
}

const C = (
  h: string,
  k: string,
  t: ColDef['t'] = 'text',
  sum = 0,
): ColDef => ({ h, k, t, sum: !!sum });

export interface StockAdjReportProps {
  adjType?: AdjType;
  mode?: string;
}

export const StockAdjReportWindow: React.FC<{
  win: PosWindow;
  props?: StockAdjReportProps;
}> = ({ win, props }) => {
  const {
    stockAdj,
    setStockAdj,
    itemByCode,
    canSeeCost,
    isAdmin,
    dbTx,
    dialog,
    toast,
    openDocViewer,
    registerWinHandlers,
    bumpRefresh,
    curName,
    prn,
  } = usePos();

  const rawType: AdjType =
    props?.adjType ||
    (props?.mode?.startsWith('out') ? 'out' : props?.mode === 'audit' ? 'audit' : 'in');
  const A = ADJ_META[rawType];
  const audit = rawType === 'audit';
  const cost = canSeeCost();
  const admin = isAdmin();

  const td = todayISO();
  const [period, setPeriod] = useState('month');
  const [from, setFrom] = useState(td.slice(0, 8) + '01');
  const [to, setTo] = useState(td);
  const [user, setUser] = useState('*');
  const [mode, setMode] = useState<AdjView>('sum');
  const [itemQ, setItemQ] = useState('');
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState<string | null>(null);

  const applyPeriod = (k: string) => {
    setPeriod(k);
    const d = new Date();
    const t = todayISO();
    if (k === 'today') {
      setFrom(t);
      setTo(t);
    } else if (k === 'month') {
      setFrom(t.slice(0, 8) + '01');
      setTo(t);
    } else if (k === 'last') {
      setFrom(isoOf(new Date(d.getFullYear(), d.getMonth() - 1, 1)));
      setTo(isoOf(new Date(d.getFullYear(), d.getMonth(), 0)));
    } else if (k === 'year') {
      setFrom(t.slice(0, 5) + '01-01');
      setTo(t);
    } else if (k === 'all') {
      setFrom('');
      setTo('');
    }
  };

  const userNames = useMemo(
    () =>
      Array.from(
        new Set(stockAdj.filter((a) => a.type === rawType).map((a) => a.user || '-')),
      ).sort((x, y) => x.localeCompare(y)),
    [stockAdj, rawType],
  );
  const activeUser = user === '*' || userNames.includes(user) ? user : '*';

  const periodText = () =>
    from || to
      ? `${from ? fmtDate(from, '/') : 'Start'} to ${to ? fmtDate(to, '/') : 'Today'}`
      : 'All dates';

  const adjLineValue = (a: StockAdjEntry, l: StockAdjLine) => {
    const qty = +(l.qty ?? 0) || 0;
    const diff = +(l.diff ?? 0) || 0;
    const c = +(l.cost ?? 0) || 0;
    if (a.type === 'in') return qty * c;
    if (a.type === 'out') return -qty * c;
    return diff * c;
  };

  const out = useMemo(() => {
    const f = from || '0000-01-01';
    const t = to || '9999-12-31';
    const iq = itemQ.trim().toLowerCase();
    const s = q.trim().toLowerCase();

    const ds = stockAdj
      .filter(
        (a) =>
          a.type === rawType &&
          a.date >= f &&
          a.date <= t &&
          (activeUser === '*' || (a.user || '-') === activeUser) &&
          (!s || [adjNo(a), a.no, a.reason, a.remarks].join(' ').toLowerCase().includes(s)),
      )
      .map((a) => ({
        a,
        lines: iq
          ? a.lines.filter((l) => `${l.code} ${l.name || ''}`.toLowerCase().includes(iq))
          : a.lines,
      }))
      .filter((x) => x.lines.length)
      .sort((x, y) =>
        x.a.date < y.a.date
          ? -1
          : x.a.date > y.a.date
            ? 1
            : (x.a.createdAt || '') < (y.a.createdAt || '')
              ? -1
              : 1,
      );

    const lineQ = (l: StockAdjLine) => (audit ? +l.diff! || 0 : +l.qty! || 0);
    const lineRow = (a: StockAdjEntry, l: StockAdjLine) => {
      const v = adjLineValue(a, l);
      const d = +l.diff! || 0;
      return {
        code: l.code,
        name: l.name,
        qty: lineQ(l),
        system: l.system,
        counted: l.counted,
        diff: d,
        cost: cost ? l.cost : null,
        value: cost ? v : null,
        short: d < 0 ? -d : 0,
        excess: d > 0 ? d : 0,
      };
    };

    const tsum = (list: Record<string, any>[], keys: string[]) => {
      const res: Record<string, any> = {};
      keys.forEach((k) => {
        res[k] = round2(list.reduce((acc, r) => acc + (+r[k] || 0), 0));
      });
      return res;
    };

    let cols: ColDef[];
    const rows: Record<string, any>[] = [];
    let tot: Record<string, any>;
    const vcol = cost ? [C(audit ? 'Diff Value' : 'Value', 'value', 'money', 1)] : [];

    if (mode === 'sum') {
      cols = [C('Date', 'date', 'date'), C('Time', 'time'), C('Entry #', 'docNo')]
        .concat(audit ? [] : [C('Reason', 'reason')])
        .concat([C('Remarks', 'remarks'), C('Entered By', 'user'), C('Items', 'n', 'num', 1)])
        .concat(
          audit
            ? [
                C('Short (−)', 'short', 'qty', 1),
                C('Excess (+)', 'excess', 'qty', 1),
                C('Net Difference', 'diff', 'qty', 1),
              ]
            : [C(`Total ${A.qtyHead}`, 'qty', 'qty', 1)],
        )
        .concat(vcol);
      ds.forEach((x) => {
        const r: Record<string, any> = {
          id: x.a.id,
          date: x.a.date,
          time: time12(x.a),
          docNo: adjNo(x.a),
          reason: x.a.reason,
          remarks: x.a.remarks,
          user: x.a.user,
          n: x.lines.length,
          ...tsum(
            x.lines.map((l) => lineRow(x.a, l)),
            ['qty', 'short', 'excess', 'diff', 'value'],
          ),
        };
        if (!cost) r.value = null;
        rows.push(r);
      });
      tot = {
        ...tsum(rows, ['n', 'qty', 'short', 'excess', 'diff', 'value']),
        label: `Total   (${rows.length} ${rows.length === 1 ? 'entry' : 'entries'})`,
      };
    } else if (mode === 'det') {
      cols = [C('Code', 'code'), C('Item Name', 'name')]
        .concat(
          audit
            ? [
                C('System Stock', 'system', 'qty'),
                C('Counted Qty', 'counted', 'qty'),
                C('Difference', 'diff', 'qty', 1),
              ]
            : [C(A.qtyHead, 'qty', 'qty', 1)],
        )
        .concat(cost ? [C('Avg Cost', 'cost', 'money')] : [])
        .concat(vcol);
      const all: Record<string, any>[] = [];
      ds.forEach((x) => {
        const a = x.a;
        const lr = x.lines.map((l) => lineRow(a, l));
        rows.push({
          _hdr: true,
          id: a.id,
          text:
            `${adjNo(a)}   ·   ${fmtDate(a.date, '/')} ${time12(a)}` +
            (a.reason ? `   ·   Reason: ${a.reason}` : '') +
            (a.remarks ? `   ·   ${a.remarks}` : '') +
            `   ·   Entered by: ${a.user || '-'}`,
        });
        lr.forEach((r) => {
          rows.push({ ...r, id: a.id });
          all.push(r);
        });
        rows.push({ ...tsum(lr, ['qty', 'diff', 'value']), _sub: true, label: `Total ${adjNo(a)}` });
      });
      tot = {
        ...tsum(all, ['qty', 'diff', 'value']),
        label: `Grand Total   (${ds.length} ${ds.length === 1 ? 'entry' : 'entries'})`,
      };
    } else {
      const m = new Map<number, Record<string, any>>();
      ds.forEach((x) =>
        x.lines.forEach((l) => {
          const r = lineRow(x.a, l);
          let g = m.get(+l.code);
          if (!g) {
            const it = itemByCode(l.code);
            g = {
              code: +l.code,
              name: it ? it.itemName : l.name,
              times: 0,
              qty: 0,
              short: 0,
              excess: 0,
              diff: 0,
              value: 0,
            };
            m.set(+l.code, g);
          }
          g.times++;
          g.qty = round2(g.qty + r.qty);
          g.short = round2(g.short + r.short);
          g.excess = round2(g.excess + r.excess);
          g.diff = round2(g.diff + r.diff);
          g.value = round2(g.value + (r.value || 0));
        }),
      );
      const itemList = Array.from(m.values()).sort((a, b) => a.code - b.code);
      if (!cost) itemList.forEach((r) => { r.value = null; });
      itemList.forEach((r) => rows.push(r));
      cols = [C('Code', 'code'), C('Item Name', 'name'), C(audit ? 'Times Counted' : 'Entries', 'times', 'num', 1)]
        .concat(
          audit
            ? [
                C('Short (−)', 'short', 'qty', 1),
                C('Excess (+)', 'excess', 'qty', 1),
                C('Net Difference', 'diff', 'qty', 1),
              ]
            : [C(`Total ${A.qtyHead}`, 'qty', 'qty', 1)],
        )
        .concat(vcol);
      tot = {
        ...tsum(itemList, ['times', 'qty', 'short', 'excess', 'diff', 'value']),
        label: `Total   (${itemList.length} ${itemList.length === 1 ? 'item' : 'items'})`,
      };
    }

    return {
      cols,
      rows,
      tot,
      ds,
      count: rows.filter((r) => !r._hdr && !r._sub).length,
    };
  }, [stockAdj, rawType, from, to, activeUser, itemQ, q, mode, cost, audit, A.qtyHead, itemByCode]);

  const activeSelId = selId && stockAdj.some((a) => a.id === selId) ? selId : null;
  const selDoc = activeSelId ? stockAdj.find((a) => a.id === activeSelId) || null : null;

  const isNum = (c: ColDef) => c.t !== 'text' && c.t !== 'date';
  const cellText = (c: ColDef, v: unknown) => {
    if (v === null || v === undefined || v === '') return '';
    if (c.t === 'money') return fmtM(Number(v));
    if (c.t === 'qty') return (audit && c.k === 'diff' && +v! > 0 ? '+' : '') + fmtQty(v);
    if (c.t === 'date') return fmtDate(String(v), '/');
    return String(v);
  };

  const titleText = `${A.title} Report – ${VIEWS.find((v) => v[0] === mode)?.[1] || ''}`;
  const noteText =
    periodText() +
    (activeUser !== '*' ? `   ·   User: ${activeUser}` : '') +
    (itemQ.trim() ? `   ·   Item: ${itemQ.trim()}` : '') +
    (q.trim() ? `   ·   Search: ${q.trim()}` : '');

  const usersInDocs = new Set(out.ds.map((x) => x.a.user || '-')).size;
  const footSummary = `${out.ds.length} ${out.ds.length === 1 ? 'entry' : 'entries'} by ${usersInDocs} ${
    usersInDocs === 1 ? 'user' : 'users'
  }`;

  const tdHtml = (c: ColDef, v: unknown) => {
    const n = isNum(c) ? toNum(v) : null;
    return `<td class="${isNum(c) ? 'n' : ''}${n !== null && n < 0 ? ' neg' : ''}${
      audit && c.k === 'diff' && n !== null && n > 0 ? ' pos' : ''
    }">${esc(cellText(c, v))}</td>`;
  };
  const totalRowHtml = (cols: ColDef[], label: string, tObj: Record<string, any>) => {
    const first = Math.max(
      1,
      cols.findIndex((c) => c.sum),
    );
    return (
      `<td colspan="${first}">${esc(label)}</td>` +
      cols
        .slice(first)
        .map((c) => (c.sum ? tdHtml(c, tObj[c.k]) : '<td></td>'))
        .join('')
    );
  };

  const printIt = () => {
    const cols = out.cols;
    const theadHtml =
      '<tr>' +
      cols
        .map((c) => `<th${isNum(c) ? ' class="n"' : ''}>${esc(c.h)}</th>`)
        .join('') +
      '</tr>';
    const tbodyHtml = out.rows.length
      ? out.rows
          .map((r) => {
            if (r._hdr) return `<tr class="r-hdr"><td colspan="${cols.length}">${esc(r.text)}</td></tr>`;
            if (r._sub) return `<tr class="r-sub">${totalRowHtml(cols, r.label, r)}</tr>`;
            return `<tr>${cols.map((c) => tdHtml(c, r[c.k])).join('')}</tr>`;
          })
          .join('')
      : `<tr class="empty"><td colspan="${cols.length}">No ${esc(
          A.title,
        )} entries for these dates and filters.</td></tr>`;
    const tfootHtml = out.count
      ? `<tr>${totalRowHtml(cols, out.tot.label, out.tot)}</tr>`
      : '';
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(A.title)} Report</title><style>` +
      `@page{size:A4${cols.length > 8 ? ' landscape' : ''};margin:9mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px}` +
      `h1{margin:0;font-size:17px}h2{margin:2px 0 4px;font-size:14px}.f{margin-bottom:6px;color:#333}` +
      `table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{page-break-inside:avoid}th,td{padding:3px 4px;border:1px solid #000;text-align:left}th{background:#e6e6e6}.n{text-align:right}` +
      `.r-hdr td{background:#eef3fb;font-weight:bold}.r-sub td{background:#f3f3f3;font-weight:bold}tfoot td{font-weight:bold;background:#e6e6e6}.neg{color:#b00000}.pos{color:#1f7a3f}` +
      `</style></head><body><h1>${esc(STORE.name)}</h1><h2>${esc(titleText)}</h2><div class="f">${esc(
        noteText,
      )}   ·   Printed by ${esc(curName())}</div>` +
      `<table><thead>${theadHtml}</thead><tbody>${tbodyHtml}</tbody><tfoot>${tfootHtml}</tfoot></table>` +
      `<div class="f" style="margin-top:6px;font-weight:bold">${esc(footSummary)}</div></body></html>`;
    void printHTML(html, 'report', prn);
  };

  const exportCsv = () => {
    const cols = out.cols;
    const plain = (c: ColDef, v: unknown) => {
      if (v === null || v === undefined || v === '') return '';
      if (c.t === 'money') return round2(Number(v)).toFixed(2);
      if (c.t === 'date') return fmtDate(String(v), '/');
      return v;
    };
    const first = Math.max(
      1,
      cols.findIndex((c) => c.sum),
    );
    const tline = (label: string, tObj: Record<string, any>) => [
      label,
      ...Array(first - 1).fill(''),
      ...cols.slice(first).map((c) => (c.sum ? plain(c, tObj[c.k]) : '')),
    ];
    const lines: unknown[][] = [[STORE.name], [titleText], [noteText], [], cols.map((c) => c.h)];
    out.rows.forEach((r) => {
      if (r._hdr) lines.push([r.text]);
      else if (r._sub) lines.push(tline(r.label, r));
      else lines.push(cols.map((c) => plain(c, r[c.k])));
    });
    if (out.count) lines.push(tline(out.tot.label, out.tot));
    downloadCsv(
      `${A.title.replace(/ /g, '_')}_Report_${mode}_${from || 'start'}_${to || todayISO()}.csv`,
      lines,
    );
  };

  const viewAdjEntry = (a: StockAdjEntry) => {
    openDocViewer({
      title: adjNo(a),
      html: adjHTML(a, cost),
      printKind: 'doc',
    });
  };

  const delEntry = () => {
    const a = selDoc;
    if (!a || !admin) return;
    dialog({
      title: 'Delete Entry',
      html:
        `Delete <b>${esc(adjNo(a))}</b> (${a.lines.length} items, entered by ${esc(
          a.user || '-',
        )})?<br>` +
        'The stock of its items goes back to what it would be without this entry. This cannot be undone.',
      buttons: [
        {
          label: 'Yes, Delete',
          primary: true,
          onClick: () => {
            void (async () => {
              const nextAdj = stockAdj.filter((x) => x.id !== a.id);
              try {
                await dbTx([{ store: 'meta', op: 'put', key: 'stockadj', value: nextAdj }]);
              } catch (e) {
                toast(`Not deleted: ${errText(e)}`, true);
                return;
              }
              setStockAdj(nextAdj);
              setSelId(null);
              bumpRefresh();
              toast(`${adjNo(a)} deleted.`);
            })();
          },
        },
        { label: 'No', cancel: true },
      ],
    });
  };

  const handlersRef = useRef({ print: printIt });
  handlersRef.current = { print: printIt };
  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+p': () => handlersRef.current.print(),
        'ctrl+p': () => handlersRef.current.print(),
      },
    });
  }, [win.id, registerWinHandlers]);

  const firstSumIdx = Math.max(
    1,
    out.cols.findIndex((c) => c.sum),
  );
  const renderTotalCells = (label: string, tObj: Record<string, any>) => (
    <>
      <td colSpan={firstSumIdx}>{label}</td>
      {out.cols.slice(firstSumIdx).map((c) => {
        if (!c.sum) return <td key={c.k} />;
        const n = isNum(c) ? toNum(tObj[c.k]) : null;
        return (
          <td
            key={c.k}
            className={`${isNum(c) ? 'n' : ''}${n !== null && n < 0 ? ' neg' : ''}${
              audit && c.k === 'diff' && n !== null && n > 0 ? ' pos' : ''
            }`}
          >
            {cellText(c, tObj[c.k])}
          </td>
        );
      })}
    </>
  );

  return (
    <div className="ilist rpt ar-rpt">
      <div className="il-bar">
        <label>
          Period{' '}
          <select value={period} onChange={(e) => applyPeriod(e.target.value)}>
            {IM_PERIODS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          From{' '}
          <input
            type="date"
            value={from}
            onChange={(e) => {
              const v = e.target.value;
              if (to && v && v > to) {
                setFrom(to);
                setTo(v);
              } else {
                setFrom(v);
              }
              setPeriod('custom');
            }}
          />
        </label>
        <label>
          To{' '}
          <input
            type="date"
            value={to}
            onChange={(e) => {
              const v = e.target.value;
              if (from && v && from > v) {
                setFrom(v);
                setTo(from);
              } else {
                setTo(v);
              }
              setPeriod('custom');
            }}
          />
        </label>
        <label>
          User{' '}
          <select value={activeUser} onChange={(e) => setUser(e.target.value)}>
            <option value="*">All Users</option>
            {userNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="sp" />
        <button
          type="button"
          className="wbtn sm"
          disabled={!selDoc || mode === 'item'}
          onClick={() => selDoc && viewAdjEntry(selDoc)}
        >
          View / Print Entry
        </button>
        {admin && (
          <button
            type="button"
            className="wbtn sm red"
            disabled={!selDoc || mode === 'item'}
            onClick={delEntry}
          >
            Delete Entry
          </button>
        )}
        <button type="button" className="wbtn sm" onClick={printIt}>
          Print Report
        </button>
        <button type="button" className="wbtn sm" onClick={exportCsv}>
          Export CSV
        </button>
      </div>

      <div className="il-bar">
        <div className="sp-mode ar-mode" role="radiogroup" aria-label="Report">
          {VIEWS.map(([v, l]) => {
            const on = mode === v;
            return (
              <label key={v} className={on ? 'on' : undefined}>
                <input
                  type="radio"
                  name={`ar-mode-${win.id}`}
                  value={v}
                  checked={on}
                  onChange={() => setMode(v)}
                />
                {l}
              </label>
            );
          })}
        </div>
        <input
          type="search"
          className="il-q"
          placeholder="Item code or name"
          value={itemQ}
          onChange={(e) => setItemQ(e.target.value)}
        />
        <input
          type="search"
          className="il-q"
          placeholder={`Search entry #, ${audit ? '' : 'reason, '}remarks`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      <div className="r-head">
        <b className="r-title">{titleText}</b>
        <span className="r-note">{'   ' + noteText}</span>
      </div>

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            <tr>
              {out.cols.map((c) => (
                <th key={c.k} className={isNum(c) ? 'n' : undefined}>
                  {c.h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {out.rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={out.cols.length}>
                  No {A.title} entries for these dates and filters.
                </td>
              </tr>
            ) : (
              out.rows.map((r, idx) => {
                if (r._hdr) {
                  return (
                    <tr
                      key={`h-${idx}`}
                      className={`r-hdr${r.id === activeSelId ? ' sel' : ''}`}
                      onClick={() => mode !== 'item' && setSelId(r.id)}
                      onDoubleClick={() => {
                        const a = stockAdj.find((x) => x.id === r.id);
                        if (a) viewAdjEntry(a);
                      }}
                    >
                      <td colSpan={out.cols.length}>{r.text}</td>
                    </tr>
                  );
                }
                if (r._sub) {
                  return (
                    <tr key={`s-${idx}`} className="r-sub">
                      {renderTotalCells(r.label, r)}
                    </tr>
                  );
                }
                return (
                  <tr
                    key={`${r.id ?? r.code}-${idx}`}
                    className={r.id && r.id === activeSelId && mode === 'sum' ? 'sel' : undefined}
                    onClick={() => {
                      if (mode !== 'item' && r.id) setSelId(r.id);
                    }}
                    onDoubleClick={() => {
                      if (r.id) {
                        const a = stockAdj.find((x) => x.id === r.id);
                        if (a) viewAdjEntry(a);
                      }
                    }}
                  >
                    {out.cols.map((c) => {
                      const n = isNum(c) ? toNum(r[c.k]) : null;
                      return (
                        <td
                          key={c.k}
                          className={`${isNum(c) ? 'n' : ''}${
                            n !== null && n < 0 ? ' neg' : ''
                          }${audit && c.k === 'diff' && n !== null && n > 0 ? ' pos' : ''}`}
                        >
                          {cellText(c, r[c.k])}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
          {out.count > 0 && (
            <tfoot>
              <tr>{renderTotalCells(out.tot.label, out.tot)}</tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="h-foot ar-foot">
        {footSummary}
        {mode !== 'item' &&
          `   ·   Click an entry, then View / Print Entry${
            admin ? ' or Delete Entry' : ''
          }. Double-click opens it.`}
      </div>
    </div>
  );
};
