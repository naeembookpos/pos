import React, { useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import type { Bill, PosWindow } from '../../../types/pos';
import { balText, esc, fmtDate, fmtM, todayISO } from '../../../utils/format';
import { billHTML } from '../../../utils/billTemplates';
import { billTypeLabel, CASH_KEY, computeCustomerEntries } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { buildReportHtml } from '../../../utils/reportExport';

export interface CustomerDetailReportsProps {
  mode?: 'activity' | 'bills' | 'balances';
}

export const CustomerDetailReportsWindow: React.FC<{
  win: PosWindow;
  props?: CustomerDetailReportsProps;
}> = ({ props }) => {
  const {
    customers,
    bills,
    billPays,
    receipts,
    custNotes,
    custBalance,
    billTemplateCtx,
    openDocViewer,
    curName,
    prn,
  } = usePos();
  const t = todayISO();

  const [mode, setMode] = useState<'activity' | 'bills' | 'balances'>(props?.mode || 'activity');
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [town, setTown] = useState('');
  const [q, setQ] = useState('');

  const towns = useMemo(
    () => Array.from(new Set(customers.map((c) => c.town || '').filter(Boolean))).sort(),
    [customers],
  );

  const activityRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return customers
      .filter((c) => c.key !== CASH_KEY && (!town || (c.town || '') === town))
      .filter((c) => !s || `${c.name} ${c.town || ''} ${c.tel || ''}`.toLowerCase().includes(s))
      .map((c) => {
        const ents = computeCustomerEntries(c.key, bills, billPays, receipts, custNotes);
        let open = Number(c.opening || 0);
        let dr = 0;
        let cr = 0;
        ents.forEach((e) => {
          if (from && e.date < from) {
            open += e.dr - e.cr;
            return;
          }
          if (to && e.date > to) return;
          dr += e.dr;
          cr += e.cr;
        });
        return {
          name: c.name,
          town: c.town || '',
          tel: c.tel || '',
          open: round2(open),
          dr: round2(dr),
          cr: round2(cr),
          closing: round2(open + dr - cr),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [customers, bills, billPays, receipts, custNotes, town, q, from, to]);

  const billRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return bills
      .filter((b) => {
        if ((from && b.date < from) || (to && b.date > to)) return false;
        const cname = b.customer || b.name || '';
        if (town && (b.town || '') !== town) return false;
        if (s && !`${b.no} ${cname}`.toLowerCase().includes(s)) return false;
        return true;
      })
      .slice()
      .sort((a, b) => b.no - a.no);
  }, [bills, from, to, town, q]);

  const handlePrint = () => {
    const title =
      mode === 'activity'
        ? 'Customer Transaction Activity'
        : mode === 'bills'
          ? 'Customer Bill Detail'
          : 'Customer Balances';
    const theadHtml =
      mode === 'bills'
        ? '<tr><th>Bill#</th><th>Date</th><th>Type</th><th>Customer</th><th>Town</th><th class="n">Net Amount</th></tr>'
        : '<tr><th>Customer</th><th>Town</th><th>Phone</th><th class="n">Opening</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Balance</th></tr>';
    const tbodyHtml =
      mode === 'bills'
        ? billRows
            .map(
              (b) =>
                `<tr><td>${b.no}</td><td>${fmtDate(b.date, '/')}</td><td>${esc(billTypeLabel(b))}</td><td>${esc(b.customer || b.name || '')}</td><td>${esc(b.town || '')}</td><td class="n">${fmtM(b.net)}</td></tr>`,
            )
            .join('')
        : activityRows
            .filter((r) => mode !== 'balances' || r.closing !== 0)
            .map(
              (r) =>
                `<tr><td>${esc(r.name)}</td><td>${esc(r.town)}</td><td>${esc(r.tel)}</td><td class="n">${fmtM(r.open)}</td><td class="n">${fmtM(r.dr)}</td><td class="n">${fmtM(r.cr)}</td><td class="n">${esc(balText(r.closing))}</td></tr>`,
            )
            .join('');
    const html = buildReportHtml({
      title,
      heading: title,
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Printed by ${curName()}`,
      theadHtml,
      tbodyHtml,
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
          <option value="activity">Customer Transaction Activity</option>
          <option value="bills">Customer Bill Detail</option>
          <option value="balances">Customer Balances</option>
        </select>
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <select value={town} onChange={(e) => setTown(e.target.value)}>
          <option value="">All Towns</option>
          {towns.map((tn) => (
            <option key={tn} value={tn}>
              {tn}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search customer..."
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
            {mode === 'bills' ? (
              <tr>
                <th>Bill#</th>
                <th>Date</th>
                <th>Type</th>
                <th>Customer</th>
                <th>Town</th>
                <th className="n">Amount</th>
              </tr>
            ) : (
              <tr>
                <th>Customer</th>
                <th>Town</th>
                <th>Phone</th>
                <th className="n">Opening</th>
                <th className="n">Debit (Sales)</th>
                <th className="n">Credit (Rec/Ret)</th>
                <th className="n">Closing Balance</th>
              </tr>
            )}
          </thead>
          <tbody>
            {mode === 'bills' ? (
              billRows.slice(0, 500).map((b: Bill) => (
                <tr
                  key={b.no}
                  onDoubleClick={() =>
                    openDocViewer({
                      title: `Bill # ${b.no}`,
                      html: billHTML(b, billTemplateCtx),
                      printKind: 'thermal',
                      bill: b,
                    })
                  }
                >
                  <td>{b.no}</td>
                  <td>{fmtDate(b.date, '/')}</td>
                  <td>{billTypeLabel(b)}</td>
                  <td>{b.customer || b.name || ''}</td>
                  <td>{b.town || ''}</td>
                  <td className={`n ${b.isReturn ? 'neg' : ''}`}>{fmtM(b.net)}</td>
                </tr>
              ))
            ) : (
              activityRows
                .filter((r) => mode !== 'balances' || Math.abs(custBalance(r.name)) > 0.004)
                .map((r) => (
                  <tr key={r.name}>
                    <td>{r.name}</td>
                    <td>{r.town}</td>
                    <td>{r.tel}</td>
                    <td className="n">{fmtM(r.open)}</td>
                    <td className="n">{fmtM(r.dr)}</td>
                    <td className="n">{fmtM(r.cr)}</td>
                    <td className="n">
                      <b>{balText(r.closing)}</b>
                    </td>
                  </tr>
                ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
