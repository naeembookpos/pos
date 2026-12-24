import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { COUNTER_BOOKED_BY, SALE_TYPES } from '../../constants/storeConfig';
import type { Bill, PosWindow } from '../../types/pos';
import {
  cleanNum,
  custKey,
  fmtDate,
  fmtN,
  fmtQty,
  numStr,
  round2,
  toNum,
  todayISO,
} from '../../utils/format';
import { billHTML } from '../../utils/billTemplates';
import {
  cartonOf,
  costOf,
  nextBillNo,
  nextDayNo,
  retailOwn,
} from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';

export interface SaleReturnProps {
  origBill: Bill;
}

interface RetRow {
  code: number;
  name: string;
  rate: number;
  printRate: number;
  sold: number;
  disc: number;
  discAmt: number;
  net: number;
  back: number;
  left: number;
  ret: number;
}

export const SaleReturnWindow: React.FC<{ win: PosWindow; props: SaleReturnProps }> = ({
  win,
  props,
}) => {
  const o = props.origBill;
  const T = o.kind === 'trade';
  const {
    bills,
    customers,
    setBills,
    itemByCode,
    findCustomer,
    custBalance,
    curName,
    dbTx,
    confirmSave,
    dialog,
    toast,
    printAfterSave,
    billTemplateCtx,
    openDocViewer,
    registerWinHandlers,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const cust = findCustomer(T ? o.customer : retailOwn(o, customers) ? o.name : '');
  const cname = cust ? cust.name : o.customer || o.name || 'Counter Sale';
  const addr = T ? o.address || (cust?.address ?? '') : cust?.address ?? '';
  const town = T ? o.town || (cust?.town ?? '') : cust?.town ?? '';
  const cash = !T && !retailOwn(o, customers);
  const pct = Number(o.lessPct || 0) || (o.lessAmt && (o.net + o.lessAmt) ? (o.lessAmt / (o.net + o.lessAmt)) * 100 : 0);

  // Aggregate original sold lines and subtract any prior returns against this bill
  const initialRows = useMemo<RetRow[]>(() => {
    const agg: RetRow[] = [];
    const byCode = new Map<number, RetRow>();
    o.lines.forEach((l) => {
      const prev = byCode.get(l.code);
      if (prev) {
        prev.sold = round2(prev.sold + l.qty);
        prev.discAmt = round2(prev.discAmt + (l.discAmt || 0));
        prev.net = round2(prev.net + l.net);
      } else {
        const r: RetRow = {
          code: l.code,
          name: l.name,
          rate: l.rate,
          printRate: l.printRate || l.rate,
          sold: l.qty,
          disc: l.disc || 0,
          discAmt: l.discAmt || 0,
          net: l.net,
          back: 0,
          left: l.qty,
          ret: 0,
        };
        byCode.set(l.code, r);
        agg.push(r);
      }
    });

    const done: Record<number, number> = {};
    bills
      .filter((b) => b.isReturn && b.returnOf === o.no)
      .forEach((b) => {
        b.lines.forEach((l) => {
          done[l.code] = round2((done[l.code] || 0) + l.qty);
        });
      });

    agg.forEach((r) => {
      const back = Math.min(done[r.code] || 0, r.sold);
      done[r.code] = round2((done[r.code] || 0) - back);
      r.back = back;
      r.left = round2(r.sold - back);
    });
    return agg;
  }, [o, bills]);

  const [retQtys, setRetQtys] = useState<number[]>(() => initialRows.map(() => 0));
  const [viewNo, setViewNo] = useState('');
  const [saving, setSaving] = useState(false);
  const tbodyRef = useRef<HTMLTableSectionElement>(null);

  const calcRow = (r: RetRow, ret: number) => {
    const gross = ret * r.rate;
    const d = (gross * r.disc) / 100;
    return { gross, d, net: gross - d };
  };

  const totals = useMemo(() => {
    let qty = 0;
    let gross = 0;
    let disc = 0;
    let net = 0;
    initialRows.forEach((r, i) => {
      const ret = retQtys[i] || 0;
      const c = calcRow(r, ret);
      qty += ret;
      gross += c.gross;
      disc += c.d;
      net += round2(c.net);
    });
    net = round2(net);
    const less = round2((net * pct) / 100);
    return {
      qty: round2(qty),
      gross: round2(gross),
      disc: round2(disc),
      net,
      less,
      pay: round2(net - less),
    };
  }, [initialRows, retQtys, pct]);

  const doSave = async () => {
    if (saving) return;
    const picked = initialRows
      .map((r, i) => ({ r, ret: retQtys[i] || 0 }))
      .filter((x) => x.ret > 0);
    if (picked.length === 0) {
      toast('Type the Return Qty on at least one line.', true);
      return;
    }
    const over = picked.find((x) => x.ret > x.r.left + 0.0001);
    if (over) {
      toast(`Only ${fmtQty(over.r.left)} of ${over.r.name} can be returned now.`, true);
      return;
    }
    const no = nextBillNo(bills);
    const bill: Bill = {
      no,
      dayNo: nextDayNo(bills),
      soldBy: curName(),
      kind: o.kind,
      isReturn: true,
      date: todayISO(),
      createdAt: new Date().toISOString(),
      lines: picked.map(({ r, ret }) => {
        const c = calcRow(r, ret);
        const it = itemByCode(r.code);
        return {
          code: r.code,
          name: r.name,
          qty: ret,
          rate: r.rate,
          printRate: r.printRate,
          disc: r.disc,
          discAmt: round2(c.d),
          net: round2(c.net),
          cost: round2(it ? costOf(it) : 0),
        };
      }),
      totalQty: totals.qty,
      gross: totals.gross,
      lineDisc: totals.disc,
      lessPct: round2(pct),
      lessAmt: totals.less,
      net: totals.pay,
      returnOf: o.no,
    };
    if (T) {
      Object.assign(bill, {
        customer: o.customer,
        address: o.address || '',
        person: o.person || '',
        town: o.town || '',
        tel: o.tel || '',
        bookedBy: o.bookedBy || COUNTER_BOOKED_BY,
        note: 'Return of Bill# ' + o.no,
        prevBalance: custBalance(o.customer || ''),
      });
    } else {
      const ck = o.custKey != null ? o.custKey : retailOwn(o, customers) ? custKey(o.name) : '';
      Object.assign(bill, {
        saleType: o.saleType || SALE_TYPES[0],
        custKey: ck,
        name: o.name || 'Counter Sale',
        ref: 'Return of Bill# ' + o.no,
        salesman: o.salesman || '',
      });
      if (ck) bill.prevBalance = custBalance(bill.name || '');
    }

    setSaving(true);
    try {
      await dbTx([{ store: 'bills', op: 'add', value: bill }]);
      setBills((prev) => [...prev, bill]);
      bumpRefresh();
      toast(
        `Return Bill # ${bill.no} of Bill # ${o.no} saved. Refund: ${fmtN(bill.net)}` +
          (cash ? ' (cash)' : ` Credited in the ledger of ${cname}.`),
      );
      printAfterSave(bill);
      closeWin(win.id, true);
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (saving) return;
    if (!retQtys.some((q) => q > 0)) {
      void doSave();
      return;
    }
    confirmSave(doSave, 'return');
  };

  const askClose = () => {
    if (!retQtys.some((q) => q > 0)) {
      closeWin(win.id, true);
      return;
    }
    dialog({
      title: 'Close',
      text: 'This return is not saved. Close it anyway?',
      buttons: [
        { label: 'Yes', primary: true, value: 'yes', onClick: () => closeWin(win.id, true) },
        { label: 'No', value: 'no' },
      ],
    });
  };

  const findBillToView = () => {
    const n = parseInt(viewNo, 10) || 0;
    if (!n) {
      toast('Type a Bill# to view or print.', true);
      return null;
    }
    const b = bills.find((x) => x.no === n);
    if (!b) toast(`Bill # ${n} was not found.`, true);
    return b || null;
  };

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+s': handleSave,
        'ctrl+s': handleSave,
        f5: handleSave,
        'alt+c': askClose,
      },
      beforeClose: () => {
        if (!retQtys.some((q) => q > 0)) return true;
        askClose();
        return false;
      },
    });
  });

  const minRows = Math.max(initialRows.length, 12);

  return (
    <div className="sr">
      <div className="sr-head">
        <div className="sr-l">
          <div>
            <span className="sr-no">#{nextBillNo(bills)}</span>
            <span className="sr-ty">{T ? 'W/Sale' : 'Retail'}</span>
          </div>
          <div className="sr-r2">
            <b>Bill#</b>
            <span className="sr-box" style={{ width: 70, textAlign: 'right' }}>
              {o.no}
            </span>
            <b>Date:</b>
            <span className="sr-box">{fmtDate(o.date, '/')}</span>
          </div>
          <div className="sr-box" style={{ marginTop: 4 }}>
            {(T ? o.bookedBy : o.salesman) || (T ? COUNTER_BOOKED_BY : '')}
          </div>
        </div>
        <div className="sr-m">
          <b>Customer</b>
          <span className="sr-box">{cname}</span>
          <b>Address</b>
          <span className="sr-box">{addr}</span>
          <b>Town</b>
          <span className="sr-box">{town}</span>
        </div>
        <div className="sr-big">{fmtN(totals.pay)}</div>
      </div>

      <div className="sr-gw">
        <table className="sr-g">
          <colgroup>
            <col style={{ width: '27%' }} />
            <col style={{ width: '6%' }} />
            <col style={{ width: '9%' }} />
            <col style={{ width: '8%' }} />
            <col style={{ width: '7%' }} />
            <col style={{ width: '8%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '12%' }} />
            <col style={{ width: '13%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Product Name</th>
              <th>Pack</th>
              <th>Rate</th>
              <th>Sold Qty</th>
              <th>Disc%</th>
              <th>Discount</th>
              <th>Sale Value</th>
              <th>Return Qty</th>
              <th>Return Value</th>
            </tr>
          </thead>
          <tbody ref={tbodyRef}>
            {Array.from({ length: minRows }, (_, i) => {
              const r = initialRows[i];
              if (!r) {
                return (
                  <tr key={i} className="e">
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                    <td />
                  </tr>
                );
              }
              const it = itemByCode(r.code);
              const pk = it ? cartonOf(it) : 1;
              const ret = retQtys[i] || 0;
              const tip = `${r.back ? `Already returned: ${fmtQty(r.back)}. ` : ''}Can return up to ${fmtQty(r.left)}`;
              return (
                <tr key={r.code} className={r.left > 0 ? '' : 'gone'}>
                  <td className="nm">{r.name}</td>
                  <td className="n">{pk > 1 ? pk : ''}</td>
                  <td className="n">{r.rate.toFixed(4)}</td>
                  <td className="n">{fmtQty(r.sold)}</td>
                  <td className="n">{fmtN(r.disc)}</td>
                  <td className="n">{fmtN(r.discAmt)}</td>
                  <td className="n">{fmtN(r.net)}</td>
                  <td className="in">
                    <input
                      className="sr-in"
                      inputMode="decimal"
                      autoComplete="off"
                      disabled={r.left <= 0}
                      title={tip}
                      value={numStr(ret)}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const v = cleanNum(e.target.value);
                        let n = toNum(v) || 0;
                        if (n > r.left) {
                          n = r.left;
                          toast(`Only ${fmtQty(r.left)} of ${r.name} can be returned on Bill # ${o.no}.`, true);
                        }
                        setRetQtys((prev) => prev.map((x, j) => (j === i ? n : x)));
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        e.preventDefault();
                        const all = Array.from(
                          tbodyRef.current?.querySelectorAll<HTMLInputElement>('.sr-in:not(:disabled)') || [],
                        );
                        const at = all.indexOf(e.currentTarget);
                        if (at >= 0 && at + 1 < all.length) all[at + 1].focus();
                      }}
                    />
                  </td>
                  <td className="n">{fmtN(round2(calcRow(r, ret).net))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="sr-bot">
        <div className="sr-bl">
          <div className="sr-vp">
            <input
              inputMode="numeric"
              placeholder="0"
              value={viewNo}
              onChange={(e) => setViewNo(e.target.value.replace(/\D/g, ''))}
            />
            <button
              type="button"
              className="sr-btn"
              onClick={() => {
                const b = findBillToView();
                if (b) {
                  openDocViewer({
                    title: `Bill # ${b.no}`,
                    html: billHTML(b, billTemplateCtx),
                    printKind: 'thermal',
                    bill: b,
                  });
                }
              }}
            >
              <u>V</u>iew
            </button>
            <button
              type="button"
              className="sr-btn"
              onClick={() => {
                const b = findBillToView();
                if (b) void printHTML(billHTML(b, billTemplateCtx), 'thermal', prn);
              }}
            >
              Print
            </button>
          </div>
        </div>

        <button type="button" className="sr-btn big sr-save" onClick={handleSave}>
          <span style={{ fontSize: 20 }}>&#128190;</span>
          <span>
            <u>S</u>ave
          </span>
        </button>
        <button type="button" className="sr-btn big" onClick={askClose}>
          <span style={{ fontSize: 20 }}>&#128193;</span>
          <span>Close Form</span>
        </button>

        <div className="sr-note">
          {cash
            ? 'Cash bill: the return is refunded in cash.'
            : `Customer account: the return is credited in ${cname}'s ledger.`}{' '}
          Stock comes back.
        </div>

        <div className="sr-tot">
          <b>Totals:</b>
          <span className="sr-box">{fmtQty(totals.qty)}</span>
          <span className="sr-box">{fmtN(totals.net)}</span>
          <div className="sr-less">
            <b style={{ fontSize: 13 }}>Less</b>
            <span className="sr-box" style={{ minWidth: 70 }}>
              {pct.toFixed(2)}%
            </span>
            <span className="sr-box" style={{ minWidth: 90 }}>
              {fmtN(totals.less)}
            </span>
          </div>
          <span />
          <span />
          <span className="sr-box sr-pay">{fmtN(totals.pay)}</span>
        </div>
      </div>
    </div>
  );
};
