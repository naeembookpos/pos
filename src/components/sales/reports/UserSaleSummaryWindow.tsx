import React, { useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import type { PosWindow } from '../../../types/pos';
import { esc, fmtDate, fmtM, fmtQty, round2, todayISO } from '../../../utils/format';
import { isCreditBill } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { buildReportHtml } from '../../../utils/reportExport';

export const UserSaleSummaryWindow: React.FC<{ win: PosWindow }> = () => {
  const { bills, customers, receipts, curName, prn } = usePos();
  const t = todayISO();
  const [from, setFrom] = useState(t);
  const [to, setTo] = useState(t);

  const userRows = useMemo(() => {
    const map = new Map<
      string,
      {
        user: string;
        bills: number;
        cashSale: number;
        creditSale: number;
        returns: number;
        netSale: number;
        receipts: number;
        qty: number;
      }
    >();
    const getU = (u: string) => {
      const k = u || 'admin';
      let r = map.get(k);
      if (!r) {
        r = { user: k, bills: 0, cashSale: 0, creditSale: 0, returns: 0, netSale: 0, receipts: 0, qty: 0 };
        map.set(k, r);
      }
      return r;
    };

    bills.forEach((b) => {
      if ((from && b.date < from) || (to && b.date > to)) return;
      const r = getU(b.soldBy || 'admin');
      if (b.isReturn) {
        r.returns = round2(r.returns + b.net);
        r.qty = round2(r.qty - b.totalQty);
      } else {
        r.bills++;
        r.qty = round2(r.qty + b.totalQty);
        if (isCreditBill(b, customers)) r.creditSale = round2(r.creditSale + b.net);
        else r.cashSale = round2(r.cashSale + b.net);
      }
      r.netSale = round2(r.cashSale + r.creditSale - r.returns);
    });

    receipts.forEach((rc) => {
      if ((from && rc.date < from) || (to && rc.date > to)) return;
      const r = getU(rc.by || 'admin');
      r.receipts = round2(r.receipts + rc.total);
    });

    return Array.from(map.values()).sort((a, b) => b.netSale - a.netSale);
  }, [bills, customers, receipts, from, to]);

  const handlePrint = () => {
    const html = buildReportHtml({
      title: 'User Wise Sale Summary',
      heading: 'User / Cashier Sale Summary',
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Printed by ${curName()}`,
      theadHtml:
        '<tr><th>User</th><th class="n">Bills</th><th class="n">Qty</th><th class="n">Cash Sale</th><th class="n">Credit Sale</th><th class="n">Returns</th><th class="n">Net Sale</th><th class="n">Receipts</th></tr>',
      tbodyHtml: userRows
        .map(
          (r) =>
            `<tr><td>${esc(r.user)}</td><td class="n">${r.bills}</td><td class="n">${fmtQty(r.qty)}</td><td class="n">${fmtM(r.cashSale)}</td><td class="n">${fmtM(r.creditSale)}</td><td class="n">${fmtM(r.returns)}</td><td class="n">${fmtM(r.netSale)}</td><td class="n">${fmtM(r.receipts)}</td></tr>`,
        )
        .join(''),
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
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
      </div>
      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            <tr>
              <th>User / Cashier</th>
              <th className="n">Bills</th>
              <th className="n">Qty</th>
              <th className="n">Cash Sale</th>
              <th className="n">Credit Sale</th>
              <th className="n">Returns</th>
              <th className="n">Net Sale</th>
              <th className="n">Cust Receipts</th>
            </tr>
          </thead>
          <tbody>
            {userRows.length === 0 ? (
              <tr className="empty">
                <td colSpan={8}>No sales found.</td>
              </tr>
            ) : (
              userRows.map((r) => (
                <tr key={r.user}>
                  <td>{r.user}</td>
                  <td className="n">{r.bills}</td>
                  <td className="n">{fmtQty(r.qty)}</td>
                  <td className="n">{fmtM(r.cashSale)}</td>
                  <td className="n">{fmtM(r.creditSale)}</td>
                  <td className="n neg">{r.returns ? fmtM(r.returns) : ''}</td>
                  <td className="n">
                    <b>{fmtM(r.netSale)}</b>
                  </td>
                  <td className="n">{r.receipts ? fmtM(r.receipts) : ''}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
