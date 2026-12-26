import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { R_CLEDGER } from '../../constants/permissions';
import { STORE } from '../../constants/storeConfig';
import type { Customer, PosWindow } from '../../types/pos';
import { esc, fmtM, round2, sameText } from '../../utils/format';
import { CASH_KEY } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { IconExit } from '../layout/Icons';

const NOTOWN = '(No Town)';

export const CustomersWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    customers,
    setCustomers,
    bills,
    receipts,
    custNotes,
    custBalance,
    can,
    canAny,
    dbTx,
    dialog,
    toast,
    openAction,
    bumpRefresh,
    closeWin,
    registerWinHandlers,
    prn,
  } = usePos();

  const canNew = can('sales.new_customer');
  const canEdit = can('sales.edit_customer');
  const canDel = can('sales.delete_customer');
  const canBal = can('sales.rpt.customer_balances');
  const canLedger = canAny(R_CLEDGER);

  const [q, setQ] = useState('');
  const [townFilter, setTownFilter] = useState('');
  const [withBal, setWithBal] = useState(canBal);
  const [selKey, setSelKey] = useState<string | null>(null);
  const qRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => qRef.current?.focus(), 0);
  }, []);

  const allSorted = useMemo(
    () =>
      customers
        .slice()
        .sort((x, y) =>
          x.key === CASH_KEY ? -1 : y.key === CASH_KEY ? 1 : x.name.localeCompare(y.name),
        ),
    [customers],
  );

  const tKey = (x: Customer) => ((x.town || '').trim() || NOTOWN).toLowerCase();

  const townOptions = useMemo(() => {
    const m = new Map<string, { name: string; n: number }>();
    allSorted.forEach((x) => {
      const k = tKey(x);
      const r = m.get(k) || { name: (x.town || '').trim() || NOTOWN, n: 0 };
      r.n++;
      m.set(k, r);
    });
    return Array.from(m.entries()).sort((a, b) => a[1].name.localeCompare(b[1].name));
  }, [allSorted]);

  const activeTown =
    townFilter === '' || townOptions.some(([k]) => k === townFilter) ? townFilter : '';

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return allSorted.filter((x) => {
      if (activeTown && tKey(x) !== activeTown) return false;
      if (!s) return true;
      return [
        x.name,
        x.person,
        x.address,
        x.address2,
        x.town,
        x.tel,
        x.cnic,
        x.ntn,
        x.custType,
        x.salesman,
        x.email,
      ]
        .join(' ')
        .toLowerCase()
        .includes(s);
    });
  }, [allSorted, activeTown, q]);

  const activeSel =
    selKey && shown.some((x) => x.key === selKey)
      ? selKey
      : shown.length
        ? shown[0].key
        : null;

  const deleteCustomer = (key: string) => {
    const c = customers.find((x) => x.key === key);
    if (!c) return;
    if (c.key === CASH_KEY) {
      toast('Cash Customer cannot be deleted.', true);
      return;
    }
    const used =
      bills.some((b) =>
        b.kind === 'trade'
          ? sameText(b.customer, c.name)
          : (b.custKey || '') === c.key || sameText(b.name, c.name),
      ) ||
      receipts.some((r) => r.lines.some((l) => l.key === c.key)) ||
      custNotes.some((n) => n.lines.some((l) => l.key === c.key));
    if (used) {
      toast('Cannot delete: this customer has saved bills or vouchers.', true);
      return;
    }
    dialog({
      title: 'Delete Customer',
      html: `Delete customer <b>${esc(c.name)}</b>?`,
      buttons: [
        {
          label: 'Yes',
          primary: true,
          onClick: () => {
            void (async () => {
              await dbTx([{ store: 'customers', op: 'delete', key: c.key }]);
              setCustomers((prev) => prev.filter((x) => x.key !== c.key));
              bumpRefresh();
              toast(`Customer ${c.name} deleted.`);
            })();
          },
        },
        { label: 'No', cancel: true },
      ],
    });
  };

  const showBalCol = canBal && withBal;

  const doNew = () => canNew && openAction('openCustomerForm', null);
  const doEdit = () => {
    if (!canEdit) return;
    if (activeSel !== null) openAction('openCustomerForm', activeSel);
    else toast('Click on a line first.');
  };
  const doDel = () => {
    if (!canDel) return;
    if (activeSel !== null) deleteCustomer(activeSel);
    else toast('Click on a line first.');
  };
  const doLedger = () => {
    if (!canLedger) return;
    if (activeSel !== null) openAction('openCustLedger', activeSel);
    else toast('Click on a line first.');
  };

  const footText = useMemo(() => {
    const tot = round2(shown.reduce((a, x) => a + custBalance(x.name), 0));
    return (
      `${shown.length} of ${customers.length} customers` +
      (showBalCol && canBal
        ? `   ·   Total balance: ${fmtM(tot)}   (minus = we owe the customer)`
        : '')
    );
  }, [shown, customers.length, showBalCol, canBal, custBalance]);

  const doPrint = () => {
    const townName =
      activeTown && shown[0]
        ? ` &middot; Town: ${esc((shown[0].town || '').trim() || NOTOWN)}`
        : '';
    const heads =
      '<th>Name</th><th>Person</th><th>Address</th><th>Town</th><th>Phone</th><th>Customer Type</th><th>Salesman</th>' +
      (showBalCol ? '<th class="n">Balance</th>' : '');
    const bodyRows = shown
      .map(
        (x) =>
          `<tr><td>${esc(x.name)}</td><td>${esc(x.person)}</td><td>${esc(
            [x.address, x.address2].filter(Boolean).join(', '),
          )}</td><td>${esc(x.town)}</td><td>${esc(x.tel)}</td><td>${esc(
            x.custType,
          )}</td><td>${esc(x.salesman)}</td>${
            showBalCol
              ? `<td class="n${custBalance(x.name) < 0 ? ' neg' : ''}">${esc(
                  canBal ? fmtM(custBalance(x.name)) : '',
                )}</td>`
              : ''
          }</tr>`,
      )
      .join('');
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Customers</title><style>@page{size:A4 landscape;margin:9mm}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px}` +
      `h1{margin:0 0 6px;font-size:17px}table{width:100%;border-collapse:collapse}th,td{padding:3px 4px;border:1px solid #000;text-align:left}th{background:#e6e6e6}.n{text-align:right}` +
      `</style></head><body><h1>${esc(STORE.name)} &middot; Customers${townName}</h1><table><thead><tr>${heads}</tr></thead><tbody>${bodyRows}</tbody></table><p>${esc(
        footText,
      )}</p></body></html>`;
    void printHTML(html, 'report', prn);
  };

  const handlersRef = useRef({
    doNew,
    doEdit,
    doDel,
    doPrint,
    doLedger,
    focusSearch: () => qRef.current?.focus(),
    close: () => closeWin(win.id),
  });
  handlersRef.current = {
    doNew,
    doEdit,
    doDel,
    doPrint,
    doLedger,
    focusSearch: () => qRef.current?.focus(),
    close: () => closeWin(win.id),
  };
  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+n': () => handlersRef.current.doNew(),
        'alt+e': () => handlersRef.current.doEdit(),
        'alt+d': () => handlersRef.current.doDel(),
        'alt+p': () => handlersRef.current.doPrint(),
        'alt+l': () => handlersRef.current.doLedger(),
        'alt+s': () => handlersRef.current.focusSearch(),
        'alt+c': () => handlersRef.current.close(),
      },
    });
  }, [win.id, registerWinHandlers]);

  return (
    <div className="suplist pl">
      <div className="sl-head">
        <h1>Customers</h1>
        <button
          type="button"
          className="wbtn"
          disabled={!canNew}
          title={canNew ? undefined : 'You do not have this right'}
          onClick={doNew}
        >
          <span>
            <u>N</u>ew
          </span>
        </button>
        <button
          type="button"
          className="wbtn"
          disabled={!canEdit}
          title={canEdit ? undefined : 'You do not have this right'}
          onClick={doEdit}
        >
          <span>
            <u>E</u>dit
          </span>
        </button>
        <button
          type="button"
          className="wbtn"
          disabled={!canDel}
          title={canDel ? undefined : 'You do not have this right'}
          onClick={doDel}
        >
          <span>
            <u>D</u>elete
          </span>
        </button>
        <button type="button" className="wbtn" onClick={doPrint}>
          <span>
            <u>P</u>rint
          </span>
        </button>
        <button
          type="button"
          className="wbtn"
          disabled={!canLedger}
          title={canLedger ? undefined : 'You do not have this right'}
          onClick={doLedger}
        >
          <span>
            <u>L</u>edger
          </span>
        </button>
        <label className="sl-s">
          <span>
            <u>S</u>earch
          </span>
          <input
            ref={qRef}
            className="sl-q"
            autoComplete="off"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <span className="sp" />
        <button
          type="button"
          className="sl-exit"
          title="Exit"
          onClick={() => closeWin(win.id)}
        >
          <span>Exit</span>
          <IconExit />
        </button>
      </div>

      <div className="il-bar" style={{ padding: '6px 10px', margin: 0, gap: 18 }}>
        <label>
          <b>Town</b>{' '}
          <select
            style={{ minWidth: 260 }}
            value={activeTown}
            onChange={(e) => setTownFilter(e.target.value)}
          >
            <option value="">All Towns</option>
            {townOptions.map(([k, r]) => (
              <option key={k} value={k}>
                {r.name} ({r.n})
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={withBal}
            disabled={!canBal}
            onChange={(e) => setWithBal(e.target.checked)}
          />{' '}
          With Balance
        </label>
      </div>

      <div className="il-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Person</th>
              <th>Address</th>
              <th>Town</th>
              <th>Phone</th>
              <th>Customer Type</th>
              <th>Salesman</th>
              {showBalCol && <th className="n">Balance</th>}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr className="empty">
                <td colSpan={showBalCol ? 8 : 7}>
                  {q.trim() || activeTown
                    ? 'Nothing matches your search or town.'
                    : 'No customers yet. Press New.'}
                </td>
              </tr>
            ) : (
              shown.map((x) => {
                const bal = custBalance(x.name);
                return (
                  <tr
                    key={x.key}
                    className={x.key === activeSel ? 'sel' : undefined}
                    onClick={() => setSelKey(x.key)}
                    onDoubleClick={() => canEdit && openAction('openCustomerForm', x.key)}
                  >
                    <td>{x.name}</td>
                    <td>{x.person || ''}</td>
                    <td>{[x.address, x.address2].filter(Boolean).join(', ')}</td>
                    <td>{x.town || ''}</td>
                    <td>{x.tel || ''}</td>
                    <td>{x.custType || ''}</td>
                    <td>{x.salesman || ''}</td>
                    {showBalCol && (
                      <td className={`n${bal < 0 ? ' neg' : ''}`}>
                        {canBal ? fmtM(bal) : ''}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="h-foot">{footText}</div>
    </div>
  );
};
