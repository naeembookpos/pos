import React, { useEffect, useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Bill, CustReceipt, PosWindow } from '../../types/pos';
import { balText, esc, fmtDate, fmtM, todayISO } from '../../utils/format';
import { billHTML, receiptHTML } from '../../utils/billTemplates';
import { CASH_KEY, computeCustomerEntries } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { buildReportHtml } from '../../utils/reportExport';

export interface CustomerLedgerProps {
  custKey?: string;
}

export const CustomerLedgerWindow: React.FC<{
  win: PosWindow;
  props?: CustomerLedgerProps;
}> = ({ win, props }) => {
  const {
    customers,
    bills,
    billPays,
    receipts,
    custNotes,
    findCustomer,
    billTemplateCtx,
    openDocViewer,
    registerWinHandlers,
    curName,
    prn,
  } = usePos();

  const sortedCusts = useMemo(
    () =>
      customers
        .filter((c) => c.key !== CASH_KEY)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name)),
    [customers],
  );

  const [cKey, setCKey] = useState(props?.custKey || sortedCusts[0]?.key || '');

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setCustomer: (key: string) => setCKey(key),
      },
    });
  }, [win.id, registerWinHandlers]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayISO());

  const cust = findCustomer(cKey);

  const ledger = useMemo(() => {
    if (!cust) return { opening: 0, rows: [] as (ReturnType<typeof computeCustomerEntries>[number] & { bal: number })[], closing: 0 };
    const all = computeCustomerEntries(cust.key, bills, billPays, receipts, custNotes);
    let opening = Number(cust.opening || 0);
    let bal = opening;
    let closing = opening;
    const rows: (typeof all[number] & { bal: number })[] = [];
    all.forEach((e) => {
      bal = Math.round((bal + e.dr - e.cr) * 100) / 100;
      if (from && e.date < from) {
        opening = bal;
        closing = bal;
        return;
      }
      if (to && e.date > to) return;
      closing = bal;
      rows.push({ ...e, bal });
    });
    return { opening, rows, closing };
  }, [cust, bills, billPays, receipts, custNotes, from, to]);

  const handleOpenRow = (r: (typeof ledger.rows)[number]) => {
    if (r.bill) {
      const b = r.bill as Bill;
      openDocViewer({
        title: `Bill # ${b.no}`,
        html: billHTML(b, billTemplateCtx),
        printKind: 'thermal',
        bill: b,
      });
    } else if (r.voucher) {
      const v = r.voucher as CustReceipt;
      openDocViewer({
        title: `Voucher # ${v.no}`,
        html: receiptHTML(v),
        printKind: 'doc',
      });
    }
  };

  const handlePrint = () => {
    if (!cust) return;
    const html = buildReportHtml({
      title: `Customer Ledger — ${cust.name}`,
      heading: `Customer Ledger: ${cust.name}${cust.town ? ` (${cust.town})` : ''}`,
      subline: `Opening: ${balText(ledger.opening)} · Closing: ${balText(ledger.closing)} · Printed by ${curName()}`,
      theadHtml:
        '<tr><th>Date</th><th>Ref#</th><th>Particulars</th><th class="n">Debit</th><th class="n">Credit</th><th class="n">Balance</th></tr>',
      tbodyHtml: ledger.rows
        .map(
          (r) =>
            `<tr><td>${fmtDate(r.date, '/')}</td><td>${esc(r.ref)}</td><td>${esc(r.desc)}</td>` +
            `<td class="n">${r.dr ? fmtM(r.dr) : ''}</td><td class="n">${r.cr ? fmtM(r.cr) : ''}</td>` +
            `<td class="n">${esc(balText(r.bal))}</td></tr>`,
        )
        .join(''),
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <label>
          Customer{' '}
          <select value={cKey} onChange={(e) => setCKey(e.target.value)}>
            {sortedCusts.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
                {c.town ? ` (${c.town})` : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <span className="sp" />
        <button type="button" className="wbtn sm" disabled={!cust} onClick={handlePrint}>
          Print Ledger
        </button>
      </div>

      {cust && (
        <div className="r-head">
          <b className="r-title">
            {cust.name}
            {cust.town ? ` (${cust.town})` : ''}
          </b>
          <span className="r-note">
            Opening: {balText(ledger.opening)} · Closing Balance: <b>{balText(ledger.closing)}</b>
          </span>
        </div>
      )}

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            <tr>
              <th style={{ width: 95 }}>Date</th>
              <th style={{ width: 110 }}>Doc#</th>
              <th>Description / Particulars</th>
              <th className="n" style={{ width: 110 }}>
                Debit (Sale)
              </th>
              <th className="n" style={{ width: 110 }}>
                Credit (Rec/Ret)
              </th>
              <th className="n" style={{ width: 120 }}>
                Balance
              </th>
            </tr>
          </thead>
          <tbody>
            {ledger.rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={6}>No ledger transactions in this period.</td>
              </tr>
            ) : (
              ledger.rows.map((r, i) => (
                <tr key={i} onDoubleClick={() => handleOpenRow(r)}>
                  <td>{fmtDate(r.date, '/')}</td>
                  <td>{r.ref}</td>
                  <td>{r.desc}</td>
                  <td className="n">{r.dr ? fmtM(r.dr) : ''}</td>
                  <td className="n">{r.cr ? fmtM(r.cr) : ''}</td>
                  <td className="n">{balText(r.bal)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
