import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { Bill, BillPayment, PosWindow } from '../../types/pos';
import {
  cleanNum,
  custKey,
  esc,
  fmtDate,
  fmtN,
  fmtQty,
  round2,
  timeOf,
  toNum,
  todayISO,
} from '../../utils/format';
import { paySlipHTML } from '../../utils/billTemplates';
import { CASH_KEY } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';

interface EntryStatus {
  cls: '' | 'ok' | 'err' | 'warn';
  title: string;
  det?: {
    no: number;
    dateStr: string;
    cust: string;
    itemsCount: number;
    totalQty: number;
  };
  extra?: string;
}

export const BillPaymentSlipWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    bills,
    billPays,
    setBillPays,
    customers,
    curName,
    isAdmin,
    dbTx,
    dialog,
    toast,
    registerWinHandlers,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const today = todayISO();

  // Top payment entry state
  const [tokenInput, setTokenInput] = useState('');
  const [curBill, setCurBill] = useState<Bill | null>(null);
  const [cashInput, setCashInput] = useState('');
  const [canReceive, setCanReceive] = useState(false);
  const [canReprint, setCanReprint] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<EntryStatus>({
    cls: '',
    title: 'Enter the token number and press Enter.',
  });

  // Table filter state
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'received' | 'credit'>('all');
  const [q, setQ] = useState('');
  const [selNo, setSelNo] = useState<number | null>(null);

  const noRef = useRef<HTMLInputElement>(null);
  const cashRef = useRef<HTMLInputElement>(null);

  const payMap = useMemo(() => {
    const m = new Map<number, BillPayment>();
    billPays.forEach((p) => m.set(p.no, p));
    return m;
  }, [billPays]);

  const payOf = useCallback((no: number) => payMap.get(no), [payMap]);

  const isSaleBill = useCallback(
    (b: Bill) => !b.isReturn && (b.kind === 'retail' || b.kind === 'trade'),
    [],
  );

  const billCust = useCallback(
    (b: Bill) => (b.kind === 'trade' ? b.customer || '' : b.name || ''),
    [],
  );

  const isCreditBill = useCallback(
    (b: Bill) => {
      if (b.kind === 'trade') return custKey(b.customer) !== CASH_KEY;
      if (b.saleType !== 'Credit Sale') return false;
      if (b.custKey != null) return !!b.custKey;
      return customers.some((c) => c.key === custKey(b.name) && c.key !== CASH_KEY);
    },
    [customers],
  );

  const clearEntry = useCallback((keepNo = false) => {
    setCurBill(null);
    if (!keepNo) setTokenInput('');
    setCashInput('');
    setCanReceive(false);
    setCanReprint(false);
  }, []);

  const loadToken = useCallback(
    (overrideNo?: number) => {
      const no = overrideNo ?? parseInt(tokenInput, 10);
      if (overrideNo !== undefined) setTokenInput(String(overrideNo));
      clearEntry(true);
      if (!no) {
        setStatus({ cls: '', title: 'Enter the token number and press Enter.' });
        return;
      }
      const b = bills.find((x) => x.no === no);
      if (!b) {
        setStatus({ cls: 'err', title: `Token ${no} was not found.` });
        setTimeout(() => noRef.current?.select(), 0);
        return;
      }
      if (b.isReturn) {
        setStatus({ cls: 'warn', title: `Bill ${no} is a sale return, not a payable bill.` });
        setTimeout(() => noRef.current?.select(), 0);
        return;
      }
      const det = {
        no: b.no,
        dateStr: `${fmtDate(b.date, '/')} ${timeOf(b)}`,
        cust: billCust(b) || '-',
        itemsCount: b.lines.length,
        totalQty: b.totalQty,
      };
      const p = payOf(no);
      if (p) {
        setCurBill(b);
        setCashInput(fmtN(p.cash));
        setCanReceive(false);
        setCanReprint(true);
        setStatus({
          cls: 'warn',
          title: 'Already received',
          det,
          extra: `Received ${fmtDate(p.date, '/')} ${timeOf(p)} by ${p.cashier}`,
        });
        return;
      }
      if (isCreditBill(b)) {
        setCurBill(null);
        setStatus({
          cls: 'warn',
          title: 'Credit Sale',
          det,
          extra: "This amount is in the customer's ledger. Receive it by Cash Receipt Slip.",
        });
        setTimeout(() => noRef.current?.select(), 0);
        return;
      }
      setCurBill(b);
      setCashInput(fmtN(b.net));
      setCanReceive(true);
      setCanReprint(false);
      setStatus({
        cls: 'ok',
        title: 'Payment pending',
        det,
      });
      setTimeout(() => {
        cashRef.current?.focus();
        cashRef.current?.select();
      }, 0);
    },
    [tokenInput, clearEntry, bills, billCust, payOf, isCreditBill],
  );

  const changeDisplay = useMemo(() => {
    if (!curBill) return '0.00';
    const existingPay = payOf(curBill.no);
    if (existingPay) return fmtN(existingPay.change);
    const c = toNum(cashInput);
    if (c === null) return '0.00';
    return fmtN(Math.max(0, c - curBill.net));
  }, [curBill, cashInput, payOf]);

  const handleReceive = useCallback(async () => {
    if (!curBill || busy || !canReceive || payOf(curBill.no)) return;
    const cash = toNum(cashInput);
    if (cash === null || cash + 0.0001 < curBill.net) {
      toast('Cash received is less than the bill amount.', true);
      cashRef.current?.focus();
      cashRef.current?.select();
      return;
    }
    setBusy(true);
    const rec: BillPayment = {
      no: curBill.no,
      amount: round2(curBill.net),
      cash: round2(cash),
      change: round2(cash - curBill.net),
      date: todayISO(),
      createdAt: new Date().toISOString(),
      cashier: curName(),
    };
    const next = billPays.concat([rec]);
    try {
      await dbTx([{ store: 'meta', op: 'put', key: 'billpays', value: next }]);
      setBillPays(next);
      bumpRefresh();
      void printHTML(paySlipHTML(curBill, rec), 'thermal', prn);
      toast(`Bill ${curBill.no} payment received: ${fmtN(rec.amount)}`);
      const doneNo = curBill.no;
      clearEntry(false);
      setStatus({
        cls: 'ok',
        title: `Bill ${doneNo} received. Enter the next token.`,
      });
      setTimeout(() => noRef.current?.focus(), 0);
    } finally {
      setBusy(false);
    }
  }, [curBill, busy, canReceive, payOf, cashInput, curName, billPays, dbTx, setBillPays, bumpRefresh, prn, toast, clearEntry]);

  const handleReprint = useCallback(() => {
    if (!curBill) return;
    const p = payOf(curBill.no);
    if (p) void printHTML(paySlipHTML(curBill, p), 'thermal', prn);
  }, [curBill, payOf, prn]);

  const stateOf = useCallback(
    (b: Bill, p?: BillPayment): 'received' | 'pending' | 'credit' => {
      if (p) return 'received';
      if (isCreditBill(b)) return 'credit';
      return 'pending';
    },
    [isCreditBill],
  );

  const list = useMemo(() => {
    const f = from || '0000-00-00';
    const tt = to || '9999-99-99';
    const s = q.trim().toLowerCase();
    return bills
      .filter(isSaleBill)
      .filter((b) => b.date >= f && b.date <= tt)
      .map((b) => ({ b, p: payOf(b.no), st: stateOf(b, payOf(b.no)) }))
      .filter(
        (r) =>
          (statusFilter === 'all' || r.st === statusFilter) &&
          (!s ||
            [r.b.no, billCust(r.b), r.b.kind, r.p?.cashier]
              .join(' ')
              .toLowerCase()
              .includes(s)),
      )
      .sort((x, y) => y.b.no - x.b.no);
  }, [bills, from, to, q, statusFilter, isSaleBill, payOf, stateOf, billCust]);

  const summary = useMemo(() => {
    let rc = 0;
    let ra = 0;
    let pc = 0;
    let pa = 0;
    let cc = 0;
    let ca = 0;
    list.forEach(({ b, p, st }) => {
      if (p) {
        rc++;
        ra += p.amount;
      } else if (st === 'credit') {
        cc++;
        ca += b.net;
      } else {
        pc++;
        pa += b.net;
      }
    });
    return { rc, ra, pc, pa, cc, ca };
  }, [list]);

  const selectedPay = selNo !== null ? payOf(selNo) : undefined;

  const printList = useCallback(() => {
    const rc = list.filter((r) => r.p);
    const pd = list.filter((r) => r.st === 'pending');
    const cs = list.filter((r) => r.st === 'credit');
    const sum = (a: typeof list) => a.reduce((x, r) => x + (r.p ? r.p.amount : r.b.net), 0);
    const range =
      fmtDate(from, '/') + (from === to ? '' : ' to ' + fmtDate(to, '/'));
    const html =
      '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Bill Payments</title><style>@page{size:A4;margin:9mm}' +
      'body{font-family:Arial,Helvetica,sans-serif;font-size:11px}h1{margin:0;font-size:17px}h2{margin:2px 0 8px;font-size:13px}' +
      'table{width:100%;border-collapse:collapse}th,td{padding:3px 5px;border:1px solid #000;text-align:left}th{background:#e6e6e6}.n{text-align:right}' +
      '.sum{margin:8px 0;font-size:12px;font-weight:bold}.pnd td{background:#f3f3f3}</style></head><body>' +
      '<h1>' +
      esc(STORE.name) +
      '</h1><h2>Bill Payment Report &middot; ' +
      esc(range) +
      '</h2>' +
      '<div class="sum">Bills: ' +
      list.length +
      ' &nbsp; | &nbsp; Received: ' +
      rc.length +
      ' (' +
      fmtN(sum(rc)) +
      ') &nbsp; | &nbsp; Pending: ' +
      pd.length +
      ' (' +
      fmtN(sum(pd)) +
      ')' +
      (cs.length ? ' &nbsp; | &nbsp; Credit Sale: ' + cs.length + ' (' + fmtN(sum(cs)) + ')' : '') +
      '</div>' +
      '<table><thead><tr><th>Token#</th><th>Time</th><th>Customer</th><th class="n">Items</th><th class="n">Bill Amount</th><th>Status</th><th class="n">Cash Received</th><th>Received At</th><th>Cashier</th></tr></thead><tbody>' +
      list
        .slice()
        .sort((x, y) => x.b.no - y.b.no)
        .map(
          ({ b, p, st }) =>
            '<tr class="' +
            (p ? '' : 'pnd') +
            '"><td>' +
            b.no +
            '</td><td>' +
            timeOf(b) +
            '</td><td>' +
            esc(billCust(b)) +
            (b.kind === 'trade' ? ' (Trade)' : '') +
            '</td><td class="n">' +
            b.lines.length +
            '</td><td class="n">' +
            fmtN(b.net) +
            '</td><td>' +
            (p ? 'Received' : st === 'credit' ? 'Credit Sale' : 'PENDING') +
            '</td><td class="n">' +
            (p ? fmtN(p.cash) : '') +
            '</td><td>' +
            (p ? timeOf(p) : '') +
            '</td><td>' +
            esc(p ? p.cashier : '') +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table><div class="sum">Printed by ' +
      esc(curName()) +
      ' &middot; ' +
      fmtDate(todayISO(), '/') +
      '</div></body></html>';
    void printHTML(html, 'report', prn);
  }, [list, from, to, billCust, curName, prn]);

  const handleCancelReceipt = () => {
    const p = selectedPay;
    if (!p) return;
    dialog({
      title: 'Cancel Receipt',
      html: `Cancel the payment received for token <b>${p.no}</b> (${fmtN(p.amount)})? The bill will be pending again.`,
      buttons: [
        {
          label: 'Yes',
          primary: true,
          onClick: () => {
            void (async () => {
              const next = billPays.filter((x) => x.no !== p.no);
              await dbTx([{ store: 'meta', op: 'put', key: 'billpays', value: next }]);
              setBillPays(next);
              bumpRefresh();
              if (curBill && curBill.no === p.no) {
                loadToken(p.no);
              }
              toast(`Receipt of token ${p.no} cancelled.`);
            })();
          },
        },
        { label: 'No', cancel: true },
      ],
    });
  };

  const latestRef = useRef({
    handleReceive,
    printList,
  });
  latestRef.current = { handleReceive, printList };

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+t': () => {
          noRef.current?.focus();
          noRef.current?.select();
        },
        'alt+r': () => void latestRef.current.handleReceive(),
        'alt+p': () => latestRef.current.printList(),
        'alt+c': () => closeWin(win.id),
      },
    });
  }, [win.id, registerWinHandlers, closeWin]);

  return (
    <div className="bp">
      <div className="bp-entry">
        <div className="bp-tok">
          <label>Token # (Bill No)</label>
          <input
            ref={noRef}
            className="bp-no"
            inputMode="numeric"
            autoComplete="off"
            placeholder="Token no."
            autoFocus
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                loadToken();
              }
            }}
          />
        </div>

        <div className={'bp-info' + (status.cls ? ' ' + status.cls : '')}>
          <div className="st">{status.title}</div>
          {status.det && (
            <>
              <div>
                Bill # <b>{status.det.no}</b> &middot; {status.det.dateStr}
              </div>
              <div>
                Customer: <b>{status.det.cust}</b>
              </div>
              <div>
                Items: {status.det.itemsCount} &middot; Qty: {fmtQty(status.det.totalQty)}
              </div>
            </>
          )}
          {status.extra && <div>{status.extra}</div>}
        </div>

        <div className="bp-pay">
          <div className="bp-f amt">
            <span>Bill Amount</span>
            <b className="bp-amt">{curBill ? fmtN(curBill.net) : '0.00'}</b>
          </div>
          <div className="bp-f">
            <span>Cash Received</span>
            <input
              ref={cashRef}
              className="bp-cash"
              inputMode="decimal"
              autoComplete="off"
              disabled={!canReceive}
              value={cashInput}
              onChange={(e) => setCashInput(cleanNum(e.target.value))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleReceive();
                }
              }}
            />
          </div>
          <div className="bp-f chg">
            <span>Change</span>
            <b className="bp-chg">{changeDisplay}</b>
          </div>
          <div className="bp-btns">
            <button
              type="button"
              className="wbtn bp-rcv"
              disabled={!canReceive || busy}
              onClick={() => void handleReceive()}
            >
              Receive &amp; Print
            </button>
            <button
              type="button"
              className="wbtn bp-re"
              disabled={!canReprint}
              onClick={handleReprint}
            >
              Reprint Slip
            </button>
          </div>
        </div>
      </div>

      <div className="il-bar">
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'all' | 'pending' | 'received' | 'credit')
          }
        >
          <option value="all">All Bills</option>
          <option value="pending">Pending</option>
          <option value="received">Received</option>
          <option value="credit">Credit Sale</option>
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search token#, customer or cashier"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button type="button" className="wbtn sm" onClick={printList}>
          Print List
        </button>
        {isAdmin() && (
          <button
            type="button"
            className="wbtn sm red"
            disabled={!selectedPay}
            onClick={handleCancelReceipt}
          >
            Cancel Receipt
          </button>
        )}
      </div>

      <div className="il-wrap">
        <table>
          <thead>
            <tr>
              <th>Token#</th>
              <th>Time</th>
              <th>Customer</th>
              <th className="n">Items</th>
              <th className="n">Bill Amount</th>
              <th>Status</th>
              <th className="n">Cash Received</th>
              <th className="n">Change</th>
              <th>Received At</th>
              <th>Cashier</th>
            </tr>
          </thead>
          <tbody>
            {list.length === 0 ? (
              <tr className="empty">
                <td colSpan={10}>No bills for these dates.</td>
              </tr>
            ) : (
              list.map(({ b, p, st }) => {
                const cls = st === 'received' ? 'rcv' : st === 'credit' ? 'crd' : 'pnd';
                const label =
                  st === 'received'
                    ? 'Received'
                    : st === 'credit'
                      ? 'Credit Sale'
                      : 'Pending';
                return (
                  <tr
                    key={b.no}
                    className={cls + (selNo === b.no ? ' sel' : '')}
                    onClick={() => setSelNo(b.no)}
                    onDoubleClick={() => loadToken(b.no)}
                  >
                    <td>{b.no}</td>
                    <td>{timeOf(b)}</td>
                    <td>
                      {billCust(b)}
                      {b.kind === 'trade' ? <small> (Trade)</small> : null}
                    </td>
                    <td className="n">{b.lines.length}</td>
                    <td className="n">{fmtN(b.net)}</td>
                    <td>
                      <span className={'stt ' + cls}>{label}</span>
                    </td>
                    <td className="n">{p ? fmtN(p.cash) : ''}</td>
                    <td className="n">{p ? fmtN(p.change) : ''}</td>
                    <td>{p ? `${fmtDate(p.date, '/')} ${timeOf(p)}` : ''}</td>
                    <td>{p ? p.cashier : ''}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="h-foot bp-foot">
        {list.length} bills &nbsp;&middot;&nbsp; Received: {summary.rc} ({fmtN(summary.ra)})
        &nbsp;&middot;&nbsp; Pending: {summary.pc} ({fmtN(summary.pa)})
        {summary.cc > 0
          ? ` \u00B7 Credit Sale: ${summary.cc} (${fmtN(summary.ca)})`
          : ''}
        &nbsp;&middot;&nbsp; Total: {fmtN(summary.ra + summary.pa + summary.ca)}
      </div>
    </div>
  );
};
