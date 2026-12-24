import { OR_REPORTS, PLS_REPORTS, PR_TITLES } from './storeConfig';

export interface MenuItemDef {
  label?: string;
  header?: string;
  sep?: boolean;
  sc?: string;
  disabled?: boolean;
  checked?: boolean;
  sub?: MenuItemDef[];
  action?: string;
  actionArg?: unknown;
}

export interface TopMenuDef {
  label: string;
  key: string;
  items: () => MenuItemDef[];
}

export const SEP: MenuItemDef = { sep: true };

export const MENU_ICONS: Record<string, string> = {
  R: '<path d="M5 8h14l1 13H4z"/><path d="M9 11V6.5a3 3 0 016 0V11"/>',
  T: '<path d="M2 6h12v11H2z"/><path d="M14 10h4l4 4v3h-8z"/><circle cx="7" cy="18.5" r="2"/><circle cx="17.5" cy="18.5" r="2"/>',
  K: '<path d="M12 6c-2-1.6-5-2-9-2v14c4 0 7 .4 9 2 2-1.6 5-2 9-2V4c-4 0-7 .4-9 2z"/><path d="M12 6v14"/>',
  P: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l3 12h11l2-8H6.5"/>',
  I: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7"/><path d="M12 11v10"/>',
  S: '<path d="M3 7h9M18 7h3M3 17h3M12 17h9"/><circle cx="15" cy="7" r="3"/><circle cx="9" cy="17" r="3"/>',
  W: '<rect x="3" y="8" width="13" height="12" rx="2"/><path d="M8 8V6a2 2 0 012-2h9a2 2 0 012 2v8a2 2 0 01-2 2h-3"/>',
  X: '<path d="M12 3v9"/><path d="M6.5 6.5a8 8 0 1011 0"/>',
};

export const QUICK_BTNS = [
  { label: 'Retail Sale', sc: 'F2', icon: 'R', cls: 'qb-r', tip: 'Retail Sale › Sale Bill/Cash Memo (F2)' },
  { label: 'Trade Sale', sc: 'F4', icon: 'T', cls: 'qb-t', tip: 'Trade Sale › New Trade Invoice (F4)' },
  { label: 'Purchase', sc: 'F8', icon: 'P', cls: 'qb-p', tip: 'Purchases › Purchase Bill (F8)' },
];

export const MENUS: TopMenuDef[] = [
  {
    label: 'Retail Sale',
    key: 'R',
    items: () => [
      { label: 'Sale Bill/Cash Memo', sc: 'F2', action: 'openRetailBill', actionArg: false },
      { label: 'Sale Return', sc: 'F3', action: 'askSaleReturn' },
      SEP,
      { label: 'Bill Payment Slip', action: 'openBillPayment' },
      { label: 'Cash Receipt Slip', action: 'openCustReceipt' },
      { label: 'Cash Receipt Sheet', action: 'openReceiptSheet', actionArg: 'receipt' },
      { label: 'Debit Note', action: 'openCustNote', actionArg: 'debit' },
      { label: 'Credit Note', action: 'openCustNote', actionArg: 'credit' },
      { label: 'Customers', action: 'openCustomers' },
      { label: 'Customer Types', action: 'openNameList', actionArg: 'custType' },
      { label: 'Town', action: 'openNameList', actionArg: 'town' },
      { label: 'Town Heads' },
      { label: 'Salesmen', action: 'openSalesmen' },
      SEP,
      {
        label: 'Sale Reports',
        sub: [
          { label: 'Sale Bill Summary', action: 'openHistory', actionArg: 'retail' },
          { label: 'Retail & Trade Cash Sale Report', action: 'openCashSales' },
          {
            label: 'Sale Stock Summary',
            sub: [
              { label: 'Sale Bill Summary (Date to Date.)-108*', action: 'openSaleSummary', actionArg: 'date' },
              { label: 'Sale Bill Summary (Time to Time)-108.1*', action: 'openSaleSummary', actionArg: 'time' },
              { label: 'Sale Bill Summary (Bill to Bill)-108.2*', action: 'openSaleSummary', actionArg: 'bill' },
              { label: 'Sale Bill Summary (User Wise...)-108.3*', action: 'openSaleSummary', actionArg: 'user' },
              { label: 'Sale Bill Summary (Date Wise...)-108.4*', action: 'openSaleSummary', actionArg: 'dated' },
              { label: 'Sale Bill Summary (Section Wise)-108.5*', action: 'openSaleSummary', actionArg: 'section' },
            ],
          },
          {
            label: 'Profit and Loss',
            sub: PLS_REPORTS.map((r) => ({ label: r.menu, action: 'openPLS', actionArg: r.id })),
          },
          { label: 'Collection Summary' },
          SEP,
          { label: 'Item Sale Detail-110', action: 'openItemSaleDetail' },
          { label: 'Item Sale Summary-130' },
          { label: 'Sale Bill Detail-104*' },
          { label: 'Date Wise Sale Summary-131*' },
          { label: 'User Sale Summary-132*', action: 'openUserSummary' },
          SEP,
          { label: 'Stock Return Summary-105', action: 'openReturnReports', actionArg: 'stock' },
          { label: 'Item Return Detail-106', action: 'openReturnReports', actionArg: 'item' },
          { label: 'Sale Return Detail-107', action: 'openReturnReports', actionArg: 'bill' },
          SEP,
          { label: 'Maximum Sold Items-101', action: 'openSoldItems', actionArg: 'max' },
          { label: 'Minimum Sold Items-102', action: 'openSoldItems', actionArg: 'min' },
          { label: 'Unsold Items-103', action: 'openSoldItems', actionArg: 'unsold' },
          SEP,
          {
            label: 'Customer Reports',
            sub: [
              { label: 'Customer Balances', action: 'openCustomers' },
              { label: 'Recovery Sheet', action: 'openRecoverySheet' },
              {
                label: 'Outstanding & Recovery Reports',
                sub: OR_REPORTS.map((r) => ({ label: r.title, action: 'openOutstandingReports', actionArg: r.id })),
              },
              { label: 'Customer Ledger-114*', action: 'openCustLedger' },
              { label: 'Customer Sale Bills Detail-115', action: 'openCustomerReports', actionArg: 'bills' },
              { label: 'Customer Sale Bills Summary-116' },
              { label: 'Customer Transaction Activity-117*', action: 'openCustLedger' },
              { label: 'Customer Cash Receipts Detail-118', action: 'openCustomerReports', actionArg: 'receipt' },
              { label: 'Customer Cheque Receipts Detail-128' },
              { label: 'Customer Advance Tax Detail-129' },
              { label: 'Customer Debit Notes Detail-119', action: 'openCustomerReports', actionArg: 'debit' },
              { label: 'Customer Credit Notes Detail-120', action: 'openCustomerReports', actionArg: 'credit' },
              SEP,
              { label: 'One Customer Sale Summary of All Companies-121', action: 'openCustomerReports', actionArg: 'one' },
              { label: 'One Customer Product Sale Summary-122' },
              { label: 'Customer Wise Company Sale Summary-123', action: 'openCustomerReports', actionArg: 'company' },
              { label: 'Customer Wise Product Sale Summary-124' },
              { label: 'No Bill Customers-124.1' },
              { label: 'Customer Wise Product Sale Summary of Towns-124.2' },
            ],
          },
          SEP,
          { label: 'Item Group Wise Sale of Salesmen-125' },
          { label: 'Item Type Wise Sale of Salesmen-125.2' },
          SEP,
          { label: 'Company Wise Item Wise Sales of All Months-133' },
        ],
      },
    ],
  },
  {
    label: 'Trade Sale',
    key: 'T',
    items: () => [
      { label: 'New Trade Invoice', sc: 'F4', action: 'openTradeBill', actionArg: false },
      { label: 'Trade Return', action: 'askSaleReturn' },
    ],
  },
  {
    label: 'Kit Set',
    key: 'K',
    items: () => [
      { label: 'Kit Set Master (School / Class / Books)', action: 'openKitMaster' },
      { label: 'School Syllabus (Class x Subject, A4 Print)', action: 'openSyllabus' },
      SEP,
      { label: 'Sale Bill with Kit Set (Retail)', action: 'openRetailBill', actionArg: false },
      { label: 'Trade Invoice with Kit Set (Trade)', action: 'openTradeBill', actionArg: false },
    ],
  },
  {
    label: 'Purchases',
    key: 'P',
    items: () => [
      { label: 'Purchase Bill', sc: 'F8', action: 'openPurchase', actionArg: false },
      { label: 'Purchase Return', action: 'openPurchase', actionArg: true },
      { label: 'Cash/Cheque Payment', action: 'openVoucher', actionArg: 'payment' },
      { label: 'Debit Note', action: 'openVoucher', actionArg: 'debit' },
      { label: 'Credit Note', action: 'openVoucher', actionArg: 'credit' },
      SEP,
      { label: 'Suppliers', action: 'openSuppliers' },
      { label: 'Cities', action: 'openCities' },
      { label: 'Supplier Ledger', action: 'openSupplierLedger' },
      SEP,
      { label: 'View Purchases', action: 'openPurchaseRegister' },
      SEP,
      {
        label: 'Purchase Reports',
        sub: [
          { header: 'Purchase Basic Reports' } as MenuItemDef,
          ...PR_TITLES.slice(0, 10).map((tt, i) => ({
            label: i + 1 + '. ' + tt,
            action: 'openPurchaseReport',
            actionArg: i + 1,
          })),
          SEP,
          { header: 'Profit & Cost Reports' } as MenuItemDef,
          ...PR_TITLES.slice(10).map((tt, i) => ({
            label: i + 11 + '. ' + tt,
            action: 'openPurchaseReport',
            actionArg: i + 11,
          })),
        ],
      },
    ],
  },
  {
    label: 'Inventory',
    key: 'I',
    items: () => [
      { label: 'Item List', action: 'openItemList' },
      { label: 'Add New Item', action: 'openNewItem' },
      { label: 'Categories', action: 'openNameList', actionArg: 'category' },
      { label: 'Publishers / Brands', action: 'openNameList', actionArg: 'company' },
      { label: 'Item Groups', action: 'openNameList', actionArg: 'group' },
      { label: 'Item Variants (Type/Make)', action: 'openNameList', actionArg: 'type' },
      SEP,
      { label: 'Stock Position', sc: 'F9', action: 'openStockPosition', actionArg: { mode: 'all', value: false } },
      {
        label: 'Stock Adjustment',
        sub: [
          { label: 'Stock In', action: 'openStockAdj', actionArg: 'in' },
          { label: 'Stock Out', action: 'openStockAdj', actionArg: 'out' },
          { label: 'Stock Audit', action: 'openStockAdj', actionArg: 'audit' },
          SEP,
          { label: 'Stock In Report', action: 'openAdjReport', actionArg: 'in' },
          { label: 'Stock Out Report', action: 'openAdjReport', actionArg: 'out' },
          { label: 'Stock Audit Report', action: 'openAdjReport', actionArg: 'audit' },
        ],
      },
      {
        label: 'Warehouse',
        sub: [
          { label: 'Warehouse Stock In', action: 'openWhEntry', actionArg: 'in' },
          { label: 'Warehouse Stock Out', action: 'openWhEntry', actionArg: 'out' },
          SEP,
          { label: 'Warehouse Stock (Total Qty)', action: 'openWhStock' },
          { label: 'Warehouse In / Out Register', action: 'openWhRegister' },
        ],
      },
      { label: 'Order Book', action: 'openOrderBook' },
      { label: 'Cash Rec Worker', action: 'openCashRec' },
      {
        label: 'Print Barcode Labels',
        sub: [
          { label: 'Bar Code Label Print (Single Column)', action: 'openBarcodeLabels', actionArg: 'one' },
          { label: 'Bar Code Label Print (Two Column)', action: 'openBarcodeLabels', actionArg: 'two' },
          { label: 'Bar Code Label Print (Three Column)', action: 'openBarcodeLabels', actionArg: 'three' },
          SEP,
          { label: 'Bar Code Label Print (Sticker Sheet)', action: 'openBarcodeLabels', actionArg: 'sheet' },
        ],
      },
      SEP,
      {
        label: 'Reports',
        sub: [
          { label: 'Low Stock Items', action: 'openStockPosition', actionArg: { mode: 'low' } },
          { label: 'Stock Valuation', action: 'openStockPosition', actionArg: { mode: 'in', value: true } },
          { label: 'Item Movement', action: 'openItemMovement' },
        ],
      },
      {
        label: 'Queries',
        sub: [
          { label: 'Stock Balance In Minus', action: 'openStockPosition', actionArg: { mode: 'neg' } },
          { label: 'Discontinue Items List', action: 'openItemList', actionArg: 'discontinue' },
          { label: 'Non-Inventory Items List', action: 'openItemList', actionArg: 'nonInventory' },
          { label: 'Controlled Sale Items List', action: 'openItemList', actionArg: 'controlled' },
          { label: 'Expensive Items List', action: 'openItemList', actionArg: 'expensive' },
        ],
      },
    ],
  },
  {
    label: 'System',
    key: 'S',
    items: () => [
      { label: 'Load Demo Data (Items, Customers, Bills, Suppliers, Purchases)', action: 'loadDemoData' },
      { label: 'Reset Data (Delete All Entries)', action: 'resetData' },
      { label: 'Import Items from ORIEL (ITEM.DBF / Zip)', action: 'importOrielItems' },
      { label: 'Import Suppliers from ORIEL (SUPPLIERS.DBF / Zip)', action: 'importSuppliersDbf' },
      { label: 'Import Supplier History (SUPPTRANS.DBF)', action: 'importSupplierHistory' },
      { label: 'Import Purchase Items (PURM, PURD, PURRETM, PURRETD)', action: 'importPurchaseItems' },
      { label: 'Import Customers from ORIEL (CUSTOMERS.DBF / Zip)', action: 'importOrielCustomers' },
      SEP,
      { label: 'Company Settings' },
      { label: 'Printer Settings', action: 'openPrinterSettings' },
      { label: 'Users & Rights', action: 'openUsers' },
      { label: 'Change Password', action: 'changePassword' },
      SEP,
      { label: 'Accounts Ledger', action: 'openLedger' },
      SEP,
      { label: 'Backup Database', action: 'backup' },
      { label: 'Restore Database', action: 'restore' },
      { label: 'Auto Backup (Every 1 Minute)', action: 'openAutoBackup' },
      SEP,
      { label: 'About', action: 'showAbout' },
    ],
  },
  {
    label: 'Window',
    key: 'W',
    items: () => [],
  },
  {
    label: 'Exit',
    key: 'X',
    items: () => [
      { label: 'Log Off', action: 'askLogOff' },
      { label: 'Exit Application', action: 'askExit' },
    ],
  },
];
