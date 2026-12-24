import React, { useMemo, useState } from 'react';
import { usePos } from '../../../context/PosContext';
import type { PosWindow } from '../../../types/pos';
import { esc, fmtDate, fmtM, fmtQty, round2, todayISO } from '../../../utils/format';
import { isCreditBill } from '../../../utils/posCalculations';
import { printHTML } from '../../../utils/printEngine';
import { buildReportHtml } from '../../../utils/reportExport';

export const SaleSummaryReportWindow: React.FC<{ win: PosWindow }> = () => {
  const { bills, customers, receipts, billPays, curName, prn } = usePos();
  const t = todayISO();
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);

  const dayRows = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string;
        bills: number;
        retBills: number;
        retailCash: number;
        retailCredit: number;
        tradeSale: number;
        returns: number;
        custReceipts: number;
        qty: number;
      }
    >();
    const getRow = (d: string) => {
      let r = map.get(d);
      if (!r) {
        r = {
          date: d,
          bills: 0,
          retBills: 0,
          retailCash: 0,
          retailCredit: 0,
          tradeSale: 0,
          returns: 0,
          custReceipts: 0,
          qty: 0,
        };
        map.set(d, r);
      }
      return r;
    };

    bills.forEach((b) => {
      if ((from && b.date < from) || (to && b.date > to)) return;
      const r = getRow(b.date);
      if (b.isReturn) {
        r.retBills++;
        r.returns = round2(r.returns + b.net);
        r.qty = round2(r.qty - b.totalQty);
      } else {
        r.bills++;
        r.qty = round2(r.qty + b.totalQty);
        if (b.kind === 'trade') r.tradeSale = round2(r.tradeSale + b.net);
        else if (isCreditBill(b, customers)) r.retailCredit = round2(r.retailCredit + b.net);
        else r.retailCash = round2(r.retailCash + b.net);
      }
    });

    receipts.forEach((rc) => {
      if ((from && rc.date < from) || (to && rc.date > to)) return;
      const r = getRow(rc.date);
      r.custReceipts = round2(r.custReceipts + rc.total);
    });
    billPays.forEach((bp) => {
      if ((from && bp.date < from) || (to && bp.date > to)) return;
      const r = getRow(bp.date);
      r.custReceipts = round2(r.custReceipts + bp.amount);
    });

    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  }, [bills, customers, receipts, billPays, from, to]);

  const totals = useMemo(() => {
    const tSum = { bills: 0, retailCash: 0, retailCredit: 0, tradeSale: 0, returns: 0, netSale: 0, custReceipts: 0 };
    dayRows.forEach((r) => {
      tSum.bills += r.bills;
      tSum.retailCash = round2(tSum.retailCash + r.retailCash);
      tSum.retailCredit = round2(tSum.retailCredit + r.retailCredit);
      tSum.tradeSale = round2(tSum.tradeSale + r.tradeSale);
      tSum.returns = round2(tSum.returns + r.returns);
      tSum.netSale = round2(tSum.netSale + r.retailCash + r.retailCredit + r.tradeSale - r.returns);
      tSum.custReceipts = round2(tSum.custReceipts + r.custReceipts);
    });
    return tSum;
  }, [dayRows]);

  const handlePrint = () => {
    const html = buildReportHtml({
      title: 'Sale Summary',
      heading: 'Date-wise Sale Summary',
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Net Sales: ${fmtM(totals.netSale)} · Printed by ${curName()}`,
      theadHtml:
        '<tr><th>Date</th><th class="n">Bills</th><th class="n">Retail Cash</th><th class="n">Retail Credit</th><th class="n">Trade Sale</th><th class="n">Returns</th><th class="n">Net Sale</th><th class="n">Receipts</th></tr>',
      tbodyHtml: dayRows
        .map((r) => {
          const net = round2(r.retailCash + r.retailCredit + r.tradeSale - r.returns);
          return `<tr><td>${fmtDate(r.date, '/')}</td><td class="n">${r.bills}</td><td class="n">${fmtM(r.retailCash)}</td><td class="n">${fmtM(r.retailCredit)}</td><td class="n">${fmtM(r.tradeSale)}</td><td class="n">${fmtM(r.returns)}</td><td class="n">${fmtM(net)}</td><td class="n">${fmtM(r.custReceipts)}</td></tr>`;
        })
        .join(''),
      tfootHtml: `<tr><td>Total</td><td class="n">${totals.bills}</td><td class="n">${fmtM(totals.retailCash)}</td><td class="n">${fmtM(totals.retailCredit)}</td><td class="n">${fmtM(totals.tradeSale)}</td><td class="n">${fmtM(totals.returns)}</td><td class="n">${fmtM(totals.netSale)}</td><td class="n">${fmtM(totals.custReceipts)}</td></tr>`,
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
              <th>Date</th>
              <th className="n">Bills</th>
              <th className="n">Qty</th>
              <th className="n">Retail Cash</th>
              <th className="n">Retail Credit</th>
              <th className="n">Trade Sale</th>
              <th className="n">Returns</th>
              <th className="n">Net Sale</th>
              <th className="n">Cust Receipts</th>
            </tr>
          </thead>
          <tbody>
            {dayRows.length === 0 ? (
              <tr className="empty">
                <td colSpan={9}>No sales recorded in this date range.</td>
              </tr>
            ) : (
              dayRows.map((r) => {
                const net = round2(r.retailCash + r.retailCredit + r.tradeSale - r.returns);
                return (
                  <tr key={r.date}>
                    <td>{fmtDate(r.date, '/')}</td>
                    <td className="n">{r.bills}</td>
                    <td className="n">{fmtQty(r.qty)}</td>
                    <td className="n">{fmtM(r.retailCash)}</td>
                    <td className="n">{fmtM(r.retailCredit)}</td>
                    <td className="n">{fmtM(r.tradeSale)}</td>
                    <td className="n neg">{r.returns ? fmtM(r.returns) : ''}</td>
                    <td className="n">
                      <b>{fmtM(net)}</b>
                    </td>
                    <td className="n">{r.custReceipts ? fmtM(r.custReceipts) : ''}</td>
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot>
            <tr>
              <td>Total ({dayRows.length} days)</td>
              <td className="n">{totals.bills}</td>
              <td className="n" />
              <td className="n">{fmtM(totals.retailCash)}</td>
              <td className="n">{fmtM(totals.retailCredit)}</td>
              <td className="n">{fmtM(totals.tradeSale)}</td>
              <td className="n">{fmtM(totals.returns)}</td>
              <td className="n">{fmtM(totals.netSale)}</td>
              <td className="n">{fmtM(totals.custReceipts)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
