import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  CASH_CUSTOMER,
  EMPTY_LISTS,
  GENERAL_SUPPLIER,
  PRN_DEFAULTS,
} from '../constants/storeConfig';
import { canAnyPerm, canPerm } from '../constants/permissions';
import { DB, DbOp } from '../db/indexedDb';
import { applyPullDelta } from '../db/mergePullDelta';
import { initAutoSync } from '../db/syncEngine';
import {
  AuthRecord,
  Bill,
  BillPayment,
  CashRecEntry,
  CashRecLists,
  Customer,
  CustReceipt,
  DialogButton,
  Item,
  Kit,
  ListsData,
  OrderBookEntry,
  PosWindow,
  PrinterSettings,
  Purchase,
  SessionUser,
  StockAdjEntry,
  Supplier,
  SupplierVoucher,
  Syllabus,
  UserRecord,
  WhStockEntry,
} from '../types/pos';
import { adminUser, userFromRec } from '../utils/auth';
import { a4BillHTML, billHTML, BillTemplateCtx, tokenHTML } from '../utils/billTemplates';
import { custKey, errText, round2, todayISO, toNum } from '../utils/format';
import {
  CASH_KEY,
  computeCaches,
  GENERAL_KEY,
} from '../utils/posCalculations';
import { printDocs, PrintKind, setPrintToastNotifier } from '../utils/printEngine';

const COMPACT_WIN_TYPES = new Set([
  'customerForm',
  'supplierForm',
  'salesmanForm',
  'about',
  'docViewer',
]);

export interface DialogConfig {
  title: string;
  width?: number;
  html?: string;
  text?: string;
  body?: React.ReactNode;
  render?: (close: () => void) => React.ReactNode;
  focus?: string;
  returnFocus?: HTMLElement | null;
  buttons: DialogButton[];
}

export interface AutoBackupState {
  handle: FileSystemDirectoryHandle | null;
  enabled: boolean;
  busy: boolean;
  last: string;
  err: string;
  needPerm: boolean;
}

export interface OpenWindowOpts {
  width?: number;
  height?: number;
  center?: boolean;
  bodyClass?: string;
  maximized?: boolean;
  fitDone?: boolean;
  props?: Record<string, unknown>;
}

export interface PosDataSnapshot {
  items: Item[];
  bills: Bill[];
  customers: Customer[];
  purchases: Purchase[];
  suppliers: Supplier[];
  payments: SupplierVoucher[];
  notes: SupplierVoucher[];
  auth: AuthRecord | null;
  billPays: BillPayment[];
  users: UserRecord[];
  lists: ListsData;
  receipts: CustReceipt[];
  custNotes: CustReceipt[];
  kits: Kit[];
  syllabi: Syllabus[];
  cashRecLists: CashRecLists;
  recTargets: Record<string, Record<string, number>>;
  ledger: Record<string, unknown> | null;
  cashRec: CashRecEntry[];
  orderBook: OrderBookEntry[];
  stockAdj: StockAdjEntry[];
  whStock: WhStockEntry[];
  billAlias: Record<string, { code: number; name: string }>;
  prn: PrinterSettings;
}

interface PosContextValue {
  // Data
  items: Item[];
  bills: Bill[];
  customers: Customer[];
  purchases: Purchase[];
  suppliers: Supplier[];
  payments: SupplierVoucher[];
  notes: SupplierVoucher[];
  auth: AuthRecord | null;
  billPays: BillPayment[];
  users: UserRecord[];
  curUser: SessionUser | null;
  lists: ListsData;
  receipts: CustReceipt[];
  custNotes: CustReceipt[];
  kits: Kit[];
  syllabi: Syllabus[];
  cashRecLists: CashRecLists;
  recTargets: Record<string, Record<string, number>>;
  ledger: Record<string, unknown> | null;
  cashRec: CashRecEntry[];
  orderBook: OrderBookEntry[];
  stockAdj: StockAdjEntry[];
  whStock: WhStockEntry[];
  billAlias: Record<string, { code: number; name: string }>;
  prn: PrinterSettings;
  dataReady: boolean;
  storageMode: 'idb' | 'memory';
  refreshTick: number;
  bumpRefresh: () => void;

  // Setters / Mutations
  setItems: React.Dispatch<React.SetStateAction<Item[]>>;
  setBills: React.Dispatch<React.SetStateAction<Bill[]>>;
  setCustomers: React.Dispatch<React.SetStateAction<Customer[]>>;
  setPurchases: React.Dispatch<React.SetStateAction<Purchase[]>>;
  setSuppliers: React.Dispatch<React.SetStateAction<Supplier[]>>;
  setPayments: React.Dispatch<React.SetStateAction<SupplierVoucher[]>>;
  setNotes: React.Dispatch<React.SetStateAction<SupplierVoucher[]>>;
  setAuth: React.Dispatch<React.SetStateAction<AuthRecord | null>>;
  setBillPays: React.Dispatch<React.SetStateAction<BillPayment[]>>;
  setUsers: React.Dispatch<React.SetStateAction<UserRecord[]>>;
  setCurUser: React.Dispatch<React.SetStateAction<SessionUser | null>>;
  setLists: React.Dispatch<React.SetStateAction<ListsData>>;
  setReceipts: React.Dispatch<React.SetStateAction<CustReceipt[]>>;
  setCustNotes: React.Dispatch<React.SetStateAction<CustReceipt[]>>;
  setKits: React.Dispatch<React.SetStateAction<Kit[]>>;
  setSyllabi: React.Dispatch<React.SetStateAction<Syllabus[]>>;
  setCashRecLists: React.Dispatch<React.SetStateAction<CashRecLists>>;
  setRecTargets: React.Dispatch<React.SetStateAction<Record<string, Record<string, number>>>>;
  setLedger: React.Dispatch<React.SetStateAction<Record<string, unknown> | null>>;
  setCashRec: React.Dispatch<React.SetStateAction<CashRecEntry[]>>;
  setOrderBook: React.Dispatch<React.SetStateAction<OrderBookEntry[]>>;
  setStockAdj: React.Dispatch<React.SetStateAction<StockAdjEntry[]>>;
  setWhStock: React.Dispatch<React.SetStateAction<WhStockEntry[]>>;
  setBillAlias: React.Dispatch<React.SetStateAction<Record<string, { code: number; name: string }>>>;
  setPrn: React.Dispatch<React.SetStateAction<PrinterSettings>>;
  savePrn: (next: PrinterSettings) => Promise<void>;
  applyRestoredSnapshot: (snap: Partial<PosDataSnapshot>) => void;

  // Derived lookups
  itemMap: Map<number, Item>;
  stockMap: Map<number, number>;
  custBalMap: Map<string, number>;
  supBalMap: Map<string, number>;
  itemByCode: (code: number | string | null | undefined) => Item | undefined;
  findCustomer: (name: string | null | undefined) => Customer | undefined;
  findSupplier: (key: string | null | undefined) => Supplier | undefined;
  stockOf: (code: number | string) => number;
  supBalance: (key: string) => number;
  custBalance: (name: string) => number;
  billTemplateCtx: BillTemplateCtx;

  // Auth & Perms
  loginVisible: boolean;
  setLoginVisible: React.Dispatch<React.SetStateAction<boolean>>;
  closedScreen: boolean;
  setClosedScreen: React.Dispatch<React.SetStateAction<boolean>>;
  isAdmin: () => boolean;
  curName: () => string;
  can: (k: string) => boolean;
  canAny: (ks: string | string[]) => boolean;
  need: (ks: string | string[], what: string) => boolean;
  canSeeCost: () => boolean;
  guardReady: () => boolean;

  // UI & Windows
  toastState: { msg: string; err: boolean; show: boolean };
  toast: (msg: string, isErr?: boolean) => void;
  dialogConfig: DialogConfig | null;
  dialog: (cfg: DialogConfig) => void;
  closeDialog: () => void;
  message: (title: string, text: string) => void;
  confirmSave: (run: () => void, what?: string, skipIf?: () => boolean) => void;

  windows: PosWindow[];
  activeWinId: string | null;
  deskRef: React.RefObject<HTMLDivElement>;
  openWindow: (title: string, crumb: string, type: string, opts?: OpenWindowOpts) => PosWindow | null;
  openFreeWindow: (prefix: string, crumb: string, type: string, opts?: OpenWindowOpts) => PosWindow | null;
  closeWin: (idOrWin: string | PosWindow, force?: boolean) => void;
  focusWin: (id: string) => void;
  setWinMax: (id: string, on: boolean) => void;
  toggleMax: (id: string) => void;
  updateWinGeom: (id: string, patch: Partial<Pick<PosWindow, 'left' | 'top' | 'width' | 'height' | 'set' | 'want'>>) => void;
  registerWinHandlers: (
    id: string,
    handlers: {
      keys?: Record<string, () => void>;
      beforeClose?: () => boolean;
      onClose?: () => void;
      api?: Record<string, (...args: any[]) => any>;
    }
  ) => void;
  cascadeWindows: () => void;
  tileWindows: () => void;
  closeAllWindows: () => void;

  // App-level actions
  printAfterSave: (bill: Bill) => void;
  backup: () => void;
  abState: AutoBackupState;
  abPickFolder: () => Promise<void>;
  abStart: () => void;
  abStop: () => void;
  abRun: (manual?: boolean) => Promise<void>;
  abOK: boolean;
  dbTx: (ops: DbOp[]) => Promise<void>;
  // Modal trigger hooks set by System dialogs
  openActionDialog: (kind: 'saleReturn' | 'changePw' | 'logOff' | 'exit' | 'restore' | 'autoBackup' | 'resetData' | 'loadDemo' | 'importItems' | 'importSuppliers' | 'importSupHist' | 'importPurItems' | 'importCustomers') => void;
  activeActionDialog: string | null;
  setActiveActionDialog: React.Dispatch<React.SetStateAction<string | null>>;
  openDocViewer: (opts: {
    html: string;
    title: string;
    printKind: PrintKind;
    subtitle?: string;
    bill?: Bill;
  }) => void;
  openAction: (action: string, arg?: unknown) => void;
}

const PosContext = createContext<PosContextValue | null>(null);

export const usePos = (): PosContextValue => {
  const ctx = useContext(PosContext);
  if (!ctx) throw new Error('usePos must be used inside PosProvider');
  return ctx;
};

export const PosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<Item[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [payments, setPayments] = useState<SupplierVoucher[]>([]);
  const [notes, setNotes] = useState<SupplierVoucher[]>([]);
  const [auth, setAuth] = useState<AuthRecord | null>(null);
  const [billPays, setBillPays] = useState<BillPayment[]>([]);
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [curUser, setCurUser] = useState<SessionUser | null>(null);
  const [lists, setLists] = useState<ListsData>(EMPTY_LISTS);
  const [receipts, setReceipts] = useState<CustReceipt[]>([]);
  const [custNotes, setCustNotes] = useState<CustReceipt[]>([]);
  const [kits, setKits] = useState<Kit[]>([]);
  const [syllabi, setSyllabi] = useState<Syllabus[]>([]);
  const [cashRecLists, setCashRecLists] = useState<CashRecLists>({ emps: [], routes: [] });
  const [recTargets, setRecTargets] = useState<Record<string, Record<string, number>>>({});
  const [ledger, setLedger] = useState<Record<string, unknown> | null>(null);
  const [cashRec, setCashRec] = useState<CashRecEntry[]>([]);
  const [orderBook, setOrderBook] = useState<OrderBookEntry[]>([]);
  const [stockAdj, setStockAdj] = useState<StockAdjEntry[]>([]);
  const [whStock, setWhStock] = useState<WhStockEntry[]>([]);
  const [billAlias, setBillAlias] = useState<Record<string, { code: number; name: string }>>({});
  const [prn, setPrn] = useState<PrinterSettings>(PRN_DEFAULTS);

  const [dataReady, setDataReady] = useState(false);
  const [storageMode, setStorageMode] = useState<'idb' | 'memory'>('idb');
  const [refreshTick, setRefreshTick] = useState(0);
  const bumpRefresh = useCallback(() => setRefreshTick((n) => n + 1), []);

  const [loginVisible, setLoginVisible] = useState(() => {
    try {
      return sessionStorage.getItem('nbd_session') !== '1';
    } catch {
      return true;
    }
  });
  const [closedScreen, setClosedScreen] = useState(false);
  const [activeActionDialog, setActiveActionDialog] = useState<string | null>(null);

  // Toast
  const [toastState, setToastState] = useState({ msg: '', err: false, show: false });
  const toastTimerRef = useRef<number | null>(null);
  const toast = useCallback((msg: string, isErr = false) => {
    setToastState({ msg, err: isErr, show: true });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastState((prev) => ({ ...prev, show: false }));
    }, 3500);
  }, []);

  useEffect(() => {
    setPrintToastNotifier(toast);
  }, [toast]);

  // Dialog
  const [dialogConfig, setDialogConfig] = useState<DialogConfig | null>(null);
  const dialog = useCallback((cfg: DialogConfig) => {
    setDialogConfig(cfg);
  }, []);
  const closeDialog = useCallback(() => {
    setDialogConfig((prev) => {
      if (prev?.returnFocus && document.contains(prev.returnFocus)) {
        const rf = prev.returnFocus;
        setTimeout(() => rf.focus(), 0);
      }
      return null;
    });
  }, []);

  const message = useCallback(
    (title: string, text: string) => {
      dialog({
        title,
        render: () => <>{text}</>,
        buttons: [{ label: 'OK', primary: true, cancel: true }],
      });
    },
    [dialog]
  );

  const confirmSave = useCallback(
    (run: () => void, what?: string, skipIf?: () => boolean) => {
      if (dialogConfig) return;
      if (skipIf && skipIf()) {
        run();
        return;
      }
      dialog({
        title: 'Save',
        render: () => <>Do you want to save this{what ? ' ' + what : ''}?</>,
        buttons: [
          {
            label: 'Yes',
            primary: true,
            onClick: () => {
              setTimeout(run, 0);
            },
          },
          { label: 'No', cancel: true },
        ],
      });
    },
    [dialog, dialogConfig]
  );

  // Derived maps
  const itemMap = useMemo(() => {
    const m = new Map<number, Item>();
    items.forEach((it) => m.set(+it.code, it));
    return m;
  }, [items]);

  const { stockMap, custBalMap, supBalMap } = useMemo(
    () =>
      computeCaches({
        bills,
        billPays,
        purchases,
        stockAdj,
        payments,
        notes,
        suppliers,
        customers,
        receipts,
        custNotes,
      }),
    [bills, billPays, purchases, stockAdj, payments, notes, suppliers, customers, receipts, custNotes]
  );

  const itemByCode = useCallback(
    (code: number | string | null | undefined) =>
      code == null ? undefined : itemMap.get(+code),
    [itemMap]
  );

  const findCustomer = useCallback(
    (name: string | null | undefined) => {
      const k = custKey(name);
      return customers.find((c) => c.key === k);
    },
    [customers]
  );

  const findSupplier = useCallback(
    (key: string | null | undefined) =>
      key == null ? undefined : suppliers.find((s) => s.key === key),
    [suppliers]
  );

  const stockOf = useCallback(
    (code: number | string) => round2(stockMap.get(+code) || 0),
    [stockMap]
  );

  const supBalance = useCallback(
    (key: string) => {
      const s = findSupplier(key);
      return round2((toNum(s && s.opening) || 0) + (supBalMap.get(key) || 0));
    },
    [findSupplier, supBalMap]
  );

  const custBalance = useCallback(
    (name: string) => {
      const c = findCustomer(name);
      return round2((toNum(c && c.opening) || 0) + (custBalMap.get(custKey(name)) || 0));
    },
    [findCustomer, custBalMap]
  );

  // Auth & Permissions
  const isAdmin = useCallback(() => !!(curUser && curUser.admin), [curUser]);
  const curName = useCallback(
    () => (curUser && curUser.name) || (auth && auth.user) || 'admin',
    [curUser, auth]
  );
  const can = useCallback((k: string) => canPerm(curUser, k), [curUser]);
  const canAny = useCallback((ks: string | string[]) => canAnyPerm(curUser, ks), [curUser]);
  const need = useCallback(
    (ks: string | string[], what: string) => {
      if (canAnyPerm(curUser, ks)) return true;
      toast('You do not have this right: ' + what + '.', true);
      return false;
    },
    [curUser, toast]
  );
  const canSeeCost = useCallback(
    () =>
      canAnyPerm(curUser, [
        'sales.show_nrv',
        'inventory.edit.cost_price_nrv',
        'inventory.rpt.stock_position_with_values',
      ]),
    [curUser]
  );
  const guardReady = useCallback(() => {
    if (!dataReady) {
      toast('Loading data, please wait...');
      return false;
    }
    return true;
  }, [dataReady, toast]);

  const billTemplateCtx: BillTemplateCtx = useMemo(
    () => ({
      items,
      bills,
      customers,
      billPays,
      receipts,
      custNotes,
      curUserName: curName(),
    }),
    [items, bills, customers, billPays, receipts, custNotes, curName]
  );

  const dbTx = useCallback((ops: DbOp[]) => DB.tx(ops, { queueSync: true }), []);

  const savePrn = useCallback(async (next: PrinterSettings) => {
    await DB.tx([{ store: 'meta', op: 'put', key: 'printer', value: next }], { queueSync: true });
    setPrn(next);
  }, []);

  // Windows Manager
  const deskRef = useRef<HTMLDivElement>(null);
  const [windows, setWindows] = useState<PosWindow[]>([]);
  const [activeWinId, setActiveWinId] = useState<string | null>(null);
  const zTopRef = useRef(10);
  const winSeqRef = useRef(1);
  const windowsRef = useRef<PosWindow[]>([]);
  windowsRef.current = windows;

  const deskSize = useCallback(() => {
    const el = deskRef.current;
    return { W: el ? el.clientWidth : window.innerWidth, H: el ? el.clientHeight : window.innerHeight - 100 };
  }, []);

  const focusWin = useCallback((id: string) => {
    setActiveWinId(id);
    setWindows((prev) => {
      const target = prev.find((w) => w.id === id);
      if (!target) return prev;
      if (target.zIndex === zTopRef.current) return prev;
      const nz = ++zTopRef.current;
      return prev.map((w) => (w.id === id ? { ...w, zIndex: nz } : w));
    });
  }, []);

  const openWindow = useCallback(
    (title: string, crumb: string, type: string, opts: OpenWindowOpts = {}): PosWindow | null => {
      const existing = windowsRef.current.find((x) => x.title === title);
      if (existing) {
        focusWin(existing.id);
        return existing;
      }
      const { W, H } = deskSize();
      const wantW = opts.width || 780;
      const wantH = opts.height || 480;
      const ww = Math.max(320, Math.min(wantW, W - (opts.width ? 8 : 40)));
      const hh = Math.max(180, Math.min(wantH, H - (opts.height ? 8 : 40)));
      let left: number;
      let top: number;
      if (opts.center) {
        const n = windowsRef.current.filter((x) => x.center).length % 6;
        left = Math.max(0, Math.min((W - ww) / 2 + n * 24, W - ww));
        top = Math.max(0, Math.min((H - hh) / 2 + n * 24, H - hh));
      } else {
        const n = windowsRef.current.length % 8;
        left = Math.max(0, Math.min(60 + n * 28, W - ww));
        top = Math.max(0, Math.min(24 + n * 28, H - hh));
      }
      const id = 'win-' + winSeqRef.current++;
      const nz = ++zTopRef.current;
      const w: PosWindow = {
        id,
        title,
        crumb,
        type,
        props: opts.props,
        width: ww,
        height: hh,
        left,
        top,
        zIndex: nz,
        maximized: opts.maximized !== undefined ? opts.maximized : !COMPACT_WIN_TYPES.has(type),
        center: !!opts.center,
        bodyClass: opts.bodyClass,
        fitDone: opts.fitDone,
        want: [wantW, wantH],
        set: [ww, hh],
      };
      setWindows((prev) => [...prev, w]);
      setActiveWinId(id);
      return w;
    },
    [deskSize, focusWin]
  );

  const openFreeWindow = useCallback(
    (prefix: string, crumb: string, type: string, opts: OpenWindowOpts = {}) => {
      let n = 1;
      while (windowsRef.current.some((w) => w.title === prefix + n)) n++;
      return openWindow(prefix + n, crumb, type, opts);
    },
    [openWindow]
  );

  const closeWin = useCallback((idOrWin: string | PosWindow, force = false) => {
    const id = typeof idOrWin === 'string' ? idOrWin : idOrWin.id;
    const w = windowsRef.current.find((x) => x.id === id);
    if (!w) return;
    if (!force && w.beforeClose && w.beforeClose() === false) return;
    if (w.onClose) w.onClose();
    setWindows((prev) => {
      const next = prev.filter((x) => x.id !== id);
      setActiveWinId((curActive) => {
        if (curActive !== id) return curActive;
        if (!next.length) return null;
        const sorted = next.slice().sort((a, b) => a.zIndex - b.zIndex);
        return sorted[sorted.length - 1].id;
      });
      return next;
    });
  }, []);

  const setWinMax = useCallback((id: string, on: boolean) => {
    setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, maximized: on } : w)));
  }, []);

  const toggleMax = useCallback((id: string) => {
    setWindows((prev) =>
      prev.map((w) => (w.id === id ? { ...w, maximized: !w.maximized } : w))
    );
  }, []);

  const updateWinGeom = useCallback(
    (
      id: string,
      patch: Partial<Pick<PosWindow, 'left' | 'top' | 'width' | 'height' | 'set' | 'want'>>
    ) => {
      setWindows((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)));
    },
    []
  );

  const registerWinHandlers = useCallback(
    (
      id: string,
      handlers: {
        keys?: Record<string, () => void>;
        beforeClose?: () => boolean;
        onClose?: () => void;
        api?: Record<string, (...args: any[]) => any>;
      }
    ) => {
      setWindows((prev) =>
        prev.map((w) => (w.id === id ? { ...w, ...handlers } : w))
      );
    },
    []
  );

  const cascadeWindows = useCallback(() => {
    const { W, H } = deskSize();
    setWindows((prev) => {
      const ordered = prev.slice().sort((a, b) => a.zIndex - b.zIndex);
      const map = new Map<string, PosWindow>();
      ordered.forEach((w, i) => {
        const ww = Math.min(w.width, W - 20);
        const hh = Math.min(w.height, H - 20);
        map.set(w.id, {
          ...w,
          maximized: false,
          width: ww,
          height: hh,
          left: Math.max(0, Math.min(20 + i * 30, W - ww)),
          top: Math.max(0, Math.min(20 + i * 30, H - hh)),
          zIndex: ++zTopRef.current,
        });
      });
      if (ordered.length) setActiveWinId(ordered[ordered.length - 1].id);
      return prev.map((w) => map.get(w.id) || w);
    });
  }, [deskSize]);

  const tileWindows = useCallback(() => {
    const { W, H } = deskSize();
    setWindows((prev) => {
      const n = prev.length;
      if (!n) return prev;
      const cols = Math.ceil(Math.sqrt(n));
      const rows = Math.ceil(n / cols);
      const cw = W / cols;
      const ch = H / rows;
      return prev.map((w, i) => ({
        ...w,
        maximized: false,
        left: (i % cols) * cw,
        top: Math.floor(i / cols) * ch,
        width: cw,
        height: ch,
      }));
    });
  }, [deskSize]);

  const closeAllWindows = useCallback(() => {
    windowsRef.current.slice().forEach((w) => closeWin(w.id));
  }, [closeWin]);

  // Keep windows inside desk on browser resize
  useEffect(() => {
    let t = 0;
    const onResize = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const { W, H } = deskSize();
        if (!W || !H) return;
        setWindows((prev) =>
          prev.map((w) => {
            if (w.maximized) return w;
            const auto = w.width === w.set[0] && w.height === w.set[1];
            let ww = auto ? w.want[0] : w.width;
            let hh = auto ? w.want[1] : w.height;
            ww = Math.max(320, Math.min(ww, W - 8));
            hh = Math.max(180, Math.min(hh, H - 8));
            const left = Math.max(0, Math.min(w.left, W - ww));
            const top = Math.max(0, Math.min(w.top, H - hh));
            return {
              ...w,
              width: ww,
              height: hh,
              left,
              top,
              set: auto ? [ww, hh] : w.set,
            };
          })
        );
      }, 60);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.clearTimeout(t);
    };
  }, [deskSize]);

  // Print After Save
  const printAfterSave = useCallback(
    (bill: Bill) => {
      const mode = prn[bill.kind === 'trade' ? 'saveTrade' : 'saveRetail'];
      const list: { kind: PrintKind; html: string }[] = [];
      const names: string[] = [];
      const ctx: BillTemplateCtx = {
        items,
        bills: [...bills, bill],
        customers,
        billPays,
        receipts,
        custNotes,
        curUserName: curName(),
      };
      if (mode === 'thermal' || mode === 'both') {
        list.push({ kind: 'thermal', html: billHTML(bill, ctx) });
        names.push('Bill');
      }
      if (prn.tokenOn && !bill.isReturn) {
        list.push({ kind: 'token', html: tokenHTML(bill, curName()) });
        names.push('Token');
      }
      if (mode === 'a4' || mode === 'both') {
        list.push({ kind: 'bill', html: a4BillHTML(bill, false, ctx) });
        names.push('A4 Bill');
      }
      if (!list.length) return;
      if (!prn.ask) {
        printDocs(list, prn);
        return;
      }
      dialog({
        title: 'Print',
        render: () => (
          <>
            Bill#: <b>{bill.no}</b> is Saved
            <br />
            Print now? ({names.join(' + ')})
          </>
        ),
        buttons: [
          {
            label: 'Yes',
            primary: true,
            onClick: () => {
              printDocs(list, prn);
            },
          },
          { label: 'No' },
        ],
      });
    },
    [prn, items, bills, customers, billPays, receipts, custNotes, curName, dialog]
  );

  // Backup Data Builder
  const getBackupObject = useCallback(
    () => ({
      app: 'NBD POS',
      version: 4,
      exportedAt: new Date().toISOString(),
      items,
      lists,
      bills,
      customers,
      purchases,
      suppliers,
      payments,
      notes,
      billPays,
      receipts,
      custNotes,
      kits,
      syllabi,
      stockAdj,
      whStock,
      orderBook,
      cashRec,
      cashRecLists,
      ledger,
      recTargets,
      billAlias,
      auth,
      users,
      printer: prn,
    }),
    [
      items,
      lists,
      bills,
      customers,
      purchases,
      suppliers,
      payments,
      notes,
      billPays,
      receipts,
      custNotes,
      kits,
      syllabi,
      stockAdj,
      whStock,
      orderBook,
      cashRec,
      cashRecLists,
      ledger,
      recTargets,
      billAlias,
      auth,
      users,
      prn,
    ]
  );

  const backupRef = useRef(getBackupObject);
  backupRef.current = getBackupObject;

  const snapshotObj: PosDataSnapshot = useMemo(
    () => ({
      items,
      bills,
      customers,
      purchases,
      suppliers,
      payments,
      notes,
      auth,
      billPays,
      users,
      lists,
      receipts,
      custNotes,
      kits,
      syllabi,
      cashRecLists,
      recTargets,
      ledger,
      cashRec,
      orderBook,
      stockAdj,
      whStock,
      billAlias,
      prn,
    }),
    [
      items,
      bills,
      customers,
      purchases,
      suppliers,
      payments,
      notes,
      auth,
      billPays,
      users,
      lists,
      receipts,
      custNotes,
      kits,
      syllabi,
      cashRecLists,
      recTargets,
      ledger,
      cashRec,
      orderBook,
      stockAdj,
      whStock,
      billAlias,
      prn,
    ]
  );
  const snapshotRef = useRef(snapshotObj);
  snapshotRef.current = snapshotObj;

  const backup = useCallback(() => {
    if (!guardReady()) return;
    const data = backupRef.current();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'NBD_POS_backup_' + todayISO() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(
      'Backup file downloaded (' +
        items.length +
        ' items, ' +
        bills.length +
        ' bills, ' +
        purchases.length +
        ' purchases).'
    );
  }, [guardReady, items.length, bills.length, purchases.length, toast]);

  // Auto Backup
  const abOK = typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
  const [abState, setAbState] = useState<AutoBackupState>({
    handle: null,
    enabled: false,
    busy: false,
    last: '',
    err: '',
    needPerm: false,
  });
  const abRef = useRef(abState);
  abRef.current = abState;
  const abTimerRef = useRef<number | null>(null);
  const abGestureRef = useRef(false);

  const abSaveCfg = useCallback((handle: FileSystemDirectoryHandle | null, enabled: boolean) => {
    DB.tx([{ store: 'meta', op: 'put', key: 'autobackup', value: { handle, enabled } }]).catch(() => {});
  }, []);

  const abRun = useCallback(
    async (manual = false) => {
      const cur = abRef.current;
      if (cur.busy || !cur.handle || !dataReady) return;
      const snap = backupRef.current();
      if (!snap.items.length && !snap.bills.length && !snap.purchases.length) {
        if (manual) toast('There is no data to back up yet.', true);
        return;
      }
      setAbState((s) => ({ ...s, busy: true }));
      try {
        const perm = await (cur.handle as any).queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted') {
          setAbState((s) => ({ ...s, busy: false, needPerm: true }));
          if (!abGestureRef.current) {
            abGestureRef.current = true;
            const h = async () => {
              abGestureRef.current = false;
              document.removeEventListener('click', h, true);
              try {
                if (
                  abRef.current.handle &&
                  (await (abRef.current.handle as any).requestPermission({ mode: 'readwrite' })) === 'granted'
                ) {
                  setAbState((s) => ({ ...s, needPerm: false }));
                  abRun();
                }
              } catch {
                // asked again later
              }
            };
            document.addEventListener('click', h, true);
          }
          return;
        }
        const writeFile = async (name: string, text: string) => {
          const fh = await cur.handle!.getFileHandle(name, { create: true });
          const w = await fh.createWritable();
          await w.write(text);
          await w.close();
        };
        const text = JSON.stringify(snap);
        await writeFile('NBD_POS_AutoBackup.json', text);
        await writeFile('NBD_POS_AutoBackup_' + todayISO() + '.json', text);
        const last =
          todayISO() +
          ' ' +
          new Date().toLocaleTimeString() +
          ' (' +
          snap.bills.length +
          ' bills, ' +
          snap.items.length +
          ' items)';
        setAbState((s) => ({ ...s, busy: false, needPerm: false, last, err: '' }));
        if (manual) toast('Backup saved in folder "' + cur.handle.name + '".');
      } catch (e) {
        const err = errText(e);
        setAbState((s) => ({ ...s, busy: false, err }));
        if (manual) toast('Backup failed: ' + err, true);
      }
    },
    [dataReady, toast]
  );

  const abStart = useCallback(
    (handleOverride?: FileSystemDirectoryHandle) => {
      if (abTimerRef.current) window.clearInterval(abTimerRef.current);
      const h = handleOverride || abRef.current.handle;
      setAbState((s) => ({ ...s, handle: h, enabled: true, err: '' }));
      abSaveCfg(h, true);
      abTimerRef.current = window.setInterval(() => abRun(), 60000);
      setTimeout(() => abRun(), 0);
    },
    [abRun, abSaveCfg]
  );

  const abStop = useCallback(() => {
    if (abTimerRef.current) {
      window.clearInterval(abTimerRef.current);
      abTimerRef.current = null;
    }
    setAbState((s) => ({ ...s, enabled: false }));
    abSaveCfg(abRef.current.handle, false);
  }, [abSaveCfg]);

  const abPickFolder = useCallback(async () => {
    try {
      const picker = (window as unknown as { showDirectoryPicker: (o: unknown) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
      const h = await picker({ mode: 'readwrite', id: 'nbdbackup' });
      abRef.current = { ...abRef.current, handle: h };
      abStart(h);
    } catch (e) {
      if ((e as { name?: string })?.name !== 'AbortError') {
        setAbState((s) => ({ ...s, err: errText(e) }));
      }
    }
  }, [abStart]);

  const applyRestoredSnapshot = useCallback((snap: Partial<PosDataSnapshot>) => {
    if (snap.items) setItems(snap.items);
    if (snap.bills) setBills(snap.bills);
    if (snap.customers) setCustomers(snap.customers);
    if (snap.purchases) setPurchases(snap.purchases);
    if (snap.suppliers) setSuppliers(snap.suppliers);
    if (snap.payments) setPayments(snap.payments);
    if (snap.notes) setNotes(snap.notes);
    if (snap.auth !== undefined) setAuth(snap.auth);
    if (snap.billPays) setBillPays(snap.billPays);
    if (snap.users) setUsers(snap.users);
    if (snap.lists) setLists(snap.lists);
    if (snap.receipts) setReceipts(snap.receipts);
    if (snap.custNotes) setCustNotes(snap.custNotes);
    if (snap.kits) setKits(snap.kits);
    if (snap.syllabi) setSyllabi(snap.syllabi);
    if (snap.cashRecLists) setCashRecLists(snap.cashRecLists);
    if (snap.recTargets) setRecTargets(snap.recTargets);
    if (snap.ledger !== undefined) setLedger(snap.ledger);
    if (snap.cashRec) setCashRec(snap.cashRec);
    if (snap.orderBook) setOrderBook(snap.orderBook);
    if (snap.stockAdj) setStockAdj(snap.stockAdj);
    if (snap.whStock) setWhStock(snap.whStock);
    if (snap.billAlias) setBillAlias(snap.billAlias);
    if (snap.prn) setPrn(snap.prn);
    bumpRefresh();
  }, [bumpRefresh]);

  // Initial DB Load
  useEffect(() => {
    let mounted = true;
    (async () => {
      let loadedItems: Item[] = [];
      let loadedBills: Bill[] = [];
      let loadedCust: Customer[] = [];
      let loadedPurchases: Purchase[] = [];
      let loadedSuppliers: Supplier[] = [];
      let loadedPayments: SupplierVoucher[] = [];
      let loadedNotes: SupplierVoucher[] = [];
      let loadedAuth: AuthRecord | null = null;
      let loadedUsers: UserRecord[] = [];
      let loadedBillPays: BillPayment[] = [];
      let loadedLists: ListsData = EMPTY_LISTS();
      let loadedKits: Kit[] = [];
      let loadedSyllabi: Syllabus[] = [];
      let loadedReceipts: CustReceipt[] = [];
      let loadedCustNotes: CustReceipt[] = [];
      let loadedStockAdj: StockAdjEntry[] = [];
      let loadedWhStock: WhStockEntry[] = [];
      let loadedOrderBook: OrderBookEntry[] = [];
      let loadedBillAlias: Record<string, { code: number; name: string }> = {};
      let loadedCashRec: CashRecEntry[] = [];
      let loadedLedger: Record<string, unknown> | null = null;
      let loadedRecTargets: Record<string, Record<string, number>> = {};
      let loadedCashRecLists: CashRecLists = { emps: [], routes: [] };
      let loadedPrn: PrinterSettings = { ...PRN_DEFAULTS };
      let mode: 'idb' | 'memory' = 'idb';

      try {
        await DB.open(() => toast('Close the other POS tabs, then reload this page.', true));
        const [its, bls, cus, lst, pur, sup, pay, nts, au, us, bpy] = await Promise.all([
          DB.all<Item>('items'),
          DB.all<Bill>('bills'),
          DB.all<Customer>('customers'),
          DB.get<Partial<ListsData>>('meta', 'lists'),
          DB.all<Purchase>('purchases'),
          DB.all<Supplier>('suppliers'),
          DB.all<SupplierVoucher>('payments'),
          DB.all<SupplierVoucher>('notes'),
          DB.get<AuthRecord>('meta', 'auth'),
          DB.get<UserRecord[]>('meta', 'users'),
          DB.get<BillPayment[]>('meta', 'billpay'),
        ]);
        loadedItems = its;
        loadedBills = bls;
        loadedCust = cus;
        loadedPurchases = pur;
        loadedSuppliers = sup;
        loadedPayments = pay;
        loadedNotes = nts;
        loadedAuth = au || null;
        loadedUsers = Array.isArray(us) ? us : [];
        loadedBillPays = Array.isArray(bpy) ? bpy : [];
        if (lst) {
          (Object.keys(loadedLists) as (keyof ListsData)[]).forEach((k) => {
            if (Array.isArray(lst[k])) {
              (loadedLists[k] as unknown[]) = (lst[k] as unknown[]).slice();
            }
          });
        }
        try { loadedKits = (await DB.get<Kit[]>('meta', 'kits')) || []; } catch { loadedKits = []; }
        try { loadedSyllabi = (await DB.get<Syllabus[]>('meta', 'syllabi')) || []; } catch { loadedSyllabi = []; }
        try { loadedReceipts = (await DB.get<CustReceipt[]>('meta', 'custreceipts')) || []; } catch { loadedReceipts = []; }
        try { loadedCustNotes = (await DB.get<CustReceipt[]>('meta', 'custnotes')) || []; } catch { loadedCustNotes = []; }
        try { loadedStockAdj = (await DB.get<StockAdjEntry[]>('meta', 'stockadj')) || []; } catch { loadedStockAdj = []; }
        try { loadedWhStock = (await DB.get<WhStockEntry[]>('meta', 'whstock')) || []; } catch { loadedWhStock = []; }
        try { loadedOrderBook = (await DB.get<OrderBookEntry[]>('meta', 'orderbook')) || []; } catch { loadedOrderBook = []; }
        try {
          const ba = await DB.get<Record<string, { code: number; name: string }>>('meta', 'billalias');
          loadedBillAlias = ba && typeof ba === 'object' ? ba : {};
        } catch { loadedBillAlias = {}; }
        try { loadedCashRec = (await DB.get<CashRecEntry[]>('meta', 'cashrec')) || []; } catch { loadedCashRec = []; }
        try { loadedLedger = (await DB.get<Record<string, unknown>>('meta', 'ledger')) || null; } catch { loadedLedger = null; }
        try {
          const rt = await DB.get<Record<string, Record<string, number>>>('meta', 'rectargets');
          loadedRecTargets = rt && typeof rt === 'object' ? rt : {};
        } catch { loadedRecTargets = {}; }
        try {
          const cl = await DB.get<CashRecLists>('meta', 'cashreclists');
          if (cl && typeof cl === 'object') {
            loadedCashRecLists = {
              emps: Array.isArray(cl.emps) ? cl.emps : [],
              routes: Array.isArray(cl.routes) ? cl.routes : [],
            };
          }
        } catch { /* none */ }
        try {
          const p = await DB.get<Partial<PrinterSettings>>('meta', 'printer');
          loadedPrn = Object.assign({}, PRN_DEFAULTS, p);
        } catch { /* defaults */ }

        if (!loadedItems.length && !loadedBills.length) {
          let raw: string | null = null;
          try { raw = localStorage.getItem('nbd_pos_data_v1'); } catch { raw = null; }
          if (raw) {
            try {
              const d = JSON.parse(raw);
              const old: Item[] = Array.isArray(d.items) ? d.items : [];
              old.forEach((it) => { it.code = +it.code; });
              if (d.lists) {
                (Object.keys(loadedLists) as (keyof ListsData)[]).forEach((k) => {
                  if (Array.isArray(d.lists[k])) (loadedLists[k] as unknown[]) = d.lists[k].slice();
                });
              }
              const ops: DbOp[] = old.map((v) => ({ store: 'items', op: 'put', value: v }));
              ops.push({ store: 'meta', op: 'put', key: 'lists', value: loadedLists });
              await DB.tx(ops);
              loadedItems = old;
            } catch { /* ignore */ }
          }
        }
      } catch {
        DB.db = null;
        mode = 'memory';
      }

      if (!mounted) return;

      loadedItems.forEach((it) => { it.code = +it.code; });
      loadedBills.forEach((b) => { b.no = +b.no; });
      loadedPurchases.forEach((p) => { p.no = +p.no; });
      loadedPayments.forEach((p) => { p.no = +p.no; });

      if (!loadedSuppliers.some((s) => s.key === GENERAL_KEY)) {
        const s: Supplier = { ...GENERAL_SUPPLIER, key: GENERAL_KEY, createdOn: todayISO() };
        loadedSuppliers.push(s);
        DB.tx([{ store: 'suppliers', op: 'put', value: s }]).catch(() => {});
      }
      if (!loadedCust.some((c) => c.key === CASH_KEY)) {
        const c: Customer = { ...CASH_CUSTOMER, key: CASH_KEY, createdOn: todayISO() };
        loadedCust.push(c);
        DB.tx([{ store: 'customers', op: 'put', value: c }]).catch(() => {});
      }
      loadedCust.forEach((c) => {
        const t = (c.town || '').trim();
        if (t && !loadedLists.town.some((x) => x.toLowerCase() === t.toLowerCase())) {
          loadedLists.town.push(t);
        }
      });
      loadedLists.town.sort((a, b) => a.localeCompare(b));

      setItems(loadedItems);
      setBills(loadedBills);
      setCustomers(loadedCust);
      setPurchases(loadedPurchases);
      setSuppliers(loadedSuppliers);
      setPayments(loadedPayments);
      setNotes(loadedNotes);
      setAuth(loadedAuth);
      setUsers(loadedUsers);
      setBillPays(loadedBillPays);
      setLists(loadedLists);
      setKits(loadedKits);
      setSyllabi(loadedSyllabi);
      setReceipts(loadedReceipts);
      setCustNotes(loadedCustNotes);
      setStockAdj(loadedStockAdj);
      setWhStock(loadedWhStock);
      setOrderBook(loadedOrderBook);
      setBillAlias(loadedBillAlias);
      setCashRec(loadedCashRec);
      setLedger(loadedLedger);
      setRecTargets(loadedRecTargets);
      setCashRecLists(loadedCashRecLists);
      setPrn(loadedPrn);
      setStorageMode(mode);

      // Restore session user if logged in
      let hasSession = false;
      try { hasSession = sessionStorage.getItem('nbd_session') === '1'; } catch { hasSession = false; }
      if (hasSession) {
        let nm: string | null = null;
        try { nm = sessionStorage.getItem('nbd_user'); } catch { nm = null; }
        const adm = adminUser(loadedAuth);
        if (!nm || nm.toLowerCase() === adm.key) {
          setCurUser(adm);
        } else {
          const rec = loadedUsers.find((x) => x.key === nm!.toLowerCase());
          if (rec) {
            setCurUser(userFromRec(rec));
          } else {
            try {
              sessionStorage.removeItem('nbd_session');
              sessionStorage.removeItem('nbd_user');
            } catch { /* ignore */ }
            setLoginVisible(true);
          }
        }
      }

      setDataReady(true);
      if (mode === 'memory') {
        toast('The browser database is blocked here. Data will be lost when this page closes.', true);
      }

      // Initialize auto backup if configured
      if (abOK && DB.db) {
        try {
          const c = await DB.get<{ handle?: FileSystemDirectoryHandle; enabled?: boolean }>('meta', 'autobackup');
          if (c && c.handle) {
            abRef.current = { ...abRef.current, handle: c.handle };
            setAbState((s) => ({ ...s, handle: c.handle! }));
            if (c.enabled) abStart(c.handle);
          }
        } catch { /* not set up */ }
      }
    })();

    return () => {
      mounted = false;
      if (abTimerRef.current) window.clearInterval(abTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Phase 2 & 3: Bidirectional IndexedDB Outbox Push + Multi-Device Neon Pull Sync
  useEffect(() => {
    if (!dataReady) return;
    return initAutoSync(
      () => snapshotRef.current,
      storageMode === 'idb',
      async (delta) => {
        const res = await applyPullDelta(delta, snapshotRef.current, storageMode === 'idb');
        if (res.appliedCount > 0) {
          applyRestoredSnapshot(res.patch);
        }
        return res.appliedCount;
      },
    );
  }, [dataReady, storageMode, applyRestoredSnapshot]);

  const openActionDialog = useCallback((kind: string) => {
    setActiveActionDialog(kind);
  }, []);

  const openDocViewer = useCallback(
    (opts: { html: string; title: string; printKind: PrintKind; subtitle?: string; bill?: Bill }) => {
      openWindow(opts.title, '', 'docViewer', {
        width: 580,
        height: 720,
        center: true,
        props: opts as unknown as Record<string, unknown>,
      });
    },
    [openWindow]
  );

  const openAction = useCallback(
    (action: string, arg?: unknown) => {
      const o = (arg || {}) as Record<string, unknown>;
      switch (action) {
        case 'openNewItem':
          if (guardReady() && need('inventory.new_item', 'New Item')) {
            openWindow('New Item', 'Inventory › Add New Item', 'itemForm', {
              width: 1500, height: 1000, center: true, bodyClass: 'flush', fitDone: true,
              props: { editCode: null },
            });
          }
          break;
        case 'openEditItem': {
          const code = Number(arg);
          if (guardReady() && items.some((it) => it.code === code) && need('inventory.edit_item', 'Edit Item')) {
            openWindow('Edit Item ' + code, 'Inventory › Item List', 'itemForm', {
              width: 1500, height: 1000, center: true, bodyClass: 'flush', fitDone: true,
              props: { editCode: code },
            });
          }
          break;
        }
        case 'openSupplierForm':
          openWindow(o.supKey ? 'Edit Supplier' : 'New Supplier', 'Purchases › Suppliers', 'supplierForm', {
            width: 540, height: 640, center: true, props: o,
          });
          break;
        case 'openCustomerForm':
          openWindow(o.custKey ? 'Edit Customer' : 'New Customer', 'Retail Sale › Customers', 'customerForm', {
            width: 560, height: 660, center: true, props: o,
          });
          break;
        case 'openSalesmanForm':
          openWindow(o.name ? 'Edit Salesman' : 'New Salesman', 'Retail Sale › Salesmen', 'salesmanForm', {
            width: 480, height: 340, center: true, props: o,
          });
          break;
        case 'openOrderList':
          openWindow('Saved Orders', 'Inventory › Order Book', 'orderList', {
            width: 1000, height: 600, center: true,
          });
          break;
        case 'openSupplierLedger':
          openWindow('Supplier Ledger', 'Purchases › Supplier Ledger', 'supplierLedger', {
            width: 1150, height: 660, props: { initKey: o.supKey || arg },
          });
          break;
        case 'openCustLedger':
          openWindow('Customer Ledger', 'Retail Sale › Customer Ledger', 'custLedger', {
            width: 1180, height: 660, props: { initKey: o.custKey || arg },
          });
          break;
        case 'openNameList':
          openWindow(String(arg), '', 'nameList', {
            width: 640, height: 540, center: true, props: { kind: String(arg) },
          });
          break;
        case 'openAiBill':
          openWindow('AI Purchase Bill (PDF)', 'Purchases › Purchase Bill', 'aiPurchaseBill', {
            width: 1200, height: 700, center: true,
          });
          break;
      }
    },
    [guardReady, need, items, openWindow]
  );

  const value: PosContextValue = {
    items, bills, customers, purchases, suppliers, payments, notes, auth, billPays, users, curUser,
    lists, receipts, custNotes, kits, syllabi, cashRecLists, recTargets, ledger, cashRec, orderBook,
    stockAdj, whStock, billAlias, prn, dataReady, storageMode, refreshTick, bumpRefresh,
    setItems, setBills, setCustomers, setPurchases, setSuppliers, setPayments, setNotes, setAuth,
    setBillPays, setUsers, setCurUser, setLists, setReceipts, setCustNotes, setKits, setSyllabi,
    setCashRecLists, setRecTargets, setLedger, setCashRec, setOrderBook, setStockAdj, setWhStock,
    setBillAlias, setPrn, savePrn, applyRestoredSnapshot,
    itemMap, stockMap, custBalMap, supBalMap, itemByCode, findCustomer, findSupplier, stockOf,
    supBalance, custBalance, billTemplateCtx,
    loginVisible, setLoginVisible, closedScreen, setClosedScreen,
    isAdmin, curName, can, canAny, need, canSeeCost, guardReady,
    toastState, toast, dialogConfig, dialog, closeDialog, message, confirmSave,
    windows, activeWinId, deskRef, openWindow, openFreeWindow, closeWin, focusWin, setWinMax,
    toggleMax, updateWinGeom, registerWinHandlers, cascadeWindows, tileWindows, closeAllWindows,
    printAfterSave, backup, abState, abPickFolder, abStart, abStop, abRun, abOK, dbTx,
    openActionDialog, activeActionDialog, setActiveActionDialog,
    openDocViewer, openAction,
  };

  return <PosContext.Provider value={value}>{children}</PosContext.Provider>;
};
