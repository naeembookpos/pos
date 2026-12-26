import React, { useEffect, useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import { PLS_REPORTS } from '../../../constants/storeConfig';
import type { Bill, PosWindow } from '../../../types/pos';
import { esc, fmtDate, fmtM, fmtQty, round2, timeOf, todayISO } from '../../../utils/format';
import { billTypeLabel, costOf, dayNoOf } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { buildReportHtml, downloadCsv } from '../../../utils/reportExport';

export interface ProfitLossProps {
  reportId?: string;
}

interface LineFact {
  b: Bill;
  no: number;
  date: string;
  customer: string;
  town: string;
  sm: string;
  code: number;
  name: string;
  company: string;
  group: string;
  qty: number;
  sale: number;
  cost: number;
}

export const ProfitLossReportsWindow: React.FC<{
  win: PosWindow;
  props?: ProfitLossProps;
}> = ({ win, props }) => {
  const { bills, items, customers, lists, itemByCode, findCustomer, registerWinHandlers, curName, prn } =
    usePos();
  const t = todayISO();

  const [repId, setRepId] = useState(props?.reportId || PLS_REPORTS[0].id);

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setReport: (id: string) => setRepId(id),
      },
    });
  }, [win.id, registerWinHandlers]);
  const [view, setView] = useState<'summary' | 'detail'>('summary');
  const [sortBy, setSortBy] = useState<'name' | 'sale' | 'profit' | 'pct'>('profit');
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [company, setCompany] = useState('');
  const [group, setGroup] = useState('');
  const [q, setQ] = useState('');

  const repDef = PLS_REPORTS.find((r) => r.id === repId) || PLS_REPORTS[0];

  const facts = useMemo<LineFact[]>(() => {
    const out: LineFact[] = [];
    const s = q.trim().toLowerCase();
    bills.forEach((b) => {
      if ((from && b.date < from) || (to && b.date > to)) return;
      const sign = b.isReturn ? -1 : 1;
      const lineSum = b.lines.reduce((acc, l) => acc + l.net, 0);
      const factor = lineSum ? b.net / lineSum : 1;
      const cname = b.customer || b.name || 'Cash Customer';
      const cObj = findCustomer(cname);
      const town = b.town || cObj?.town || '(No Town)';
      const sm = b.bookedBy || b.salesman || cObj?.salesman || '(No Salesman)';

      b.lines.forEach((l) => {
        const it = itemByCode(l.code);
        const comp = it?.company || '(No Company)';
        const grp = it?.group || '(No Group)';
        if (company && comp !== company) return;
        if (group && grp !== group) return;
        const nm = l.name || it?.itemName || '';
        if (s && !`${l.code} ${nm} ${cname} ${town} ${sm} ${b.no}`.toLowerCase().includes(s)) return;
        const unitCost = l.cost != null ? Number(l.cost) : it ? costOf(it) : 0;
        out.push({
          b,
          no: b.no,
          date: b.date,
          customer: cname,
          town,
          sm,
          code: l.code,
          name: nm,
          company: comp,
          group: grp,
          qty: round2(sign * l.qty),
          sale: round2(sign * l.net * factor),
          cost: round2(sign * l.qty * unitCost),
        });
      });
    });
    return out;
  }, [bills, items, customers, from, to, company, group, q, itemByCode, findCustomer]);

  const built = useMemo(() => {
    const calcM = (list: LineFact[]) => {
      let qty = 0;
      let sale = 0;
      let cost = 0;
      const billSet = new Set<number>();
      list.forEach((x) => {
        billSet.add(x.no);
        qty += x.qty;
        sale += x.sale;
        cost += x.cost;
      });
      const profit = round2(sale - cost);
      const pct = sale ? round2((profit / sale) * 100) : 0;
      return { bills: billSet.size, qty: round2(qty), sale: round2(sale), cost: round2(cost), profit, pct };
    };

    const tot = calcM(facts);
    let cols: { k: string; h: string; t?: 'num' | 'money' | 'pct' }[] = [];
    let rows: Record<string, unknown>[] = [];

    if (repId === 'bill') {
      cols = [
        { k: 'no', h: 'Bill#', t: 'num' },
        { k: 'dayNo', h: 'Day#', t: 'num' },
        { k: 'date', h: 'Date' },
        { k: 'time', h: 'Time' },
        { k: 'type', h: 'Type' },
        { k: 'customer', h: 'Customer' },
        { k: 'qty', h: 'Qty', t: 'num' },
        { k: 'sale', h: 'Sale', t: 'money' },
        { k: 'cost', h: 'Cost', t: 'money' },
        { k: 'profit', h: 'Profit', t: 'money' },
        { k: 'pct', h: 'Profit%', t: 'pct' },
      ];
      const byB = new Map<number, LineFact[]>();
      facts.forEach((x) => {
        const arr = byB.get(x.no);
        if (arr) arr.push(x);
        else byB.set(x.no, [x]);
      });
      rows = Array.from(byB.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([no, ls]) => {
          const b = ls[0].b;
          const m = calcM(ls);
          return {
            no,
            dayNo: dayNoOf(b, bills),
            date: fmtDate(b.date, '/'),
            time: timeOf(b),
            type: billTypeLabel(b),
            customer: ls[0].customer,
            ...m,
          };
        });
    } else if (repId === 'date') {
      cols = [
        { k: 'date', h: 'Date' },
        { k: 'bills', h: 'Bills', t: 'num' },
        { k: 'qty', h: 'Qty', t: 'num' },
        { k: 'sale', h: 'Sale', t: 'money' },
        { k: 'cost', h: 'Cost', t: 'money' },
        { k: 'profit', h: 'Profit', t: 'money' },
        { k: 'pct', h: 'Profit%', t: 'pct' },
      ];
      const byD = new Map<string, LineFact[]>();
      facts.forEach((x) => {
        const arr = byD.get(x.date);
        if (arr) arr.push(x);
        else byD.set(x.date, [x]);
      });
      rows = Array.from(byD.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([d, ls]) => ({ date: fmtDate(d, '/'), ...calcM(ls) }));
    } else if (repId === 'stock') {
      cols = [
        { k: 'code', h: 'Code', t: 'num' },
        { k: 'name', h: 'Item Name' },
        { k: 'company', h: 'Company' },
        { k: 'qty', h: 'Qty', t: 'num' },
        { k: 'sale', h: 'Sale Amount', t: 'money' },
        { k: 'cost', h: 'Cost Amount', t: 'money' },
        { k: 'profit', h: 'Profit', t: 'money' },
        { k: 'pct', h: 'Profit%', t: 'pct' },
      ];
      const byC = new Map<number, LineFact[]>();
      facts.forEach((x) => {
        const arr = byC.get(x.code);
        if (arr) arr.push(x);
        else byC.set(x.code, [x]);
      });
      rows = Array.from(byC.values()).map((ls) => ({
        code: ls[0].code,
        name: ls[0].name,
        company: ls[0].company,
        ...calcM(ls),
      }));
    } else {
      const kField: keyof LineFact =
        repId === 'itemtown' ? 'town' : (repId as keyof LineFact);
      const labelTitle =
        repId === 'customer'
          ? 'Customer'
          : repId === 'town' || repId === 'itemtown'
            ? 'Town'
            : repId === 'sm'
              ? 'Salesman'
              : repId === 'company'
                ? 'Company'
                : 'Group';
      const byG = new Map<string, LineFact[]>();
      facts.forEach((x) => {
        const k = String(x[kField] || '(None)');
        const arr = byG.get(k);
        if (arr) arr.push(x);
        else byG.set(k, [x]);
      });

      if (repId === 'itemtown' || view === 'detail') {
        cols = [
          { k: 'code', h: 'Code', t: 'num' },
          { k: 'name', h: 'Item Name' },
          { k: 'qty', h: 'Qty', t: 'num' },
          { k: 'sale', h: 'Sale', t: 'money' },
          { k: 'cost', h: 'Cost', t: 'money' },
          { k: 'profit', h: 'Profit', t: 'money' },
          { k: 'pct', h: 'Profit%', t: 'pct' },
        ];
        Array.from(byG.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .forEach(([gk, ls]) => {
            const gm = calcM(ls);
            rows.push({ _hdr: true, text: `${labelTitle}: ${gk} (${gm.bills} bills)` });
            const byItem = new Map<number, LineFact[]>();
            ls.forEach((x) => {
              const arr = byItem.get(x.code);
              if (arr) arr.push(x);
              else byItem.set(x.code, [x]);
            });
            Array.from(byItem.values()).forEach((ils) => {
              rows.push({ code: ils[0].code, name: ils[0].name, ...calcM(ils) });
            });
            rows.push({ _sub: true, name: `Total ${gk}`, ...gm });
          });
      } else {
        cols = [
          { k: 'label', h: labelTitle },
          { k: 'bills', h: 'Bills', t: 'num' },
          { k: 'qty', h: 'Qty', t: 'num' },
          { k: 'sale', h: 'Sale Amount', t: 'money' },
          { k: 'cost', h: 'Cost Amount', t: 'money' },
          { k: 'profit', h: 'Profit', t: 'money' },
          { k: 'pct', h: 'Profit%', t: 'pct' },
        ];
        rows = Array.from(byG.entries()).map(([gk, ls]) => ({ label: gk, ...calcM(ls) }));
      }
    }

    if (rows.length > 0 && !rows.some((r) => r._hdr)) {
      rows.sort((a, b) => {
        if (sortBy === 'sale') return Number(b.sale || 0) - Number(a.sale || 0);
        if (sortBy === 'profit') return Number(b.profit || 0) - Number(a.profit || 0);
        if (sortBy === 'pct') return Number(b.pct || 0) - Number(a.pct || 0);
        return String(a[cols[0].k] || '').localeCompare(String(b[cols[0].k] || ''));
      });
    }

    return { cols, rows, tot };
  }, [repId, view, sortBy, facts]);

  const fmtCell = (c: { k: string; t?: string }, v: unknown) => {
    if (v === undefined || v === null || v === '') return '';
    if (c.t === 'money') return fmtM(Number(v));
    if (c.t === 'pct') return `${round2(Number(v)).toFixed(2)}%`;
    if (c.t === 'num') return fmtQty(Number(v));
    return String(v);
  };

  const handlePrint = () => {
    const html = buildReportHtml({
      title: repDef.title,
      heading: repDef.title,
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Net Sale: ${fmtM(built.tot.sale)} · Profit: ${fmtM(built.tot.profit)} (${built.tot.pct.toFixed(2)}%) · Printed by ${curName()}`,
      theadHtml:
        '<tr>' + built.cols.map((c) => `<th${c.t ? ' class="n"' : ''}>${esc(c.h)}</th>`).join('') + '</tr>',
      tbodyHtml: built.rows
        .map((r) => {
          if (r._hdr) return `<tr class="r-hdr"><td colspan="${built.cols.length}">${esc(String(r.text || ''))}</td></tr>`;
          return (
            `<tr${r._sub ? ' class="r-sub"' : ''}>` +
            built.cols.map((c) => `<td${c.t ? ' class="n"' : ''}>${esc(fmtCell(c, r[c.k]))}</td>`).join('') +
            '</tr>'
          );
        })
        .join(''),
      landscape: built.cols.length > 8,
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <label>
          Report{' '}
          <select value={repId} onChange={(e) => setRepId(e.target.value)}>
            {PLS_REPORTS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.no} · {r.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          View{' '}
          <select value={view} onChange={(e) => setView(e.target.value as 'summary' | 'detail')}>
            <option value="summary">Summary</option>
            <option value="detail">Detail (Items Under)</option>
          </select>
        </label>
        <label>
          Sort{' '}
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
            <option value="profit">Profit</option>
            <option value="sale">Sale</option>
            <option value="pct">Profit %</option>
            <option value="name">Name</option>
          </select>
        </label>
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <span className="sp" />
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
        <button
          type="button"
          className="wbtn sm"
          onClick={() =>
            downloadCsv(`PLS_${repId}_${todayISO()}.csv`, [
              built.cols.map((c) => c.h),
              ...built.rows.filter((r) => !r._hdr).map((r) => built.cols.map((c) => r[c.k] ?? '')),
            ])
          }
        >
          CSV
        </button>
      </div>

      <div className="il-bar r-f">
        <select value={company} onChange={(e) => setCompany(e.target.value)}>
          <option value="">All Companies</option>
          {lists.company.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">All Groups</option>
          {lists.group.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search code, item, customer, town, salesman..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      <div className="r-head">
        <b className="r-title">{repDef.title}</b>
        <span className="r-note">
          Sale: <b>{fmtM(built.tot.sale)}</b> · Cost: <b>{fmtM(built.tot.cost)}</b> · Profit:{' '}
          <b className={built.tot.profit < 0 ? 'neg' : 'pos'}>
            {fmtM(built.tot.profit)} ({built.tot.pct.toFixed(2)}%)
          </b>
        </span>
      </div>

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            <tr>
              {built.cols.map((c) => (
                <th key={c.k} className={c.t ? 'n' : ''}>
                  {c.h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {built.rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={built.cols.length}>No sales found for Profit &amp; Loss.</td>
              </tr>
            ) : (
              built.rows.map((r, i) => {
                if (r._hdr) {
                  return (
                    <tr key={i} className="r-hdr">
                      <td colSpan={built.cols.length}>{String(r.text || '')}</td>
                    </tr>
                  );
                }
                return (
                  <tr key={i} className={r._sub ? 'r-sub' : ''}>
                    {built.cols.map((c) => (
                      <td
                        key={c.k}
                        className={`${c.t ? 'n' : ''} ${
                          c.k === 'profit' && Number(r[c.k] || 0) < 0 ? 'neg' : ''
                        }`}
                      >
                        {fmtCell(c, r[c.k])}
                      </td>
                    ))}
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
