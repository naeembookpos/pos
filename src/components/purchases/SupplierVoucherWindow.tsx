import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow, Supplier, SupplierVoucher } from '../../types/pos';
import { paymentHTML, VKIND } from '../../utils/billTemplates';
import { nextNoteNo, nextPaymentNo } from '../../utils/posCalculations';
import { balText, cleanNum, cleanText, fmtM, numStr, round2, toNum, todayISO } from '../../utils/format';
import { printHTML } from '../../utils/printEngine';
import { SuggestPicker } from '../common/SuggestPicker';

export interface SupplierVoucherProps {
  kind: 'payment' | 'debit' | 'credit';
}

const PAY_MODES = ['Cash', 'Cheque', 'Card', 'Bank Transfer'];
const PAY_TITLES: Record<string, string> = {
  Cash: 'Supplier Cash Payment',
  Cheque: 'Supplier Cheque Payment',
  Card: 'Supplier Card Payment',
  'Bank Transfer': 'Supplier Bank Payment',
};

interface DraftLine {
  supplierKey: string;
  supplier: string;
  city: string;
  desc: string;
  amount: number;
}

const MIN_ROWS = 30;

export const SupplierVoucherWindow: React.FC<{
  win: PosWindow;
  props: SupplierVoucherProps;
}> = ({ win, props }) => {
  const { kind } = props;
  const K = VKIND[kind];
  const isPay = kind === 'payment';

  const {
    suppliers,
    payments,
    setPayments,
    notes,
    setNotes,
    findSupplier,
    supBalance,
    curName,
    dbTx,
    confirmSave,
    dialog,
    toast,
    openDocViewer,
    registerWinHandlers,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const coll = isPay ? payments : notes.filter((n) => n.kind === kind);
  const nextNo = useMemo(
    () => (isPay ? nextPaymentNo(payments) : nextNoteNo(notes, kind)),
    [isPay, payments, notes, kind],
  );
  const todayCnt = useMemo(
    () => coll.filter((v) => v.date === todayISO()).length,
    [coll],
  );

  const [mode, setMode] = useState('Cash');
  const [refNo, setRefNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [curRow, setCurRow] = useState(0);
  const [billNoText, setBillNoText] = useState('');
  const [lastNo, setLastNo] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const tbodyRef = useRef<HTMLTableSectionElement>(null);

  const supPickerItems = useMemo(
    () =>
      suppliers
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((s) => ({
          name: s.name,
          sub: s.city || '',
          right: balText(supBalance(s.key)),
        })),
    [suppliers, supBalance],
  );

  const curSup: Supplier | undefined = lines[curRow]
    ? findSupplier(lines[curRow].supplierKey)
    : undefined;
  const total = round2(lines.reduce((a, l) => a + (l.amount || 0), 0));

  const focusCell = (row: number, field: 'name' | 'desc' | 'amount', select = false) => {
    setTimeout(() => {
      const tr = tbodyRef.current?.querySelector(`tr[data-i="${row}"]`);
      const inp = tr?.querySelector(`input[data-k="${field}"]`) as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        if (select) inp.select();
      }
    }, 0);
  };

  const chooseSupplier = (row: number, name: string) => {
    const sup = suppliers.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());
    if (!sup) return;
    setLines((prev) => {
      const old = prev[row];
      const line: DraftLine = {
        supplierKey: sup.key,
        supplier: sup.name,
        city: sup.city || '',
        desc: old ? old.desc : '',
        amount: old ? old.amount : 0,
      };
      if (row < prev.length) return prev.map((x, j) => (j === row ? line : x));
      return [...prev, line];
    });
    setCurRow(row);
    focusCell(row, 'desc', true);
  };

  const handleView = () => {
    const n = parseInt(billNoText, 10) || lastNo;
    if (!n) {
      toast('Save it first, or type a number to view an old one.', true);
      return;
    }
    const found = coll.find((v) => v.no === n);
    if (!found) {
      toast(`${K.name} # ${n} was not found.`, true);
      return;
    }
    openDocViewer({
      title: `${K.name} #${found.no}`,
      html: paymentHTML(found),
      printKind: 'doc',
    });
  };

  const handleRemoveLine = () => {
    if (curRow >= lines.length) {
      toast('Click on a line first, then Remove Line.');
      return;
    }
    setLines((prev) => prev.filter((_, j) => j !== curRow));
    const nextRow = Math.min(curRow, Math.max(0, lines.length - 1));
    setCurRow(nextRow);
    focusCell(nextRow, 'name');
  };

  const doSave = async () => {
    if (saving) return;
    if (lines.length === 0) {
      toast('Enter a supplier and the amount.', true);
      focusCell(0, 'name');
      return;
    }
    const bad = lines.findIndex((l) => !(l.amount > 0));
    if (bad >= 0) {
      toast(`Enter the amount for line ${bad + 1}.`, true);
      focusCell(bad, 'amount', true);
      return;
    }
    const rec: SupplierVoucher = {
      no: nextNo,
      date: todayISO(),
      createdAt: new Date().toISOString(),
      ref: cleanText(refNo),
      remarks: cleanText(remarks),
      by: curName(),
      lines: lines.map((l) => ({
        supplierKey: l.supplierKey,
        supplier: l.supplier,
        city: l.city,
        desc: cleanText(l.desc),
        amount: round2(l.amount),
      })),
      total,
      ...(isPay ? { mode } : { id: `${K.short}-${nextNo}`, kind }),
    };
    setSaving(true);
    try {
      await dbTx([{ store: isPay ? 'payments' : 'notes', op: 'add', value: rec }]);
      if (isPay) setPayments((prev) => [...prev, rec]);
      else setNotes((prev) => [...prev, rec]);
      setLastNo(rec.no);
      setBillNoText(String(rec.no));
      setLines([]);
      setCurRow(0);
      setRefNo('');
      setRemarks('');
      bumpRefresh();
      toast(`${K.name} # ${rec.no} saved.   Total: ${fmtM(rec.total)}`);
      void printHTML(paymentHTML(rec), 'doc', prn);
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    if (saving) return;
    confirmSave(doSave, K.name.toLowerCase(), () => lines.length === 0);
  };

  const askClose = () => {
    if (lines.length === 0) {
      closeWin(win.id, true);
      return;
    }
    dialog({
      title: 'Close',
      text: `This ${K.name.toLowerCase()} is not saved. Close it anyway?`,
      buttons: [
        { label: 'Yes', primary: true, value: 'yes', onClick: () => closeWin(win.id, true) },
        { label: 'No', value: 'no' },
      ],
    });
  };

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+s': handleSave,
        'ctrl+s': handleSave,
        f5: handleSave,
        'alt+c': askClose,
        'alt+r': handleRemoveLine,
        'ctrl+delete': handleRemoveLine,
        'alt+v': handleView,
        'alt+p': handleView,
      },
      beforeClose: () => {
        if (lines.length === 0) return true;
        askClose();
        return false;
      },
    });
  });

  const rowCount = Math.max(lines.length + 1, MIN_ROWS);

  return (
    <div className="pay">
      <div className="pay-head">
        <span className="pay-title">{isPay ? PAY_TITLES[mode] || 'Supplier Payment' : K.title}</span>
        <span className="pay-no">({nextNo})</span>
        <span className="pay-cnt" title="Vouchers saved today">
          {todayCnt}
        </span>
        {isPay && (
          <label>
            Mode{' '}
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              {PAY_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Ref#{' '}
          <input
            type="text"
            className="pay-ref"
            value={refNo}
            onChange={(e) => setRefNo(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                focusCell(lines.length, 'name');
              }
            }}
          />
        </label>
        <label style={{ flex: 1 }}>
          Remarks{' '}
          <input
            type="text"
            style={{ width: '100%' }}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </label>
      </div>

      {K.help && <div className="pay-help">{K.help}</div>}

      <div className="g-wrap">
        <table className="g">
          <thead>
            <tr>
              <th style={{ width: '32%' }}>Supplier Name</th>
              <th style={{ width: '16%' }}>City</th>
              <th>Description / Particulars</th>
              <th style={{ width: '16%' }}>Amount</th>
            </tr>
          </thead>
          <tbody ref={tbodyRef}>
            {Array.from({ length: rowCount }, (_, i) => {
              const l = lines[i];
              const isEntry = i === lines.length;
              if (!l && !isEntry) {
                return (
                  <tr
                    key={i}
                    className="filler"
                    data-i={i}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      focusCell(lines.length, 'name');
                    }}
                  >
                    <td></td>
                    <td className="c-city"></td>
                    <td></td>
                    <td></td>
                  </tr>
                );
              }
              return (
                <tr key={i} data-i={i} className={i === curRow ? 'cur' : ''}>
                  <td className="inp l c-sname">
                    <SuggestPicker
                      className="g-in"
                      value={l ? l.supplier : ''}
                      items={supPickerItems}
                      emptyText="No supplier found. Add from Purchases › Suppliers."
                      onChange={() => {}}
                      onPick={(name) => chooseSupplier(i, name)}
                      onFocus={() => setCurRow(i)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowDown' && e.altKey) return;
                      }}
                    />
                  </td>
                  <td className="l c-city">{l ? l.city : ''}</td>
                  <td className="inp l">
                    {l ? (
                      <input
                        className="g-in"
                        data-k="desc"
                        maxLength={120}
                        value={l.desc}
                        onFocus={() => setCurRow(i)}
                        onChange={(e) =>
                          setLines((prev) =>
                            prev.map((x, j) => (j === i ? { ...x, desc: e.target.value } : x)),
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            focusCell(i, 'amount', true);
                          }
                        }}
                      />
                    ) : null}
                  </td>
                  <td className="inp">
                    {l ? (
                      <input
                        className="g-in"
                        data-k="amount"
                        inputMode="decimal"
                        value={numStr(l.amount)}
                        onFocus={(e) => {
                          setCurRow(i);
                          e.target.select();
                        }}
                        onChange={(e) => {
                          const v = cleanNum(e.target.value);
                          const num = toNum(v) || 0;
                          setLines((prev) =>
                            prev.map((x, j) => (j === i ? { ...x, amount: num } : x)),
                          );
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            focusCell(lines.length, 'name');
                          }
                        }}
                      />
                    ) : (
                      <span className="g-zero">0.00</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="pay-bot">
        <div className="pb-info">
          <div className="ps-row">
            <span className="b">Address</span>
            <span className="box pi-addr">
              {curSup ? [curSup.address, curSup.address2].filter(Boolean).join(', ') : ''}
            </span>
          </div>
          <div className="ps-row">
            <span className="b">Phone</span>
            <span className="box pi-tel">
              {curSup ? [curSup.tel, curSup.mobile].filter(Boolean).join('  /  ') : ''}
            </span>
            <span className="b">Balance</span>
            <span className="box pi-bal">{curSup ? balText(supBalance(curSup.key)) : '0.00'}</span>
          </div>
        </div>
        <div className="pb-right">
          <div className="ps-row" style={{ justifyContent: 'flex-end' }}>
            <span className="b">Total Amount</span>
            <span className="box pay-total">{fmtM(total)}</span>
          </div>
          <div className="ps-row pb-act">
            <button type="button" className="lnk" onClick={handleRemoveLine}>
              <span>
                <u>R</u>emove Line
              </span>
            </button>
            <input
              className="billno r"
              inputMode="numeric"
              placeholder="0"
              value={billNoText}
              onChange={(e) => setBillNoText(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleView();
                }
              }}
            />
            <button type="button" className="tbtn" onClick={handleView}>
              <span>
                <u>V</u>iew/Print
              </span>
            </button>
            <button type="button" className="wbtn" onClick={handleSave}>
              <span>
                <u>S</u>ave
              </span>
            </button>
            <button type="button" className="wbtn" onClick={askClose}>
              <span>
                <u>C</u>lose Form
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
