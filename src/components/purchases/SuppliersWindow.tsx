import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { R_LEDGER } from '../../constants/permissions';
import { STORE } from '../../constants/storeConfig';
import type { PosWindow } from '../../types/pos';
import { balText, esc } from '../../utils/format';
import { GENERAL_KEY } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { IconExit } from '../layout/Icons';

export const SuppliersWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    suppliers,
    supBalance,
    can,
    canAny,
    toast,
    openAction,
    closeWin,
    registerWinHandlers,
    prn,
  } = usePos();

  const sb = can('purchases.rpt.supplier_balances');
  const canNew = can('purchases.new_supplier');
  const canEd = can('purchases.supplier_edit');
  const canLed = canAny(R_LEDGER);

  const [q, setQ] = useState('');
  const [selKey, setSelKey] = useState<string | null>(null);
  const qRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => qRef.current?.focus(), 0);
  }, []);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return suppliers
      .slice()
      .sort((a, b) =>
        a.key === GENERAL_KEY ? -1 : b.key === GENERAL_KEY ? 1 : a.name.localeCompare(b.name),
      )
      .filter(
        (x) =>
          !s ||
          [x.name, x.nameUrdu, x.address, x.address2, x.city, x.tel, x.mobile, x.salesRep, x.manager]
            .join(' ')
            .toLowerCase()
            .includes(s),
      );
  }, [suppliers, q]);

  const activeSel =
    selKey && shown.some((x) => x.key === selKey)
      ? selKey
      : shown.length
        ? shown[0].key
        : null;

  const doNew = () => openAction('openSupplierForm', null);
  const doEdit = () => {
    if (activeSel) openAction('openSupplierForm', activeSel);
    else toast('Click on a supplier first.');
  };
  const doLedger = () => openAction('openSupplierLedger', activeSel);
  const doPrint = () => {
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Suppliers</title><style>` +
      `@page{size:A4 landscape;margin:9mm}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px}h1{margin:0 0 6px;font-size:17px}` +
      `table{width:100%;border-collapse:collapse}th,td{padding:3px 4px;border:1px solid #000;text-align:left}th{background:#e6e6e6}.n{text-align:right}` +
      `</style></head><body><h1>${esc(STORE.name)} &middot; Suppliers</h1><table><thead><tr><th>Name</th><th>Address</th><th>City</th><th>Phone</th>` +
      `<th>Person</th><th>Mobile</th><th>Manager</th><th class="n">Balance</th></tr></thead><tbody>` +
      shown
        .map(
          (x) =>
            `<tr><td>${esc(x.name)}</td><td>${esc(
              [x.address, x.address2].filter(Boolean).join(', '),
            )}</td><td>${esc(x.city)}</td><td>${esc(x.tel)}</td><td>${esc(
              x.salesRep,
            )}</td><td>${esc(x.mobile)}</td><td>${esc(x.manager)}</td>` +
            `<td class="n">${sb ? esc(balText(supBalance(x.key))) : ''}</td></tr>`,
        )
        .join('') +
      `</tbody></table></body></html>`;
    void printHTML(html, 'report', prn);
  };

  const handlersRef = useRef({
    doNew,
    doEdit,
    doPrint,
    doLedger,
    focusSearch: () => qRef.current?.focus(),
    close: () => closeWin(win.id),
  });
  handlersRef.current = {
    doNew,
    doEdit,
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
        'alt+p': () => handlersRef.current.doPrint(),
        'alt+l': () => handlersRef.current.doLedger(),
        'alt+s': () => handlersRef.current.focusSearch(),
        'alt+c': () => handlersRef.current.close(),
      },
    });
  }, [win.id, registerWinHandlers]);

  const totBal = useMemo(
    () => suppliers.reduce((a, x) => a + supBalance(x.key), 0),
    [suppliers, supBalance],
  );

  return (
    <div className="suplist">
      <div className="sl-head">
        <h1>Suppliers</h1>
        <button type="button" className="wbtn" disabled={!canNew} onClick={doNew}>
          <span>
            <u>N</u>ew
          </span>
        </button>
        <button type="button" className="wbtn" disabled={!canEd} onClick={doEdit}>
          <span>
            <u>E</u>dit
          </span>
        </button>
        <button type="button" className="wbtn" onClick={doPrint}>
          <span>
            <u>P</u>rint
          </span>
        </button>
        <button type="button" className="wbtn" disabled={!canLed} onClick={doLedger}>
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

      <div className="il-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Address 1</th>
              <th>Address 2</th>
              <th>City</th>
              <th>Phone</th>
              <th>Person</th>
              <th>Mobile</th>
              <th>Manager</th>
              <th className="n">Balance</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr className="empty">
                <td colSpan={9}>No supplier found.</td>
              </tr>
            ) : (
              shown.map((x) => {
                const bal = supBalance(x.key);
                return (
                  <tr
                    key={x.key}
                    className={x.key === activeSel ? 'sel' : undefined}
                    onClick={() => setSelKey(x.key)}
                    onDoubleClick={() => openAction('openSupplierForm', x.key)}
                  >
                    <td>{x.name}</td>
                    <td>{x.address || ''}</td>
                    <td>{x.address2 || ''}</td>
                    <td>{x.city || ''}</td>
                    <td>{x.tel || ''}</td>
                    <td>{x.salesRep || ''}</td>
                    <td>{x.mobile || ''}</td>
                    <td>{x.manager || ''}</td>
                    <td className={`n${bal < 0 ? ' neg' : ''}`}>
                      {sb ? balText(bal) : ''}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="h-foot sl-foot">
        {shown.length} of {suppliers.length} suppliers
        {sb
          ? `   ·   Total balance: ${balText(totBal)}   (Cr = we owe the supplier)`
          : ''}
      </div>
    </div>
  );
};
