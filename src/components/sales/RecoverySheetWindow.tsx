import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Customer, PosWindow } from '../../types/pos';
import { custKey, esc, fmtDate, fmtM, round2, toNum, todayISO } from '../../utils/format';
import { CASH_KEY, retailCust } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';

const RV_CSS =
  '.rv{width:100%;border-collapse:collapse;font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#000;border:1.5px solid #000;margin:0}' +
  '.rv th{text-align:left;padding:3px 4px;border:1px solid #000;font-weight:bold;font-size:10.5px;background:#fff}.rv th.c{text-align:center}' +
  '.rv td{padding:1px 4px;border-left:1px solid #000;border-right:1px solid #000;vertical-align:top;background:#fff}' +
  '.rv tr.c1 td{border-top:1px solid #8a8a8a}.rv .nm{font-weight:bold}.rv .ad{font-size:10.5px}' +
  '.rv td.bn,.rv td.dt{border:1px solid #000;font-size:11.5px;padding:0 4px}.rv td.dt{text-align:center}' +
  '.rv td.am{text-align:right;font-size:11.5px;padding:0 4px;border-bottom:0}' +
  '.rv td.bal{text-align:right;font-weight:bold;font-size:12.5px;vertical-align:middle;white-space:nowrap}' +
  '.rv tr.town td{background:#000;color:#fff;font-size:19px;font-weight:bold;padding:3px 6px;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
  '.rv tr.tt td{font-weight:bold;border-top:1.5px solid #000;border-bottom:1.5px solid #000;text-align:right;padding:3px 6px;font-size:12px}' +
  '.rvtop{display:flex;justify-content:space-between;align-items:flex-end;font-family:Arial,Helvetica,sans-serif;margin-bottom:3px}' +
  '.rvtop .t{font-size:10px;color:#444}.rvtop .no{font-size:20px;font-weight:bold;text-decoration:underline;margin-right:60px}' +
  '.rvpb{page-break-before:always;break-before:page}';

const NOTOWN = '(No Town)';

export const RecoverySheetWindow: React.FC<{ win: PosWindow }> = () => {
  const { customers, bills, custBalance, toast, prn } = usePos();

  const [sheetNo, setSheetNo] = useState('');
  const [smFilter, setSmFilter] = useState('');
  const [minBalText, setMinBalText] = useState('0');
  const [inclZero, setInclZero] = useState(false);
  const [pageBreak, setPageBreak] = useState(false);
  const [townSearch, setTownSearch] = useState('');
  const [selectedTowns, setSelectedTowns] = useState<Set<string>>(() => new Set());

  const pool = useMemo(() => customers.filter((c) => c.key !== CASH_KEY), [customers]);
  const townOf = (c: Customer) => (c.town || '').trim() || NOTOWN;

  const townRows = useMemo(() => {
    const m = new Map<string, { k: string; name: string; n: number; dr: number }>();
    pool.forEach((c) => {
      const t = townOf(c);
      const k = t.toLowerCase();
      const cur = m.get(k) || { k, name: t, n: 0, dr: 0 };
      const bal = custBalance(c.name);
      cur.n++;
      if (bal > 0) cur.dr = round2(cur.dr + bal);
      m.set(k, cur);
    });
    return Array.from(m.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [pool, custBalance]);

  const salesmen = useMemo(
    () =>
      Array.from(new Set(pool.map((c) => (c.salesman || '').trim()).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [pool],
  );

  const visibleTowns = useMemo(() => {
    const f = townSearch.trim().toLowerCase();
    return townRows.filter((t) => !f || t.name.toLowerCase().includes(f));
  }, [townRows, townSearch]);

  const groups = useMemo(() => {
    const minB = toNum(minBalText) || 0;
    const last = new Map<string, { at: string; no: number; date: string; net: number }>();
    bills.forEach((b) => {
      if (b.isReturn) return;
      const k = b.kind === 'trade' ? custKey(b.customer) : retailCust(b);
      if (!k || k === CASH_KEY) return;
      const at = `${b.date || ''}|${b.createdAt || ''}`;
      const o = last.get(k);
      if (!o || at > o.at) last.set(k, { at, no: b.no, date: b.date, net: +b.net || 0 });
    });

    const gMap = new Map<string, { town: string; rows: { c: Customer; bal: number; lb: typeof last extends Map<string, infer V> ? V | null : never }[]; total: number }>();
    pool.forEach((c) => {
      const t = townOf(c);
      const tk = t.toLowerCase();
      if (!selectedTowns.has(tk)) return;
      if (smFilter && (c.salesman || '').trim() !== smFilter) return;
      const bal = custBalance(c.name);
      if (!inclZero && bal <= 0) return;
      if (bal > 0 && bal < minB) return;
      const g = gMap.get(tk) || { town: t, rows: [], total: 0 };
      g.rows.push({ c, bal, lb: last.get(c.key) || null });
      g.total = round2(g.total + bal);
      gMap.set(tk, g);
    });
    const list = Array.from(gMap.values()).sort((a, b) => a.town.localeCompare(b.town));
    list.forEach((g) => g.rows.sort((x, y) => x.c.name.localeCompare(y.c.name)));
    return list;
  }, [pool, bills, selectedTowns, smFilter, minBalText, inclZero, custBalance]);

  const d8 = (iso: string) => (iso ? fmtDate(iso, '/').replace(/\/\d\d(\d\d)$/, '/$1') : '');

  const sheetData = useMemo(() => {
    if (selectedTowns.size === 0 || groups.length === 0) return null;
    const td = fmtDate(todayISO(), '/');
    const head =
      '<thead><tr><th rowspan="2" style="width:52%">Customer Name/Phone<br><span style="font-weight:normal">Address</span></th>' +
      '<th style="width:8%">Last Bill#</th><th class="c" style="width:12%">Date</th><th rowspan="2" class="c" style="width:14%">Balance</th><th rowspan="2" class="c" style="width:14%">CASH</th></tr>' +
      '<tr><th colspan="2" style="text-align:right">Last Bill Amount</th></tr></thead>';
    let out = '';
    let grand = 0;
    let cnt = 0;
    let opened = false;
    const rowsHTML = (g: (typeof groups)[number]) =>
      `<tr class="town"><td colspan="5">${esc(g.town)}</td></tr>` +
      g.rows
        .map((r) => {
          const c = r.c;
          const nm = c.name + (c.tel ? ` (${c.tel})` : '');
          const ad = [c.address, String(c.address2 || '')].filter(Boolean).join(', ');
          return (
            `<tr class="c1"><td rowspan="2"><div class="nm">${esc(nm)}</div><div class="ad">${esc(ad)}</div></td>` +
            `<td class="bn">${r.lb ? esc(r.lb.no) : ''}</td><td class="dt">${r.lb ? d8(r.lb.date) : ''}</td>` +
            `<td rowspan="2" class="bal">${fmtM(r.bal)}</td><td rowspan="2"></td></tr>` +
            `<tr><td colspan="2" class="am">${r.lb ? fmtM(r.lb.net) : '&nbsp;'}</td></tr>`
          );
        })
        .join('') +
      `<tr class="tt"><td colspan="3">Town Total:</td><td>${fmtM(g.total)}</td><td></td></tr>`;

    groups.forEach((g, i) => {
      grand = round2(grand + g.total);
      cnt += g.rows.length;
      if (pageBreak) {
        out +=
          (i ? '<div class="rvpb"></div>' : '') +
          `<div class="rvtop"><span class="t">Recovery Sheet &middot; ${td}</span><span class="no">${esc(sheetNo)}</span></div>` +
          `<table class="rv">${head}<tbody>${rowsHTML(g)}</tbody></table>`;
      } else {
        if (!opened) {
          out += `<div class="rvtop"><span class="t">Recovery Sheet &middot; ${td}</span><span class="no">${esc(sheetNo)}</span></div><table class="rv">${head}<tbody>`;
          opened = true;
        }
        out += rowsHTML(g);
      }
    });
    if (opened) out += '</tbody></table>';
    if (groups.length > 1) {
      out += `<div style="height:10px"></div><table class="rv"><tbody><tr class="tt"><td style="width:72%">Grand Total (${cnt} customers, ${groups.length} towns):</td><td style="width:14%">${fmtM(grand)}</td><td style="width:14%"></td></tr></tbody></table>`;
    }
    return { html: out, grand, cnt };
  }, [selectedTowns.size, groups, pageBreak, sheetNo]);

  const handlePrint = () => {
    if (!sheetData) {
      toast('Select towns that have customers with a balance first.', true);
      return;
    }
    void printHTML(
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Recovery Sheet</title><style>@page{size:A4 portrait;margin:8mm}body{margin:0}${RV_CSS}.rv thead{display:table-header-group}.rv tr{page-break-inside:avoid}</style></head><body>${sheetData.html}</body></html>`,
      'report',
      prn,
    );
  };

  return (
    <div className="ilist rpt">
      <div className="il-bar r-f">
        <label className="b">
          Sheet #{' '}
          <input
            type="text"
            style={{ width: 70 }}
            value={sheetNo}
            onChange={(e) => setSheetNo(e.target.value)}
          />
        </label>
        <label>
          Salesman{' '}
          <select value={smFilter} onChange={(e) => setSmFilter(e.target.value)}>
            <option value="">All</option>
            {salesmen.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Min Balance{' '}
          <input
            type="number"
            min={0}
            style={{ width: 90 }}
            value={minBalText}
            onChange={(e) => setMinBalText(e.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={inclZero}
            onChange={(e) => setInclZero(e.target.checked)}
          />{' '}
          Include zero / credit balances
        </label>
        <label>
          <input
            type="checkbox"
            checked={pageBreak}
            onChange={(e) => setPageBreak(e.target.checked)}
          />{' '}
          New page for each town
        </label>
        <span className="sp" />
        <button type="button" className="wbtn sm primary" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div style={{ display: 'flex', flex: 1, minHeight: 0, gap: 8 }}>
        <div
          style={{
            width: 290,
            display: 'flex',
            flexDirection: 'column',
            border: '1px solid #c3c3c3',
            background: '#fff',
          }}
        >
          <div
            style={{
              display: 'flex',
              gap: 6,
              padding: 6,
              alignItems: 'center',
              borderBottom: '1px solid #ddd',
            }}
          >
            <input
              type="text"
              placeholder="Find town..."
              style={{
                flex: 1,
                height: 28,
                padding: '0 6px',
                border: '1px solid #8c8c8c',
                minWidth: 0,
              }}
              value={townSearch}
              onChange={(e) => setTownSearch(e.target.value)}
            />
            <button
              type="button"
              className="wbtn sm"
              onClick={() => {
                const next = new Set(selectedTowns);
                visibleTowns.forEach((t) => next.add(t.k));
                setSelectedTowns(next);
              }}
            >
              All
            </button>
            <button
              type="button"
              className="wbtn sm"
              onClick={() => setSelectedTowns(new Set())}
            >
              None
            </button>
          </div>
          <div style={{ flex: 1, overflow: 'auto', padding: '4px 0' }}>
            {visibleTowns.map((t) => (
              <label
                key={t.k}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '3px 8px',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={selectedTowns.has(t.k)}
                  onChange={(e) => {
                    const next = new Set(selectedTowns);
                    if (e.target.checked) next.add(t.k);
                    else next.delete(t.k);
                    setSelectedTowns(next);
                  }}
                />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {t.name}
                </span>
                <span style={{ color: '#666', fontSize: 11 }}>
                  {t.n} · {fmtM(t.dr)}
                </span>
              </label>
            ))}
          </div>
        </div>

        <div className="il-wrap" style={{ flex: 1, background: '#e9e9e9', padding: 10 }}>
          {sheetData ? (
            <div
              style={{
                background: '#fff',
                padding: 14,
                maxWidth: 820,
                margin: '0 auto',
                boxShadow: '0 0 4px #888',
              }}
              dangerouslySetInnerHTML={{
                __html: `<style>${RV_CSS}</style>${sheetData.html}`,
              }}
            />
          ) : (
            <div style={{ padding: 40, textAlign: 'center', color: '#666' }}>
              {selectedTowns.size === 0
                ? 'Select one or more towns on the left to make the recovery sheet.'
                : 'No customers with a balance in the selected towns.'}
            </div>
          )}
        </div>
      </div>

      <div className="h-foot">
        {sheetData
          ? `${groups.length} ${groups.length === 1 ? 'town' : 'towns'} · ${sheetData.cnt} customers · Total recovery: ${fmtM(sheetData.grand)}`
          : ''}
      </div>
    </div>
  );
};
