import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { CASH_CUSTOMER, COUNTER_BOOKED_BY, SALE_TYPES } from '../../constants/storeConfig';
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
import { a4BillHTML, billHTML, purchaseHTML, tokenHTML } from '../../utils/billTemplates';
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
import { IconClose, IconDel, IconDoc, IconPrn, IconSave } from '../layout/Icons';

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
  packSize: number;
  qty: number;
  bon: number;
  rate: number;
  printRate: number;
  disc: number;
  rateManual: boolean;
  discManual: boolean;
}

const MIN_ROWS = 30;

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
    setCustomers,
    suppliers,
    lists,
    setLists,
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
          pack: pk > 1 ? round2(l.qty % pk) : l.qty,
          packSize: pk,
          qty: l.qty,
          bon: 0,
          rate: l.rate,
          printRate: l.printRate || l.rate,
          disc: l.disc || 0,
          rateManual: true,
          discManual: true,
        };
      });
    }
    return [];
  });

  const [curRow, setCurRow] = useState(0);
  const [lastDisplayCode, setLastDisplayCode] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [kitOpen, setKitOpen] = useState(false);
  const [viewBillNo, setViewBillNo] = useState('');
  const [lastNo, setLastNo] = useState<number | null>(null);

  // Header state
  const cashCustObj = useMemo(
    () =>
      customers.find((c) => c.key === CASH_KEY) ||
      customers.find((c) => /^##cash shop/i.test(c.name)) ||
      customers.find((c) => /^cash customer$/i.test(c.name)),
    [customers],
  );
  const defaultTradeCustName = cashCustObj?.name || CASH_CUSTOMER.name;
  const defaultBookedBy = useMemo(() => {
    const c = lists.salesman.find((s) => /^##counter/i.test(s));
    return c || COUNTER_BOOKED_BY;
  }, [lists.salesman]);

  const [saleType, setSaleType] = useState<string>(props.origBill?.saleType || SALE_TYPES[0]);
  const [custName, setCustName] = useState<string>(
    props.origBill
      ? props.origBill.customer || props.origBill.name || defaultTradeCustName
      : isT
        ? defaultTradeCustName
        : 'Counter Sale',
  );
  const [refNo, setRefNo] = useState(
    props.origBill ? `Return of Bill# ${props.origBill.no}` : '',
  );
  const [salesman, setSalesman] = useState(
    props.origBill?.salesman || props.origBill?.bookedBy || (isT ? defaultBookedBy : ''),
  );
  const [crtnText, setCrtnText] = useState<string | null>(null);
  const prevSalesmanBeforeAutoRef = useRef<string | null>(null);
  const [note, setNote] = useState(props.origBill?.note || '');
  const sortedSuppliers = useMemo(
    () =>
      suppliers
        .slice()
        .sort((a, b) => {
          const aGen = a.key === GENERAL_KEY || /^#general cash/i.test(a.name);
          const bGen = b.key === GENERAL_KEY || /^#general cash/i.test(b.name);
          if (aGen !== bGen) return aGen ? -1 : 1;
          return a.name.localeCompare(b.name);
        }),
    [suppliers],
  );
  const [supKey, setSupKey] = useState(() => {
    const gen = findSupplier(GENERAL_KEY) || sortedSuppliers[0];
    return gen ? gen.key : GENERAL_KEY;
  });
  const [supText, setSupText] = useState(() => {
    const gen = findSupplier(GENERAL_KEY) || sortedSuppliers[0];
    return gen ? gen.name : 'General Supplier';
  });
  const [invNo, setInvNo] = useState('');
  const [invDate, setInvDate] = useState(todayISO());

  // Totals / Payment inputs
  const [lessMode, setLessMode] = useState<'pct' | 'amt'>('pct');
  const [lessPct, setLessPct] = useState<number>(Number(props.origBill?.lessPct || 0));
  const [lessAmtInput, setLessAmtInput] = useState<number>(Number(props.origBill?.lessAmt || 0));
  const [lessPctText, setLessPctText] = useState<string | null>(null);
  const [lessAmtText, setLessAmtText] = useState<string | null>(null);
  const [cashRec, setCashRec] = useState<string>('');
  const [freight, setFreight] = useState<number>(0);
  const [frtText, setFrtText] = useState<string | null>(null);
  const [staxMode, setStaxMode] = useState<'pct' | 'amt'>('pct');
  const [staxPct, setStaxPct] = useState<number>(0);
  const [staxAmtInput, setStaxAmtInput] = useState<number>(0);
  const [staxPctText, setStaxPctText] = useState<string | null>(null);
  const [staxAmtText, setStaxAmtText] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<number>(0);
  const [cellDraft, setCellDraft] = useState<{ row: number; col: string; text: string } | null>(null);

  // Item Search / Grid Input state
  const [entryText, setEntryText] = useState('');
  const [activeEditIdx, setActiveEditIdx] = useState<number | null>(null);
  const [popMatches, setPopMatches] = useState<Item[]>([]);
  const [popIdx, setPopIdx] = useState(0);
  const [popAnchor, setPopAnchor] = useState<HTMLElement | null>(null);

  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const cashInpRef = useRef<HTMLInputElement>(null);
  const lessInpRef = useRef<HTMLInputElement>(null);
  const lessAmtInpRef = useRef<HTMLInputElement>(null);
  const refInpRef = useRef<HTMLInputElement>(null);
  const custInpRef = useRef<HTMLInputElement>(null);
  const supSelRef = useRef<HTMLSelectElement>(null);
  const invInpRef = useRef<HTMLInputElement>(null);
  const invDateInpRef = useRef<HTMLInputElement>(null);
  const remInpRef = useRef<HTMLInputElement>(null);
  const frtInpRef = useRef<HTMLInputElement>(null);
  const staxPctInpRef = useRef<HTMLInputElement>(null);
  const staxAmtInpRef = useRef<HTMLInputElement>(null);
  const pSaveBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isT && !props.origBill) {
      setTimeout(() => {
        custInpRef.current?.focus();
        custInpRef.current?.select();
      }, 0);
    }
    // Initial focus once when opening Trade Invoice
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const docNo = useMemo(() => {
    if (isP) return nextPurchaseNo(purchases, suppliers);
    return nextBillNo(bills);
  }, [isP, purchases, suppliers, bills]);

  const todayCount = useMemo(() => {
    const t = todayISO();
    if (isP) return purchases.filter((p) => p.date === t).length;
    return bills.filter((b) => b.kind === kind && b.date === t).length;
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
    const effLessAmt =
      lessMode === 'pct'
        ? round2((netValue * lessPct) / 100)
        : Math.min(lessAmtInput, Math.max(netValue, 0));
    const effLessPct =
      lessMode === 'pct'
        ? lessPct
        : netValue
          ? (effLessAmt / netValue) * 100
          : 0;
    const lessAmt = round2(effLessAmt);
    const afterLess = round2(netValue - lessAmt);
    if (isP) {
      const effStaxAmt =
        staxMode === 'pct' ? round2((afterLess * staxPct) / 100) : round2(Math.max(staxAmtInput, 0));
      const effStaxPct =
        staxMode === 'pct' ? staxPct : afterLess ? (effStaxAmt / afterLess) * 100 : 0;
      const net = round2(afterLess + freight + effStaxAmt + adjust);
      return {
        totalQty: round2(totalQty),
        totalBon: round2(totalBon),
        totalCtn: round2(totalCtn),
        gross: round2(gross),
        lineDisc: round2(lineDisc),
        netValue,
        lessAmt,
        effLessPct,
        staxAmt: effStaxAmt,
        effStaxPct,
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
      effLessPct,
      staxAmt: 0,
      effStaxPct: 0,
      net: afterLess,
      prTotal: round2(prTotal),
    };
  }, [rows, lessMode, lessPct, lessAmtInput, freight, staxMode, staxPct, staxAmtInput, adjust, isP]);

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

  const lastPurchaseLineOf = useCallback(
    (code: number): PurchaseLine | null => {
      let best: PurchaseLine | null = null;
      let bestNo = -1;
      purchases.forEach((p) => {
        if (p.isReturn || p.no < bestNo) return;
        const ln = p.lines.find((l) => l.code === code);
        if (ln) {
          best = ln;
          bestNo = p.no;
        }
      });
      return best;
    },
    [purchases],
  );

  const computeLineRateDisc = useCallback(
    (it: Item, q: number, prevRate?: number, prevDisc?: number, rateManual = false, discManual = false) => {
      let rate = prevRate ?? 0;
      let disc = prevDisc ?? 0;
      if (isP) {
        const last = lastPurchaseLineOf(it.code);
        if (!rateManual) {
          const pp = toNum(it.pp);
          const tp = toNum(it.tp);
          rate =
            pp !== null
              ? pp
              : last
                ? toNum(last.rate) || 0
                : toNum(it.cost) ?? tp ?? 0;
        }
        if (!discManual) {
          const tp = toNum(it.tp);
          disc = Math.min(
            100,
            last ? toNum(last.disc) || 0 : tp !== null ? toNum(it.tpDisc) || 0 : 0,
          );
        }
        return { rate, disc };
      }
      if (isR) {
        let r = toNum(it.rp) || 0;
        let d = toNum(it.discount) || 0;
        slabPick(it.rpSlabs, q, (s) => {
          if (toNum(s.rate) !== null) r = toNum(s.rate)!;
          if (toNum(s.disc) !== null) d = toNum(s.disc)!;
        });
        return {
          rate: rateManual ? rate : r,
          disc: discManual ? disc : Math.min(100, d),
        };
      }
      let r = tradeRateOf(it);
      let d = toNum(it.wpDisc) || 0;
      slabPick(it.tpSlabs, q, (s) => {
        if (toNum(s.rate) !== null) r = toNum(s.rate)!;
      });
      slabPick(it.tdSlabs, q, (s) => {
        if (toNum(s.disc) !== null) d = toNum(s.disc)!;
      });
      return {
        rate: rateManual ? rate : r,
        disc: discManual ? disc : Math.min(100, d),
      };
    },
    [isP, isR],
  );

  const addItemToRow = useCallback(
    (it: Item, targetIdx: number, qtyMul = 1, mergeIfExists = true, isScan = false) => {
      if (it.flags?.notSaleable && !isP) {
        toast(`"${it.itemName}" is marked Not Saleable`, true);
        return;
      }
      if (!isP && isReturn && it.flags?.notReturnable) {
        toast(`"${it.itemName}" is marked Not Returnable`, true);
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
      if (it.flags?.discontinue) {
        toast(`${it.itemName} is marked Discontinue.`);
      }

      const pk = cartonOf(it);
      const pr = printRateOf(it);

      let jumpToScanNext = false;
      let focusExIdx: number | null = null;
      setRows((prev) => {
        if (mergeIfExists && targetIdx >= prev.length) {
          const exIdx = prev.findIndex((x) => x.code === it.code);
          if (exIdx >= 0) {
            const old = prev[exIdx];
            if (isP) {
              if (!isScan) {
                focusExIdx = exIdx;
                setCurRow(exIdx);
                setLastDisplayCode(it.code);
                return prev;
              }
              const np = round2(old.pack + qtyMul);
              const nq = round2(old.ctn * old.packSize + np);
              const updated: DraftRow = { ...old, pack: np, qty: nq };
              setCurRow(prev.length);
              setLastDisplayCode(it.code);
              return prev.map((x, j) => (j === exIdx ? updated : x));
            }
            const nq = round2(old.qty + qtyMul);
            const rd = computeLineRateDisc(it, nq, old.rate, old.disc, old.rateManual, old.discManual);
            const updated: DraftRow = {
              ...old,
              qty: nq,
              rate: rd.rate,
              disc: rd.disc,
            };
            setCurRow(qtyMul !== 1 ? prev.length : exIdx);
            setLastDisplayCode(it.code);
            return prev.map((x, j) => (j === exIdx ? updated : x));
          }
        }
        const rd = computeLineRateDisc(it, qtyMul);
        if (!isP && !rd.rate) {
          toast(`No ${isR ? 'Retail (RP)' : 'Trade (TP)'} price is set for ${it.itemName}.`, true);
        }

        const initPack = isP ? (isScan ? qtyMul : 0) : 0;
        const initQty = isP ? (isScan ? qtyMul : 0) : qtyMul;
        const newRow: DraftRow = {
          code: it.code,
          name: it.itemName || '',
          ctn: 0,
          pack: initPack,
          packSize: pk,
          qty: initQty,
          bon: 0,
          rate: rd.rate,
          printRate: pr,
          disc: rd.disc,
          rateManual: false,
          discManual: false,
        };
        if (targetIdx < prev.length) {
          setCurRow(targetIdx);
          setLastDisplayCode(it.code);
          return prev.map((x, j) => (j === targetIdx ? newRow : x));
        }
        setCurRow(prev.length);
        setLastDisplayCode(it.code);
        return [...prev, newRow];
      });

      setEntryText('');
      setActiveEditIdx(null);
      setPopMatches([]);
      setPopAnchor(null);
      if (isP) {
        if (isScan) {
          focusCell(targetIdx >= rows.length ? rows.length + 1 : targetIdx, 'item');
        } else {
          const targetCtnIdx = focusExIdx ?? (mergeIfExists && targetIdx >= rows.length ? rows.length : targetIdx);
          focusCell(targetCtnIdx, 'ctn', true);
        }
        return;
      }
      jumpToScanNext = qtyMul !== 1;
      const focusIdx = mergeIfExists && targetIdx >= rows.length ? rows.length : targetIdx;
      if (jumpToScanNext) {
        focusCell(targetIdx >= rows.length ? rows.length + 1 : targetIdx, 'item');
      } else {
        focusCell(focusIdx, 'qty', true);
      }
    },
    [isP, isR, isReturn, can, toast, focusCell, rows.length, computeLineRateDisc],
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
          const old = next[idx];
          const nq = round2(old.qty + addQty);
          const rd = computeLineRateDisc(it, nq, old.rate, old.disc, old.rateManual, old.discManual);
          next[idx] = { ...old, qty: nq, rate: rd.rate, disc: rd.disc };
        } else {
          const pr = printRateOf(it);
          const rd = computeLineRateDisc(it, addQty);
          next.push({
            code: it.code,
            name: it.itemName,
            ctn: 0,
            pack: 0,
            packSize: cartonOf(it),
            qty: addQty,
            bon: 0,
            rate: rd.rate,
            printRate: pr,
            disc: rd.disc,
            rateManual: false,
            discManual: false,
          });
        }
      });
      return next;
    });
    toast(`Inserted kit "${kit.school} — ${kit.cls}" (x${copies})`);
  };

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

  const handleEditItem = () => {
    const r = rows[curRow];
    if (r) openAction('openEditItem', r.code);
    else toast('Click on an item line first.');
  };

  const handleViewBillNo = (mode: 'view' | 'print' | 'a4' | 'token' | boolean = 'view') => {
    const action = mode === true ? 'print' : mode === false ? 'view' : mode;
    const n = parseInt(viewBillNo, 10) || lastNo;
    if (!n) {
      toast(
        isP
          ? 'Save the purchase first, or type a purchase number to view an old one.'
          : 'Save the bill first, or type a Bill# to view an old one.',
        true,
      );
      return;
    }
    if (isP) {
      const p = purchases.find((x) => x.no === n);
      if (!p) {
        toast(`Purchase # ${n} not found`, true);
        return;
      }
      if (action === 'print') void printHTML(purchaseHTML(p), 'doc', prn);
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
    if (action === 'token') {
      if (b.isReturn) {
        toast('No token is printed for a return.', true);
        return;
      }
      void printHTML(tokenHTML(b, curName()), 'token', prn);
      return;
    }
    if (action === 'a4') {
      void printHTML(a4BillHTML(b, false, billTemplateCtx), 'bill', prn);
      return;
    }
    if (action === 'print') void printHTML(billHTML(b, billTemplateCtx), 'thermal', prn);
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
    setLastDisplayCode(null);
    setCellDraft(null);
    setCrtnText(null);
    setLessMode('pct');
    setLessPct(0);
    setLessAmtInput(0);
    setLessPctText(null);
    setLessAmtText(null);
    setCashRec('');
    setFreight(0);
    setFrtText(null);
    setStaxMode('pct');
    setStaxPct(0);
    setStaxAmtInput(0);
    setStaxPctText(null);
    setStaxAmtText(null);
    setAdjust(0);
    setRefNo('');
    setNote('');
    setInvNo('');
    setInvDate(todayISO());
    setIsReturn(!!props.startReturn);
    setReturnOf(undefined);
    if (isT) {
      setCustName(defaultTradeCustName);
      setSalesman(defaultBookedBy);
      setTimeout(() => custInpRef.current?.focus(), 0);
      return;
    } else if (isR) {
      setSaleType(SALE_TYPES[0]);
      setCustName('Counter Sale');
      if (prevSalesmanBeforeAutoRef.current !== null) {
        setSalesman(prevSalesmanBeforeAutoRef.current);
        prevSalesmanBeforeAutoRef.current = null;
      }
    }
    if (isP) {
      setTimeout(() => supSelRef.current?.focus(), 0);
    } else {
      focusCell(0, 'item');
    }
  };

  const doSave = async (withPrint = true, createCreditCustomerConfirmed = false) => {
    if (saving) return;
    if (rows.length === 0) {
      toast('Add at least one item before saving.', true);
      focusCell(0, 'item');
      return;
    }
    const badQty = rows.findIndex((r) => (isP ? !(r.qty > 0 || r.bon > 0) : !(r.qty > 0)));
    if (badQty >= 0) {
      toast(`Enter Qty > 0 on line ${badQty + 1}`, true);
      focusCell(badQty, isP ? 'ctn' : 'qty', true);
      return;
    }
    if (isT && !cleanText(custName)) {
      setCustName(defaultTradeCustName);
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
          lessPct: round2(totals.effLessPct),
          lessAmt: totals.lessAmt,
          freight,
          staxPct: round2(totals.effStaxPct),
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
      const rName = cleanText(custName);
      const rFound = findCustomer(rName);
      const rCust = rFound && rFound.key !== CASH_KEY ? rFound : null;
      const isCredit = isR && saleType === 'Credit Sale';
      if (isCredit && !rCust && !createCreditCustomerConfirmed) {
        if (!rName || rFound || sameText(rName, 'Counter Sale')) {
          toast('Credit Sale needs a customer. Choose the customer in Name.', true);
          custInpRef.current?.focus();
          custInpRef.current?.select();
          return;
        }
        if (!can('sales.new_customer')) {
          toast('You do not have this right: New Customer (choose one from the list).', true);
          return;
        }
        setSaving(false);
        dialog({
          title: 'New Customer',
          html: `<b>${rName}</b> is not in the customers list. Add it as a new customer and save this Credit Sale in its ledger?`,
          buttons: [
            {
              label: 'Yes',
              primary: true,
              onClick: () => {
                setTimeout(() => void doSave(withPrint, true), 0);
              },
            },
            { label: 'No', cancel: true },
          ],
        });
        return;
      }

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
        lessPct: round2(totals.effLessPct),
        lessAmt: totals.lessAmt,
        net: totals.net,
      };
      const billTxOps: Parameters<typeof dbTx>[0] = [];
      let createdCust: typeof customers[number] | null = null;
      const smTrim = cleanText(salesman);
      const nextSalesmen = lists.salesman.slice();
      if (
        smTrim &&
        smTrim !== COUNTER_BOOKED_BY &&
        !nextSalesmen.some((x) => sameText(x, smTrim))
      ) {
        nextSalesmen.push(smTrim);
        nextSalesmen.sort((a, b) => a.localeCompare(b));
      }
      const listsChanged = nextSalesmen.length !== lists.salesman.length;
      if (listsChanged) {
        billTxOps.push({
          store: 'meta',
          op: 'put',
          key: 'lists',
          value: { ...lists, salesman: nextSalesmen },
        });
      }

      if (isT) {
        const effCustName = cleanText(custName) || defaultTradeCustName;
        const ck = custObj ? custObj.key : custKey(effCustName);
        const cashAcct = !ck || ck === CASH_KEY || /^##cash shop/i.test(effCustName);
        Object.assign(bill, {
          customer: effCustName,
          address: custObj?.address || '',
          person: custObj?.person || '',
          town: custObj?.town || '',
          tel: custObj?.tel || custObj?.mobile || '',
          bookedBy: smTrim || defaultBookedBy,
          note: cleanText(note),
          prevBalance: !cashAcct ? custBalance(effCustName) : undefined,
        });
      } else {
        if (isCredit && !rCust && rName) {
          createdCust = {
            key: custKey(rName),
            name: rName,
            address: '',
            person: '',
            town: '',
            tel: '',
            opening: 0,
            createdOn: todayISO(),
          };
          billTxOps.push({ store: 'customers', op: 'put', value: createdCust });
        }
        const ck = rCust ? rCust.key : createdCust ? createdCust.key : '';
        Object.assign(bill, {
          saleType,
          custKey: ck,
          name: rCust ? rCust.name : rName || 'Counter Sale',
          ref: cleanText(refNo),
          salesman: smTrim,
          prevBalance: ck ? custBalance(rCust ? rCust.name : rName) : undefined,
        });
      }

      billTxOps.push({ store: 'bills', op: 'add', value: bill });
      await dbTx(billTxOps);
      if (createdCust) setCustomers((prev) => [...prev, createdCust!]);
      if (listsChanged) setLists((prev) => ({ ...prev, salesman: nextSalesmen }));
      setBills((prev) => [...prev, bill]);
      bumpRefresh();
      toast(
        `Bill # ${bill.no} (Daily# ${bill.dayNo}) saved. ${bill.isReturn ? 'Refund' : 'Payable'}: ${fmtN(bill.net)}` +
          (bill.custKey ? ` Added to the ledger of ${bill.name}.` : ''),
      );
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

  const askLessDialog = () => {
    if (!canLess) {
      toast('You do not have this right: Open Sale discount.', true);
      return;
    }
    let lpVal = numStr(round2(totals.effLessPct));
    let laVal = numStr(totals.lessAmt);
    let laTyped = false;
    dialog({
      title: 'Less (bill discount)',
      body: (
        <div>
          <label style={{ display: 'block', marginBottom: 4 }}>Less %</label>
          <input
            type="text"
            autoFocus
            inputMode="decimal"
            defaultValue={lpVal}
            style={{ width: '100%', padding: '5px 8px', fontSize: 14 }}
            onChange={(e) => {
              lpVal = cleanNum(e.target.value);
              laTyped = false;
            }}
          />
          <label style={{ display: 'block', margin: '12px 0 4px' }}>
            or Less amount (net before less: {fmtN(totals.netValue)})
          </label>
          <input
            type="text"
            inputMode="decimal"
            defaultValue={laVal}
            style={{ width: '100%', padding: '5px 8px', fontSize: 14 }}
            onChange={(e) => {
              laVal = cleanNum(e.target.value);
              laTyped = true;
            }}
          />
        </div>
      ),
      buttons: [
        {
          label: 'OK',
          primary: true,
          onClick: () => {
            if (laTyped) {
              setLessMode('amt');
              setLessAmtInput(toNum(laVal) || 0);
            } else {
              setLessMode('pct');
              setLessPct(Math.min(100, toNum(lpVal) || 0));
            }
          },
        },
        { label: 'Cancel', cancel: true },
      ],
    });
  };

  const focusTradeQty = () => {
    const idx = curRow < rows.length ? curRow : Math.max(0, rows.length - 1);
    if (rows.length > 0) focusCell(idx, 'qty', true);
    else focusCell(0, 'item');
  };

  const latestHandlersRef = useRef({
    rowsLen: 0,
    handleSave,
    handleRemoveLine,
    handleEditItem,
    handleViewBillNo,
    askLessDialog,
    focusTradeQty,
    askClose,
    focusCell,
  });
  latestHandlersRef.current = {
    rowsLen: rows.length,
    handleSave,
    handleRemoveLine,
    handleEditItem,
    handleViewBillNo,
    askLessDialog,
    focusTradeQty,
    askClose,
    focusCell,
  };

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        ...(isT
          ? {
              f1: () => latestHandlersRef.current.handleViewBillNo('print'),
              f2: () => latestHandlersRef.current.handleViewBillNo('view'),
              f3: () => latestHandlersRef.current.askLessDialog(),
              f5: () => latestHandlersRef.current.handleSave(true),
              f6: () => latestHandlersRef.current.focusTradeQty(),
              f7: () => setIsReturn((r) => !r),
              'alt+l': () => openAction('openItemList', 'all'),
            }
          : {
              f2: () => latestHandlersRef.current.focusCell(latestHandlersRef.current.rowsLen, 'item'),
              f3: () => latestHandlersRef.current.focusCell(latestHandlersRef.current.rowsLen, 'item'),
              f4: () => latestHandlersRef.current.handleSave(!isP),
              f5: () => latestHandlersRef.current.handleSave(true),
              f6: () => latestHandlersRef.current.handleSave(false),
              'alt+l': () => {
                lessInpRef.current?.focus();
              },
            }),
        'alt+s': () => latestHandlersRef.current.handleSave(!isP),
        'ctrl+s': () => latestHandlersRef.current.handleSave(!isP),
        f8: () => latestHandlersRef.current.handleRemoveLine(),
        'alt+r': () => latestHandlersRef.current.handleRemoveLine(),
        'ctrl+delete': () => latestHandlersRef.current.handleRemoveLine(),
        'alt+n': () => openAction('openNewItem'),
        'alt+e': () => latestHandlersRef.current.handleEditItem(),
        ...(isP
          ? {
              'alt+f': () => frtInpRef.current?.focus(),
              'alt+t': () => staxPctInpRef.current?.focus(),
            }
          : { f9: () => setKitOpen(true), 'alt+k': () => setKitOpen(true) }),
        ...(isR ? { 'alt+h': () => openAction('openBillHistory', kind) } : {}),
        'alt+v': () => latestHandlersRef.current.handleViewBillNo('view'),
        'alt+p': () => latestHandlersRef.current.handleViewBillNo('print'),
        'alt+4': () => latestHandlersRef.current.handleViewBillNo('a4'),
        'alt+c': () => latestHandlersRef.current.askClose(),
      },
      beforeClose: () => {
        if (latestHandlersRef.current.rowsLen === 0) return true;
        latestHandlersRef.current.askClose();
        return false;
      },
    });
  }, [win.id, isP, isR, isT, kind, registerWinHandlers, openAction]);

  const cashNum = toNum(cashRec) || 0;
  const change = cashNum > 0 ? round2(cashNum - totals.net) : 0;
  const rowCount = Math.max(rows.length + 1, MIN_ROWS);

  const handleCellArrows = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colKey: 'ctn' | 'pack' | 'bon' | 'rate' | 'qty' | 'disc' | 'damt',
  ) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nr = Math.min(rowIdx + 1, rows.length);
      focusCell(nr, nr >= rows.length ? 'item' : colKey, nr < rows.length);
      return true;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const pr = Math.max(rowIdx - 1, 0);
      focusCell(pr, colKey, true);
      return true;
    }
    return false;
  };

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
        addItemToRow(ex, rowIdx, qMul, true, isBc);
        return;
      }
      if (popMatches[popIdx]) {
        addItemToRow(popMatches[popIdx], rowIdx, 1, true, false);
        return;
      }
      toast(`No matching item for "${q}"`, true);
    }
  };

  const displayItem =
    rows[curRow]
      ? itemByCode(rows[curRow].code)
      : lastDisplayCode != null
        ? itemByCode(lastDisplayCode)
        : rows.length
          ? itemByCode(rows[rows.length - 1].code)
          : undefined;

  const displayLastPurRate = useMemo(() => {
    if (!isP || !displayItem) return '0';
    const last = lastPurchaseLineOf(displayItem.code);
    return last ? fmtN(last.rate) : '0';
  }, [isP, displayItem, lastPurchaseLineOf]);

  const itemPurchaseHist = useMemo(() => {
    if (!isP || !displayItem) return [];
    return purchases
      .filter((p) => !p.isReturn && p.lines.some((l) => l.code === displayItem.code))
      .slice()
      .sort((a, b) => {
        const da = a.invoiceDate || a.date;
        const db = b.invoiceDate || b.date;
        if (db !== da) return db.localeCompare(da);
        return a.no - b.no;
      })
      .slice(0, 5)
      .map((p) => {
        const l = p.lines.find((x) => x.code === displayItem.code)!;
        const u = (l.qty || 0) + (l.bon || 0);
        const nrv = l.nrv != null ? l.nrv : u > 0 ? round2(l.net / u) : l.rate;
        return {
          date: p.invoiceDate || p.date,
          no: p.no,
          sup: p.supplier,
          inv: p.invoiceNo || '',
          qty: l.qty,
          bon: l.bon || 0,
          rate: l.rate,
          disc: l.disc || 0,
          nrv,
        };
      });
  }, [isP, displayItem, purchases]);

  const tradeItemHist = useMemo(() => {
    if (!isT || !displayItem) return [];
    const targetCk = custKey(cleanText(custName) || defaultTradeCustName);
    return bills
      .filter(
        (b) =>
          !b.isReturn &&
          custKey(b.customer || b.name) === targetCk &&
          b.lines.some((l) => l.code === displayItem.code),
      )
      .slice()
      .sort((a, b) => (b.date !== a.date ? b.date.localeCompare(a.date) : b.no - a.no))
      .slice(0, 5)
      .map((b) => {
        const l = b.lines.find((x) => x.code === displayItem.code)!;
        const netRate = l.qty
          ? round2(l.net / l.qty)
          : round2(l.rate * (1 - (l.disc || 0) / 100));
        return {
          date: b.date,
          no: b.no,
          bookedBy: b.bookedBy || b.salesman || '',
          qty: l.qty,
          rate: l.rate,
          disc: l.disc || 0,
          netRate,
          net: l.net,
        };
      });
  }, [isT, displayItem, bills, custName, defaultTradeCustName]);

  const viewedBill = useMemo(() => {
    const n = parseInt(viewBillNo, 10);
    return n ? bills.find((b) => b.no === n) : undefined;
  }, [viewBillNo, bills]);

  const tradePickerList = useMemo(
    () => [
      { name: defaultTradeCustName },
      ...custPickerItems.filter((c) => !sameText(c.name, defaultTradeCustName)),
    ],
    [defaultTradeCustName, custPickerItems],
  );

  const isCashTrade =
    !custObj ||
    custObj.key === CASH_KEY ||
    /^##cash shop/i.test(custObj.name) ||
    sameText(custObj.name, CASH_CUSTOMER.name);
  const tradePrevBal = !isCashTrade && custObj ? custBalance(custObj.name) : 0;

  const retailPickerList = useMemo(
    () => [{ name: 'Counter Sale' }, ...custPickerItems],
    [custPickerItems],
  );

  const retailOwnCust = isR && custObj && custObj.key !== CASH_KEY ? custObj : null;
  const retailCreditNoCust = isR && saleType === 'Credit Sale' && !retailOwnCust;
  const retailCustHint = useMemo(() => {
    if (!isR) return '';
    if (!retailOwnCust) {
      return saleType === 'Credit Sale' ? 'Credit Sale: choose the customer in Name.' : '';
    }
    const prev = custBalance(retailOwnCust.name);
    const signedPay = isReturn ? -totals.net : totals.net;
    return `Previous: ${fmtM(prev)}   ·   This Bill: ${isReturn ? '-' : ''}${fmtM(totals.net)}   ·   Total: ${fmtM(round2(prev + signedPay))}`;
  }, [isR, retailOwnCust, saleType, custBalance, isReturn, totals.net]);

  const showNrv = isP || can('sales.show_nrv');

  const handleRetailNameChange = (val: string) => {
    setCustName(val);
    const c = findCustomer(val);
    const ownSm =
      c && c.salesman && c.salesman !== COUNTER_BOOKED_BY ? c.salesman : '';
    if (prevSalesmanBeforeAutoRef.current !== null) {
      const restored = prevSalesmanBeforeAutoRef.current;
      prevSalesmanBeforeAutoRef.current = null;
      if (ownSm) {
        prevSalesmanBeforeAutoRef.current = restored;
        setSalesman(ownSm);
      } else {
        setSalesman(restored);
      }
    } else if (ownSm) {
      prevSalesmanBeforeAutoRef.current = salesman;
      setSalesman(ownSm);
    }
  };

  const renderLessPctValue = () =>
    lessPctText !== null ? lessPctText : `${round2(totals.effLessPct).toFixed(2)}%`;

  const renderLessAmtValue = () =>
    lessAmtText !== null ? lessAmtText : fmtN(totals.lessAmt);

  return (
    <div className={`bill ${isP ? 'ps' : isT ? 'ts' : 'rs'}${isReturn ? ' is-return' : ''}`}>
      {/* HEADER */}
      {isR && (
        <div className="rs-top">
          <div className="rs-ids">
            <div className="h-cnt" title="Bills saved today">
              ({todayCount})
            </div>
            <div className="h-no" title="Bill number">
              {docNo}
            </div>
            <select
              className="rs-type"
              title="Sale type"
              disabled={!!props.origBill}
              value={saleType}
              onChange={(e) => setSaleType(e.target.value)}
            >
              {SALE_TYPES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="rs-panel">
            <span className="ret-tag">
              {returnOf ? `RETURN OF BILL# ${returnOf}` : 'SALE RETURN'}
            </span>
            <label>Name:</label>
            <SuggestPicker
              className="f-name"
              inputRef={custInpRef}
              readOnly={!!props.origBill}
              value={custName}
              items={retailPickerList}
              freshText="(name only)"
              emptyText="No customers saved yet."
              onChange={handleRetailNameChange}
              onEnterAfter={() => refInpRef.current?.focus()}
            />
            <label>Ref#</label>
            <input
              ref={refInpRef}
              className="f-ref"
              maxLength={40}
              value={refNo}
              onChange={(e) => setRefNo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.altKey && !e.ctrlKey) {
                  e.preventDefault();
                  focusCell(rows.length, 'item');
                }
              }}
            />
            <span className={`rs-cust${retailCreditNoCust ? ' cr' : ''}`}>
              {retailCustHint}
            </span>
          </div>

          <div className="rs-right">
            <SuggestPicker
              className="rs-sales"
              placeholder="Salesman"
              value={salesman}
              items={smPickerItems}
              freshText={
                can('sales.new_salesmen')
                  ? '(new salesman)'
                  : '(no right to add a salesman)'
              }
              emptyText="No salesmen saved yet."
              onChange={(v) => {
                prevSalesmanBeforeAutoRef.current = null;
                setSalesman(v);
              }}
              onEnterAfter={() => focusCell(rows.length, 'item')}
            />
            <div className="rs-links">
              <button
                type="button"
                className="lnk"
                onClick={() => openAction('openNewItem')}
              >
                <u>N</u>ew Item
              </button>
              <button type="button" className="lnk" onClick={handleEditItem}>
                <u>E</u>dit Item
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => openAction('openBillHistory', kind)}
              >
                <u>H</u>istory
              </button>
              <button
                type="button"
                className="lnk"
                style={{ fontWeight: 'bold', color: '#b00020' }}
                onClick={() => setKitOpen(true)}
              >
                <u>K</u>IT SET
              </button>
            </div>
            <div className="lcd">{fmtN(totals.net)}</div>
          </div>
        </div>
      )}

      {isT && (
        <>
          <div className="ts-head">
            <span className="h-no" title="Invoice number">
              {docNo}
            </span>
            <span className="h-cnt" title="Invoices saved today">
              {todayCount}
            </span>
            <span className="hl b">Date:</span>
            <span className="box ro h-date">{fmtDate(todayISO(), '/')}</span>
            <span className="ret-tag">TRADE RETURN</span>
            <span className="sp" />
            <span className="hl tnr">Bill#:</span>
            <input
              className="billno r"
              inputMode="numeric"
              placeholder="0"
              title="Type a bill number to view or print it"
              value={viewBillNo}
              onChange={(e) => setViewBillNo(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleViewBillNo('view');
                }
              }}
            />
            <span className="hl b">Bill Date:</span>
            <span className="box ro h-bdate">
              {fmtDate(viewedBill?.date || todayISO(), '/')}
            </span>
            <button
              type="button"
              className="tbtn"
              onClick={() => handleViewBillNo('view')}
            >
              <IconDoc />
              <span>
                <u>V</u>iew
              </span>
            </button>
            <button
              type="button"
              className="tbtn"
              onClick={() => handleViewBillNo('print')}
            >
              <IconPrn />
              <span>
                <u>P</u>rint
              </span>
            </button>
          </div>

          <div className="ts-cust">
            <span className="cl">Sold To:</span>
            <SuggestPicker
              className="b"
              inputRef={custInpRef}
              value={custName}
              items={tradePickerList}
              freshText="(walk-in customer)"
              emptyText="No customers saved yet."
              onChange={handleRetailNameChange}
              onEnterAfter={() => remInpRef.current?.focus()}
            />
            <span className="cl">Booked By:</span>
            <SuggestPicker
              className="b"
              value={salesman}
              items={smPickerItems}
              freshText={
                can('sales.new_salesmen')
                  ? '(new salesman)'
                  : '(no right to add a salesman)'
              }
              emptyText="No salesmen saved yet."
              onChange={(v) => {
                prevSalesmanBeforeAutoRef.current = null;
                setSalesman(v);
              }}
              onEnterAfter={() => focusCell(rows.length, 'item')}
            />
            <span className="cl bal-l">Balance:</span>

            <span className="cl">Address:</span>
            <input
              type="text"
              className="gr"
              readOnly
              tabIndex={-1}
              value={custObj?.address || ''}
            />
            <span className="cl">Person</span>
            <input
              type="text"
              className="gr"
              readOnly
              tabIndex={-1}
              value={custObj?.person || ''}
            />
            <span
              className="box bal"
              title="Customer balance before this invoice"
            >
              {!isCashTrade && custObj ? fmtN(custBalance(custObj.name)) : '0.00'}
            </span>

            <span className="cl">Town:</span>
            <div className="ts-tt">
              <input
                type="text"
                className="gr c-town"
                readOnly
                tabIndex={-1}
                value={custObj?.town || ''}
              />
              <span className="cl">Tel:</span>
              <input
                type="text"
                className="gr c-tel"
                readOnly
                tabIndex={-1}
                value={custObj?.tel || custObj?.mobile || ''}
              />
              <span className="cl">Note:</span>
              <input
                ref={remInpRef}
                type="text"
                className="c-note"
                maxLength={120}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.altKey && !e.ctrlKey) {
                    e.preventDefault();
                    focusCell(rows.length, 'item');
                  }
                }}
              />
              <span className="cl">WP:</span>
              <span className="box" title="W/Sale price of the selected item">
                {fmtN(displayItem?.wp) || '0.00'}
              </span>
              <span className="cl">RP:</span>
              <span className="box" title="Retail price (RP) of the selected item">
                {fmtN(displayItem?.rp) || '0.00'}
              </span>
              {showNrv && (
                <>
                  <span className="cl">NRV:</span>
                  <span className="box" title="Cost price (NRV) of the selected item">
                    {displayItem ? fmtN(costOf(displayItem)) : '0.00'}
                  </span>
                </>
              )}
            </div>

            <div className="lcd">{fmtN(totals.net)}</div>
          </div>

          <div className="ts-note">
            <div className="sh-box">
              <div className="ph-title sh-title">
                {displayItem
                  ? `Item Sale History — [${displayItem.code}] ${displayItem.itemName} to ${cleanText(custName) || defaultTradeCustName}`
                  : 'Item Sale History'}
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Bill#</th>
                    <th>Booked By</th>
                    <th className="n">Qty</th>
                    <th className="n">Rate</th>
                    <th className="n">Disc%</th>
                    <th className="n">Net Rate</th>
                    <th className="n">Net Value</th>
                  </tr>
                </thead>
                <tbody>
                  {tradeItemHist.length === 0 ? (
                    <tr className="empty">
                      <td colSpan={8}>
                        Click an item line to see its last 5 sales to{' '}
                        {cleanText(custName) || defaultTradeCustName}.
                      </td>
                    </tr>
                  ) : (
                    tradeItemHist.map((h, idx) => (
                      <tr key={idx}>
                        <td>{fmtDate(h.date, '/')}</td>
                        <td>{h.no}</td>
                        <td>{h.bookedBy}</td>
                        <td className="n">{fmtQty(h.qty)}</td>
                        <td className="n">{fmtN(h.rate)}</td>
                        <td className="n">{numStr(h.disc)}%</td>
                        <td className="n">{fmtN(h.netRate)}</td>
                        <td className="n">{fmtN(h.net)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {isP && (
        <div className="ps-top">
          <div className="ps-ids">
            <div className="h-no" title="Purchase number">
              ({docNo})
            </div>
            <div className="ps-row">
              <span className="b">Date:</span>
              <span className="box ro p-date">{fmtDate(todayISO(), '/')}</span>
            </div>
          </div>

          <div className="ps-mid">
            <div className="ps-row">
              <span className="b">Supplier</span>
              <select
                ref={supSelRef}
                className="p-sup"
                autoFocus={isP}
                value={supKey}
                onChange={(e) => {
                  const k = e.target.value;
                  setSupKey(k);
                  const s = findSupplier(k);
                  setSupText(s ? s.name : '');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.altKey && !e.ctrlKey) {
                    e.preventDefault();
                    invInpRef.current?.focus();
                    invInpRef.current?.select();
                  }
                }}
              >
                {sortedSuppliers.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.name}
                  </option>
                ))}
              </select>
              <span className="ret-tag">PURCHASE RETURN</span>
            </div>

            <div className="ps-row">
              <span className="b">Invoice#:</span>
              <input
                ref={invInpRef}
                className="p-inv"
                maxLength={40}
                autoComplete="off"
                value={invNo}
                onChange={(e) => setInvNo(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.altKey && !e.ctrlKey) {
                    e.preventDefault();
                    invDateInpRef.current?.focus();
                  }
                }}
              />
              <span className="b">Invoice Date:</span>
              <input
                ref={invDateInpRef}
                type="date"
                className="p-idate"
                value={invDate}
                onChange={(e) => setInvDate(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.altKey && !e.ctrlKey) {
                    e.preventDefault();
                    remInpRef.current?.focus();
                    remInpRef.current?.select();
                  }
                }}
              />
              <span className="b">Remarks:</span>
              <input
                ref={remInpRef}
                className="p-rem"
                maxLength={150}
                autoComplete="off"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.altKey && !e.ctrlKey) {
                    e.preventDefault();
                    focusCell(rows.length, 'item');
                  }
                }}
              />
            </div>
          </div>

          <div className="ps-right">
            <div className="ps-row">
              <span className="b">Current A/c Balance:</span>
              <span
                className="box p-bal"
                title="Supplier balance before this invoice (minus = amount we owe)"
              >
                {supObj ? fmtN(supBalance(supObj.key)) : '0.00'}
              </span>
            </div>
            <div className="lcd">{fmtN(totals.net)}</div>
          </div>
        </div>
      )}

      {/* ENTRY GRID */}
      <div className="g-wrap">
        <table className="g">
          {isP && (
            <colgroup>
              <col style={{ width: 42 }} />
              <col />
              <col style={{ width: 84 }} />
              <col style={{ width: 92 }} />
              <col style={{ width: 82 }} />
              <col style={{ width: 66 }} />
              <col style={{ width: 90 }} />
              <col style={{ width: 96 }} />
              <col style={{ width: 100 }} />
              <col style={{ width: 58 }} />
              <col style={{ width: 66 }} />
              <col style={{ width: 92 }} />
              <col style={{ width: 140 }} />
            </colgroup>
          )}
          {isR && (
            <colgroup>
              <col style={{ width: 52 }} />
              <col />
              <col style={{ width: 90 }} />
              <col style={{ width: 78 }} />
              <col style={{ width: 92 }} />
              <col style={{ width: 88 }} />
              <col style={{ width: 80 }} />
              <col style={{ width: 66 }} />
              <col style={{ width: 136 }} />
            </colgroup>
          )}
          {isT && (
            <colgroup>
              <col style={{ width: 42 }} />
              <col />
              <col style={{ width: 80 }} />
              <col style={{ width: 74 }} />
              <col style={{ width: 78 }} />
              <col style={{ width: 88 }} />
              <col style={{ width: 88 }} />
              <col style={{ width: 74 }} />
              <col style={{ width: 96 }} />
              <col style={{ width: 128 }} />
            </colgroup>
          )}
          <thead>
            {isP ? (
              <tr>
                <th>SR#</th>
                <th>
                  Product Name ( <span className="pcount">{items.length}</span>)
                </th>
                <th>Balance</th>
                <th>Item Code</th>
                <th>
                  Carton
                  <br />
                  Qty
                </th>
                <th>
                  Pack
                  <br />
                  Qty
                </th>
                <th>Total Qty</th>
                <th>NRV</th>
                <th>Rate</th>
                <th>Bon</th>
                <th>Disc%</th>
                <th>Discount</th>
                <th>Net Value</th>
              </tr>
            ) : isR ? (
              <tr>
                <th>Sr#</th>
                <th>
                  Product Name ( <span className="pcount">{items.length}</span>)
                </th>
                <th>Code</th>
                <th>Balance</th>
                <th>Print Rate</th>
                <th>Rate</th>
                <th>Qty</th>
                <th>Disc%</th>
                <th>Net Value</th>
              </tr>
            ) : (
              <tr>
                <th>Sr#</th>
                <th>
                  Product Name ({items.length})
                </th>
                <th>Code</th>
                <th>Balance</th>
                <th>Qty</th>
                <th>Rate</th>
                <th>Print Rate</th>
                <th>Disc%</th>
                <th>Discount</th>
                <th>Net Value</th>
              </tr>
            )}
          </thead>
          <tbody ref={tbodyRef}>
            {Array.from({ length: rowCount }, (_, i) => {
              const r = rows[i];
              const isEntry = i === rows.length;
              const calc = r ? calcRowNums(r) : { net: 0 };
              const itemVal = activeEditIdx === i ? entryText : r ? r.name : '';

              if (isR) {
                const itObj = r ? itemByCode(r.code) : undefined;
                const manualR = !!itObj?.flags?.manualRate;
                const rEditable = !!r && !props.origBill && (canChRate || manualR);
                const dEditable = !!r && !props.origBill && canChDisc;
                const isFiller = !r && !isEntry;

                return (
                  <tr
                    key={i}
                    data-i={i}
                    className={`${isFiller ? 'filler ' : ''}${i === curRow ? 'cur' : ''}`}
                    onMouseDown={(e) => {
                      if (isFiller) {
                        e.preventDefault();
                        focusCell(rows.length, 'item');
                      } else if (
                        e.button === 0 &&
                        r &&
                        !(e.target as HTMLElement).closest('input')
                      ) {
                        e.preventDefault();
                        setCurRow(i);
                        setLastDisplayCode(r.code);
                        focusCell(i, 'qty', true);
                      }
                    }}
                  >
                    <td className="c-sr">{r || isEntry ? i + 1 : ''}</td>
                    <td className={r || isEntry ? 'c-name inp l' : 'c-name'}>
                      {r || isEntry ? (
                        <input
                          className="g-in"
                          data-k="item"
                          autoFocus={i === 0 && rows.length === 0}
                          value={itemVal}
                          autoComplete="off"
                          spellCheck={false}
                          onFocus={(e) => {
                            setCurRow(i);
                            if (r) {
                              setLastDisplayCode(r.code);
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
                      ) : null}
                    </td>
                    <td className="c-code l">{r ? r.code : ''}</td>
                    <td className="c-bal">{r ? fmtQty(stockOf(r.code)) : ''}</td>
                    <td className="c-pr">{r ? fmtN(r.printRate) : ''}</td>
                    <td className={rEditable ? 'c-rate inp' : 'c-rate'}>
                      {rEditable ? (
                        <input
                          className="g-in"
                          data-k="rate"
                          inputMode="decimal"
                          value={numStr(r.rate)}
                          onFocus={(e) => {
                            setCurRow(i);
                            setLastDisplayCode(r.code);
                            e.target.select();
                          }}
                          onChange={(e) => {
                            const rate = toNum(cleanNum(e.target.value)) || 0;
                            setRows((prev) =>
                              prev.map((x, j) =>
                                j === i ? { ...x, rate, rateManual: true } : x,
                              ),
                            );
                          }}
                          onKeyDown={(e) => {
                            if (handleCellArrows(e, i, 'rate')) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (dEditable) focusCell(i, 'disc', true);
                              else focusCell(rows.length, 'item');
                            }
                          }}
                        />
                      ) : r ? (
                        fmtN(r.rate)
                      ) : (
                        ''
                      )}
                    </td>
                    <td className={r ? 'c-qty inp' : 'c-qty'}>
                      {r ? (
                        <input
                          className="g-in"
                          data-k="qty"
                          inputMode="decimal"
                          value={numStr(r.qty)}
                          onFocus={(e) => {
                            setCurRow(i);
                            setLastDisplayCode(r.code);
                            e.target.select();
                          }}
                          onChange={(e) => {
                            const q = toNum(cleanNum(e.target.value)) || 0;
                            const it = itemByCode(r.code);
                            const rd = it
                              ? computeLineRateDisc(
                                  it,
                                  q,
                                  r.rate,
                                  r.disc,
                                  r.rateManual,
                                  r.discManual,
                                )
                              : { rate: r.rate, disc: r.disc };
                            setRows((prev) =>
                              prev.map((x, j) =>
                                j === i
                                  ? { ...x, qty: q, rate: rd.rate, disc: rd.disc }
                                  : x,
                              ),
                            );
                          }}
                          onKeyDown={(e) => {
                            if (handleCellArrows(e, i, 'qty')) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (manualR && rEditable) focusCell(i, 'rate', true);
                              else if (dEditable) focusCell(i, 'disc', true);
                              else focusCell(rows.length, 'item');
                            }
                          }}
                        />
                      ) : isEntry ? (
                        '0'
                      ) : (
                        ''
                      )}
                    </td>
                    <td className={dEditable ? 'c-disc inp' : 'c-disc'}>
                      {dEditable ? (
                        <input
                          className="g-in"
                          data-k="disc"
                          inputMode="decimal"
                          value={numStr(r.disc)}
                          onFocus={(e) => {
                            setCurRow(i);
                            setLastDisplayCode(r.code);
                            e.target.select();
                          }}
                          onChange={(e) => {
                            const disc = Math.min(100, toNum(cleanNum(e.target.value)) || 0);
                            setRows((prev) =>
                              prev.map((x, j) =>
                                j === i ? { ...x, disc, discManual: true } : x,
                              ),
                            );
                          }}
                          onKeyDown={(e) => {
                            if (handleCellArrows(e, i, 'disc')) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusCell(rows.length, 'item');
                            }
                          }}
                        />
                      ) : r ? (
                        numStr(r.disc)
                      ) : (
                        ''
                      )}
                    </td>
                    <td className="c-net">{r ? fmtN(calc.net) : ''}</td>
                  </tr>
                );
              }

              if (isP) {
                const isFiller = !r && !isEntry;
                const totU = r ? r.qty + r.bon : 0;
                const rowNrv = r
                  ? totU > 0
                    ? calc.net / totU
                    : r.rate * (1 - r.disc / 100)
                  : 0;
                const cellVal = (col: string, fallback: string) =>
                  cellDraft && cellDraft.row === i && cellDraft.col === col
                    ? cellDraft.text
                    : fallback;

                return (
                  <tr
                    key={i}
                    data-i={i}
                    className={`${isFiller ? 'filler ' : ''}${i === curRow ? 'cur' : ''}`}
                    onMouseDown={(e) => {
                      if (isFiller) {
                        e.preventDefault();
                        focusCell(rows.length, 'item');
                      } else if (
                        e.button === 0 &&
                        r &&
                        !(e.target as HTMLElement).closest('input')
                      ) {
                        e.preventDefault();
                        setCurRow(i);
                        setLastDisplayCode(r.code);
                        focusCell(i, 'ctn', true);
                      }
                    }}
                  >
                    <td className="c-sr">{r || isEntry ? i + 1 : ''}</td>
                    <td className={r || isEntry ? 'c-name inp l' : 'c-name'}>
                      {r || isEntry ? (
                        <input
                          className="g-in"
                          data-k="item"
                          value={itemVal}
                          autoComplete="off"
                          spellCheck={false}
                          onFocus={(e) => {
                            setCurRow(i);
                            if (r) {
                              setLastDisplayCode(r.code);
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
                      ) : null}
                    </td>
                    <td className="c-bal">{r ? fmtQty(stockOf(r.code)) : ''}</td>
                    <td className="c-code l">{r ? r.code : ''}</td>
                    <td className={r ? 'c-ctn inp' : 'c-ctn'}>
                      {r ? (
                        <input
                          className="g-in"
                          data-k="ctn"
                          inputMode="decimal"
                          value={cellVal('ctn', numStr(r.ctn))}
                          onFocus={(e) => {
                            setCurRow(i);
                            setLastDisplayCode(r.code);
                            setCellDraft({ row: i, col: 'ctn', text: numStr(r.ctn) });
                            setTimeout(() => e.target.select(), 0);
                          }}
                          onBlur={() => setCellDraft(null)}
                          onChange={(e) => {
                            const v = cleanNum(e.target.value);
                            setCellDraft({ row: i, col: 'ctn', text: v });
                            const ctn = toNum(v) || 0;
                            setRows((prev) =>
                              prev.map((x, j) =>
                                j === i
                                  ? { ...x, ctn, qty: round2(ctn * (x.packSize || 1) + x.pack) }
                                  : x,
                              ),
                            );
                          }}
                          onKeyDown={(e) => {
                            if (handleCellArrows(e, i, 'ctn')) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusCell(i, 'pack', true);
                            }
                          }}
                        />
                      ) : isEntry ? (
                        '0'
                      ) : (
                        ''
                      )}
                    </td>
                    <td className={r ? 'c-pack inp' : 'c-pack'}>
                      {r ? (
                        <input
                          className="g-in"
                          data-k="pack"
                          inputMode="decimal"
                          value={cellVal('pack', numStr(r.pack))}
                          onFocus={(e) => {
                            setCurRow(i);
                            setLastDisplayCode(r.code);
                            setCellDraft({ row: i, col: 'pack', text: numStr(r.pack) });
                            setTimeout(() => e.target.select(), 0);
                          }}
                          onBlur={() => setCellDraft(null)}
                          onChange={(e) => {
                            const v = cleanNum(e.target.value);
                            setCellDraft({ row: i, col: 'pack', text: v });
                            const pack = toNum(v) || 0;
                            setRows((prev) =>
                              prev.map((x, j) =>
                                j === i
                                  ? { ...x, pack, qty: round2(x.ctn * (x.packSize || 1) + pack) }
                                  : x,
                              ),
                            );
                          }}
                          onKeyDown={(e) => {
                            if (handleCellArrows(e, i, 'pack')) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusCell(i, 'rate', true);
                            }
                          }}
                        />
                      ) : isEntry ? (
                        '0'
                      ) : (
                        ''
                      )}
                    </td>
                    <td className="c-tqty">{r ? fmtQty(r.qty) : ''}</td>
                    <td className="c-nrv">{r ? fmtN(rowNrv) : ''}</td>
                    <td className={r ? 'c-rate inp' : 'c-rate'}>
                      {r ? (
                        <input
                          className="g-in"
                          data-k="rate"
                          inputMode="decimal"
                          value={cellVal('rate', numStr(r.rate))}
                          onFocus={(e) => {
                            setCurRow(i);
                            setLastDisplayCode(r.code);
                            setCellDraft({ row: i, col: 'rate', text: numStr(r.rate) });
                            setTimeout(() => e.target.select(), 0);
                          }}
                          onBlur={() => setCellDraft(null)}
                          onChange={(e) => {
                            const v = cleanNum(e.target.value);
                            setCellDraft({ row: i, col: 'rate', text: v });
                            const rate = toNum(v) || 0;
                            setRows((prev) =>
                              prev.map((x, j) =>
                                j === i ? { ...x, rate, rateManual: true } : x,
                              ),
                            );
                          }}
                          onKeyDown={(e) => {
                            if (handleCellArrows(e, i, 'rate')) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusCell(i, 'bon', true);
                            }
                          }}
                        />
                      ) : (
                        ''
                      )}
                    </td>
                    <td className={r ? 'c-bon inp' : 'c-bon'}>
                      {r ? (
                        <input
                          className="g-in"
                          data-k="bon"
                          inputMode="decimal"
                          value={cellVal('bon', numStr(r.bon))}
                          onFocus={(e) => {
                            setCurRow(i);
                            setLastDisplayCode(r.code);
                            setCellDraft({ row: i, col: 'bon', text: numStr(r.bon) });
                            setTimeout(() => e.target.select(), 0);
                          }}
                          onBlur={() => setCellDraft(null)}
                          onChange={(e) => {
                            const v = cleanNum(e.target.value);
                            setCellDraft({ row: i, col: 'bon', text: v });
                            const bon = toNum(v) || 0;
                            setRows((prev) =>
                              prev.map((x, j) => (j === i ? { ...x, bon } : x)),
                            );
                          }}
                          onKeyDown={(e) => {
                            if (handleCellArrows(e, i, 'bon')) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusCell(i, 'disc', true);
                            }
                          }}
                        />
                      ) : (
                        ''
                      )}
                    </td>
                    <td className={r ? 'c-disc inp' : 'c-disc'}>
                      {r ? (
                        <input
                          className="g-in"
                          data-k="disc"
                          inputMode="decimal"
                          value={cellVal('disc', numStr(r.disc))}
                          onFocus={(e) => {
                            setCurRow(i);
                            setLastDisplayCode(r.code);
                            setCellDraft({ row: i, col: 'disc', text: numStr(r.disc) });
                            setTimeout(() => e.target.select(), 0);
                          }}
                          onBlur={() => setCellDraft(null)}
                          onChange={(e) => {
                            const v = cleanNum(e.target.value);
                            setCellDraft({ row: i, col: 'disc', text: v });
                            const disc = Math.min(100, toNum(v) || 0);
                            setRows((prev) =>
                              prev.map((x, j) =>
                                j === i ? { ...x, disc, discManual: true } : x,
                              ),
                            );
                          }}
                          onKeyDown={(e) => {
                            if (handleCellArrows(e, i, 'disc')) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusCell(rows.length, 'item');
                            }
                          }}
                        />
                      ) : (
                        ''
                      )}
                    </td>
                    <td className={r ? 'c-damt inp' : 'c-damt'}>
                      {r ? (
                        <input
                          className="g-in"
                          data-k="damt"
                          inputMode="decimal"
                          value={cellVal('damt', fmtN(calcRowNums(r).discAmt))}
                          onFocus={(e) => {
                            setCurRow(i);
                            setLastDisplayCode(r.code);
                            setCellDraft({
                              row: i,
                              col: 'damt',
                              text: numStr(calcRowNums(r).discAmt),
                            });
                            setTimeout(() => e.target.select(), 0);
                          }}
                          onBlur={() => setCellDraft(null)}
                          onChange={(e) => {
                            const v = cleanNum(e.target.value);
                            setCellDraft({ row: i, col: 'damt', text: v });
                            const damt = toNum(v) || 0;
                            setRows((prev) =>
                              prev.map((x, j) => {
                                if (j !== i) return x;
                                const g = round2(x.qty * x.rate);
                                const disc = g > 0 ? Math.min(100, (damt / g) * 100) : 0;
                                return { ...x, disc, discManual: true };
                              }),
                            );
                          }}
                          onKeyDown={(e) => {
                            if (handleCellArrows(e, i, 'damt')) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              focusCell(rows.length, 'item');
                            }
                          }}
                        />
                      ) : (
                        ''
                      )}
                    </td>
                    <td className="c-net">{r ? fmtN(calc.net) : ''}</td>
                  </tr>
                );
              }

              // Trade Invoice row renderer (isT)
              const tCalc = r ? calcRowNums(r) : { gross: 0, discAmt: 0, net: 0 };
              const tFiller = !r && !isEntry;
              const itObj = r ? itemByCode(r.code) : undefined;
              const manualR = !!itObj?.flags?.manualRate;
              const rEditable = !!r && (canChRate || manualR);
              const dEditable = !!r && canChDisc;
              const tCellVal = (col: string, fallback: string) =>
                cellDraft && cellDraft.row === i && cellDraft.col === col
                  ? cellDraft.text
                  : fallback;

              return (
                <tr
                  key={i}
                  data-i={i}
                  className={`${tFiller ? 'filler ' : ''}${i === curRow ? 'cur' : ''}`}
                  onMouseDown={(e) => {
                    if (tFiller) {
                      e.preventDefault();
                      focusCell(rows.length, 'item');
                    } else if (
                      e.button === 0 &&
                      r &&
                      !(e.target as HTMLElement).closest('input')
                    ) {
                      e.preventDefault();
                      setCurRow(i);
                      setLastDisplayCode(r.code);
                      focusCell(i, 'qty', true);
                    }
                  }}
                >
                  <td className="c-sr">{r || isEntry ? i + 1 : ''}</td>
                  <td className={r || isEntry ? 'c-name inp l' : 'c-name'}>
                    {r || isEntry ? (
                      <input
                        className="g-in"
                        data-k="item"
                        value={itemVal}
                        autoComplete="off"
                        spellCheck={false}
                        onFocus={(e) => {
                          setCurRow(i);
                          if (r) {
                            setLastDisplayCode(r.code);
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
                    ) : null}
                  </td>
                  <td className="c-code l">{r ? r.code : ''}</td>
                  <td className="c-bal">{r ? fmtQty(stockOf(r.code)) : ''}</td>
                  <td className={r ? 'c-qty inp' : 'c-qty'}>
                    {r ? (
                      <input
                        className="g-in"
                        data-k="qty"
                        inputMode="decimal"
                        value={tCellVal('qty', numStr(r.qty))}
                        onFocus={(e) => {
                          setCurRow(i);
                          setLastDisplayCode(r.code);
                          setCellDraft({ row: i, col: 'qty', text: numStr(r.qty) });
                          setTimeout(() => e.target.select(), 0);
                        }}
                        onBlur={() => setCellDraft(null)}
                        onChange={(e) => {
                          const v = cleanNum(e.target.value);
                          setCellDraft({ row: i, col: 'qty', text: v });
                          const q = toNum(v) || 0;
                          const it = itemByCode(r.code);
                          const rd = it
                            ? computeLineRateDisc(
                                it,
                                q,
                                r.rate,
                                r.disc,
                                r.rateManual,
                                r.discManual,
                              )
                            : { rate: r.rate, disc: r.disc };
                          setRows((prev) =>
                            prev.map((x, j) =>
                              j === i ? { ...x, qty: q, rate: rd.rate, disc: rd.disc } : x,
                            ),
                          );
                        }}
                        onKeyDown={(e) => {
                          if (handleCellArrows(e, i, 'qty')) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (rEditable) focusCell(i, 'rate', true);
                            else if (dEditable) focusCell(i, 'disc', true);
                            else focusCell(rows.length, 'item');
                          }
                        }}
                      />
                    ) : null}
                  </td>
                  <td className={rEditable ? 'c-rate inp' : 'c-rate'}>
                    {rEditable ? (
                      <input
                        className="g-in"
                        data-k="rate"
                        inputMode="decimal"
                        value={tCellVal('rate', numStr(r.rate))}
                        onFocus={(e) => {
                          setCurRow(i);
                          setLastDisplayCode(r.code);
                          setCellDraft({ row: i, col: 'rate', text: numStr(r.rate) });
                          setTimeout(() => e.target.select(), 0);
                        }}
                        onBlur={() => setCellDraft(null)}
                        onChange={(e) => {
                          const v = cleanNum(e.target.value);
                          setCellDraft({ row: i, col: 'rate', text: v });
                          const rate = toNum(v) || 0;
                          setRows((prev) =>
                            prev.map((x, j) =>
                              j === i ? { ...x, rate, rateManual: true } : x,
                            ),
                          );
                        }}
                        onKeyDown={(e) => {
                          if (handleCellArrows(e, i, 'rate')) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (dEditable) focusCell(i, 'disc', true);
                            else focusCell(rows.length, 'item');
                          }
                        }}
                      />
                    ) : r ? (
                      fmtN(r.rate)
                    ) : (
                      ''
                    )}
                  </td>
                  <td className="c-pr">{r ? fmtN(r.printRate) : ''}</td>
                  <td className={dEditable ? 'c-disc inp' : 'c-disc'}>
                    {dEditable ? (
                      <input
                        className="g-in"
                        data-k="disc"
                        inputMode="decimal"
                        value={tCellVal('disc', `${round2(r.disc).toFixed(2)}%`)}
                        onFocus={(e) => {
                          setCurRow(i);
                          setLastDisplayCode(r.code);
                          setCellDraft({ row: i, col: 'disc', text: numStr(r.disc) });
                          setTimeout(() => e.target.select(), 0);
                        }}
                        onBlur={() => setCellDraft(null)}
                        onChange={(e) => {
                          const v = cleanNum(e.target.value);
                          setCellDraft({ row: i, col: 'disc', text: v });
                          const disc = Math.min(100, toNum(v) || 0);
                          setRows((prev) =>
                            prev.map((x, j) =>
                              j === i ? { ...x, disc, discManual: true } : x,
                            ),
                          );
                        }}
                        onKeyDown={(e) => {
                          if (handleCellArrows(e, i, 'disc')) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            focusCell(rows.length, 'item');
                          }
                        }}
                      />
                    ) : r ? (
                      `${round2(r.disc).toFixed(2)}%`
                    ) : isEntry ? (
                      '0.00%'
                    ) : (
                      ''
                    )}
                  </td>
                  <td className="c-damt">
                    {r ? fmtN(tCalc.discAmt) : isEntry ? '0.00' : ''}
                  </td>
                  <td className="c-net">
                    {r ? fmtN(tCalc.net) : isEntry ? '0.00' : ''}
                  </td>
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
            <button
              type="button"
              className="lnk"
              style={{ alignSelf: 'flex-start' }}
              onClick={handleRemoveLine}
            >
              <u>R</u>emove Line
            </button>
            <div className="rb-line">
              <span className="tnr">Bill#:</span>
              <input
                className="billno"
                inputMode="numeric"
                title="Enter a bill number to view or print it"
                value={viewBillNo}
                onChange={(e) => setViewBillNo(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleViewBillNo('view');
                  }
                }}
              />
            </div>
            <div className="rb-line">
              <span className="tnr">Date:</span>
              <input
                className="bdate"
                readOnly
                tabIndex={-1}
                value={fmtDate(todayISO(), '/')}
              />
            </div>
            <button
              type="button"
              className="fkey"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => handleSave(true)}
            >
              <span>F4</span>Save
            </button>
          </div>

          <div className="rb-m">
            <div className="rb-line">
              <span className="b">Total Qty:</span>
              <span className="box t-qty" style={{ width: 118 }}>
                {fmtQty(totals.totalQty)}
              </span>
              {showNrv && (
                <>
                  <span className="b">NRV:</span>
                  <span
                    className="box t-nrv"
                    style={{ width: 96 }}
                    title="Cost price of the selected item (1 piece)"
                  >
                    {displayItem ? fmtN(costOf(displayItem)) : '0.00'}
                  </span>
                </>
              )}
              <span className="b">WP:</span>
              <span
                className="box t-wp"
                style={{ width: 92 }}
                title="W/Sale price of the selected item (1 piece)"
              >
                {fmtN(displayItem?.wp) || '0.00'}
              </span>
            </div>
            <div className="rb-bar">
              <button
                type="button"
                className="tbtn"
                onClick={() => handleViewBillNo('view')}
              >
                <IconDoc />
                <span>
                  <u>V</u>iew
                </span>
              </button>
              <button
                type="button"
                className="tbtn"
                onClick={() => handleViewBillNo('print')}
              >
                <IconPrn />
                <span>
                  <u>P</u>rint
                </span>
              </button>
              <button
                type="button"
                className="tbtn"
                onClick={() => handleViewBillNo('a4')}
              >
                <IconPrn />
                <span>
                  Print <u>A</u>4
                </span>
              </button>
              <button
                type="button"
                className="tbtn"
                onClick={() => handleViewBillNo('token')}
              >
                <IconPrn />
                <span>Token</span>
              </button>
            </div>
          </div>

          <div className="rb-r">
            <span className="big lab">Totals:</span>
            <span className="box y t-gross" title="Gross (Qty x Rate)">
              {fmtN(totals.gross)}
            </span>
            <span className="box y t-net" title="After line discounts">
              {fmtN(totals.netValue)}
            </span>
            <button
              type="button"
              className="lnk lab"
              style={{ justifySelf: 'end' }}
              onClick={() => {
                if (canLess) lessInpRef.current?.focus();
                else toast('You do not have this right: Open Sale discount.', true);
              }}
            >
              <u>L</u>ess
            </button>
            <input
              ref={lessInpRef}
              className="less-p"
              inputMode="decimal"
              readOnly={!canLess}
              tabIndex={canLess ? 0 : -1}
              title={
                canLess
                  ? 'Less %'
                  : 'You do not have the right to give this discount.'
              }
              value={renderLessPctValue()}
              onFocus={(e) => {
                if (!canLess) return;
                setLessPctText(numStr(round2(totals.effLessPct)));
                setTimeout(() => e.target.select(), 0);
              }}
              onBlur={() => setLessPctText(null)}
              onChange={(e) => {
                if (!canLess) return;
                const v = cleanNum(e.target.value);
                setLessPctText(v);
                setLessMode('pct');
                setLessPct(Math.min(100, toNum(v) || 0));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  lessAmtInpRef.current?.focus();
                }
              }}
            />
            <input
              ref={lessAmtInpRef}
              className="less-a"
              inputMode="decimal"
              readOnly={!canLess}
              tabIndex={canLess ? 0 : -1}
              title={
                canLess
                  ? 'Less amount'
                  : 'You do not have the right to give this discount.'
              }
              value={renderLessAmtValue()}
              onFocus={(e) => {
                if (!canLess) return;
                setLessAmtText(numStr(totals.lessAmt));
                setTimeout(() => e.target.select(), 0);
              }}
              onBlur={() => setLessAmtText(null)}
              onChange={(e) => {
                if (!canLess) return;
                const v = cleanNum(e.target.value);
                setLessAmtText(v);
                setLessMode('amt');
                setLessAmtInput(toNum(v) || 0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSave(true);
                }
              }}
            />
            <span className="b lab" style={{ gridColumn: '1 / span 2' }}>
              Payable:
            </span>
            <span className="box cy t-pay">{fmtN(totals.net)}</span>
            <div className="rb-btns" style={{ gridColumn: '1 / span 3' }}>
              <button
                type="button"
                className="wbtn"
                onClick={() => handleSave(true)}
              >
                <span>
                  <u>S</u>ave
                </span>
              </button>
              <button type="button" className="wbtn red" onClick={askClose}>
                <IconClose />
                <span>
                  <u>C</u>lose
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {isT && (
        <>
          <div className="ts-tot">
            <div className="t-words">{totals.net > 0 ? inWords(totals.net) : ''}</div>
            <div className="tt">
              <span className="tl big">Qty Totals</span>
              <span className="box t-qty">{fmtQty(totals.totalQty)}</span>
            </div>
            <div className="tt">
              <span className="tl">Gross Amount</span>
              <span className="box t-gross">{fmtN(totals.gross)}</span>
            </div>
            <div className="tt">
              <span className="tl">Discount</span>
              <span
                className="box t-disc"
                title={`Line discount ${fmtN(totals.lineDisc)} + Less ${fmtN(totals.lessAmt)}`}
              >
                {fmtN(round2(totals.lineDisc + totals.lessAmt))}
              </span>
            </div>
            <span className="sp" />
            {!isCashTrade && (
              <>
                <div className="tt pv">
                  <span className="tl">Prev Balance</span>
                  <span className="box">{fmtN(tradePrevBal)}</span>
                </div>
                <div className="tt pv">
                  <span className="tl">New Balance</span>
                  <span className="box">
                    {fmtN(round2(tradePrevBal + (isReturn ? -totals.net : totals.net)))}
                  </span>
                </div>
              </>
            )}
            <div className="tt">
              <span className="tl">Net Amount</span>
              <span className="box t-net">{fmtN(totals.net)}</span>
            </div>
          </div>

          <div className="ts-keys">
            <button
              type="button"
              className="fk"
              onClick={() => handleViewBillNo('print')}
            >
              <span>F1</span>Print Bill
            </button>
            <button
              type="button"
              className="fk"
              onClick={() => handleViewBillNo('a4')}
            >
              <span>A4</span>Print A4
            </button>
            <button
              type="button"
              className="fk"
              onClick={() => handleViewBillNo('view')}
            >
              <span>F2</span>View Bill
            </button>
            <button
              type="button"
              className="fk"
              disabled={!canLess}
              onClick={askLessDialog}
            >
              <span>F3</span>Less
            </button>
            <button
              type="button"
              className="fk"
              disabled
              tabIndex={-1}
              aria-hidden="true"
            >
              <span />
            </button>
            <button type="button" className="fk" onClick={() => handleSave(true)}>
              <span>F5</span>Save
            </button>
            <button type="button" className="fk" onClick={focusTradeQty}>
              <span>F6</span>Qty
            </button>
            <button
              type="button"
              className={'fk f7' + (isReturn ? ' on' : '')}
              onClick={() => setIsReturn((r) => !r)}
            >
              <span>F7</span>Return
            </button>
            <div className="sp" />
            <span className="cl">CRTN:</span>
            <input
              className="crtn r"
              inputMode="decimal"
              title="Cartons for the selected line"
              value={
                crtnText !== null
                  ? crtnText
                  : rows[curRow]
                    ? numStr(round2(rows[curRow].qty / (rows[curRow].packSize || 1)))
                    : '0'
              }
              onFocus={(e) => {
                const l = rows[curRow];
                setCrtnText(l ? numStr(round2(l.qty / (l.packSize || 1))) : '0');
                setTimeout(() => e.target.select(), 0);
              }}
              onBlur={() => setCrtnText(null)}
              onChange={(e) => {
                const v = cleanNum(e.target.value);
                setCrtnText(v);
                const l = rows[curRow];
                if (!l) return;
                const q = round2((toNum(v) || 0) * (l.packSize || 1));
                const it = itemByCode(l.code);
                const rd = it
                  ? computeLineRateDisc(it, q, l.rate, l.disc, l.rateManual, l.discManual)
                  : { rate: l.rate, disc: l.disc };
                setRows((prev) =>
                  prev.map((x, j) =>
                    j === curRow ? { ...x, qty: q, rate: rd.rate, disc: rd.disc } : x,
                  ),
                );
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  focusCell(rows.length, 'item');
                }
              }}
            />
            <button
              type="button"
              className="lnk"
              onClick={() => openAction('openNewItem')}
            >
              <u>N</u>ew Item
            </button>
            <button type="button" className="lnk" onClick={handleEditItem}>
              <u>E</u>dit Item
            </button>
            <button type="button" className="lnk" onClick={handleRemoveLine}>
              <u>R</u>emove Line
            </button>
            <button
              type="button"
              className="tbtn"
              onClick={() => setKitOpen(true)}
            >
              <IconDoc />
              <span>
                <u>K</u>IT SET
              </span>
            </button>
            <button
              type="button"
              className="tbtn"
              onClick={() => openAction('openItemList', 'all')}
            >
              <IconDoc />
              <span>
                View Rate <u>L</u>ist
              </span>
            </button>
            <button
              type="button"
              className="wbtn"
              onClick={() => handleSave(true)}
            >
              <IconSave />
              <span>
                <u>S</u>ave
              </span>
            </button>
            <button type="button" className="wbtn" onClick={askClose}>
              <IconClose />
              <span>
                <u>C</u>lose
              </span>
            </button>
          </div>
        </>
      )}

      {isP && (
        <div className="ps-bot">
          <div className="pb-links">
            <button
              type="button"
              className="tbtn ai-btn"
              title="Upload the supplier's PDF bill: its items come into this purchase for checking"
              onClick={() => openAction('openAiBill')}
            >
              <IconDoc />
              <span>PDF Bill (AI)</span>
            </button>
            <button
              type="button"
              className="tbtn"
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
              <span>New Supplier</span>
            </button>
            <button
              type="button"
              className="lnk"
              onClick={() => openAction('openNewItem')}
            >
              <span>
                <u>N</u>ew Item
              </span>
            </button>
            <button type="button" className="lnk" onClick={handleEditItem}>
              <span>
                <u>E</u>dit Item
              </span>
            </button>
            <button type="button" className="lnk" onClick={handleRemoveLine}>
              <IconDel />
              <span>
                <u>R</u>emove Line
              </span>
            </button>
            <span className="pl-gap" />
            <span className="lab">Retail</span>
            <span
              className="box p-rp"
              title="Retail price (RP) of the selected item"
            >
              {displayItem ? fmtN(displayItem.rp) || '0' : '0'}
            </span>
            <span className="lab">Last Purchase Rate</span>
            <span
              className="box p-lpr"
              title="Rate in the last purchase of the selected item"
            >
              {displayLastPurRate}
            </span>
          </div>

          <div className="pb-left">
            <div className="ps-row">
              <input
                className="billno r"
                inputMode="numeric"
                placeholder="0"
                title="Type a purchase number to view or print it"
                value={viewBillNo}
                onChange={(e) => setViewBillNo(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleViewBillNo('view');
                  }
                }}
              />
              <button
                type="button"
                className="tbtn flat"
                onClick={() => handleViewBillNo('view')}
              >
                <IconDoc />
                <span>
                  <u>V</u>iew
                </span>
              </button>
              <button
                type="button"
                className="tbtn flat"
                onClick={() => handleViewBillNo('print')}
              >
                <IconPrn />
                <span>
                  <u>P</u>rint
                </span>
              </button>
            </div>
            <div className="ps-row pb-btns">
              <button
                ref={pSaveBtnRef}
                type="button"
                className="wbtn"
                onClick={() => handleSave(false)}
              >
                <IconSave />
                <span>
                  <u>S</u>ave
                </span>
              </button>
              <button type="button" className="wbtn" onClick={askClose}>
                <IconClose />
                <span>
                  <u>C</u>lose
                </span>
              </button>
            </div>
          </div>

          <div className="pb-hist">
            <div className="ph-title">
              {displayItem
                ? `Item Purchase History — [${displayItem.code}] ${displayItem.itemName}`
                : 'Item Purchase History'}
            </div>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>P#</th>
                  <th>Supplier</th>
                  <th>Invoice#</th>
                  <th className="n">Qty</th>
                  <th className="n">Bon</th>
                  <th className="n">Rate</th>
                  <th className="n">Disc%</th>
                  <th className="n">NRV</th>
                </tr>
              </thead>
              <tbody>
                {itemPurchaseHist.length === 0 ? (
                  <tr className="empty">
                    <td colSpan={9}>Click an item line to see its last 5 purchases.</td>
                  </tr>
                ) : (
                  itemPurchaseHist.map((h, idx) => (
                    <tr key={idx}>
                      <td>{fmtDate(h.date, '/')}</td>
                      <td>{h.no}</td>
                      <td>{h.sup}</td>
                      <td>{h.inv}</td>
                      <td className="n">{fmtQty(h.qty)}</td>
                      <td className="n">{fmtQty(h.bon)}</td>
                      <td className="n">{fmtN(h.rate)}</td>
                      <td className="n">{numStr(h.disc)}</td>
                      <td className="n">{fmtN(h.nrv)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="pb-tot">
            <span className="big">Totals:</span>
            <span className="box y t-qty">{fmtQty(totals.totalQty)}</span>
            <span className="box y t-disc" title="Discount">
              {fmtN(totals.lineDisc)}
            </span>
            <span className="box y2 t-net" title="Net Value">
              {fmtN(totals.netValue)}
            </span>

            <button
              type="button"
              className="lnk lab"
              onClick={() => lessInpRef.current?.focus()}
            >
              <u>L</u>ess
            </button>
            <input
              ref={lessInpRef}
              className="less-p"
              inputMode="decimal"
              title="Less %"
              value={renderLessPctValue()}
              onFocus={(e) => {
                setLessPctText(numStr(round2(totals.effLessPct)));
                setTimeout(() => e.target.select(), 0);
              }}
              onBlur={() => setLessPctText(null)}
              onChange={(e) => {
                const v = cleanNum(e.target.value);
                setLessPctText(v);
                setLessMode('pct');
                setLessPct(Math.min(100, toNum(v) || 0));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  lessAmtInpRef.current?.focus();
                }
              }}
            />
            <input
              ref={lessAmtInpRef}
              className="less-a"
              inputMode="decimal"
              title="Less amount"
              value={renderLessAmtValue()}
              onFocus={(e) => {
                setLessAmtText(numStr(totals.lessAmt));
                setTimeout(() => e.target.select(), 0);
              }}
              onBlur={() => setLessAmtText(null)}
              onChange={(e) => {
                const v = cleanNum(e.target.value);
                setLessAmtText(v);
                setLessMode('amt');
                setLessAmtInput(toNum(v) || 0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  frtInpRef.current?.focus();
                }
              }}
            />

            <button
              type="button"
              className="lnk lab"
              onClick={() => frtInpRef.current?.focus()}
            >
              <u>F</u>reight
            </button>
            <input
              ref={frtInpRef}
              className="frt"
              inputMode="decimal"
              title="Freight (added to the bill)"
              value={frtText !== null ? frtText : fmtN(freight)}
              onFocus={(e) => {
                setFrtText(numStr(freight));
                setTimeout(() => e.target.select(), 0);
              }}
              onBlur={() => setFrtText(null)}
              onChange={(e) => {
                const v = cleanNum(e.target.value);
                setFrtText(v);
                setFreight(toNum(v) || 0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  staxPctInpRef.current?.focus();
                }
              }}
            />

            <button
              type="button"
              className="lnk lab"
              onClick={() => staxPctInpRef.current?.focus()}
            >
              S.<u>T</u>ax
            </button>
            <input
              ref={staxPctInpRef}
              className="stax-p"
              inputMode="decimal"
              title="Sales tax %"
              value={
                staxPctText !== null
                  ? staxPctText
                  : `${round2(totals.effStaxPct).toFixed(2)}%`
              }
              onFocus={(e) => {
                setStaxPctText(numStr(round2(totals.effStaxPct)));
                setTimeout(() => e.target.select(), 0);
              }}
              onBlur={() => setStaxPctText(null)}
              onChange={(e) => {
                const v = cleanNum(e.target.value);
                setStaxPctText(v);
                setStaxMode('pct');
                setStaxPct(Math.min(100, toNum(v) || 0));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  staxAmtInpRef.current?.focus();
                }
              }}
            />
            <input
              ref={staxAmtInpRef}
              className="stax-a"
              inputMode="decimal"
              title="Sales tax amount"
              value={staxAmtText !== null ? staxAmtText : fmtN(totals.staxAmt)}
              onFocus={(e) => {
                setStaxAmtText(numStr(totals.staxAmt));
                setTimeout(() => e.target.select(), 0);
              }}
              onBlur={() => setStaxAmtText(null)}
              onChange={(e) => {
                const v = cleanNum(e.target.value);
                setStaxAmtText(v);
                setStaxMode('amt');
                setStaxAmtInput(toNum(v) || 0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  pSaveBtnRef.current?.focus();
                }
              }}
            />

            <span className="big lab">Net Payable:</span>
            <span className="box y2 t-pay">{fmtN(totals.net)}</span>
          </div>
        </div>
      )}

      {kitOpen && (
        <KitPickerDialog onPick={handleInsertKit} onClose={() => setKitOpen(false)} />
      )}
    </div>
  );
};
