import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePos } from '../../context/PosContext';
import type { Customer, CustReceipt, PosWindow } from '../../types/pos';
import { CVK, receiptHTML } from '../../utils/billTemplates';
import {
  cleanNum,
  cleanText,
  custKey,
  fmtDate,
  fmtM,
  fmtN,
  numStr,
  round2,
  sameText,
  toNum,
  todayISO,
} from '../../utils/format';
import { nextTerminalSeq } from '../../utils/terminal';
import { printHTML } from '../../utils/printEngine';
import { IconClose, IconPrn, IconSave } from '../layout/Icons';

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

  // Customer inline search state
  const [activeEditRow, setActiveEditRow] = useState<number | null>(null);
  const [custQuery, setCustQuery] = useState('');
  const [popAnchor, setPopAnchor] = useState<HTMLInputElement | null>(null);
  const [popMatches, setPopMatches] = useState<Customer[]>([]);
  const [popIdx, setPopIdx] = useState(0);
  const [popRect, setPopRect] = useState<{ left: number; top: number; width: number }>({
    left: 0,
    top: 0,
    width: 520,
  });

  // Amount decimal draft while focused
  const [amtDraft, setAmtDraft] = useState<{ row: number; text: string } | null>(null);

  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!popAnchor || !popRef.current) return;
    const onEl = popRef.current.querySelector('.on') as HTMLElement | null;
    if (onEl) onEl.scrollIntoView({ block: 'nearest' });
  }, [popAnchor, popIdx, popMatches.length]);

  const sortedCustomers = useMemo(
    () => customers.slice().sort((a, b) => a.name.localeCompare(b.name)),
    [customers],
  );

  const curCust: Customer | undefined = lines[curRow]
    ? findCustomer(lines[curRow].name)
    : undefined;
  const total = round2(lines.reduce((a, l) => a + (l.amount || 0), 0));

  const searchCust = (qv: string): Customer[] => {
    const s = qv.trim().toLowerCase();
    if (!s) return [];
    const words = s.split(/\s+/);
    return sortedCustomers
      .filter((c) =>
        words.every(
          (wd) =>
            c.name.toLowerCase().includes(wd) || (c.town || '').toLowerCase().includes(wd),
        ),
      )
      .slice(0, 20);
  };

  const closePop = () => {
    setPopMatches([]);
    setPopAnchor(null);
    setPopIdx(0);
  };

  const openPopFor = (el: HTMLInputElement, list: Customer[]) => {
    const r = el.getBoundingClientRect();
    const wdt = Math.max(r.width, 520);
    setPopRect({
      left: Math.max(0, Math.min(r.left, window.innerWidth - wdt - 4)),
      top: Math.min(r.bottom, window.innerHeight - 200),
      width: wdt,
    });
    setPopAnchor(el);
    setPopMatches(list);
    setPopIdx(0);
  };

  const focusCell = (row: number, field: 'name' | 'desc' | 'amount', select = false) => {
    setTimeout(() => {
      const tr = tbodyRef.current?.querySelector(`tr[data-i="${row}"]`);
      const inp =
        (tr?.querySelector(`input[data-k="${field}"]`) as HTMLInputElement | null) ||
        (tr?.querySelector('input[data-k="name"]') as HTMLInputElement | null);
      if (inp) {
        inp.focus();
        if (select) inp.select();
      }
    }, 0);
  };

  const chooseCustomer = (row: number, c: Customer) => {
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
    setActiveEditRow(null);
    setCustQuery('');
    closePop();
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
      await dbTx([
        { store: 'meta', op: 'put', key: isRec ? 'custreceipts' : 'custnotes', value: next },
      ]);
      if (isRec) setReceipts(next);
      else setCustNotes(next);
      setLastNo(rec.no);
      setBillNoText(String(rec.no));
      setLines([]);
      setCurRow(0);
      setRefNo('');
      setActiveEditRow(null);
      setCustQuery('');
      setAmtDraft(null);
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

  const latestRef = useRef({
    linesLen: 0,
    handleSave,
    askClose,
    handleRemoveLine,
    handleView,
  });
  latestRef.current = {
    linesLen: lines.length,
    handleSave,
    askClose,
    handleRemoveLine,
    handleView,
  };

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+s': () => latestRef.current.handleSave(),
        'ctrl+s': () => latestRef.current.handleSave(),
        f5: () => latestRef.current.handleSave(),
        'alt+c': () => latestRef.current.askClose(),
        'alt+r': () => latestRef.current.handleRemoveLine(),
        'ctrl+delete': () => latestRef.current.handleRemoveLine(),
        'alt+v': () => latestRef.current.handleView(),
        'alt+p': () => latestRef.current.handleView(),
      },
      beforeClose: () => {
        if (latestRef.current.linesLen === 0) return true;
        latestRef.current.askClose();
        return false;
      },
    });
  }, [win.id, registerWinHandlers]);

  const rowCount = Math.max(lines.length + 1, MIN_ROWS);

  return (
    <div className="pay">
      <div className="pay-head">
        <h1 className="pay-title">{K.title}</h1>
        <span className="pay-no" title={`${K.name} number`}>
          ({nextNo})
        </span>
        <span className="box ro pay-cnt" title="Saved today">
          {todayCnt}
        </span>
        <label className="b">
          Date: <span className="box ro cr-date">{fmtDate(todayISO(), '/')}</span>
        </label>
        <label className="b">
          Ref#{' '}
          <input
            type="text"
            className="pay-ref cr-ref"
            maxLength={40}
            autoComplete="off"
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
        <span className="sp" />
        <input
          className="billno r"
          inputMode="numeric"
          placeholder="0"
          title="Type a number to view or print it"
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
          <IconPrn />
          <span>
            <u>V</u>iew/Print
          </span>
        </button>
      </div>

      <div className="g-wrap">
        <table className="g pg">
          <colgroup>
            <col style={{ width: '34%' }} />
            <col style={{ width: '20%' }} />
            <col style={{ width: '32%' }} />
            <col style={{ width: '14%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>Customer Name</th>
              <th>Town</th>
              <th>Description</th>
              <th>Amount</th>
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
                    <td />
                    <td className="c-city" />
                    <td />
                    <td />
                  </tr>
                );
              }
              const nameVal = activeEditRow === i ? custQuery : l ? l.name : '';
              return (
                <tr key={i} data-i={i} className={i === curRow ? 'cur' : ''}>
                  <td className="inp l c-sname">
                    <input
                      className="g-in"
                      data-k="name"
                      autoFocus={i === 0 && lines.length === 0}
                      autoComplete="off"
                      spellCheck={false}
                      value={nameVal}
                      onFocus={(e) => {
                        setCurRow(i);
                        setActiveEditRow(i);
                        setCustQuery(l ? l.name : '');
                        e.target.select();
                      }}
                      onBlur={() => {
                        setTimeout(() => {
                          closePop();
                          setActiveEditRow((prev) => (prev === i ? null : prev));
                        }, 150);
                      }}
                      onChange={(e) => {
                        const v = e.target.value;
                        setActiveEditRow(i);
                        setCustQuery(v);
                        if (v.trim()) {
                          openPopFor(e.currentTarget, searchCust(v));
                        } else {
                          closePop();
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          if (!popAnchor) {
                            const list = custQuery.trim()
                              ? searchCust(custQuery)
                              : sortedCustomers.slice(0, 20);
                            openPopFor(e.currentTarget, list);
                          } else if (popMatches.length > 0) {
                            setPopIdx((p) => (p + 1) % popMatches.length);
                          }
                          return;
                        }
                        if (e.key === 'ArrowUp' && popAnchor && popMatches.length > 0) {
                          e.preventDefault();
                          setPopIdx((p) => (p - 1 + popMatches.length) % popMatches.length);
                          return;
                        }
                        if (e.key === 'Escape' && popAnchor) {
                          e.preventDefault();
                          closePop();
                          return;
                        }
                        if (e.key === 'Enter' && !e.altKey && !e.ctrlKey) {
                          e.preventDefault();
                          const qStr = (activeEditRow === i ? custQuery : l?.name || '').trim();
                          if (!qStr && l) {
                            focusCell(i, 'desc', true);
                            return;
                          }
                          if (popAnchor && popMatches[popIdx]) {
                            chooseCustomer(i, popMatches[popIdx]);
                            return;
                          }
                          const exact = sortedCustomers.find((c) => sameText(c.name, qStr));
                          if (exact) {
                            chooseCustomer(i, exact);
                            return;
                          }
                          const list = searchCust(qStr);
                          if (list.length > 0) {
                            openPopFor(e.currentTarget, list);
                          } else {
                            toast('No customer found. Add it from Retail Sale › Customers.', true);
                          }
                        }
                      }}
                    />
                  </td>
                  <td className="l c-city">{l ? l.town : ''}</td>
                  <td className="inp l">
                    {l ? (
                      <input
                        className="g-in"
                        data-k="desc"
                        maxLength={120}
                        autoComplete="off"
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
                        value={amtDraft && amtDraft.row === i ? amtDraft.text : numStr(l.amount)}
                        onFocus={(e) => {
                          setCurRow(i);
                          setAmtDraft({ row: i, text: numStr(l.amount) });
                          setTimeout(() => e.target.select(), 0);
                        }}
                        onBlur={() => setAmtDraft(null)}
                        onChange={(e) => {
                          const v = cleanNum(e.target.value);
                          setAmtDraft({ row: i, text: v });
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

      {popAnchor &&
        createPortal(
          <div
            ref={popRef}
            className="g-pop"
            style={{
              left: popRect.left,
              top: popRect.top,
              width: popRect.width,
            }}
          >
            {popMatches.length === 0 ? (
              <div className="pop-empty">
                No customer found. Add it from Retail Sale &rsaquo; Customers.
              </div>
            ) : (
              popMatches.map((c, j) => (
                <div
                  key={c.key}
                  className={'pop-i pop-s' + (j === popIdx ? ' on' : '')}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (activeEditRow !== null) chooseCustomer(activeEditRow, c);
                  }}
                >
                  <span className="pn">{c.name}</span>
                  <span>{c.town || ''}</span>
                  <span className="pb">{fmtN(custBalance(c.name))}</span>
                </div>
              ))
            )}
          </div>,
          document.body,
        )}

      <div className="pay-bot">
        <div className="pb-info">
          <span className="b">Address</span>
          <span className="box ro pi-addr">{curCust ? curCust.address || '' : ''}</span>
          <span className="b">Phone:</span>
          <span className="box ro pi-tel">
            {curCust ? curCust.tel || curCust.mobile || '' : ''}
          </span>
          <span className="b">Balance:</span>
          <span
            className="box pi-bal"
            title="Customer balance before this entry (what the customer owes us)"
          >
            {curCust ? fmtN(custBalance(curCust.name)) : '0.00'}
          </span>
          <span className="b">P/N</span>
          <span className="box ro pi-pn" title="Contact person">
            {curCust ? curCust.person || '' : ''}
          </span>
        </div>

        <div className="pb-right">
          <div className="ps-row" style={{ justifyContent: 'flex-end' }}>
            <span className="b">Total Amount</span>
            <span className="box pay-total">{fmtM(total)}</span>
          </div>
          {K.help ? <div className="pay-help pb-help">{K.help}</div> : null}
          <div className="ps-row pb-act">
            <button type="button" className="lnk" onClick={handleRemoveLine}>
              <span>
                <u>R</u>emove Line
              </span>
            </button>
            <button type="button" className="wbtn" onClick={handleSave}>
              <IconSave />
              <span>
                <u>S</u>ave
              </span>
            </button>
            <button type="button" className="wbtn" onClick={askClose}>
              <IconClose />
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
