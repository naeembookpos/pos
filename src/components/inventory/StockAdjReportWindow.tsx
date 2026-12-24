import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow } from '../../types/pos';
import { esc, fmtDate, fmtM, fmtN, fmtQty, round2, todayISO } from '../../utils/format';
import { adjEffect } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { buildReportHtml } from '../../utils/reportExport';

export interface StockAdjReportProps {
  mode: 'in-sum' | 'in-det' | 'out-sum' | 'out-det' | 'all-sum' | 'all-det';
}

const MODE_TITLES: Record<StockAdjReportProps['mode'], string> = {
  'in-sum': 'Stock Transfer In — Summary',
  'in-det': 'Stock Transfer In — Detail',
  'out-sum': 'Stock Transfer Out — Summary',
  'out-det': 'Stock Transfer Out — Detail',
  'all-sum': 'Item Transfer Summary',
  'all-det': 'Item Transfer Detail',
};

export const StockAdjReportWindow: React.FC<{
  win: PosWindow;
  props: StockAdjReportProps;
}> = ({ props }) => {
  const { stockAdj, canSeeCost, prn, curName } = usePos();
  const seeCost = canSeeCost();
  const t = todayISO();

  const [mode, setMode] = useState<StockAdjReportProps['mode']>(props.mode || 'all-sum');
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [q, setQ] = useState('');

  const typeFilter = mode.startsWith('in-') ? 'in' : mode.startsWith('out-') ? 'out' : 'all';
  const isDetail = mode.endsWith('-det');

  const filteredVouchers = useMemo(() => {
    const s = q.trim().toLowerCase();
    return stockAdj
      .filter((a) => {
        if (typeFilter !== 'all' && a.type !== typeFilter) return false;
        if (from && a.date < from) return false;
        if (to && a.date > to) return false;
        if (s) {
          const hay = [
            a.no,
            a.reason,
            a.remarks,
            a.user,
            ...a.lines.map((l) => `${l.code} ${l.name}`),
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(s)) return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  }, [stockAdj, typeFilter, from, to, q]);

  const detailRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const rows: {
      date: string;
      type: string;
      no: number;
      reason: string;
      code: number;
      name: string;
      qty: number;
      cost: number;
      val: number;
    }[] = [];
    filteredVouchers.forEach((a) => {
      a.lines.forEach((l) => {
        if (s && !`${l.code} ${l.name} ${a.no} ${a.reason || ''}`.toLowerCase().includes(s)) return;
        const qty = adjEffect(a, l);
        const cost = Number(l.cost || 0);
        rows.push({
          date: a.date,
          type: a.type.toUpperCase(),
          no: a.no,
          reason: a.reason || '',
          code: l.code,
          name: l.name,
          qty,
          cost,
          val: round2(qty * cost),
        });
      });
    });
    return rows;
  }, [filteredVouchers, q]);

  const totals = useMemo(() => {
    let qSum = 0;
    let vSum = 0;
    if (isDetail) {
      detailRows.forEach((r) => {
        qSum += r.qty;
        vSum += r.val;
      });
    } else {
      filteredVouchers.forEach((a) => {
        a.lines.forEach((l) => {
          const eff = adjEffect(a, l);
          qSum += eff;
          vSum += eff * Number(l.cost || 0);
        });
      });
    }
    return { qty: round2(qSum), val: round2(vSum) };
  }, [isDetail, detailRows, filteredVouchers]);

  const handlePrint = () => {
    const title = MODE_TITLES[mode];
    const theadHtml = isDetail
      ? `<tr><th>Date</th><th>Type</th><th class="n">#</th><th>Reason</th><th>Code</th><th>Item Name</th><th class="n">Qty</th>${
          seeCost ? '<th class="n">Cost</th><th class="n">Value</th>' : ''
        }</tr>`
      : `<tr><th>Date</th><th>Type</th><th class="n">#</th><th>Reason</th><th>User</th><th class="n">Items</th><th class="n">Net Qty</th>${
          seeCost ? '<th class="n">Value</th>' : ''
        }</tr>`;
    const tbodyHtml = isDetail
      ? detailRows
          .map(
            (r) =>
              `<tr><td>${fmtDate(r.date, '/')}</td><td>${r.type}</td><td class="n">${r.no}</td><td>${esc(r.reason)}</td><td>${r.code}</td><td>${esc(r.name)}</td><td class="n">${fmtQty(r.qty)}</td>${
                seeCost ? `<td class="n">${fmtN(r.cost)}</td><td class="n">${fmtN(r.val)}</td>` : ''
              }</tr>`,
          )
          .join('')
      : filteredVouchers
          .map((a) => {
            const qty = round2(a.lines.reduce((s, l) => s + adjEffect(a, l), 0));
            const val = round2(
              a.lines.reduce((s, l) => s + adjEffect(a, l) * Number(l.cost || 0), 0),
            );
            return `<tr><td>${fmtDate(a.date, '/')}</td><td>${a.type.toUpperCase()}</td><td class="n">${a.no}</td><td>${esc(a.reason || '')}</td><td>${esc(a.user)}</td><td class="n">${a.lines.length}</td><td class="n">${fmtQty(qty)}</td>${
              seeCost ? `<td class="n">${fmtN(val)}</td>` : ''
            }</tr>`;
          })
          .join('');
    const html = buildReportHtml({
      title,
      heading: title,
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Printed by ${curName()}`,
      theadHtml,
      tbodyHtml,
      tfootHtml: `<tr><td colspan="${isDetail ? 6 : 6}">Total</td><td class="n">${fmtQty(totals.qty)}</td>${
        seeCost ? (isDetail ? `<td></td><td class="n">${fmtM(totals.val)}</td>` : `<td class="n">${fmtM(totals.val)}</td>`) : ''
      }</tr>`,
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={mode} onChange={(e) => setMode(e.target.value as StockAdjReportProps['mode'])}>
          {(Object.keys(MODE_TITLES) as StockAdjReportProps['mode'][]).map((k) => (
            <option key={k} value={k}>
              {MODE_TITLES[k]}
            </option>
          ))}
        </select>
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <input
          type="search"
          className="il-q"
          placeholder="Search code, item, reason or #"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="sp" />
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            {isDetail ? (
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th className="n">#</th>
                <th>Reason</th>
                <th>Code</th>
                <th>Item Name</th>
                <th className="n">Qty</th>
                {seeCost && (
                  <>
                    <th className="n">Cost</th>
                    <th className="n">Value</th>
                  </>
                )}
              </tr>
            ) : (
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th className="n">#</th>
                <th>Reason</th>
                <th>User</th>
                <th className="n">Items</th>
                <th className="n">Net Qty</th>
                {seeCost && <th className="n">Value</th>}
              </tr>
            )}
          </thead>
          <tbody>
            {isDetail ? (
              detailRows.length === 0 ? (
                <tr className="empty">
                  <td colSpan={seeCost ? 9 : 7}>No transfer entries found.</td>
                </tr>
              ) : (
                detailRows.map((r, i) => (
                  <tr key={i}>
                    <td>{fmtDate(r.date, '/')}</td>
                    <td>{r.type}</td>
                    <td className="n">{r.no}</td>
                    <td>{r.reason}</td>
                    <td>{r.code}</td>
                    <td>{r.name}</td>
                    <td className={`n ${r.qty < 0 ? 'neg' : 'pos'}`}>{fmtQty(r.qty)}</td>
                    {seeCost && (
                      <>
                        <td className="n">{fmtN(r.cost)}</td>
                        <td className="n">{fmtN(r.val)}</td>
                      </>
                    )}
                  </tr>
                ))
              )
            ) : filteredVouchers.length === 0 ? (
              <tr className="empty">
                <td colSpan={seeCost ? 8 : 7}>No transfer vouchers found.</td>
              </tr>
            ) : (
              filteredVouchers.map((a) => {
                const qty = round2(a.lines.reduce((s, l) => s + adjEffect(a, l), 0));
                const val = round2(
                  a.lines.reduce((s, l) => s + adjEffect(a, l) * Number(l.cost || 0), 0),
                );
                return (
                  <tr key={a.id}>
                    <td>{fmtDate(a.date, '/')}</td>
                    <td>{a.type.toUpperCase()}</td>
                    <td className="n">{a.no}</td>
                    <td>{a.reason || ''}</td>
                    <td>{a.user}</td>
                    <td className="n">{a.lines.length}</td>
                    <td className={`n ${qty < 0 ? 'neg' : 'pos'}`}>{fmtQty(qty)}</td>
                    {seeCost && <td className="n">{fmtN(val)}</td>}
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6}>Total</td>
              <td className="n">{fmtQty(totals.qty)}</td>
              {seeCost && (
                <>
                  {isDetail && <td></td>}
                  <td className="n">{fmtM(totals.val)}</td>
                </>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
