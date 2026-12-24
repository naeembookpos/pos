// Domain types for NBD POS

export interface ItemSlab {
  qty?: string | number;
  rate?: string | number;
  disc?: string | number;
}

export interface ItemFlags {
  expensive?: boolean;
  nonInventory?: boolean;
  manualRate?: boolean;
  askSerial?: boolean;
  discontinue?: boolean;
  notReturnable?: boolean;
  notPurchaseable?: boolean;
  notSaleable?: boolean;
  controlled?: boolean;
}

export interface ItemSticker {
  price?: boolean;
  title?: boolean;
  expiry?: boolean;
  name?: string;
}

export interface Item {
  code: number;
  itemName: string;
  printDesc?: string;
  company?: string;
  group?: string;
  category?: string;
  type?: string;
  packing?: string;
  stockLevel?: string | number;
  shelf?: string;
  note?: string;
  rp?: string | number;
  discount?: string | number;
  tp?: string | number;
  tpDisc?: string | number;
  pp?: string | number;
  cost?: string | number;
  wp?: string | number;
  wpDisc?: string | number;
  cartonQty?: string | number;
  smComm?: string | number;
  companyRate?: string | number;
  barcodes?: string[];
  barcodeQtys?: (string | number)[];
  flags?: ItemFlags;
  sticker?: ItemSticker;
  rpSlabs?: ItemSlab[];
  tpSlabs?: ItemSlab[];
  tdSlabs?: ItemSlab[];
  createdOn?: string;
  createdAt?: string;
  updatedOn?: string;
  costUpdatedOn?: string;
}

export interface BillLine {
  code: number;
  name: string;
  qty: number;
  rate: number;
  printRate?: number;
  disc: number;
  discAmt?: number;
  net: number;
  cost?: number;
}

export interface Bill {
  no: number;
  dayNo?: number;
  soldBy?: string;
  kind: 'retail' | 'trade';
  isReturn?: boolean;
  returnOf?: number;
  date: string;
  createdAt: string;
  lines: BillLine[];
  totalQty: number;
  gross?: number;
  lineDisc?: number;
  lessPct?: number;
  lessAmt?: number;
  net: number;
  // Retail fields
  saleType?: string;
  custKey?: string;
  name?: string;
  ref?: string;
  salesman?: string;
  // Trade fields
  customer?: string;
  address?: string;
  person?: string;
  town?: string;
  tel?: string;
  bookedBy?: string;
  note?: string;
  prevBalance?: number;
}

export interface Customer {
  key: string;
  name: string;
  urduName?: string;
  address?: string;
  person?: string;
  town?: string;
  custType?: string;
  salesman?: string;
  tel?: string;
  mobile?: string;
  email?: string;
  ntn?: string;
  cnic?: string;
  creditLimit?: string | number;
  creditDays?: string | number;
  opening?: number;
  note?: string;
  photo?: string;
  createdOn?: string;
  updatedOn?: string;
  oriel?: {
    id?: string;
    town?: string;
    type?: string;
    area?: string;
    zone?: string;
    [k: string]: unknown;
  };
  [k: string]: unknown;
}

// Imported supplier history entry: [date, type, docNo, narration, debit, credit, lines?, invoiceNo?]
export type SupplierHistoryEntry = [
  string,
  string,
  number,
  string,
  number,
  number,
  [number, number, number, number, number, number][]?,
  string?
];

export interface Supplier {
  key: string;
  name: string;
  nameUrdu?: string;
  urduName?: string;
  address?: string;
  address2?: string;
  city?: string;
  person?: string;
  salesRep?: string;
  manager?: string;
  banks?: string;
  tel?: string;
  mobile?: string;
  email?: string;
  opening?: number;
  note?: string;
  createdOn?: string;
  updatedOn?: string;
  history?: SupplierHistoryEntry[];
  orielId?: string;
}

export interface PurchaseLine {
  code: number;
  name: string;
  ctn?: number;
  pack?: number;
  qty: number;
  bon?: number;
  rate: number;
  disc: number;
  discAmt?: number;
  net: number;
  nrv?: number;
  costBefore?: number;
  costAfter?: number;
}

export interface Purchase {
  no: number;
  isReturn?: boolean;
  old?: boolean;
  date: string;
  createdAt?: string;
  supplier: string;
  supplierKey: string;
  invoiceNo?: string;
  invoiceDate?: string;
  remarks?: string;
  lines: PurchaseLine[];
  totalQty: number;
  totalBon?: number;
  gross?: number;
  lineDisc?: number;
  netValue?: number;
  lessPct?: number;
  lessAmt?: number;
  freight?: number;
  staxPct?: number;
  staxAmt?: number;
  adjust?: number;
  net: number;
  prevBalance?: number;
}

export interface VoucherLine {
  supplierKey: string;
  supplier: string;
  city?: string;
  desc?: string;
  amount: number;
}

export interface SupplierVoucher {
  id?: string;
  no: number;
  kind?: 'payment' | 'debit' | 'credit';
  mode?: string;
  date: string;
  createdAt?: string;
  ref?: string;
  remarks?: string;
  lines: VoucherLine[];
  total: number;
  by?: string;
}

export interface CustReceiptLine {
  key: string;
  name: string;
  town?: string;
  desc?: string;
  amount: number;
}

export interface CustReceipt {
  id?: string;
  no: number;
  kind?: 'receipt' | 'debit' | 'credit';
  date: string;
  createdAt?: string;
  ref?: string;
  remarks?: string;
  salesman?: string;
  lines: CustReceiptLine[];
  total: number;
  by?: string;
}

export interface BillPayment {
  no: number;
  amount: number;
  cash: number;
  change: number;
  date: string;
  createdAt: string;
  cashier: string;
}

export interface KitLine {
  code: number;
  qty: number;
}

export interface Kit {
  id: string;
  school: string;
  cls: string;
  lines: KitLine[];
  updatedOn?: string;
}

export interface SyllabusClass {
  name: string;
  nos?: string | number;
  cells: (number | null)[];
  rates?: (number | string | null)[];
}

export interface Syllabus {
  id: string;
  year: string;
  school: string;
  type?: string;
  cell?: string;
  contact?: string;
  subjects: string[];
  classes: SyllabusClass[];
  updatedOn?: string;
}

export interface OrderBookLine {
  code: number;
  name: string;
  ctn: number;
  loose: number;
  qty: number;
}

export interface OrderBookEntry {
  id: string;
  no: number;
  date: string;
  createdAt: string;
  user: string;
  supplierKey: string;
  supplierName: string;
  remarks?: string;
  lines: OrderBookLine[];
  sentAt?: string;
}

export interface StockAdjLine {
  code: number;
  name: string;
  qty?: number;
  system?: number;
  counted?: number;
  diff?: number;
  cost?: number;
}

export interface StockAdjEntry {
  id: string;
  no: number;
  type: 'in' | 'out' | 'audit';
  date: string;
  createdAt: string;
  user: string;
  reason?: string;
  remarks?: string;
  lines: StockAdjLine[];
}

export interface WhStockLine {
  code: number;
  name: string;
  qty: number;
}

export interface WhStockEntry {
  id: string;
  no: number;
  type: 'in' | 'out';
  date: string;
  createdAt: string;
  user: string;
  party?: string;
  remarks?: string;
  lines: WhStockLine[];
}

export interface SalesmanInfo {
  name: string;
  tel?: string;
  cnic?: string;
  address?: string;
}

export interface ListsData {
  company: string[];
  group: string[];
  category: string[];
  type: string[];
  salesman: string[];
  city: string[];
  town: string[];
  custType: string[];
  smInfo: SalesmanInfo[];
}

export interface AuthRecord {
  user: string;
  hash: string;
  changedOn?: string;
}

export interface UserRecord {
  key: string;
  user: string;
  hash: string;
  perms: Record<string, boolean>;
  createdOn?: string;
  changedOn?: string;
}

export interface SessionUser {
  name: string;
  key: string;
  admin: boolean;
  perms: Record<string, boolean>;
}

export type PrintKind = 'thermal' | 'token' | 'bill' | 'doc' | 'report' | 'label' | 'sheet';

export interface LabelSizeConfig {
  w: number;
  h: number;
  cols: number;
  rows?: number;
  gx: number;
  gy?: number;
  top?: number;
  left?: number;
}

export interface PrinterSettings {
  location: 'local' | 'network';
  paper: 'plain' | 'printed';
  billType: 'full' | 'half';
  billPrinter: string;
  thermalPrinter: string;
  tokenPrinter: string;
  docPrinter: string;
  repPrinter: string;
  labelPrinter: string;
  tokenOn: boolean;
  docType: 'laser' | 'full' | 'half';
  repType: 'graphics' | 'text';
  saveRetail: 'thermal' | 'a4' | 'both' | 'none';
  saveTrade: 'thermal' | 'a4' | 'both' | 'none';
  ask: boolean;
  thermalLeft: number;
  stickerLeft: number;
  key: string;
  labels?: {
    size?: Record<string, LabelSizeConfig>;
    opt?: { digits?: boolean };
  };
}

export interface CashRecEntry {
  id: number | string;
  emp: string;
  route: string;
  date: string;
  party?: string;
  notes?: Record<string, number>;
  total: number;
  remarks?: string;
  createdAt?: string;
  [k: string]: unknown;
}

export interface CashRecLists {
  emps: string[];
  routes: string[];
}

export interface PosWindow {
  id: string;
  title: string;
  crumb: string;
  type: string;
  props?: Record<string, unknown>;
  width: number;
  height: number;
  left: number;
  top: number;
  zIndex: number;
  maximized: boolean;
  center?: boolean;
  bodyClass?: string;
  fitDone?: boolean;
  want: [number, number];
  set: [number, number];
  keys?: Record<string, () => void>;
  beforeClose?: () => boolean;
  onClose?: () => void;
  // Optional callbacks exposed by specific windows for external updates
  api?: Record<string, (...args: any[]) => any>;
}

export interface DialogButton {
  label: string;
  primary?: boolean;
  cancel?: boolean;
  danger?: boolean;
  value?: string;
  onClick?: () => boolean | void;
}
