import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Customer, CustReceipt, PosWindow } from '../../types/pos';
import { CVK, receiptHTML } from '../../utils/billTemplates';
import { balText, cleanNum, cleanText, custKey, fmtM, numStr, round2, toNum, todayISO } from '../../utils/format';
import { CASH_KEY } from '../../utils/posCalculations';
import { nextTerminalSeq } from '../../utils/terminal';
import { printHTML } from '../../utils/printEngine';
import { SuggestPicker } from '../common/SuggestPicker';

export interface CustReceiptProps {
  kind: 'receipt' | 'debit' | 'credit';
}

interface DraftLine {
  key: string;
  name: string;
  town: string;
  desc: string;
  amount: number;
}

const MIN_ROWS = 30;

export const CustReceiptWindow: React.FC<{
  win: PosWindow;
  props: CustReceiptProps;
}> = ({ win, props }) => {
  const { kind } = props;
  const K = CVK[kind];
  const isRec = kind === 'receipt';

  const {
    customers,
    receipts,
    setReceipts,
    custNotes,
    setCustNotes,
    findCustomer,
    custBalance,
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

  const coll = isRec ? receipts : custNotes.filter((n) => n.kind === kind);
  const nextNo = useMemo(
    () => nextTerminalSeq(coll.map((v) => +v.no || 0), 1),
    [coll],
  );
  const todayCnt = useMemo(
    () => coll.filter((v) => v.date === todayISO()).length,
    [coll],
  );

  const [refNo, setRefNo] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [curRow, setCurRow] = useState(0);
  const [billNoText, setBillNoText] = useState('');
  const [lastNo, setLastNo] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const tbodyRef = useRef<HTMLTableSectionElement>(null);

  const custPickerItems = useMemo(
    () =>
      customers
        .filter((c) => c.key !== CASH_KEY)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({
          name: c.name,
          sub: c.town || '',
          right: balText(custBalance(c.name)),
        })),
    [customers, custBalance],
  );

  const curCust: Customer | undefined = lines[curRow] ? findCustomer(lines[curRow].name) : undefined;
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

  const chooseCustomer = (row: number, name: string) => {
    const c = findCustomer(name);
    if (!c) return;
    setLines((prev) => {
      const old = prev[row];
      const line: DraftLine = {
        key: c.key || custKey(c.name),
        name: c.name,
        town: c.town || '',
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
      title: `${K.view}${found.no}`,
      html: receiptHTML(found),
      printKind: 'doc',
    });
  };

  const handleRemoveLine = () => {
    if (curRow >= lines.length) {
      toast('Click on a line first, then Remove Line.');
      return;
    }
    setLines((prev) => prev.filter((_, j) => j !== curRow));
    const nr = Math.min(curRow, Math.max(0, lines.length - 1));
    setCurRow(nr);
    focusCell(nr, 'name');
  };

  const doSave = async () => {
    if (saving) return;
    if (lines.length === 0) {
      toast('Enter a customer and the amount.', true);
      focusCell(0, 'name');
      return;
    }
    const bad = lines.findIndex((l) => !(l.amount > 0));
    if (bad >= 0) {
      toast(`Enter the amount for line ${bad + 1}.`, true);
      focusCell(bad, 'amount', true);
      return;
    }
    const rec: CustReceipt = {
      no: nextNo,
      date: todayISO(),
      createdAt: new Date().toISOString(),
      ref: cleanText(refNo),
      by: curName(),
      lines: lines.map((l) => ({
        key: l.key,
        name: l.name,
        town: l.town,
        desc: cleanText(l.desc),
        amount: round2(l.amount),
      })),
      total,
      ...(isRec ? {} : { id: `${K.short}-${nextNo}`, kind }),
    };
    const next = (isRec ? receipts : custNotes).concat([rec]);
    setSaving(true);
    try {
      await dbTx([{ store: 'meta', op: 'put', key: isRec ? 'custreceipts' : 'custnotes', value: next }]);
      if (isRec) setReceipts(next);
      else setCustNotes(next);
      setLastNo(rec.no);
      setBillNoText(String(rec.no));
      setLines([]);
      setCurRow(0);
      setRefNo('');
      bumpRefresh();
      toast(`${K.name} # ${rec.no} saved.   Total: ${fmtM(rec.total)}`);
      dialog({
        title: 'Print',
        text: `${K.short} #: ${rec.no} is Saved. Print it?`,
        buttons: [
          {
            label: 'Yes',
            primary: true,
            value: 'yes',
            onClick: () => void printHTML(receiptHTML(rec), 'doc', prn),
          },
          { label: 'No', value: 'no' },
        ],
      });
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
        <span className="pay-title">{K.title}</span>
        <span className="pay-no">({nextNo})</span>
        <span className="pay-cnt" title="Saved today">
          {todayCnt}
        </span>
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
      </div>

      {K.help && <div className="pay-help">{K.help}</div>}

      <div className="g-wrap">
        <table className="g">
          <thead>
            <tr>
              <th style={{ width: '32%' }}>Customer Name</th>
              <th style={{ width: '16%' }}>Town</th>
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
                      value={l ? l.name : ''}
                      items={custPickerItems}
                      emptyText="No customer found. Add from Customers."
                      onChange={() => {}}
                      onPick={(name) => chooseCustomer(i, name)}
                      onFocus={() => setCurRow(i)}
                    />
                  </td>
                  <td className="l c-city">{l ? l.town : ''}</td>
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
              {curCust ? [curCust.address, curCust.town].filter(Boolean).join(', ') : ''}
            </span>
          </div>
          <div className="ps-row">
            <span className="b">Phone</span>
            <span className="box pi-tel">
              {curCust ? [curCust.tel, curCust.mobile].filter(Boolean).join(' / ') : ''}
            </span>
            <span className="b">Balance</span>
            <span className="box pi-bal">{curCust ? balText(custBalance(curCust.name)) : '0.00'}</span>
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
