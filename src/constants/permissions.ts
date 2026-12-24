import { OR_REPORTS, OR_RIGHT, PLS_REPORTS } from './storeConfig';
import { SessionUser } from '../types/pos';

export const slug = (s: string): string =>
  String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

export const MODS: [string, string][] = [
  ['sales', 'Sales'],
  ['purchases', 'Purchases'],
  ['inventory', 'Inventory'],
  ['accounts', 'Accounts'],
  ['query', 'Query'],
];

export interface PermSection {
  id?: string;
  title?: string;
  box?: boolean;
  head?: boolean;
  cols: string[][];
}

export interface PermTab {
  id: string;
  label: string;
  bg: string;
  panel: string;
  box: string;
  secs: PermSection[];
}

export const PERM_TABS: PermTab[] = [
  {
    id: 'sales',
    label: 'Sales',
    bg: '#00cc66',
    panel: '#00cc66',
    box: '#55ff88',
    secs: [
      {
        cols: [
          [
            'W/Sale Bill', 'Sale Bill', 'Sale Return', 'Cash Receipt Slip', 'Customer Debit Note',
            'Customer Credit Note', 'Salesmen Commission', 'Controlled Item Sale', 'Open Sale discount',
            'Trade Sale Return', 'Bill Payment Slip', 'Cash Receipt Sheet', 'User Cash Closing',
          ],
          [
            'New Salesmen', 'Edit Salesmen', 'New Customer', 'Edit Customer', 'Delete Customer',
            'New Town', 'Edit Town', 'Show NRV', 'Change Rate on Sale Bill', 'Change Discount on Sale Bill',
          ],
        ],
      },
      {
        id: 'rpt',
        title: 'Reports',
        box: true,
        cols: [
          [
            'Sale Bill Summary', 'Sale Stock Summary', 'Item Sale Detail', 'Sale Bill Detail',
            'Maximum Sold Item', 'Minimum Sold Item', 'Unsold Item', 'Customer Balances',
            'Customer Ledger', 'Customer Bill Detail',
          ],
          [
            'Stock Return Summary', 'Item Return Detail', 'Sale Return Detail',
            'Item Wise SM Sale Commission', 'Customer Transaction Activity',
            'Customer Cash Receipts Detail', 'Customer Debit Notes Detail',
            'Customer Credit Notes Detail', 'Date Wise Sale Summary',
          ],
          PLS_REPORTS.map((r) => r.right),
        ],
      },
    ],
  },
  {
    id: 'purchases',
    label: 'Purchases',
    bg: '#d6d6ff',
    panel: '#d6d6ff',
    box: '#8080c0',
    secs: [
      {
        cols: [
          [
            'Purchase', 'Loose Purchase', 'Purchase Return', 'Payment Voucher',
            'Supplier Debit Note', 'Supplier Credit Note', 'Supplier Companies',
            'Supplier Booking Days', 'Supplier Order', 'Purchase Posting', 'Purchase View',
          ],
          ['New Supplier', 'New City'],
          ['Supplier Edit', 'Edit City'],
        ],
      },
      {
        id: 'rpt',
        title: 'Reports',
        box: true,
        cols: [
          [
            'Supplier Wise Purchase Summary', 'Date Wise Purchase Summary', 'Item Purchase Detail',
            'Supplier Balances', 'Supplier Ledger', 'Supplier Transaction Activity',
          ],
        ],
      },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    bg: '#ffaaaa',
    panel: '#ffaaaa',
    box: '#ff8080',
    secs: [
      {
        cols: [
          [
            'Transfer Out', 'Transfer In', 'Stock Audit Sheet', 'Order Book',
            'Bar Code Stickers', 'New Item', 'New Company', 'New Item Group',
            'New Transfer Head', 'New Category', 'New Item Variants',
          ],
          [
            'Delete Item', 'Edit Company', 'Edit Item Group', 'Edit Transfer Head',
            'Edit Category', 'Edit Item Variants',
          ],
        ],
      },
      {
        id: 'edit',
        title: 'Edit Item',
        box: true,
        head: true,
        cols: [
          ['Item Name', 'Print Name', 'Retail Price', 'Bar Code', 'Print Rate', 'Flags', 'Company', 'Item Group', 'Shelf No'],
          [
            'Trade Price', 'W/Sale Price', 'Retail Price Slabs', 'W/Sale Price Slabs',
            'Cost Price (NRV)', 'Sale Discount', 'Purchase Discount', 'Minimum Level', 'SM Commission',
          ],
        ],
      },
      {
        id: 'rpt',
        title: 'Reports',
        box: true,
        cols: [
          [
            'Stock Position', 'Item List Company Wise', 'Item Ledger', 'Stock Movement',
            'Stock Transfer In Summary', 'Stock Transfer In Detail', 'Stock Transfer Out Summary',
            'Stock Transfer Out Detail', 'Item Transfer Summary', 'Item Transfer Detail',
            'Stock Position With Values',
          ],
        ],
      },
      {
        id: 'qry',
        title: 'Queries',
        box: true,
        cols: [
          [
            'Total Stock Value', 'Stock Balance In Minus', 'Discontinue Items List',
            'Non-Inventory Items List', 'Controlled Sale Items List', 'Expensive Items List',
          ],
        ],
      },
      {
        id: 'wh',
        title: 'Warehouse',
        box: true,
        cols: [['Warehouse Stock In', 'Warehouse Stock Out', 'Warehouse Stock Report']],
      },
    ],
  },
  {
    id: 'system',
    label: 'System',
    bg: '#ffffb3',
    panel: '#ffffb3',
    box: '#ffffb3',
    secs: [
      {
        cols: [
          [
            'System Settings', 'Printer Settings', 'Reindex Database', 'Repair Database',
            'Update Database Structure', 'Day End', 'Utilities',
          ],
        ],
      },
    ],
  },
];

export const permKey = (tab: PermTab, sec: PermSection, label: string): string =>
  tab.id + '.' + (sec.id ? sec.id + '.' : '') + slug(label);

export const secHeadKey = (tab: PermTab, sec: PermSection): string =>
  tab.id + '.' + slug(sec.title || '');

export const NOT_MADE = new Set<string>([
  ...['salesmen_commission', 'user_cash_closing'].map((x) => 'sales.' + x),
  ...['sale_stock_summary', 'sale_bill_detail', 'item_wise_sm_sale_commission', 'date_wise_sale_summary'].map(
    (x) => 'sales.rpt.' + x
  ),
  ...['loose_purchase', 'supplier_companies', 'supplier_booking_days', 'supplier_order', 'purchase_posting'].map(
    (x) => 'purchases.' + x
  ),
  ...['bar_code_stickers', 'new_transfer_head', 'edit_transfer_head'].map((x) => 'inventory.' + x),
  ...['item_ledger', 'item_transfer_summary', 'item_transfer_detail'].map((x) => 'inventory.rpt.' + x),
  ...['system_settings', 'reindex_database', 'repair_database', 'update_database_structure', 'day_end'].map(
    (x) => 'system.' + x
  ),
]);

export const R_REPORT = 'sales.rpt.sale_bill_summary';
export const R_STOCK = ['inventory.rpt.stock_position', 'inventory.rpt.stock_position_with_values'];
export const R_ITEMS = ['inventory.rpt.item_list_company_wise', 'inventory.new_item', 'inventory.edit_item', 'inventory.delete_item'];
export const R_CLEDGER = ['sales.rpt.customer_ledger', 'sales.rpt.customer_transaction_activity'];
export const R_LEDGER = ['purchases.rpt.supplier_ledger', 'purchases.rpt.supplier_transaction_activity'];

export const ADD_RIGHT: Record<string, string> = {
  company: 'inventory.new_company',
  group: 'inventory.new_item_group',
  category: 'inventory.new_category',
  type: 'inventory.new_item_variants',
  city: 'purchases.new_city',
  town: 'sales.new_town',
  custType: 'sales.new_customer',
};

export const ACCOUNT_PATHS =
  /^(Retail Sale › (Cash Receipt Slip|Cash Receipt Sheet|Debit Note|Credit Note|Customers|Sale Reports › Customer Reports › .+)|Trade Sale › (Customers|Customer Ledger|Receive Payment|Reports › (Customer Balances|Recovery Sheet|Receivables Aging))|Purchases › (Cash\/Cheque Payment|Debit Note|Credit Note|Suppliers|Supplier Ledger))$/;

export const QUERY_PATHS = /^Inventory › (Queries › .+|Stock Position( With Values)?|Item List)$/;

export const TOP_MOD: Record<string, string> = {
  'Retail Sale': 'sales',
  'Trade Sale': 'sales',
  'Kit Set': 'sales',
  Purchases: 'purchases',
  Inventory: 'inventory',
};

export const MENU_PERM: Record<string, string | string[]> = {
  'Retail Sale › Sale Bill/Cash Memo': 'sales.sale_bill',
  'Retail Sale › Sale Return': 'sales.sale_return',
  'Retail Sale › Bill Payment Slip': 'sales.bill_payment_slip',
  'Retail Sale › Cash Receipt Slip': 'sales.cash_receipt_slip',
  'Retail Sale › Cash Receipt Sheet': 'sales.cash_receipt_sheet',
  'Retail Sale › Debit Note': 'sales.customer_debit_note',
  'Retail Sale › Credit Note': 'sales.customer_credit_note',
  'Retail Sale › Customers': ['sales.new_customer', 'sales.edit_customer', 'sales.delete_customer', 'sales.rpt.customer_balances'],
  'Retail Sale › Customer Types': ['sales.new_customer', 'sales.edit_customer'],
  'Retail Sale › Town': ['sales.new_town', 'sales.edit_town'],
  'Retail Sale › Town Heads': ['sales.new_town', 'sales.edit_town'],
  'Retail Sale › Salesmen': ['sales.new_salesmen', 'sales.edit_salesmen'],
  'Trade Sale › New Trade Invoice': 'sales.w_sale_bill',
  'Trade Sale › Trade Return': 'sales.trade_sale_return',
  'Trade Sale › Customers': ['sales.new_customer', 'sales.edit_customer', 'sales.delete_customer', 'sales.rpt.customer_balances'],
  'Trade Sale › Customer Ledger': 'sales.rpt.customer_ledger',
  'Trade Sale › Receive Payment': 'sales.cash_receipt_slip',
  'Trade Sale › Reports › Trade Sale Register': 'sales.rpt.sale_bill_summary',
  'Trade Sale › Reports › Customer Balances': 'sales.rpt.customer_balances',
  'Trade Sale › Reports › Recovery Sheet': 'sales.rpt.customer_balances',
  'Retail Sale › Sale Reports › Customer Reports › Recovery Sheet': 'sales.rpt.customer_balances',
  'Trade Sale › Reports › Receivables Aging': 'sales.rpt.customer_balances',
  'Kit Set › Kit Set Master (School / Class / Books)': 'sales.sale_bill',
  'Kit Set › School Syllabus (Class x Subject, A4 Print)': 'sales.sale_bill',
  'Kit Set › Sale Bill with Kit Set (Retail)': 'sales.sale_bill',
  'Kit Set › Trade Invoice with Kit Set (Trade)': 'sales.w_sale_bill',
  'Purchases › Purchase Bill': 'purchases.purchase',
  'Purchases › Purchase Return': 'purchases.purchase_return',
  'Purchases › Cash/Cheque Payment': 'purchases.payment_voucher',
  'Purchases › Debit Note': 'purchases.supplier_debit_note',
  'Purchases › Credit Note': 'purchases.supplier_credit_note',
  'Purchases › Suppliers': ['purchases.new_supplier', 'purchases.supplier_edit', 'purchases.rpt.supplier_balances'],
  'Purchases › Cities': ['purchases.new_city', 'purchases.edit_city'],
  'Purchases › Supplier Ledger': ['purchases.rpt.supplier_ledger', 'purchases.rpt.supplier_transaction_activity'],
  'Purchases › View Purchases': 'purchases.purchase_view',
  'Inventory › Item List': ['inventory.rpt.item_list_company_wise', 'inventory.new_item', 'inventory.edit_item', 'inventory.delete_item'],
  'Inventory › Add New Item': 'inventory.new_item',
  'Inventory › Categories': ['inventory.new_category', 'inventory.edit_category'],
  'Inventory › Publishers / Brands': ['inventory.new_company', 'inventory.edit_company'],
  'Inventory › Item Groups': ['inventory.new_item_group', 'inventory.edit_item_group'],
  'Inventory › Item Variants (Type/Make)': ['inventory.new_item_variants', 'inventory.edit_item_variants'],
  'Inventory › Queries › Stock Balance In Minus': 'inventory.qry.stock_balance_in_minus',
  'Inventory › Queries › Discontinue Items List': 'inventory.qry.discontinue_items_list',
  'Inventory › Queries › Non-Inventory Items List': 'inventory.qry.non_inventory_items_list',
  'Inventory › Queries › Controlled Sale Items List': 'inventory.qry.controlled_sale_items_list',
  'Inventory › Queries › Expensive Items List': 'inventory.qry.expensive_items_list',
  'Inventory › Stock Position': ['inventory.rpt.stock_position', 'inventory.rpt.stock_position_with_values'],
  'Inventory › Stock Position With Values': 'inventory.rpt.stock_position_with_values',
  'Inventory › Order Book': 'inventory.order_book',
  'Inventory › Warehouse › Warehouse Stock In': 'inventory.wh.warehouse_stock_in',
  'Inventory › Warehouse › Warehouse Stock Out': 'inventory.wh.warehouse_stock_out',
  'Inventory › Warehouse › Warehouse Stock (Total Qty)': 'inventory.wh.warehouse_stock_report',
  'Inventory › Warehouse › Warehouse In / Out Register': [
    'inventory.wh.warehouse_stock_in',
    'inventory.wh.warehouse_stock_out',
    'inventory.wh.warehouse_stock_report',
  ],
  'Inventory › Stock Adjustment': 'inventory.stock_audit_sheet',
  'Inventory › Stock Adjustment › Stock In': 'inventory.transfer_in',
  'Inventory › Stock Adjustment › Stock Out': 'inventory.transfer_out',
  'Inventory › Stock Adjustment › Stock Audit': 'inventory.stock_audit_sheet',
  'Inventory › Stock Adjustment › Stock In Report': ['inventory.rpt.stock_transfer_in_summary', 'inventory.rpt.stock_transfer_in_detail'],
  'Inventory › Stock Adjustment › Stock Out Report': ['inventory.rpt.stock_transfer_out_summary', 'inventory.rpt.stock_transfer_out_detail'],
  'Inventory › Stock Adjustment › Stock Audit Report': 'inventory.stock_audit_sheet',
  'Inventory › Cash Rec Worker': 'inventory.new_item',
  'Inventory › Print Barcode Labels': 'inventory.bar_code_stickers',
  'Inventory › Print Barcode Labels › Bar Code Label Print (Single Column)': 'inventory.bar_code_stickers',
  'Inventory › Print Barcode Labels › Bar Code Label Print (Two Column)': 'inventory.bar_code_stickers',
  'Inventory › Print Barcode Labels › Bar Code Label Print (Three Column)': 'inventory.bar_code_stickers',
  'Inventory › Print Barcode Labels › Bar Code Label Print (Sticker Sheet)': 'inventory.bar_code_stickers',
  'Inventory › Reports › Low Stock Items': ['inventory.rpt.stock_position', 'inventory.rpt.stock_position_with_values'],
  'Inventory › Reports › Stock Valuation': 'inventory.rpt.stock_position_with_values',
  'Inventory › Reports › Item Movement': 'inventory.rpt.stock_movement',
  'System › Load Demo Data (Items, Customers, Bills, Suppliers, Purchases)': '@admin',
  'System › Reset Data (Delete All Entries)': '@admin',
  'System › Import Items from ORIEL (ITEM.DBF / Zip)': '@admin',
  'System › Import Suppliers from ORIEL (SUPPLIERS.DBF / Zip)': '@admin',
  'System › Import Supplier History (SUPPTRANS.DBF)': '@admin',
  'System › Import Purchase Items (PURM, PURD, PURRETM, PURRETD)': '@admin',
  'System › Import Customers from ORIEL (CUSTOMERS.DBF / Zip)': '@admin',
  'System › Company Settings': 'system.system_settings',
  'System › Printer Settings': 'system.printer_settings',
  'System › Users & Rights': '@admin',
  'System › Accounts Ledger': '@admin',
  'Retail Sale › Sale Reports › Retail & Trade Cash Sale Report': 'sales.rpt.sale_bill_summary',
  'Retail Sale › Sale Reports › Sale Stock Summary › Sale Bill Summary (Date to Date.)-108*': [
    'sales.rpt.sale_bill_summary',
    'sales.rpt.sale_stock_summary',
  ],
  'Retail Sale › Sale Reports › Sale Stock Summary › Sale Bill Summary (Time to Time)-108.1*': [
    'sales.rpt.sale_bill_summary',
    'sales.rpt.sale_stock_summary',
  ],
  'Retail Sale › Sale Reports › Sale Stock Summary › Sale Bill Summary (Bill to Bill)-108.2*': [
    'sales.rpt.sale_bill_summary',
    'sales.rpt.sale_stock_summary',
  ],
  'Retail Sale › Sale Reports › Sale Stock Summary › Sale Bill Summary (User Wise...)-108.3*': [
    'sales.rpt.sale_bill_summary',
    'sales.rpt.sale_stock_summary',
  ],
  'Retail Sale › Sale Reports › Sale Stock Summary › Sale Bill Summary (Date Wise...)-108.4*': [
    'sales.rpt.sale_bill_summary',
    'sales.rpt.sale_stock_summary',
  ],
  'Retail Sale › Sale Reports › Sale Stock Summary › Sale Bill Summary (Section Wise)-108.5*': [
    'sales.rpt.sale_bill_summary',
    'sales.rpt.sale_stock_summary',
  ],
  'System › Backup Database': 'system.utilities',
  'System › Auto Backup (Every 1 Minute)': 'system.utilities',
  'System › Restore Database': '@admin',
  'Retail Sale › Sale Reports › Customer Reports › Outstanding & Recovery Reports': OR_RIGHT,
};

OR_REPORTS.forEach((r) => {
  MENU_PERM['Retail Sale › Sale Reports › Customer Reports › Outstanding & Recovery Reports › ' + r.title] = OR_RIGHT;
});
PLS_REPORTS.forEach((r) => {
  MENU_PERM['Retail Sale › Sale Reports › Profit and Loss › ' + r.menu] = 'sales.rpt.' + slug(r.right);
});

const SALE_RPT: Record<string, string> = {
  'Sale Bill Summary': 'Sale Bill Summary',
  'Sale Stock Summary': 'Sale Stock Summary',
  'Collection Summary': 'Sale Bill Summary',
  'Item Sale Detail': 'Item Sale Detail',
  'Item Sale Summary': 'Item Sale Detail',
  'Sale Bill Detail': 'Sale Bill Detail',
  'Date Wise Sale Summary': 'Date Wise Sale Summary',
  'User Sale Summary': 'Date Wise Sale Summary',
  'Stock Return Summary': 'Stock Return Summary',
  'Item Return Detail': 'Item Return Detail',
  'Sale Return Detail': 'Sale Return Detail',
  'Maximum Sold Items': 'Maximum Sold Item',
  'Minimum Sold Items': 'Minimum Sold Item',
  'Unsold Items': 'Unsold Item',
  'Customer Balances': 'Customer Balances',
  'Customer Ledger': 'Customer Ledger',
  'Customer Sale Bills Detail': 'Customer Bill Detail',
  'Customer Sale Bills Summary': 'Customer Bill Detail',
  'Customer Transaction Activity': 'Customer Transaction Activity',
  'Customer Cash Receipts Detail': 'Customer Cash Receipts Detail',
  'Customer Cheque Receipts Detail': 'Customer Cash Receipts Detail',
  'Customer Debit Notes Detail': 'Customer Debit Notes Detail',
  'Customer Credit Notes Detail': 'Customer Credit Notes Detail',
  'Item Group Wise Sale of Salesmen': 'Item Wise SM Sale Commission',
  'Item Type Wise Sale of Salesmen': 'Item Wise SM Sale Commission',
};

export function menuKey(path: string[]): string | string[] | null {
  const full = path.join(' › ');
  if (Object.prototype.hasOwnProperty.call(MENU_PERM, full)) return MENU_PERM[full];
  const last = path[path.length - 1].replace(/-\d+(\.\d+)?\*?$/, '').trim();
  if (full.indexOf('Retail Sale › Sale Reports › ') === 0) {
    if (SALE_RPT[last]) return 'sales.rpt.' + slug(SALE_RPT[last]);
    return path.indexOf('Customer Reports') >= 0 ? 'sales.rpt.customer_bill_detail' : 'sales.rpt.item_sale_detail';
  }
  if (full.indexOf('Purchases › Purchase Reports › ') === 0) {
    if (/supplier/i.test(last)) return 'purchases.rpt.supplier_wise_purchase_summary';
    if (/date|daily|monthly|yearly|register/i.test(last)) return 'purchases.rpt.date_wise_purchase_summary';
    return 'purchases.rpt.item_purchase_detail';
  }
  return null;
}

export function canPerm(user: SessionUser | null, k: string): boolean {
  if (!user) return false;
  if (user.admin) return true;
  return !!(user.perms && user.perms[k]);
}

export function canAnyPerm(user: SessionUser | null, ks: string | string[]): boolean {
  const arr = Array.isArray(ks) ? ks : [ks];
  return arr.some((k) => canPerm(user, k));
}

export function menuAllowed(user: SessionUser | null, path: string[]): boolean {
  const mod = TOP_MOD[path[0]];
  const k = menuKey(path);
  if (!mod && !k) return true;
  if (!user) return false;
  if (user.admin) return true;
  if (k === '@admin') return false;
  if (mod && !canPerm(user, 'mod.' + mod)) {
    const full = path.join(' › ');
    if (
      !k ||
      !((canPerm(user, 'mod.accounts') && ACCOUNT_PATHS.test(full)) || (canPerm(user, 'mod.query') && QUERY_PATHS.test(full)))
    ) {
      return false;
    }
  }
  return k ? canAnyPerm(user, k) : true;
}
