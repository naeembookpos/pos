import { PrinterSettings, ListsData } from '../types/pos';

export const STORE = {
  name: 'New Naeem Book Depot & General Store',
  address: 'Urdu Bazar, Hasilpur.',
  phone: '0622-441311, 0312-6362507',
  labelTitle: 'New Naeem Book Depot',
};

export const FIRST_ITEM_CODE = 1001;
export const FIRST_BILL_NO = 10001;
export const FIRST_PURCHASE_NO = 1;
export const FIRST_PAYMENT_NO = 1;

export const SALE_TYPES = ['Counter Sale', 'Credit Sale', 'Cash on Delivery'] as const;
export const COUNTER_BOOKED_BY = 'Counter';

export const GENERAL_SUPPLIER = {
  name: 'General Supplier',
  address: '',
  city: '',
  person: '',
  tel: '03336362507',
  opening: 0,
};

export const CASH_CUSTOMER = {
  name: 'Cash Customer',
  address: '',
  town: '',
  person: '',
  tel: '',
  opening: 0,
};

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const PR_TITLES = [
  'Purchase Register Report', 'Daily Purchase Report', 'Monthly Purchase Report', 'Yearly Purchase Report',
  'Date-wise Purchase Report', 'Supplier-wise Purchase Report', 'Product-wise Purchase Report', 'Brand-wise Purchase Report',
  'Category-wise Purchase Report', 'Invoice-wise Purchase Report',
  'Item-wise Purchase Cost Report', 'Average Purchase Price Report', 'Last Purchase Price Report',
  'Supplier Price Comparison Report', 'Purchase Tax Report', 'Additional Charges Report (Freight, Delivery etc.)',
  'Purchase Discount Report', 'Purchase vs Sale Price Report', 'Item-wise Profit Margin Report',
];

export const OR_REPORTS = [
  { id: 'all', no: 1, title: 'All Customer Outstanding' },
  { id: 'cust', no: 2, title: 'Customer Wise Outstanding' },
  { id: 'area', no: 3, title: 'Area Wise Outstanding' },
  { id: 'whole', no: 4, title: 'Wholesale Outstanding' },
  { id: 'retail', no: 5, title: 'Retail Outstanding' },
  { id: 'a30', no: 6, title: '0\u201330 Days Outstanding', bucket: 0 },
  { id: 'a60', no: 7, title: '31\u201360 Days Outstanding', bucket: 1 },
  { id: 'a90', no: 8, title: '61\u201390 Days Outstanding', bucket: 2 },
  { id: 'a91', no: 9, title: 'Above 90 Days', bucket: 3 },
  { id: 'limit', no: 10, title: 'Credit Limit Exceeded' },
  { id: 'rec', no: 11, title: 'Recovery Report' },
  { id: 'daily', no: 12, title: 'Daily Recovery' },
  { id: 'monthly', no: 13, title: 'Monthly Recovery' },
  { id: 'target', no: 14, title: 'Recovery Target vs Actual' },
] as const;

export const OR_RIGHT = 'sales.rpt.customer_balances';

export const PLS_REPORTS = [
  { id: 'bill', no: 141, menu: 'PLS (Bill to Bill)-141*', title: 'PLS (Bill to Bill)', right: 'PLS Bill to Bill' },
  { id: 'stock', no: 142, menu: 'PLS (Sold Stock Wise)-142*', title: 'PLS (Sold Stock Wise)', right: 'PLS Sold Stock Wise' },
  { id: 'date', no: 143, menu: 'PLS (Date to Date)-143*', title: 'PLS (Date to Date)', right: 'PLS Date to Date' },
  { id: 'itemtown', no: 144, menu: 'PLS (Items/Town Wise)-144*', title: 'PLS (Items/Town Wise)', right: 'PLS Items/Town Wise' },
  { id: 'customer', no: 145, menu: 'PLS (Customer Wise)-145*', title: 'PLS (Customer Wise)', right: 'PLS Customer Wise' },
  { id: 'town', no: 146, menu: 'PLS (Town Wise)-146*', title: 'PLS (Town Wise)', right: 'PLS Town Wise' },
  { id: 'sm', no: 147, menu: 'PLS (SM Wise)-147*', title: 'PLS (SM Wise)', right: 'PLS SM Wise' },
  { id: 'company', no: 148, menu: 'PLS (Company Wise)-148*', title: 'PLS (Company Wise)', right: 'PLS Company Wise' },
  { id: 'group', no: 149, menu: 'PLS (Group Wise)-149*', title: 'PLS (Group Wise)', right: 'PLS Group Wise' },
] as const;

export const LIST_LABELS: Record<string, string> = {
  company: 'Company',
  group: 'Group',
  category: 'Category',
  type: 'Type/Make',
  city: 'City',
  town: 'Town',
  custType: 'Customer Type',
};

export const FLAGS: [string, string][] = [
  ['expensive', 'Expensive'],
  ['nonInventory', 'Non-Inventory'],
  ['manualRate', 'Manual Sale Rate'],
  ['askSerial', 'Ask Serial/Batch#'],
  ['discontinue', 'Discontinue'],
  ['notReturnable', 'Not Returnable'],
  ['notPurchaseable', 'Not Purchaseable'],
  ['notSaleable', 'Not Saleable'],
];

export const PCT_FIELDS = [
  'tpDisc', 'wpDisc', 'smComm', 'discount',
  'rpSlabs.0.disc', 'rpSlabs.1.disc', 'rpSlabs.2.disc',
  'tdSlabs.0.disc', 'tdSlabs.1.disc', 'tdSlabs.2.disc',
];

export const ITEM_LISTS: [string, string, string | string[]][] = [
  ['all', 'All Items', ['inventory.rpt.item_list_company_wise', 'inventory.new_item', 'inventory.edit_item', 'inventory.delete_item']],
  ['discontinue', 'Discontinue Items', 'inventory.qry.discontinue_items_list'],
  ['nonInventory', 'Non-Inventory Items', 'inventory.qry.non_inventory_items_list'],
  ['controlled', 'Controlled Sale Items', 'inventory.qry.controlled_sale_items_list'],
  ['expensive', 'Expensive Items', 'inventory.qry.expensive_items_list'],
];

export const PRN_DEFAULTS: PrinterSettings = {
  location: 'local',
  paper: 'plain',
  billType: 'full',
  billPrinter: '',
  thermalPrinter: '',
  tokenPrinter: '',
  docPrinter: '',
  repPrinter: '',
  labelPrinter: '',
  tokenOn: true,
  docType: 'laser',
  repType: 'graphics',
  saveRetail: 'thermal',
  saveTrade: 'thermal',
  ask: false,
  thermalLeft: 0,
  stickerLeft: 1,
  key: '',
};

export const EMPTY_LISTS = (): ListsData => ({
  company: [],
  group: [],
  category: [],
  type: [],
  salesman: [],
  city: [],
  town: [],
  custType: [],
  smInfo: [],
});
