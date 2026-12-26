import React, { useEffect, useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow } from '../../types/pos';
import { balText, esc, fmtDate, fmtM, todayISO } from '../../utils/format';
import { paymentHTML, purchaseHTML } from '../../utils/billTemplates';
import { computeSupplierEntries, GENERAL_KEY } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { buildReportHtml } from '../../utils/reportExport';

export interface SupplierLedgerProps {
  supKey?: string;
}

export const SupplierLedgerWindow: React.FC<{
  win: PosWindow;
  props?: SupplierLedgerProps;
}> = ({ win, props }) => {
  const {
    suppliers,
    purchases,
    payments,
    notes,
    findSupplier,
    billTemplateCtx,
    openDocViewer,
    registerWinHandlers,
    curName,
    prn,
  } = usePos();

  const sortedSups = useMemo(
    () => suppliers.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [suppliers],
  );
  const [supKey, setSupKey] = useState(
    props?.supKey || sortedSups.find((s) => s.key !== GENERAL_KEY)?.key || sortedSups[0]?.key || '',
  );

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setSupplier: (key: string) => setSupKey(key),
      },
    });
  }, [win.id, registerWinHandlers]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(todayISO());

  const sup = findSupplier(supKey);
  const ledger = useMemo(() => {
    if (!sup) return { opening: 0, rows: [] as (ReturnType<typeof computeSupplierEntries>[number] & { bal: number })[], closing: 0 };
    const all = computeSupplierEntries(sup.key, suppliers, purchases, payments, notes);
    let opening = Number(sup.opening || 0);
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
  }, [sup, suppliers, purchases, payments, notes, from, to]);

  const handleRowOpen = (r: (typeof ledger.rows)[number]) => {
    if (r.type.startsWith('Purchase')) {
      const p = purchases.find((x) => x.no === r.no && x.supplierKey === sup?.key);
      if (p) {
        openDocViewer({
          title: `Purchase #${p.no}`,
          html: purchaseHTML(p),
          printKind: 'doc',
        });
      }
    } else if (r.type.startsWith('Payment') || r.type.endsWith('Note')) {
      const v = [...payments, ...notes].find((x) => x.no === r.no);
      if (v) {
        openDocViewer({
          title: `Voucher #${v.no}`,
          html: paymentHTML(v),
          printKind: 'doc',
        });
      }
    }
  };

  const handlePrint = () => {
    if (!sup) return;
    const html = buildReportHtml({
      title: `Supplier Ledger — ${sup.name}`,
      heading: `Supplier Ledger: ${sup.name}${sup.city ? ` (${sup.city})` : ''}`,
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
          Supplier{' '}
          <select value={supKey} onChange={(e) => setSupKey(e.target.value)}>
            {sortedSups.map((s) => (
              <option key={s.key} value={s.key}>
                {s.name}
                {s.city ? ` (${s.city})` : ''}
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
        <button type="button" className="wbtn sm" disabled={!sup} onClick={handlePrint}>
          Print Ledger
        </button>
      </div>

      {sup && (
        <div className="r-head">
          <b className="r-title">
            {sup.name}
            {sup.city ? ` (${sup.city})` : ''}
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
                Debit (Paid/Ret)
              </th>
              <th className="n" style={{ width: 110 }}>
                Credit (Pur)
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
                <tr key={i} onDoubleClick={() => handleRowOpen(r)}>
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
