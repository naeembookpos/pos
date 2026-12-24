import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { BillPayment, PosWindow } from '../../types/pos';
import { fmtDate, fmtM, round2, timeOf, toNum, todayISO } from '../../utils/format';
import { paySlipHTML } from '../../utils/billTemplates';
import { printHTML } from '../../utils/printEngine';

export const BillPaymentSlipWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    bills,
    billPays,
    setBillPays,
    curName,
    dbTx,
    toast,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const [billNoText, setBillNoText] = useState('');
  const [cashText, setCashText] = useState('');

  const billNo = toNum(billNoText) || 0;
  const bill = useMemo(() => (billNo ? bills.find((b) => b.no === billNo) : undefined), [bills, billNo]);
  const amount = bill ? round2(bill.net) : 0;
  const cash = toNum(cashText) || 0;
  const change = round2(cash - amount);

  const todaySlips = useMemo(
    () => billPays.filter((p) => p.date === todayISO()).slice().reverse(),
    [billPays],
  );

  const handleSave = async (andPrint: boolean) => {
    if (!bill) {
      toast('Enter a valid Bill#', true);
      return;
    }
    if (cash < amount) {
      toast('Cash received is less than bill amount', true);
      return;
    }
    const slip: BillPayment = {
      no: bill.no,
      amount,
      cash: round2(cash),
      change: Math.max(0, change),
      date: todayISO(),
      createdAt: new Date().toISOString(),
      cashier: curName(),
    };
    const nextPays = (() => {
      const idx = billPays.findIndex((p) => p.no === slip.no);
      return idx >= 0 ? billPays.map((p, i) => (i === idx ? slip : p)) : [...billPays, slip];
    })();
    await dbTx([{ store: 'meta', op: 'put', key: 'billpays', value: nextPays }]);
    setBillPays(nextPays);
    bumpRefresh();
    toast(`Payment slip saved for Bill #${slip.no}`);
    if (andPrint) {
      void printHTML(paySlipHTML(bill, slip), 'thermal', prn);
    }
    setBillNoText('');
    setCashText('');
  };

  return (
    <div className="bp">
      <div className="bp-form">
        <label>
          Bill #
          <input
            type="number"
            autoFocus
            value={billNoText}
            onChange={(e) => setBillNoText(e.target.value)}
          />
        </label>
        <div className="bp-info">
          {bill ? (
            <>
              <div>
                <b>Party:</b> {bill.customer || bill.name || 'Counter Sale'}
              </div>
              <div>
                <b>Date:</b> {fmtDate(bill.date, '/')} {timeOf(bill)}
              </div>
              <div>
                <b>Bill Amount:</b> {fmtM(amount)}
              </div>
            </>
          ) : (
            <span style={{ color: '#64748b' }}>Enter bill number to load amount</span>
          )}
        </div>
        <label>
          Cash Received
          <input
            type="number"
            value={cashText}
            onChange={(e) => setCashText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleSave(true);
            }}
          />
        </label>
        <div className="bp-chg">
          Change: <b style={{ color: change < 0 ? '#b91c1c' : '#065f46' }}>{fmtM(change)}</b>
        </div>
        <div className="bp-btns">
          <button type="button" className="wbtn primary" disabled={!bill} onClick={() => void handleSave(true)}>
            Save &amp; Print
          </button>
          <button type="button" className="wbtn" disabled={!bill} onClick={() => void handleSave(false)}>
            Save Only
          </button>
          <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
            Close
          </button>
        </div>
      </div>

      <div className="il-wrap" style={{ marginTop: 8, flex: 1 }}>
        <table className="il-tbl">
          <thead>
            <tr>
              <th>Bill#</th>
              <th>Date</th>
              <th>Cashier</th>
              <th className="n">Amount</th>
              <th className="n">Cash</th>
              <th className="n">Change</th>
            </tr>
          </thead>
          <tbody>
            {todaySlips.length === 0 ? (
              <tr className="empty">
                <td colSpan={6}>No payment slips recorded today.</td>
              </tr>
            ) : (
              todaySlips.map((s) => (
                <tr key={s.no}>
                  <td>{s.no}</td>
                  <td>{fmtDate(s.date, '/')}</td>
                  <td>{s.cashier}</td>
                  <td className="n">{fmtM(s.amount)}</td>
                  <td className="n">{fmtM(s.cash)}</td>
                  <td className="n">{fmtM(s.change)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
