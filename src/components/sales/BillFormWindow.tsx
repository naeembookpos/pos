import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { COUNTER_BOOKED_BY, SALE_TYPES } from '../../constants/storeConfig';
import type {
  Bill,
  BillLine,
  Item,
  Kit,
  PosWindow,
  Purchase,
  PurchaseLine,
} from '../../types/pos';
import {
  balText,
  cleanNum,
  cleanText,
  custKey,
  fmtDate,
  fmtM,
  fmtN,
  fmtQty,
  inWords,
  numStr,
  round2,
  sameText,
  toNum,
  todayISO,
} from '../../utils/format';
import { billHTML, purchaseHTML } from '../../utils/billTemplates';
import {
  barcodeQty,
  cartonOf,
  CASH_KEY,
  costOf,
  exactItemMatch,
  GENERAL_KEY,
  nextBillNo,
  nextDayNo,
  nextPurchaseNo,
  printRateOf,
  searchItemsList,
  slabPick,
  tradeRateOf,
} from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';
import { ItemSearchPop } from '../common/ItemSearchPop';
import { SuggestPicker } from '../common/SuggestPicker';
import { KitPickerDialog } from '../kits/KitPickerDialog';

export interface BillFormProps {
  kind: 'retail' | 'trade' | 'purchase';
  startReturn?: boolean;
  origBill?: Bill;
}

interface DraftRow {
  code: number;
  name: string;
  ctn: number;
  pack: number;
  qty: number;
  bon: number;
  rate: number;
  printRate: number;
  disc: number;
  discManual: boolean;
}

const MIN_ROWS = 28;

export const BillFormWindow: React.FC<{ win: PosWindow; props: BillFormProps }> = ({
  win,
  props,
}) => {
  const { kind } = props;
  const isP = kind === 'purchase';
  const isT = kind === 'trade';
  const isR = kind === 'retail';

  const {
    items,
    setItems,
    bills,
    setBills,
    purchases,
    setPurchases,
    customers,
    suppliers,
    lists,
    itemByCode,
    findCustomer,
    findSupplier,
    stockOf,
    custBalance,
    supBalance,
    can,
    curName,
    dbTx,
    confirmSave,
    dialog,
    toast,
    printAfterSave,
    billTemplateCtx,
    openDocViewer,
    openAction,
    registerWinHandlers,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const canChRate = isP || can('sales.change_rate_on_sale_bill');
  const canChDisc = isP || can('sales.change_discount_on_sale_bill');
  const canLess = isP || can('sales.open_sale_discount');

  const [isReturn, setIsReturn] = useState(!!props.startReturn);
  const [returnOf, setReturnOf] = useState<number | undefined>(props.origBill?.no);
  const [rows, setRows] = useState<DraftRow[]>(() => {
    if (props.origBill && !isP) {
      return props.origBill.lines.map((l) => {
        const it = items.find((x) => x.code === l.code);
        const pk = it ? cartonOf(it) : 1;
        return {
          code: l.code,
          name: l.name,
          ctn: pk > 1 ? Math.floor(l.qty / pk) : 0,
          pack: pk,
          qty: l.qty,
          bon: 0,
          rate: l.rate,
          printRate: l.printRate || l.rate,
          disc: l.disc || 0,
          discManual: true,
        };
      });
    }
    return [];
  });

  const [curRow, setCurRow] = useState(0);
  const [saving, setSaving] = useState(false);
  const [kitOpen, setKitOpen] = useState(false);
  const [viewBillNo, setViewBillNo] = useState('');
  const [lastNo, setLastNo] = useState<number | null>(null);

  // Header state
  const [saleType, setSaleType] = useState<string>(props.origBill?.saleType || SALE_TYPES[0]);
  const [custName, setCustName] = useState<string>(
    props.origBill
      ? props.origBill.customer || props.origBill.name || 'Cash Customer'
      : isT
        ? ''
        : 'Cash Customer',
  );
  const [refNo, setRefNo] = useState(
    props.origBill ? `Return of Bill# ${props.origBill.no}` : '',
  );
  const [salesman, setSalesman] = useState(
    props.origBill?.salesman || props.origBill?.bookedBy || (isT ? COUNTER_BOOKED_BY : ''),
  );
  const [note, setNote] = useState(props.origBill?.note || '');
  const [supKey, setSupKey] = useState(GENERAL_KEY);
  const [supText, setSupText] = useState(() => findSupplier(GENERAL_KEY)?.name || 'General Supplier');
  const [invNo, setInvNo] = useState('');
  const [invDate, setInvDate] = useState(todayISO());

  // Totals / Payment inputs
  const [lessPct, setLessPct] = useState<number>(Number(props.origBill?.lessPct || 0));
  const [cashRec, setCashRec] = useState<string>('');
  const [freight, setFreight] = useState<number>(0);
  const [staxPct, setStaxPct] = useState<number>(0);
  const [adjust, setAdjust] = useState<number>(0);

  // Item Search / Grid Input state
  const [entryText, setEntryText] = useState('');
  const [activeEditIdx, setActiveEditIdx] = useState<number | null>(null);
  const [popMatches, setPopMatches] = useState<Item[]>([]);
  const [popIdx, setPopIdx] = useState(0);
  const [popAnchor, setPopAnchor] = useState<HTMLElement | null>(null);

  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const cashInpRef = useRef<HTMLInputElement>(null);
  const lessInpRef = useRef<HTMLInputElement>(null);
  const custInpRef = useRef<HTMLInputElement>(null);

  const docNo = useMemo(() => {
    if (isP) return nextPurchaseNo(purchases, suppliers);
    return nextBillNo(bills);
  }, [isP, purchases, suppliers, bills]);

  const todayCount = useMemo(() => {
    const t = todayISO();
    if (isP) return purchases.filter((p) => p.date === t).length + 1;
    return bills.filter((b) => b.kind === kind && b.date === t).length + 1;
  }, [isP, purchases, bills, kind]);

  const custObj = useMemo(() => findCustomer(custName), [findCustomer, custName]);
  const supObj = useMemo(() => findSupplier(supKey), [findSupplier, supKey]);

  const custPickerItems = useMemo(
    () =>
      customers
        .filter((c) => c.key !== CASH_KEY)
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((c) => ({
          name: c.name,
          sub: [c.town, c.tel].filter(Boolean).join('  ·  '),
          right: can('sales.rpt.customer_balances') ? 'Bal ' + fmtM(custBalance(c.name)) : '',
        })),
    [customers, custBalance, can],
  );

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

  const smPickerItems = useMemo(
    () => [
      { name: COUNTER_BOOKED_BY },
      ...lists.salesman.map((n) => {
        const info = lists.smInfo.find((x) => sameText(x.name, n));
        return { name: n, sub: info?.tel || '' };
      }),
    ],
    [lists],
  );

  const calcRowNums = (r: DraftRow) => {
    const gross = round2(r.qty * r.rate);
    const discAmt = round2((gross * r.disc) / 100);
    const net = round2(gross - discAmt);
    return { gross, discAmt, net };
  };

  const totals = useMemo(() => {
    let totalQty = 0;
    let totalBon = 0;
    let totalCtn = 0;
    let gross = 0;
    let lineDisc = 0;
    let netValue = 0;
    let prTotal = 0;
    rows.forEach((r) => {
      const c = calcRowNums(r);
      totalQty += r.qty;
      totalBon += r.bon;
      totalCtn += r.ctn;
      gross += c.gross;
      lineDisc += c.discAmt;
      netValue += c.net;
      prTotal += r.qty * r.printRate;
    });
    netValue = round2(netValue);
    const lessAmt = round2((netValue * lessPct) / 100);
    const afterLess = round2(netValue - lessAmt);
    if (isP) {
      const staxAmt = round2((afterLess * staxPct) / 100);
      const net = round2(afterLess + freight + staxAmt + adjust);
      return {
        totalQty: round2(totalQty),
        totalBon: round2(totalBon),
        totalCtn: round2(totalCtn),
        gross: round2(gross),
        lineDisc: round2(lineDisc),
        netValue,
        lessAmt,
        staxAmt,
        net,
        prTotal: round2(prTotal),
      };
    }
    return {
      totalQty: round2(totalQty),
      totalBon: round2(totalBon),
      totalCtn: round2(totalCtn),
      gross: round2(gross),
      lineDisc: round2(lineDisc),
      netValue,
      lessAmt,
      staxAmt: 0,
      net: afterLess,
      prTotal: round2(prTotal),
    };
  }, [rows, lessPct, freight, staxPct, adjust, isP]);

  const focusCell = useCallback((rowIdx: number, col: string, select = false) => {
    setTimeout(() => {
      const tr = tbodyRef.current?.querySelector(`tr[data-i="${rowIdx}"]`);
      const inp = tr?.querySelector(`input[data-k="${col}"]`) as HTMLInputElement | null;
      if (inp) {
        inp.focus();
        if (select) inp.select();
      }
    }, 0);
  }, []);

  const addItemToRow = useCallback(
    (it: Item, targetIdx: number, qtyMul = 1, mergeIfExists = true) => {
      if (it.flags?.notSaleable && !isP && !isReturn) {
        toast(`"${it.itemName}" is marked Not Saleable`, true);
        return;
      }
      if (it.flags?.notPurchaseable && isP && !isReturn) {
        toast(`"${it.itemName}" is marked Not Purchaseable`, true);
        return;
      }
      if (it.flags?.controlled && !isP && !can('sales.controlled_item_sale')) {
        toast(`"${it.itemName}" requires Controlled Item Sale permission`, true);
        return;
      }

      const pk = cartonOf(it);
      const pr = printRateOf(it);
      const baseRate = isP
        ? toNum(it.pp) || toNum(it.cost) || 0
        : isT
          ? tradeRateOf(it)
          : pr;
      const baseDisc = isP
        ? toNum(it.tpDisc) || 0
        : isT
          ? 0
          : toNum(it.discount) || 0;

      let finalRate = baseRate;
      let finalDisc = baseDisc;

      setRows((prev) => {
        if (mergeIfExists && targetIdx >= prev.length) {
          const exIdx = prev.findIndex((x) => x.code === it.code);
          if (exIdx >= 0) {
            const old = prev[exIdx];
            const nq = round2(old.qty + qtyMul);
            const slabs = isT ? it.tdSlabs || it.tpSlabs : isR ? it.rpSlabs : undefined;
            const sl = !old.discManual && slabs ? slabPick(slabs, nq) : null;
            const updated: DraftRow = {
              ...old,
              qty: nq,
              rate: sl?.rate ?? old.rate,
              disc: sl?.disc ?? old.disc,
            };
            setCurRow(exIdx);
            return prev.map((x, j) => (j === exIdx ? updated : x));
          }
        }
        const slabs = isT ? it.tdSlabs || it.tpSlabs : isR ? it.rpSlabs : undefined;
        const sl = slabs ? slabPick(slabs, qtyMul) : null;
        if (sl?.rate != null) finalRate = sl.rate;
        if (sl?.disc != null) finalDisc = sl.disc;

        const newRow: DraftRow = {
          code: it.code,
          name: it.itemName || '',
          ctn: isP && pk > 1 ? Math.floor(qtyMul / pk) : 0,
          pack: pk,
          qty: qtyMul,
          bon: 0,
          rate: finalRate,
          printRate: pr,
          disc: finalDisc,
          discManual: false,
        };
        if (targetIdx < prev.length) {
          setCurRow(targetIdx);
          return prev.map((x, j) => (j === targetIdx ? newRow : x));
        }
        setCurRow(prev.length);
        return [...prev, newRow];
      });

      setEntryText('');
      setActiveEditIdx(null);
      setPopMatches([]);
      setPopAnchor(null);
      focusCell(mergeIfExists && targetIdx >= rows.length ? rows.length : targetIdx, 'qty', true);
    },
    [isP, isT, isR, isReturn, can, toast, focusCell, rows.length],
  );

  const handleInsertKit = (kit: Kit, copies: number) => {
    setKitOpen(false);
    setRows((prev) => {
      const next = prev.slice();
      kit.lines.forEach((kl) => {
        const it = itemByCode(kl.code);
        if (!it) return;
        const addQty = round2(kl.qty * copies);
        const idx = next.findIndex((r) => r.code === it.code);
        if (idx >= 0) {
          next[idx] = { ...next[idx], qty: round2(next[idx].qty + addQty) };
        } else {
          const pr = printRateOf(it);
          next.push({
            code: it.code,
            name: it.itemName,
            ctn: 0,
            pack: cartonOf(it),
            qty: addQty,
            bon: 0,
            rate: isT ? tradeRateOf(it) : pr,
            printRate: pr,
            disc: isT ? 0 : toNum(it.discount) || 0,
            discManual: false,
          });
        }
      });
      return next;
    });
    toast(`Inserted kit "${kit.school} — ${kit.cls}" (x${copies})`);
  };

  // Current selected item's recent history for the bottom panel
  const activeItem = rows[curRow] ? itemByCode(rows[curRow].code) : undefined;

  const custRecentBills = useMemo(() => {
    if (isP) return [];
    const ck = custKey(custName);
    if (!ck || ck === CASH_KEY) return [];
    return bills
      .filter((b) => custKey(b.customer || b.name) === ck)
      .slice()
      .sort((a, b) => b.no - a.no)
      .slice(0, 8);
  }, [isP, bills, custName]);

  const itemRecentPurchases = useMemo(() => {
    if (!isP || !activeItem) return [];
    const out: { date: string; no: number; sup: string; qty: number; bon: number; rate: number; disc: number; net: number }[] = [];
    purchases
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || b.no - a.no)
      .forEach((p) => {
        p.lines.forEach((l) => {
          if (l.code === activeItem.code) {
            out.push({
              date: p.date,
              no: p.no,
              sup: p.supplier,
              qty: l.qty,
              bon: l.bon || 0,
              rate: l.rate,
              disc: l.disc,
              net: l.net,
            });
          }
        });
      });
    return out.slice(0, 8);
  }, [isP, activeItem, purchases]);

  const handleRemoveLine = () => {
    if (curRow >= rows.length) {
      toast('Click on a line first, then Remove Line.');
      return;
    }
    setRows((prev) => prev.filter((_, i) => i !== curRow));
    const nr = Math.min(curRow, Math.max(0, rows.length - 1));
    setCurRow(nr);
    focusCell(nr, 'item');
  };

  const handleViewBillNo = (andPrint = false) => {
    const n = parseInt(viewBillNo, 10) || lastNo;
    if (!n) {
      toast('Enter a document number to view.', true);
      return;
    }
    if (isP) {
      const p = purchases.find((x) => x.no === n);
      if (!p) {
        toast(`Purchase # ${n} not found`, true);
        return;
      }
      if (andPrint) void printHTML(purchaseHTML(p), 'doc', prn);
      else
        openDocViewer({
          title: `Purchase # ${p.no}`,
          html: purchaseHTML(p),
          printKind: 'doc',
        });
      return;
    }
    const b = bills.find((x) => x.no === n);
    if (!b) {
      toast(`Bill # ${n} not found`, true);
      return;
    }
    if (andPrint) void printHTML(billHTML(b, billTemplateCtx), 'thermal', prn);
    else
      openDocViewer({
        title: `Bill # ${b.no}`,
        html: billHTML(b, billTemplateCtx),
        printKind: 'thermal',
        bill: b,
      });
  };

  const resetAfterSave = (savedNo: number) => {
    setLastNo(savedNo);
    setViewBillNo(String(savedNo));
    setRows([]);
    setCurRow(0);
    setLessPct(0);
    setCashRec('');
    setFreight(0);
    setStaxPct(0);
    setAdjust(0);
    setRefNo('');
    setNote('');
    setInvNo('');
    setIsReturn(false);
    setReturnOf(undefined);
    if (isT) setCustName('');
    else if (isR) setCustName('Cash Customer');
    focusCell(0, 'item');
  };

  const doSave = async (withPrint = true) => {
    if (saving) return;
    if (rows.length === 0) {
      toast('Add at least one item before saving.', true);
      focusCell(0, 'item');
      return;
    }
    const badQty = rows.findIndex((r) => !(r.qty > 0));
    if (badQty >= 0) {
      toast(`Enter Qty > 0 on line ${badQty + 1}`, true);
      focusCell(badQty, 'qty', true);
      return;
    }
    if (isT && !cleanText(custName)) {
      toast('Select a Customer for Trade Invoice.', true);
      custInpRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      if (isP) {
        const sup = supObj || suppliers[0];
        const no = nextPurchaseNo(purchases, suppliers);
        const pLines: PurchaseLine[] = rows.map((r) => {
          const c = calcRowNums(r);
          const factor = totals.netValue ? totals.net / totals.netValue : 1;
          const totalUnits = r.qty + r.bon;
          const nrv = totalUnits > 0 ? round2((c.net * factor) / totalUnits) : r.rate;
          const it = itemByCode(r.code);
          return {
            code: r.code,
            name: r.name,
            ctn: r.ctn,
            pack: r.pack,
            qty: r.qty,
            bon: r.bon,
            rate: r.rate,
            disc: r.disc,
            discAmt: c.discAmt,
            net: c.net,
            nrv,
            costBefore: it ? costOf(it) : 0,
            costAfter: nrv,
          };
        });
        const pur: Purchase = {
          no,
          isReturn: isReturn || undefined,
          date: todayISO(),
          createdAt: new Date().toISOString(),
          supplier: sup?.name || supText,
          supplierKey: sup?.key || supKey,
          invoiceNo: cleanText(invNo),
          invoiceDate: invDate || todayISO(),
          remarks: cleanText(note),
          lines: pLines,
          totalQty: totals.totalQty,
          totalBon: totals.totalBon,
          gross: totals.gross,
          lineDisc: totals.lineDisc,
          netValue: totals.netValue,
          lessPct,
          lessAmt: totals.lessAmt,
          freight,
          staxPct,
          staxAmt: totals.staxAmt,
          adjust,
          net: totals.net,
          prevBalance: sup ? supBalance(sup.key) : 0,
        };
        const updatedItems = items.slice();
        const txOps: Parameters<typeof dbTx>[0] = [{ store: 'purchases', op: 'add', value: pur }];
        if (!isReturn) {
          pLines.forEach((l) => {
            const idx = updatedItems.findIndex((it) => it.code === l.code);
            if (idx >= 0 && l.nrv != null) {
              const u: Item = {
                ...updatedItems[idx],
                pp: l.rate,
                cost: l.nrv,
                costUpdatedOn: todayISO(),
              };
              updatedItems[idx] = u;
              txOps.push({ store: 'items', op: 'put', value: u });
            }
          });
        }
        await dbTx(txOps);
        setPurchases((prev) => [...prev, pur]);
        setItems(updatedItems);
        bumpRefresh();
        toast(`${isReturn ? 'Purchase Return' : 'Purchase'} # ${pur.no} saved. Net: ${fmtM(pur.net)}`);
        if (withPrint) void printHTML(purchaseHTML(pur), 'doc', prn);
        resetAfterSave(pur.no);
        return;
      }

      // Retail or Trade Bill
      const no = nextBillNo(bills);
      const bLines: BillLine[] = rows.map((r) => {
        const c = calcRowNums(r);
        const it = itemByCode(r.code);
        return {
          code: r.code,
          name: r.name,
          qty: r.qty,
          rate: r.rate,
          printRate: r.printRate,
          disc: r.disc,
          discAmt: c.discAmt,
          net: c.net,
          cost: round2(it ? costOf(it) : 0),
        };
      });
      const ck = custObj ? custObj.key : isT ? custKey(custName) : '';
      const bill: Bill = {
        no,
        dayNo: nextDayNo(bills),
        soldBy: curName(),
        kind: isT ? 'trade' : 'retail',
        isReturn: isReturn || undefined,
        returnOf,
        date: todayISO(),
        createdAt: new Date().toISOString(),
        lines: bLines,
        totalQty: totals.totalQty,
        gross: totals.gross,
        lineDisc: totals.lineDisc,
        lessPct,
        lessAmt: totals.lessAmt,
        net: totals.net,
      };
      if (isT) {
        Object.assign(bill, {
          customer: cleanText(custName),
          address: custObj?.address || '',
          person: custObj?.person || '',
          town: custObj?.town || '',
          tel: custObj?.tel || '',
          bookedBy: cleanText(salesman) || COUNTER_BOOKED_BY,
          note: cleanText(note),
          prevBalance: custBalance(custName),
        });
      } else {
        Object.assign(bill, {
          saleType,
          custKey: ck,
          name: cleanText(custName) || 'Cash Customer',
          ref: cleanText(refNo),
          salesman: cleanText(salesman),
          prevBalance: ck && ck !== CASH_KEY ? custBalance(custName) : undefined,
        });
      }

      await dbTx([{ store: 'bills', op: 'add', value: bill }]);
      setBills((prev) => [...prev, bill]);
      bumpRefresh();
      toast(`${isReturn ? 'Return' : isT ? 'Trade Invoice' : 'Bill'} # ${bill.no} saved. Net: ${fmtM(bill.net)}`);
      if (withPrint) printAfterSave(bill);
      resetAfterSave(bill.no);
    } finally {
      setSaving(false);
    }
  };

  const handleSave = (withPrint = true) => {
    if (saving) return;
    const label = isP
      ? isReturn
        ? 'purchase return'
        : 'purchase'
      : isReturn
        ? 'sale return'
        : isT
          ? 'trade invoice'
          : 'sale bill';
    confirmSave(() => doSave(withPrint), label, () => rows.length === 0);
  };

  const askClose = () => {
    if (rows.length === 0) {
      closeWin(win.id, true);
      return;
    }
    dialog({
      title: 'Close',
      text: 'This form has unsaved items. Close anyway?',
      buttons: [
        { label: 'Yes', primary: true, value: 'yes', onClick: () => closeWin(win.id, true) },
        { label: 'No', value: 'no' },
      ],
    });
  };

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        f2: () => focusCell(rows.length, 'item'),
        f3: () => focusCell(rows.length, 'item'),
        f5: () => handleSave(true),
        'alt+s': () => handleSave(true),
        'ctrl+s': () => handleSave(true),
        f6: () => handleSave(false),
        f8: handleRemoveLine,
        'alt+r': handleRemoveLine,
        'ctrl+delete': handleRemoveLine,
        ...(isP ? {} : { f9: () => setKitOpen(true) }),
        'alt+l': () => {
          if (isR && cashInpRef.current) cashInpRef.current.focus();
          else lessInpRef.current?.focus();
        },
        'alt+v': () => handleViewBillNo(false),
        'alt+p': () => handleViewBillNo(true),
        'alt+c': askClose,
      },
      beforeClose: () => {
        if (rows.length === 0) return true;
        askClose();
        return false;
      },
    });
  });

  const cashNum = toNum(cashRec) || 0;
  const change = cashNum > 0 ? round2(cashNum - totals.net) : 0;
  const rowCount = Math.max(rows.length + 1, MIN_ROWS);

  // Entry grid row search handlers
  const handleEntryText = (rowIdx: number, val: string, el: HTMLElement) => {
    setActiveEditIdx(rowIdx);
    setEntryText(val);
    if (val.trim()) {
      setPopMatches(searchItemsList(items, val, 30));
      setPopIdx(0);
      setPopAnchor(el);
    } else {
      setPopMatches([]);
      setPopAnchor(null);
    }
  };

  const handleEntryKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, rowIdx: number) => {
    if (popMatches.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setPopIdx((i) => (i + 1) % popMatches.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setPopIdx((i) => (i - 1 + popMatches.length) % popMatches.length);
        return;
      }
    }
    if (e.key === 'Escape' && popMatches.length > 0) {
      e.preventDefault();
      setPopMatches([]);
      setPopAnchor(null);
      return;
    }
    if (e.key === 'Enter' && !e.altKey && !e.ctrlKey) {
      e.preventDefault();
      const q = (activeEditIdx === rowIdx ? entryText : rows[rowIdx]?.name || '').trim();
      if (!q && rows[rowIdx]) {
        focusCell(rowIdx, 'qty', true);
        return;
      }
      const ex = exactItemMatch(items, q);
      if (ex) {
        const isBc = (ex.barcodes || []).some((b) => b && b.toLowerCase() === q.toLowerCase());
        const qMul = isBc ? barcodeQty(ex, q) : 1;
        addItemToRow(ex, rowIdx, qMul, true);
        return;
      }
      if (popMatches[popIdx]) {
        addItemToRow(popMatches[popIdx], rowIdx, 1, true);
        return;
      }
      toast(`No matching item for "${q}"`, true);
    }
  };

  return (
    <div className={`bill ${isP ? 'ps' : isT ? 'ts' : 'rs'}${isReturn ? ' ret' : ''}`}>
      {/* HEADER */}
      {isR && (
        <div className="rs-top">
          <div className="rs-ids">
            <div>
              <span className="h-cnt">({todayCount})</span>
              <span className="h-no">{docNo}</span>
            </div>
            <select
              className="rs-type"
              value={saleType}
              onChange={(e) => setSaleType(e.target.value)}
            >
              {SALE_TYPES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            {isReturn && <span className="ret-tag">RETURN MODE</span>}
          </div>

          <div className="rs-panel">
            <label>Customer</label>
            <div className="row-plus">
              <SuggestPicker
                inputRef={custInpRef}
                value={custName}
                items={custPickerItems}
                freshText="Cash / Walk-in customer"
                onChange={setCustName}
                onEnterAfter={() => focusCell(rows.length, 'item')}
              />
              <button
                type="button"
                className="wbtn sm"
                title="New Customer"
                onClick={() => openAction('openCustomerForm', { custKey: null })}
              >
                +
              </button>
            </div>
            <label>Salesman</label>
            <SuggestPicker
              className="rs-sales"
              value={salesman}
              items={smPickerItems}
              freshText="One-time salesman"
              onChange={setSalesman}
            />
            <label>Ref#</label>
            <input type="text" value={refNo} onChange={(e) => setRefNo(e.target.value)} />
          </div>

          <div className="rs-right">
            <div className="lcd">{fmtN(totals.net)}</div>
            <div className="rs-bal">
              {custObj && custObj.key !== CASH_KEY && (
                <span>Balance: {balText(custBalance(custObj.name))}</span>
              )}
            </div>
          </div>
        </div>
      )}

      {isT && (
        <div className="ts-head">
          <div className="ts-ids">
            <span className="h-cnt">({todayCount})</span>
            <span className="h-no">{docNo}</span>
            {isReturn && <span className="ret-tag">TRADE RETURN</span>}
          </div>
          <div className="ts-cust">
            <label className="cl">Customer *</label>
            <div className="row-plus">
              <SuggestPicker
                inputRef={custInpRef}
                value={custName}
                items={custPickerItems}
                freshText="New / Walk-in customer"
                onChange={setCustName}
                onEnterAfter={() => focusCell(rows.length, 'item')}
              />
              <button
                type="button"
                className="wbtn sm"
                onClick={() => openAction('openCustomerForm', { custKey: null })}
              >
                +
              </button>
            </div>
            <label className="cl">Booked By</label>
            <SuggestPicker value={salesman} items={smPickerItems} onChange={setSalesman} />

            <label className="cl">Town</label>
            <input type="text" readOnly value={custObj?.town || ''} />
            <label className="cl">Phone</label>
            <input type="text" readOnly value={custObj?.tel || ''} />

            <label className="cl">Address</label>
            <input type="text" readOnly value={custObj?.address || ''} />
            <label className="cl">Prev Bal</label>
            <input
              type="text"
              readOnly
              value={custName ? balText(custBalance(custName)) : '0.00'}
            />

            <div className="lcd" style={{ gridColumn: '1 / -1' }}>
              {fmtN(totals.net)}
            </div>
          </div>
          <div className="ts-note">
            <label className="hl">Note / Bilty:</label>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
      )}

      {isP && (
        <div className="ps-top">
          <div className="ps-ids">
            <span className="h-cnt">({todayCount})</span>
            <span className="h-no">{docNo}</span>
            <label className="chk" style={{ marginLeft: 8 }}>
              <input
                type="checkbox"
                checked={isReturn}
                onChange={(e) => setIsReturn(e.target.checked)}
              />{' '}
              Purchase Return
            </label>
          </div>
          <div className="ps-mid">
            <label className="b">Supplier</label>
            <div className="row-plus">
              <SuggestPicker
                className="p-sup"
                value={supText}
                items={supPickerItems}
                emptyText="No supplier found"
                onChange={(v) => setSupText(v)}
                onPick={(name) => {
                  const s = suppliers.find((x) => sameText(x.name, name));
                  if (s) setSupKey(s.key);
                }}
                onEnterAfter={() => focusCell(rows.length, 'item')}
              />
              <button
                type="button"
                className="wbtn sm"
                title="New Supplier"
                onClick={() =>
                  openAction('openSupplierForm', {
                    supKey: null,
                    onSaved: (newK: string) => {
                      setSupKey(newK);
                      const s = findSupplier(newK);
                      if (s) setSupText(s.name);
                    },
                  })
                }
              >
                +
              </button>
            </div>
            <label className="b">Invoice#</label>
            <input type="text" value={invNo} onChange={(e) => setInvNo(e.target.value)} />
            <label className="b">Inv Date</label>
            <input type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} />
            <label className="b">Remarks</label>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="ps-right">
            <div className="lcd">{fmtN(totals.net)}</div>
            <div className="rs-bal">
              Balance: {supObj ? balText(supBalance(supObj.key)) : '0.00'}
            </div>
          </div>
        </div>
      )}

      {/* ENTRY GRID */}
      <div className="g-wrap">
        <table className="g">
          <thead>
            {isP ? (
              <tr>
                <th style={{ width: 65 }}>Code</th>
                <th>Product / Item Name</th>
                <th style={{ width: 62 }}>Ctn</th>
                <th style={{ width: 58 }}>Pack</th>
                <th style={{ width: 72 }}>Qty</th>
                <th style={{ width: 58 }}>Bon</th>
                <th style={{ width: 82 }}>Rate</th>
                <th style={{ width: 65 }}>Disc%</th>
                <th style={{ width: 98 }}>Net Value</th>
              </tr>
            ) : (
              <tr>
                <th style={{ width: 65 }}>Code</th>
                <th>Item Description</th>
                <th style={{ width: 72 }}>Qty</th>
                <th style={{ width: 85 }}>Sold Rate</th>
                <th style={{ width: 82 }}>Print Rate</th>
                <th style={{ width: 68 }}>Disc%</th>
                <th style={{ width: 105 }}>Net Value</th>
              </tr>
            )}
          </thead>
          <tbody ref={tbodyRef}>
            {Array.from({ length: rowCount }, (_, i) => {
              const r = rows[i];
              const isEntry = i === rows.length;
              if (!r && !isEntry) {
                return (
                  <tr
                    key={i}
                    className="filler"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      focusCell(rows.length, 'item');
                    }}
                  >
                    <td colSpan={isP ? 9 : 7} />
                  </tr>
                );
              }
              const calc = r ? calcRowNums(r) : { net: 0 };
              const itemVal = activeEditIdx === i ? entryText : r ? r.name : '';
              return (
                <tr key={i} data-i={i} className={i === curRow ? 'cur' : ''}>
                  <td className="c">{r ? r.code : ''}</td>
                  <td className="inp l">
                    <input
                      className="g-in"
                      data-k="item"
                      autoFocus={i === 0 && rows.length === 0}
                      placeholder={isEntry ? 'Type item code, name or scan barcode (F2)...' : ''}
                      value={itemVal}
                      onFocus={(e) => {
                        setCurRow(i);
                        if (r) {
                          setActiveEditIdx(i);
                          setEntryText(r.name);
                          e.target.select();
                        }
                      }}
                      onBlur={() => {
                        setTimeout(() => {
                          setPopMatches([]);
                          setPopAnchor(null);
                          setActiveEditIdx((prev) => (prev === i ? null : prev));
                        }, 150);
                      }}
                      onChange={(e) => handleEntryText(i, e.target.value, e.currentTarget)}
                      onKeyDown={(e) => handleEntryKeyDown(e, i)}
                    />
                  </td>
                  {isP ? (
                    <>
                      <td className="inp">
                        {r ? (
                          <input
                            className="g-in"
                            data-k="ctn"
                            inputMode="decimal"
                            value={numStr(r.ctn)}
                            onFocus={(e) => {
                              setCurRow(i);
                              e.target.select();
                            }}
                            onChange={(e) => {
                              const ctn = toNum(cleanNum(e.target.value)) || 0;
                              setRows((prev) =>
                                prev.map((x, j) =>
                                  j === i
                                    ? { ...x, ctn, qty: round2(ctn * (x.pack || 1)) }
                                    : x,
                                ),
                              );
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                focusCell(i, 'qty', true);
                              }
                            }}
                          />
                        ) : null}
                      </td>
                      <td className="r">{r ? r.pack : ''}</td>
                    </>
                  ) : null}
                  <td className="inp">
                    {r ? (
                      <input
                        className="g-in"
                        data-k="qty"
                        inputMode="decimal"
                        value={numStr(r.qty)}
                        onFocus={(e) => {
                          setCurRow(i);
                          e.target.select();
                        }}
                        onChange={(e) => {
                          const q = toNum(cleanNum(e.target.value)) || 0;
                          const it = itemByCode(r.code);
                          const slabs = !isP && it ? (isT ? it.tdSlabs || it.tpSlabs : it.rpSlabs) : undefined;
                          const sl = !r.discManual && slabs ? slabPick(slabs, q) : null;
                          setRows((prev) =>
                            prev.map((x, j) =>
                              j === i
                                ? {
                                    ...x,
                                    qty: q,
                                    rate: sl?.rate ?? x.rate,
                                    disc: sl?.disc ?? x.disc,
                                  }
                                : x,
                            ),
                          );
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (isP) focusCell(i, 'bon', true);
                            else if (canChRate) focusCell(i, 'rate', true);
                            else focusCell(rows.length, 'item');
                          }
                        }}
                      />
                    ) : null}
                  </td>
                  {isP && (
                    <td className="inp">
                      {r ? (
                        <input
                          className="g-in"
                          data-k="bon"
                          inputMode="decimal"
                          value={numStr(r.bon)}
                          onFocus={(e) => {
                            setCurRow(i);
                            e.target.select();
                          }}
                          onChange={(e) => {
                            const bon = toNum(cleanNum(e.target.value)) || 0;
                            setRows((prev) => prev.map((x, j) => (j === i ? { ...x, bon } : x)));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusCell(i, 'rate', true);
                            }
                          }}
                        />
                      ) : null}
                    </td>
                  )}
                  <td className="inp">
                    {r ? (
                      <input
                        className="g-in"
                        data-k="rate"
                        inputMode="decimal"
                        readOnly={!canChRate}
                        value={numStr(r.rate)}
                        onFocus={(e) => {
                          setCurRow(i);
                          e.target.select();
                        }}
                        onChange={(e) => {
                          if (!canChRate) return;
                          const rate = toNum(cleanNum(e.target.value)) || 0;
                          setRows((prev) => prev.map((x, j) => (j === i ? { ...x, rate } : x)));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (canChDisc) focusCell(i, 'disc', true);
                            else focusCell(rows.length, 'item');
                          }
                        }}
                      />
                    ) : null}
                  </td>
                  {!isP && <td className="r">{r ? fmtN(r.printRate) : ''}</td>}
                  <td className="inp">
                    {r ? (
                      <input
                        className="g-in"
                        data-k="disc"
                        inputMode="decimal"
                        readOnly={!canChDisc}
                        value={numStr(r.disc)}
                        onFocus={(e) => {
                          setCurRow(i);
                          e.target.select();
                        }}
                        onChange={(e) => {
                          if (!canChDisc) return;
                          const disc = toNum(cleanNum(e.target.value)) || 0;
                          setRows((prev) =>
                            prev.map((x, j) => (j === i ? { ...x, disc, discManual: true } : x)),
                          );
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            focusCell(rows.length, 'item');
                          }
                        }}
                      />
                    ) : null}
                  </td>
                  <td className="r">{r ? fmtN(calc.net) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {popAnchor && (
          <ItemSearchPop
            anchorEl={popAnchor}
            items={popMatches}
            stockOf={stockOf}
            activeIdx={popIdx}
            onSelect={(it) => {
              const target = activeEditIdx ?? rows.length;
              addItemToRow(it, target, 1, target >= rows.length);
            }}
          />
        )}
      </div>

      {/* FOOTER */}
      {isR && (
        <div className="rs-bot">
          <div className="rb-l">
            <div className="tnr">
              Items: <b>{rows.length}</b> · Qty: <b>{fmtQty(totals.totalQty)}</b>
              {activeItem && <> · Stk: <b>{fmtQty(stockOf(activeItem.code))}</b></>}
            </div>
            <div className="rb-line">
              <button type="button" className="lnk" onClick={() => setKitOpen(true)}>
                <u>K</u>it Set (F9)
              </button>
              <button type="button" className="lnk" onClick={() => setIsReturn((r) => !r)}>
                {isReturn ? 'Normal Sale' : 'Return Mode'}
              </button>
              <button type="button" className="lnk" onClick={handleRemoveLine}>
                <u>R</u>emove Line (F8)
              </button>
              <input
                className="billno r"
                placeholder="Bill#"
                value={viewBillNo}
                onChange={(e) => setViewBillNo(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleViewBillNo(false);
                }}
              />
              <button type="button" className="tbtn" onClick={() => handleViewBillNo(false)}>
                View
              </button>
            </div>
          </div>

          <div className="rb-m">
            <div className="b">Cash Received (Alt+L)</div>
            <div className="rb-line">
              <input
                ref={cashInpRef}
                type="number"
                value={cashRec}
                placeholder="0"
                onChange={(e) => setCashRec(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSave(true);
                }}
              />
              <span className="b">Change: {fmtN(change)}</span>
            </div>
          </div>

          <div className="rb-r">
            <div className="rb-line">
              <span className="b">Print Total</span>
              <span className="box">{fmtN(totals.prTotal)}</span>
              <span className="b">Disc</span>
              <span className="box">{fmtN(totals.lineDisc)}</span>
            </div>
            <div className="rb-line">
              <span className="b">Less %</span>
              <input
                ref={lessInpRef}
                type="number"
                readOnly={!canLess}
                value={lessPct || ''}
                placeholder="0"
                onChange={(e) => setLessPct(toNum(e.target.value) || 0)}
              />
              <span className="b">Less Amt</span>
              <span className="box">{fmtN(totals.lessAmt)}</span>
              <span className="big">Net: {fmtN(totals.net)}</span>
            </div>
            <div className="rb-btns">
              <button type="button" className="wbtn" onClick={() => handleSave(true)}>
                Save &amp; Print (F5)
              </button>
              <button type="button" className="wbtn" onClick={() => handleSave(false)}>
                Save (F6)
              </button>
              <button type="button" className="wbtn" onClick={askClose}>
                Close (Alt+C)
              </button>
            </div>
          </div>
        </div>
      )}

      {isT && (
        <div className="ts-bot">
          <div className="sh-box">
            <table>
              <thead>
                <tr>
                  <th colSpan={4}>Customer Recent Bills</th>
                </tr>
                <tr>
                  <th>Bill#</th>
                  <th>Date</th>
                  <th className="r">Qty</th>
                  <th className="r">Amount</th>
                </tr>
              </thead>
              <tbody>
                {custRecentBills.length === 0 ? (
                  <tr className="empty">
                    <td colSpan={4}>No recent bills</td>
                  </tr>
                ) : (
                  custRecentBills.map((b) => (
                    <tr
                      key={b.no}
                      onDoubleClick={() =>
                        openDocViewer({
                          title: `Bill # ${b.no}`,
                          html: billHTML(b, billTemplateCtx),
                          printKind: 'thermal',
                          bill: b,
                        })
                      }
                    >
                      <td>{b.no}</td>
                      <td>{fmtDate(b.date, '/')}</td>
                      <td className="r">{fmtQty(b.totalQty)}</td>
                      <td className="r">{fmtM(b.net)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="ts-tot">
            <div className="t-words">{inWords(totals.net)}</div>
            <div className="tl">
              <span>Qty: {fmtQty(totals.totalQty)}</span>
              <span>Gross: {fmtN(totals.gross)}</span>
              <span>Disc: {fmtN(totals.lineDisc)}</span>
              <span>
                Less%{' '}
                <input
                  ref={lessInpRef}
                  type="number"
                  readOnly={!canLess}
                  style={{ width: 55 }}
                  value={lessPct || ''}
                  onChange={(e) => setLessPct(toNum(e.target.value) || 0)}
                />{' '}
                ({fmtN(totals.lessAmt)})
              </span>
            </div>
            <div className="tl big">
              <span>Net Payable:</span>
              <span>{fmtM(totals.net)}</span>
            </div>
          </div>

          <div className="ts-keys">
            <button type="button" className="wbtn" onClick={() => setKitOpen(true)}>
              Kit Set (F9)
            </button>
            <button type="button" className="wbtn" onClick={() => setIsReturn((r) => !r)}>
              {isReturn ? 'Normal' : 'Return'}
            </button>
            <button type="button" className="wbtn" onClick={handleRemoveLine}>
              Del Line (F8)
            </button>
            <input
              className="crtn"
              placeholder="Bill#"
              value={viewBillNo}
              onChange={(e) => setViewBillNo(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleViewBillNo(false);
              }}
            />
            <button type="button" className="tbtn" onClick={() => handleViewBillNo(false)}>
              View
            </button>
            <button type="button" className="wbtn primary" onClick={() => handleSave(true)}>
              Save &amp; Print (F5)
            </button>
            <button type="button" className="wbtn" onClick={() => handleSave(false)}>
              Save (F6)
            </button>
            <button type="button" className="wbtn" onClick={askClose}>
              Close
            </button>
          </div>
        </div>
      )}

      {isP && (
        <div className="ps-bot">
          <div className="pb-left">
            <div className="ph-title">
              Previous Purchases {activeItem ? `— [${activeItem.code}] ${activeItem.itemName}` : ''}
            </div>
            <div className="pb-hist">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Pur#</th>
                    <th>Supplier</th>
                    <th className="r">Qty</th>
                    <th className="r">Rate</th>
                    <th className="r">Disc%</th>
                  </tr>
                </thead>
                <tbody>
                  {itemRecentPurchases.length === 0 ? (
                    <tr className="empty">
                      <td colSpan={6}>Select a row to view item purchase history</td>
                    </tr>
                  ) : (
                    itemRecentPurchases.map((h, idx) => (
                      <tr key={idx}>
                        <td>{fmtDate(h.date, '/')}</td>
                        <td>{h.no}</td>
                        <td>{h.sup}</td>
                        <td className="r">{fmtQty(h.qty)}</td>
                        <td className="r">{fmtN(h.rate)}</td>
                        <td className="r">{numStr(h.disc)}%</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="pb-links">
              <button type="button" className="lnk" onClick={handleRemoveLine}>
                <u>R</u>emove Line (F8)
              </button>
              <button type="button" className="lnk" onClick={() => openAction('openNewItem')}>
                + New Item
              </button>
              <button type="button" className="lnk" onClick={() => openAction('openAiBill')}>
                AI PDF Bill
              </button>
              <input
                className="billno r"
                placeholder="Pur#"
                value={viewBillNo}
                onChange={(e) => setViewBillNo(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleViewBillNo(false);
                }}
              />
              <button type="button" className="tbtn" onClick={() => handleViewBillNo(false)}>
                View/Print
              </button>
            </div>
          </div>

          <div className="pb-tot">
            <span className="lab">Gross / Disc</span>
            <span>
              {fmtN(totals.gross)} / -{fmtN(totals.lineDisc)}
            </span>
            <span className="lab">Less %</span>
            <input
              ref={lessInpRef}
              type="number"
              value={lessPct || ''}
              onChange={(e) => setLessPct(toNum(e.target.value) || 0)}
            />
            <span className="lab">Freight</span>
            <input
              type="number"
              value={freight || ''}
              onChange={(e) => setFreight(toNum(e.target.value) || 0)}
            />
            <span className="lab">S.Tax %</span>
            <input
              type="number"
              value={staxPct || ''}
              onChange={(e) => setStaxPct(toNum(e.target.value) || 0)}
            />
            <span className="lab">Adjust +/-</span>
            <input
              type="number"
              value={adjust || ''}
              onChange={(e) => setAdjust(toNum(e.target.value) || 0)}
            />
            <span className="lab big">Net Payable</span>
            <span className="big">{fmtM(totals.net)}</span>
            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
              <button type="button" className="wbtn primary" onClick={() => handleSave(true)}>
                Save &amp; Print (F5)
              </button>
              <button type="button" className="wbtn" onClick={() => handleSave(false)}>
                Save (F6)
              </button>
              <button type="button" className="wbtn" onClick={askClose}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {kitOpen && (
        <KitPickerDialog onPick={handleInsertKit} onClose={() => setKitOpen(false)} />
      )}
    </div>
  );
};
