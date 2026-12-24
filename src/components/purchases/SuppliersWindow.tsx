import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { PosWindow } from '../../types/pos';
import { balText, esc, fmtDate, todayISO } from '../../utils/format';
import { GENERAL_KEY } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { buildReportHtml } from '../../utils/reportExport';

export const SuppliersWindow: React.FC<{ win: PosWindow }> = () => {
  const {
    suppliers,
    setSuppliers,
    purchases,
    payments,
    notes,
    supBalance,
    can,
    dbTx,
    dialog,
    toast,
    openAction,
    bumpRefresh,
    curName,
    prn,
  } = usePos();

  const [q, setQ] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [selKey, setSelKey] = useState<string | null>(null);
  const canBal = can('purchases.rpt.supplier_balances');

  const cities = useMemo(() => {
    const s = new Set<string>();
    suppliers.forEach((x) => {
      if (x.city) s.add(x.city);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [suppliers]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return suppliers
      .filter((s) => {
        if (cityFilter && (s.city || '') !== cityFilter) return false;
        if (!term) return true;
        return [s.name, s.city, s.person, s.tel, s.mobile]
          .join(' ')
          .toLowerCase()
          .includes(term);
      })
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [suppliers, q, cityFilter]);

  const selected = filtered.find((s) => s.key === selKey) || filtered[0];

  const handleDelete = (supKey: string) => {
    if (!can('purchases.supplier_edit')) {
      toast('Permission denied', true);
      return;
    }
    if (supKey === GENERAL_KEY) {
      toast('General Supplier cannot be deleted', true);
      return;
    }
    const sup = suppliers.find((s) => s.key === supKey);
    if (!sup) return;
    const used =
      purchases.some((p) => p.supplierKey === supKey) ||
      payments.some((v) => v.lines.some((l) => l.supplierKey === supKey)) ||
      notes.some((v) => v.lines.some((l) => l.supplierKey === supKey)) ||
      (sup.history && sup.history.length > 0);
    if (used) {
      toast('Cannot delete: supplier has existing bills, vouchers, or history.', true);
      return;
    }
    dialog({
      title: 'Delete Supplier',
      text: `Delete supplier "${sup.name}"?`,
      buttons: [
        { label: 'Cancel', value: 'no' },
        {
          label: 'Delete',
          primary: true,
          value: 'yes',
          onClick: () => {
            void (async () => {
              await dbTx([{ store: 'suppliers', op: 'delete', key: supKey }]);
              setSuppliers((prev) => prev.filter((x) => x.key !== supKey));
              bumpRefresh();
              toast('Supplier deleted');
            })();
          },
        },
      ],
    });
  };

  const handlePrint = () => {
    const html = buildReportHtml({
      title: 'Suppliers List',
      heading: 'Suppliers Directory',
      subline: `As on ${fmtDate(todayISO(), '/')} · Total: ${filtered.length} · Printed by ${curName()}`,
      theadHtml: `<tr><th>Supplier Name</th><th>City</th><th>Contact</th><th>Phone</th>${
        canBal ? '<th class="n">Balance</th>' : ''
      }</tr>`,
      tbodyHtml: filtered
        .map(
          (s) =>
            `<tr><td>${esc(s.name)}</td><td>${esc(s.city || '')}</td><td>${esc(s.person || '')}</td>` +
            `<td>${esc([s.tel, s.mobile].filter(Boolean).join(' / '))}</td>` +
            `${canBal ? `<td class="n">${esc(balText(supBalance(s.key)))}</td>` : ''}</tr>`,
        )
        .join(''),
    });
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)}>
          <option value="">All Cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="il-q"
          autoFocus
          placeholder="Search name, city, phone..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="sp" />
        {can('purchases.new_supplier') && (
          <button
            type="button"
            className="wbtn sm primary"
            onClick={() => openAction('openSupplierForm', { supKey: null })}
          >
            + New Supplier
          </button>
        )}
        <button
          type="button"
          className="wbtn sm"
          disabled={!selected}
          onClick={() => selected && openAction('openSupplierForm', { supKey: selected.key })}
        >
          Edit
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!selected}
          onClick={() => selected && openAction('openSupplierLedger', { supKey: selected.key })}
        >
          Ledger
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!selected}
          onClick={() => selected && handleDelete(selected.key)}
        >
          Delete
        </button>
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
      </div>

      <div className="il-wrap">
        <table className="il-tbl">
          <thead>
            <tr>
              <th>Supplier Name</th>
              <th>City</th>
              <th>Contact Person</th>
              <th>Phone / Mobile</th>
              {canBal && <th className="n">Balance</th>}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr className="empty">
                <td colSpan={canBal ? 5 : 4}>No suppliers found.</td>
              </tr>
            ) : (
              filtered.map((s) => (
                <tr
                  key={s.key}
                  className={selected?.key === s.key ? 'sel' : ''}
                  onClick={() => setSelKey(s.key)}
                  onDoubleClick={() => openAction('openSupplierForm', { supKey: s.key })}
                >
                  <td>{s.name}</td>
                  <td>{s.city || ''}</td>
                  <td>{s.person || ''}</td>
                  <td>{[s.tel, s.mobile].filter(Boolean).join(' / ')}</td>
                  {canBal && <td className="n">{balText(supBalance(s.key))}</td>}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="h-foot">{STORE.name} · {filtered.length} suppliers · Double-click to edit</div>
    </div>
  );
};
