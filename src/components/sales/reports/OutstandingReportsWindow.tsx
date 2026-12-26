import React, { useEffect, useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import { COUNTER_BOOKED_BY, OR_REPORTS } from '../../../constants/storeConfig';
import type { Customer, PosWindow } from '../../../types/pos';
import { esc, fmtDate, fmtM, round2, sameText, toNum, todayISO } from '../../../utils/format';
import { CASH_KEY, computeCustomerEntries, retailCust, retailOwn } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { buildReportHtml, downloadCsv } from '../../../utils/reportExport';

export interface OutstandingReportsProps {
  reportId?: string;
}

const orTown = (c: Customer) => (c.town || '').trim() || '(No Town)';
const orSm = (n?: string) => (!n || n === COUNTER_BOOKED_BY ? '(No Salesman)' : n);
const orDays = (a: string, b: string) =>
  Math.round((Date.parse(b + 'T00:00:00') - Date.parse(a + 'T00:00:00')) / 864e5);

export const OutstandingReportsWindow: React.FC<{
  win: PosWindow;
  props?: OutstandingReportsProps;
}> = ({ win, props }) => {
  const {
    customers,
    bills,
    receipts,
    custNotes,
    billPays,
    recTargets,
    setRecTargets,
    custBalance,
    dbTx,
    registerWinHandlers,
    curName,
    prn,
  } = usePos();

  const t = todayISO();
  const [repId, setRepId] = useState(props?.reportId || OR_REPORTS[0].id);

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setReport: (id: string) => setRepId(id),
      },
    });
  }, [win.id, registerWinHandlers]);
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [month, setMonth] = useState(t.slice(0, 7));
  const [townFilter, setTownFilter] = useState('');
  const [smFilter, setSmFilter] = useState('');
  const [minBalText, setMinBalText] = useState('0');
  const [q, setQ] = useState('');

  const repDef = OR_REPORTS.find((r) => r.id === repId) || OR_REPORTS[0];
  const pool = useMemo(() => customers.filter((c) => c.key !== CASH_KEY), [customers]);

  const towns = useMemo(
    () => Array.from(new Set(pool.map(orTown))).sort((a, b) => a.localeCompare(b)),
    [pool],
  );
  const salesmen = useMemo(
    () => Array.from(new Set(pool.map((c) => (c.salesman || '').trim()).filter(Boolean))).sort(),
    [pool],
  );

  const recoveries = useMemo(() => {
    const out: { date: string; key: string; name: string; amt: number }[] = [];
    const byNo = new Map(bills.map((b) => [b.no, b]));
    const fDt = repId === 'target' ? `${month}-01` : from || '0000-00-00';
    const tDt = repId === 'target' ? `${month}-31` : to || '9999-99-99';

    receipts.forEach((v) => {
      if (v.date < fDt || v.date > tDt) return;
      v.lines.forEach((l) => out.push({ date: v.date, key: l.key, name: l.name, amt: +l.amount || 0 }));
    });
    billPays.forEach((p) => {
      const b = byNo.get(p.no);
      if (!b || b.kind !== 'retail' || b.isReturn || !retailOwn(b, customers) || p.date < fDt || p.date > tDt) return;
      out.push({ date: p.date, key: retailCust(b), name: b.name || '', amt: +p.amount || 0 });
    });
    return out;
  }, [bills, customers, receipts, billPays, repId, month, from, to]);

  const orAging = (c: Customer, asOn: string) => {
    const ents = computeCustomerEntries(c.key, bills, billPays, receipts, custNotes).filter((e) => e.date <= asOn);
    const op = toNum(c.opening) || 0;
    let bal = op;
    ents.forEach((e) => {
      bal += e.dr - e.cr;
    });
    bal = round2(bal);
    const buckets = [0, 0, 0, 0];
    if (bal <= 0.004) return { bal, b: buckets };
    const debits: { date: string; amt: number }[] = [];
    if (op > 0) debits.push({ date: c.createdOn || ents[0]?.date || asOn, amt: op });
    ents.forEach((e) => {
      if (e.dr > 0) debits.push({ date: e.date, amt: e.dr });
    });
    let left = bal;
    for (let i = debits.length - 1; i >= 0 && left > 0.004; i--) {
      const take = Math.min(left, debits[i].amt);
      const age = Math.max(0, orDays(debits[i].date, asOn));
      left = round2(left - take);
      buckets[age <= 30 ? 0 : age <= 60 ? 1 : age <= 90 ? 2 : 3] += take;
    }
    if (left > 0.004) buckets[3] += left;
    return { bal, b: buckets.map(round2) };
  };

  const built = useMemo(() => {
    const minB = toNum(minBalText) || 0;
    const term = q.trim().toLowerCase();
    const filteredPool = pool.filter(
      (c) =>
        (!townFilter || orTown(c).toLowerCase() === townFilter.toLowerCase()) &&
        (!smFilter || sameText(c.salesman, smFilter)) &&
        (!term || [c.name, c.person, c.tel, c.address, c.town].join(' ').toLowerCase().includes(term)),
    );

    interface Col {
      k: string;
      h: string;
      t?: 'int' | 'money' | 'pct' | 'date';
      sum?: boolean;
      input?: boolean;
    }

    let cols: Col[] = [];
    let rows: Record<string, unknown>[] = [];

    if (repId === 'all' || repId === 'whole' || repId === 'retail') {
      cols = [
        { k: 'sr', h: '#', t: 'int' },
        { k: 'name', h: 'Customer' },
        { k: 'town', h: 'Town' },
        { k: 'type', h: 'Type' },
        { k: 'sm', h: 'Salesman' },
        { k: 'tel', h: 'Phone' },
        { k: 'bal', h: 'Outstanding', t: 'money', sum: true },
      ];
      rows = filteredPool
        .filter((c) =>
          repId === 'whole'
            ? /whole/i.test(c.custType || '')
            : repId === 'retail'
              ? /retail/i.test(c.custType || '')
              : true,
        )
        .map((c) => ({
          name: c.name,
          town: orTown(c),
          type: c.custType || '',
          sm: orSm(c.salesman),
          tel: c.tel || '',
          bal: custBalance(c.name),
        }))
        .filter((r) => r.bal > 0.004 && r.bal >= minB)
        .sort((a, b) => b.bal - a.bal || a.name.localeCompare(b.name));
    } else if (repId === 'cust') {
      cols = [
        { k: 'sr', h: '#', t: 'int' },
        { k: 'name', h: 'Customer' },
        { k: 'town', h: 'Town' },
        { k: 'open', h: 'Opening', t: 'money', sum: true },
        { k: 'dr', h: 'Debit', t: 'money', sum: true },
        { k: 'cr', h: 'Credit', t: 'money', sum: true },
        { k: 'bal', h: 'Outstanding', t: 'money', sum: true },
      ];
      filteredPool.forEach((c) => {
        let open = toNum(c.opening) || 0;
        let dr = 0;
        let cr = 0;
        computeCustomerEntries(c.key, bills, billPays, receipts, custNotes).forEach((e) => {
          if (from && e.date < from) open += e.dr - e.cr;
          else if (!to || e.date <= to) {
            dr += e.dr;
            cr += e.cr;
          }
        });
        const bal = round2(open + dr - cr);
        if (bal > 0.004 && bal >= minB) {
          rows.push({ name: c.name, town: orTown(c), open: round2(open), dr: round2(dr), cr: round2(cr), bal });
        }
      });
      rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    } else if (repId === 'area') {
      cols = [
        { k: 'sr', h: '#', t: 'int' },
        { k: 'name', h: 'Customer' },
        { k: 'type', h: 'Type' },
        { k: 'sm', h: 'Salesman' },
        { k: 'tel', h: 'Phone' },
        { k: 'bal', h: 'Outstanding', t: 'money', sum: true },
      ];
      const g = new Map<string, { t: string; rows: Record<string, unknown>[] }>();
      filteredPool.forEach((c) => {
        const bal = custBalance(c.name);
        if (bal <= 0.004 || bal < minB) return;
        const tn = orTown(c);
        const k = tn.toLowerCase();
        const cur = g.get(k) || { t: tn, rows: [] };
        cur.rows.push({ name: c.name, type: c.custType || '', sm: orSm(c.salesman), tel: c.tel || '', bal });
        g.set(k, cur);
      });
      let sr = 0;
      Array.from(g.values())
        .sort((a, b) => a.t.localeCompare(b.t))
        .forEach((grp) => {
          grp.rows.sort((a, b) => Number(b.bal) - Number(a.bal));
          rows.push({ _hdr: true, text: `${grp.t} · ${grp.rows.length} customers` });
          grp.rows.forEach((r) => {
            r.sr = ++sr;
            rows.push(r);
          });
          const subBal = round2(grp.rows.reduce((s, r) => s + Number(r.bal), 0));
          rows.push({ _sub: true, name: `Total ${grp.t}`, bal: subBal });
        });
    } else if ('bucket' in repDef && repDef.bucket != null) {
      const bIdx = repDef.bucket;
      cols = [
        { k: 'sr', h: '#', t: 'int' },
        { k: 'name', h: 'Customer' },
        { k: 'town', h: 'Town' },
        { k: 'tel', h: 'Phone' },
        { k: 'b0', h: '0–30 Days', t: 'money', sum: true },
        { k: 'b1', h: '31–60 Days', t: 'money', sum: true },
        { k: 'b2', h: '61–90 Days', t: 'money', sum: true },
        { k: 'b3', h: 'Above 90', t: 'money', sum: true },
        { k: 'bal', h: 'Total', t: 'money', sum: true },
      ];
      filteredPool.forEach((c) => {
        if (custBalance(c.name) <= 0.004) return;
        const a = orAging(c, t);
        const amt = Number(a.b[bIdx] || 0);
        if (amt > 0.004 && amt >= minB) {
          rows.push({
            name: c.name,
            town: orTown(c),
            tel: c.tel || '',
            b0: a.b[0],
            b1: a.b[1],
            b2: a.b[2],
            b3: a.b[3],
            bal: a.bal,
            _k: amt,
          });
        }
      });
      rows.sort((a, b) => Number(b._k) - Number(a._k));
    } else if (repId === 'limit') {
      cols = [
        { k: 'sr', h: '#', t: 'int' },
        { k: 'name', h: 'Customer' },
        { k: 'town', h: 'Town' },
        { k: 'tel', h: 'Phone' },
        { k: 'lim', h: 'Credit Limit', t: 'money', sum: true },
        { k: 'bal', h: 'Outstanding', t: 'money', sum: true },
        { k: 'ex', h: 'Excess', t: 'money', sum: true },
      ];
      filteredPool.forEach((c) => {
        const lim = toNum(c.creditLimit) || 0;
        const bal = custBalance(c.name);
        if (lim > 0 && bal > lim + 0.004) {
          rows.push({ name: c.name, town: orTown(c), tel: c.tel || '', lim, bal, ex: round2(bal - lim) });
        }
      });
      rows.sort((a, b) => Number(b.ex) - Number(a.ex));
    } else if (repId === 'rec' || repId === 'daily' || repId === 'monthly') {
      const cm = new Map(customers.map((c) => [c.key, c]));
      if (repId === 'rec') {
        cols = [
          { k: 'sr', h: '#', t: 'int' },
          { k: 'name', h: 'Customer' },
          { k: 'town', h: 'Town' },
          { k: 'sm', h: 'Salesman' },
          { k: 'cnt', h: 'Receipts', t: 'int', sum: true },
          { k: 'amt', h: 'Recovered', t: 'money', sum: true },
          { k: 'last', h: 'Last Date', t: 'date' },
          { k: 'bal', h: 'Outstanding Now', t: 'money', sum: true },
        ];
        const g = new Map<string, Record<string, unknown>>();
        recoveries.forEach((x) => {
          const c = cm.get(x.key);
          const cur = g.get(x.key) || {
            name: c?.name || x.name,
            town: c ? orTown(c) : '',
            sm: c ? orSm(c.salesman) : '',
            cnt: 0,
            amt: 0,
            last: '',
            bal: c ? custBalance(c.name) : 0,
          };
          cur.cnt = Number(cur.cnt) + 1;
          cur.amt = round2(Number(cur.amt) + x.amt);
          if (x.date > String(cur.last)) cur.last = x.date;
          g.set(x.key, cur);
        });
        rows = Array.from(g.values()).sort((a, b) => Number(b.amt) - Number(a.amt));
      } else {
        const daily = repId === 'daily';
        cols = [
          { k: 'sr', h: '#', t: 'int' },
          { k: 'label', h: daily ? 'Date' : 'Month' },
          { k: 'cnt', h: 'Receipts', t: 'int', sum: true },
          { k: 'cus', h: 'Customers', t: 'int' },
          { k: 'amt', h: 'Recovered', t: 'money', sum: true },
        ];
        const g = new Map<string, { k: string; cnt: number; amt: number; keys: Set<string> }>();
        recoveries.forEach((x) => {
          const k = daily ? x.date : x.date.slice(0, 7);
          const cur = g.get(k) || { k, cnt: 0, amt: 0, keys: new Set() };
          cur.cnt++;
          cur.amt = round2(cur.amt + x.amt);
          cur.keys.add(x.key);
          g.set(k, cur);
        });
        rows = Array.from(g.values())
          .sort((a, b) => a.k.localeCompare(b.k))
          .map((r) => ({
            label: daily ? fmtDate(r.k, '/') : r.k,
            cnt: r.cnt,
            cus: r.keys.size,
            amt: r.amt,
          }));
      }
    } else if (repId === 'target') {
      cols = [
        { k: 'sr', h: '#', t: 'int' },
        { k: 'sm', h: 'Salesman' },
        { k: 'cus', h: 'Customers', t: 'int', sum: true },
        { k: 'target', h: 'Target', t: 'money', sum: true, input: true },
        { k: 'amt', h: 'Recovered', t: 'money', sum: true },
        { k: 'pct', h: 'Achieved %', t: 'pct' },
        { k: 'short', h: 'Shortfall', t: 'money', sum: true },
        { k: 'bal', h: 'Outstanding Now', t: 'money', sum: true },
      ];
      const cm = new Map(customers.map((c) => [c.key, c]));
      const g = new Map<string, { s: string; cus: number; amt: number; bal: number }>();
      pool.forEach((c) => {
        const s = (c.salesman || '').trim() === COUNTER_BOOKED_BY ? '' : (c.salesman || '').trim();
        if (smFilter && !sameText(c.salesman, smFilter)) return;
        const k = s.toLowerCase();
        const cur = g.get(k) || { s, cus: 0, amt: 0, bal: 0 };
        cur.cus++;
        cur.bal = round2(cur.bal + Math.max(0, custBalance(c.name)));
        g.set(k, cur);
      });
      recoveries.forEach((x) => {
        const c = cm.get(x.key);
        if (!c) return;
        const s = (c.salesman || '').trim() === COUNTER_BOOKED_BY ? '' : (c.salesman || '').trim();
        const cur = g.get(s.toLowerCase());
        if (cur) cur.amt = round2(cur.amt + x.amt);
      });
      const tg = recTargets[month] || {};
      rows = Array.from(g.values())
        .sort((a, b) => a.s.localeCompare(b.s))
        .map((r) => {
          const target = toNum(tg[r.s]) || 0;
          return {
            sm: orSm(r.s),
            smKey: r.s,
            cus: r.cus,
            target,
            amt: r.amt,
            pct: target > 0 ? (r.amt / target) * 100 : '',
            short: round2(Math.max(0, target - r.amt)),
            bal: r.bal,
          };
        });
    }

    if (repId !== 'area') {
      rows.forEach((r, i) => {
        r.sr = i + 1;
      });
    }
    return { cols, rows };
  }, [repId, repDef, pool, customers, bills, receipts, custNotes, recoveries, recTargets, month, townFilter, smFilter, minBalText, q, from, to, t, custBalance]);

  const updateTarget = async (smKey: string, val: number) => {
    const next = {
      ...recTargets,
      [month]: { ...(recTargets[month] || {}), [smKey]: round2(Math.max(0, val)) },
    };
    setRecTargets(next);
    await dbTx([{ store: 'meta', op: 'put', key: 'rectargets', value: next }]);
  };

  const fmtCell = (c: { k: string; t?: string }, v: unknown) => {
    if (v === null || v === undefined || v === '') return '';
    if (c.t === 'money') return fmtM(Number(v));
    if (c.t === 'pct') return `${round2(Number(v)).toFixed(2)}%`;
    if (c.t === 'date') return fmtDate(String(v), '/');
    return String(v);
  };

  const handlePrint = () => {
    const html = buildReportHtml({
      title: repDef.title,
      heading: `${repDef.no}. ${repDef.title}`,
      subline: `As on ${fmtDate(t, '/')} · Printed by ${curName()}`,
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
      landscape: built.cols.length > 7,
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <label>
          Report{' '}
          <select value={repId} onChange={(e) => setRepId(e.target.value)}>
            {OR_REPORTS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.no}. {r.title}
              </option>
            ))}
          </select>
        </label>
        {repId === 'target' ? (
          <label>
            Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
        ) : (
          <>
            <label>
              From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </>
        )}
        <select value={townFilter} onChange={(e) => setTownFilter(e.target.value)}>
          <option value="">All Towns</option>
          {towns.map((tn) => (
            <option key={tn} value={tn}>
              {tn}
            </option>
          ))}
        </select>
        <select value={smFilter} onChange={(e) => setSmFilter(e.target.value)}>
          <option value="">All Salesmen</option>
          {salesmen.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <label>
          Min Bal{' '}
          <input
            type="number"
            style={{ width: 75 }}
            value={minBalText}
            onChange={(e) => setMinBalText(e.target.value)}
          />
        </label>
        <input
          type="search"
          className="il-q"
          placeholder="Search customer, town, phone..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="sp" />
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
        <button
          type="button"
          className="wbtn sm"
          onClick={() =>
            downloadCsv(`Outstanding_${repId}_${t}.csv`, [
              built.cols.map((c) => c.h),
              ...built.rows.filter((r) => !r._hdr).map((r) => built.cols.map((c) => r[c.k] ?? '')),
            ])
          }
        >
          CSV
        </button>
      </div>

      <div className="r-head">
        <b className="r-title">
          {repDef.no}. {repDef.title}
        </b>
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
                <td colSpan={built.cols.length}>Nothing to show for these filters.</td>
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
                    {built.cols.map((c) => {
                      if (c.input && !r._sub) {
                        return (
                          <td key={c.k} className="n">
                            <input
                              type="number"
                              style={{ width: 95, textAlign: 'right' }}
                              value={Number(r[c.k] || 0)}
                              onChange={(e) =>
                                void updateTarget(String(r.smKey || ''), toNum(e.target.value) || 0)
                              }
                            />
                          </td>
                        );
                      }
                      return (
                        <td key={c.k} className={c.t ? 'n' : ''}>
                          {fmtCell(c, r[c.k])}
                        </td>
                      );
                    })}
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
