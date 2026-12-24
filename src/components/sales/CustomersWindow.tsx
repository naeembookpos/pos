import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Customer, PosWindow } from '../../types/pos';
import { cleanText, esc, fmtDate, fmtM, sameText, todayISO } from '../../utils/format';
import { CASH_KEY } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { buildReportHtml } from '../../utils/reportExport';

export const CustomersWindow: React.FC<{ win: PosWindow }> = () => {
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
    curName,
    prn,
  } = usePos();

  const [q, setQ] = useState('');
  const [townFilter, setTownFilter] = useState('');
  const [selKey, setSelKey] = useState<string | null>(null);

  const canNew = can('sales.new_customer');
  const canEdit = can('sales.edit_customer');
  const canDel = can('sales.delete_customer');
  const canBal = can('sales.rpt.customer_balances');
  const canLedger = canAny(['sales.rpt.customer_ledger', 'sales.rpt.customer_transaction_activity']);

  const towns = useMemo(() => {
    const s = new Set<string>();
    customers.forEach((c) => {
      if (c.town) s.add(c.town);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [customers]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (townFilter && (c.town || '') !== townFilter) return false;
        if (!s) return true;
        return [c.name, c.person, c.address, c.town, c.tel, c.cnic, c.ntn, c.custType, c.salesman, c.email]
          .join(' ')
          .toLowerCase()
          .includes(s);
      })
      .slice()
      .sort((x, y) => (x.key === CASH_KEY ? -1 : y.key === CASH_KEY ? 1 : x.name.localeCompare(y.name)));
  }, [customers, townFilter, q]);

  const selected = filtered.find((c) => c.key === selKey) || filtered[0];

  const handleDelete = (c: Customer) => {
    if (!canDel) {
      toast('Permission denied: Delete Customer', true);
      return;
    }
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
      text: `Delete customer "${c.name}"?`,
      buttons: [
        { label: 'Cancel', value: 'no' },
        {
          label: 'Delete',
          primary: true,
          value: 'yes',
          onClick: () => {
            void (async () => {
              await dbTx([{ store: 'customers', op: 'delete', key: c.key }]);
              setCustomers((prev) => prev.filter((x) => x.key !== c.key));
              bumpRefresh();
              toast(`Customer "${c.name}" deleted`);
            })();
          },
        },
      ],
    });
  };

  const handlePrint = () => {
    const html = buildReportHtml({
      title: 'Customers',
      heading: 'Customers List',
      subline: `As on ${fmtDate(todayISO(), '/')} · ${filtered.length} customers · Printed by ${curName()}`,
      theadHtml: `<tr><th>Name</th><th>Person</th><th>Address</th><th>Town</th><th>Phone</th><th>Type</th><th>Salesman</th>${
        canBal ? '<th class="n">Balance</th>' : ''
      }</tr>`,
      tbodyHtml: filtered
        .map(
          (c) =>
            `<tr><td>${esc(c.name)}</td><td>${esc(c.person || '')}</td><td>${esc(
              [c.address, cleanText(String(c.address2 || ''))].filter(Boolean).join(', '),
            )}</td><td>${esc(c.town || '')}</td><td>${esc(c.tel || '')}</td><td>${esc(
              c.custType || '',
            )}</td><td>${esc(c.salesman || '')}</td>${
              canBal ? `<td class="n">${fmtM(custBalance(c.name))}</td>` : ''
            }</tr>`,
        )
        .join(''),
      landscape: true,
    });
    void printHTML(html, 'report', prn);
  };

  const totalBal = useMemo(
    () => (canBal ? filtered.reduce((a, c) => a + custBalance(c.name), 0) : 0),
    [canBal, filtered, custBalance],
  );

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={townFilter} onChange={(e) => setTownFilter(e.target.value)}>
          <option value="">All Towns</option>
          {towns.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="il-q"
          autoFocus
          placeholder="Search name, phone, town, salesman..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="sp" />
        {canNew && (
          <button
            type="button"
            className="wbtn sm primary"
            onClick={() => openAction('openCustomerForm', { custKey: null })}
          >
            + New
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            className="wbtn sm"
            disabled={!selected}
            onClick={() => selected && openAction('openCustomerForm', { custKey: selected.key })}
          >
            Edit
          </button>
        )}
        {canLedger && (
          <button
            type="button"
            className="wbtn sm"
            disabled={!selected}
            onClick={() => selected && openAction('openCustLedger', { custKey: selected.key })}
          >
            Ledger
          </button>
        )}
        {canDel && (
          <button
            type="button"
            className="wbtn sm"
            disabled={!selected}
            onClick={() => selected && handleDelete(selected)}
          >
            Delete
          </button>
        )}
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div className="il-wrap">
        <table className="il-tbl">
          <thead>
            <tr>
              <th>Name</th>
              <th>Person</th>
              <th>Address</th>
              <th>Town</th>
              <th>Phone</th>
              <th>Customer Type</th>
              <th>Salesman</th>
              {canBal && <th className="n">Balance</th>}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="empty">
                <td colSpan={canBal ? 8 : 7}>No customers found. Press New to add one.</td>
              </tr>
            ) : (
              filtered.map((c) => {
                const bal = canBal ? custBalance(c.name) : 0;
                return (
                  <tr
                    key={c.key}
                    className={selected?.key === c.key ? 'sel' : ''}
                    onClick={() => setSelKey(c.key)}
                    onDoubleClick={() =>
                      canEdit && openAction('openCustomerForm', { custKey: c.key })
                    }
                  >
                    <td>{c.name}</td>
                    <td>{c.person || ''}</td>
                    <td>{[c.address, String(c.address2 || '')].filter(Boolean).join(', ')}</td>
                    <td>{c.town || ''}</td>
                    <td>{c.tel || ''}</td>
                    <td>{c.custType || ''}</td>
                    <td>{c.salesman || ''}</td>
                    {canBal && (
                      <td className={`n ${bal < 0 ? 'neg' : ''}`}>{fmtM(bal)}</td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="h-foot">
        {filtered.length} of {customers.length} customers
        {canBal && ` · Total balance: ${fmtM(totalBal)} (minus = we owe the customer)`}
      </div>
    </div>
  );
};
