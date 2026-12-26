import { useCallback } from 'react';
import { ITEM_LISTS, OR_REPORTS, OR_RIGHT, PLS_REPORTS, PR_TITLES } from '../constants/storeConfig';
import { R_CLEDGER, R_ITEMS, R_LEDGER, R_REPORT, R_STOCK } from '../constants/permissions';
import { usePos } from '../context/PosContext';

export function usePosActions() {
  const pos = usePos();
  const {
    guardReady,
    need,
    isAdmin,
    message,
    openWindow,
    openFreeWindow,
    windows,
    focusWin,
    cascadeWindows,
    tileWindows,
    closeAllWindows,
    backup,
    openActionDialog,
    items,
  } = pos;

  const dispatchAction = useCallback(
    (action: string | undefined, arg?: unknown, fallbackTitle?: string, fallbackCrumb?: string) => {
      if (!action) {
        if (fallbackTitle) {
          openWindow(fallbackTitle, fallbackCrumb || '', 'placeholder', {
            props: { title: fallbackTitle, crumb: fallbackCrumb },
          });
        }
        return;
      }

      switch (action) {
        case 'openRetailBill': {
          if (!guardReady()) return;
          const isReturn = !!arg;
          openFreeWindow(isReturn ? 'Sale Return# ' : 'Sale BiLL# ', '', 'billForm', {
            width: 1220,
            height: 820,
            center: true,
            bodyClass: 'flush',
            maximized: true,
            fitDone: true,
            props: { kind: 'retail', startReturn: isReturn },
          });
          break;
        }
        case 'openTradeBill': {
          if (!guardReady()) return;
          const isReturn = !!arg;
          openFreeWindow(isReturn ? 'Trade Return# ' : 'Trade Invoice# ', '', 'billForm', {
            width: 1560,
            height: 900,
            center: true,
            bodyClass: 'flush',
            maximized: true,
            fitDone: true,
            props: { kind: 'trade', startReturn: isReturn },
          });
          break;
        }
        case 'askSaleReturn': {
          if (!guardReady()) return;
          openActionDialog('saleReturn');
          break;
        }
        case 'openPurchase': {
          if (!guardReady()) return;
          const isReturn = !!arg;
          openFreeWindow(isReturn ? 'Purchase Return# ' : 'Purchase Form# ', '', 'billForm', {
            width: 1600,
            height: 900,
            center: true,
            bodyClass: 'flush',
            props: { kind: 'purchase', startReturn: isReturn },
          });
          break;
        }
        case 'openBillPayment': {
          if (!guardReady()) return;
          openWindow('Bill Payment Slip', '', 'billPayment', {
            width: 1140,
            height: 690,
            center: true,
          });
          break;
        }
        case 'openCustReceipt': {
          if (!guardReady()) return;
          openFreeWindow('Customer Cash Receipts# ', '', 'custReceipt', {
            width: 1240,
            height: 860,
            center: true,
            bodyClass: 'flush',
            props: { kind: 'receipt' },
          });
          break;
        }
        case 'openCustNote': {
          if (!guardReady()) return;
          const k = (arg as 'debit' | 'credit') || 'debit';
          const prefix = k === 'debit' ? 'Customer Debit Note# ' : 'Customer Credit Note# ';
          openFreeWindow(prefix, '', 'custReceipt', {
            width: 980,
            height: 640,
            center: true,
            bodyClass: 'flush',
            props: { kind: k },
          });
          break;
        }
        case 'openReceiptSheet': {
          if (!guardReady()) return;
          openWindow('Cash Receipt Sheet', '', 'receiptSheet', {
            width: 1000,
            height: 600,
            center: true,
            props: { kind: arg || 'receipt' },
          });
          break;
        }
        case 'openCustomers': {
          if (!guardReady()) return;
          openWindow('Customers', '', 'partyList', {
            width: 1240,
            height: 680,
            center: true,
            bodyClass: 'flush',
            props: { kind: 'customer' },
          });
          break;
        }
        case 'openSalesmen': {
          if (!guardReady()) return;
          openWindow('Salesmen', '', 'salesmen', {
            width: 1000,
            height: 600,
            center: true,
            bodyClass: 'flush',
          });
          break;
        }
        case 'openNameList': {
          if (!guardReady()) return;
          const kind = String(arg);
          const meta: Record<string, { title: string; right: string | string[] }> = {
            category: { title: 'Categories', right: ['inventory.new_category', 'inventory.edit_category'] },
            company: { title: 'Publishers / Brands', right: ['inventory.new_company', 'inventory.edit_company'] },
            group: { title: 'Item Groups', right: ['inventory.new_item_group', 'inventory.edit_item_group'] },
            type: { title: 'Item Variants (Type/Make)', right: ['inventory.new_item_variants', 'inventory.edit_item_variants'] },
            town: { title: 'Towns', right: ['sales.new_town', 'sales.edit_town'] },
            custType: { title: 'Customer Types', right: ['sales.new_customer', 'sales.edit_customer'] },
          };
          const m = meta[kind];
          if (!m || !need(m.right, m.title)) return;
          openWindow(m.title, '', 'nameList', {
            width: 640,
            height: 540,
            center: true,
            props: { kind },
          });
          break;
        }
        case 'openHistory': {
          if (!guardReady() || !need(R_REPORT, 'Sale Bill Summary')) return;
          const ex = windows.find((w) => w.title === 'Bill History');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setKind?.(arg || 'all');
            return;
          }
          openWindow('Bill History', '', 'billHistory', {
            width: 1100,
            height: 620,
            props: { kindFilter: arg || 'all' },
          });
          break;
        }
        case 'openCashSales': {
          if (!guardReady() || !need(R_REPORT, 'Retail & Trade Cash Sale Report')) return;
          openWindow('Retail & Trade Cash Sale Report', 'Retail Sale › Sale Reports', 'cashSales', {
            width: 1180,
            height: 660,
          });
          break;
        }
        case 'openSaleSummary': {
          if (!guardReady() || !need([R_REPORT, 'sales.rpt.sale_stock_summary'], 'Sale Bill Summary')) return;
          const ex = windows.find((w) => w.title === 'Sale Bill Summary');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setMode?.(arg || 'date');
            return;
          }
          openWindow('Sale Bill Summary', 'Retail Sale › Sale Reports › Sale Stock Summary', 'saleSummary', {
            width: 1200,
            height: 680,
            props: { startMode: arg || 'date' },
          });
          break;
        }
        case 'openPLS': {
          const r = PLS_REPORTS.find((x) => x.id === arg) || PLS_REPORTS[0];
          if (!guardReady() || !need('sales.rpt.' + r.right.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''), r.title)) return;
          const ex = windows.find((w) => w.title === 'Profit and Loss');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setReport?.(r.id);
            return;
          }
          openWindow('Profit and Loss', 'Retail Sale › Sale Reports › Profit and Loss', 'plsReports', {
            width: 1260,
            height: 700,
            props: { startId: r.id },
          });
          break;
        }
        case 'openItemSaleDetail': {
          if (!guardReady() || !need('sales.rpt.item_sale_detail', 'Item Sale Detail-110')) return;
          const opts =
            typeof arg === 'number'
              ? { code: arg }
              : ((arg as {
                  code?: number;
                  from?: string;
                  to?: string;
                  kind?: 'all' | 'retail' | 'trade';
                }) || {});
          const ex = windows.find((w) => w.type === 'itemSaleDetail');
          if (ex) {
            focusWin(ex.id);
            if (opts.code != null) {
              ex.api?.pickItem?.(opts.code, {
                from: opts.from,
                to: opts.to,
                kind: opts.kind,
              });
            }
            return;
          }
          openWindow('Item Sale Detail-110', 'Retail Sale › Sale Reports', 'itemSaleDetail', {
            width: 1200,
            height: 680,
            props: {
              initCode: opts.code,
              initFrom: opts.from,
              initTo: opts.to,
              initKind: opts.kind,
            },
          });
          break;
        }
        case 'openUserSummary': {
          if (!guardReady() || !need(['sales.rpt.date_wise_sale_summary', R_REPORT], 'User Sale Summary-132')) return;
          openWindow('User Sale Summary-132', 'Retail Sale › Sale Reports', 'userSummary', {
            width: 1180,
            height: 680,
          });
          break;
        }
        case 'openReturnReports': {
          const tab = String(arg || 'stock');
          const rightMap: Record<string, [string, string]> = {
            stock: ['sales.rpt.stock_return_summary', 'Stock Return Summary-105'],
            item: ['sales.rpt.item_return_detail', 'Item Return Detail-106'],
            bill: ['sales.rpt.sale_return_detail', 'Sale Return Detail-107'],
          };
          const [rKey, rLabel] = rightMap[tab] || rightMap.stock;
          if (!guardReady() || !need(rKey, rLabel)) return;
          const ex = windows.find((w) => w.title === 'Sale Return Reports');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setTab?.(tab);
            return;
          }
          openWindow('Sale Return Reports', 'Retail Sale › Sale Reports', 'returnReports', {
            width: 1220,
            height: 680,
            props: { startTab: tab },
          });
          break;
        }
        case 'openSoldItems': {
          const tab = String(arg || 'max');
          const rightMap: Record<string, [string, string]> = {
            max: ['sales.rpt.maximum_sold_item', 'Maximum Sold Items-101'],
            min: ['sales.rpt.minimum_sold_item', 'Minimum Sold Items-102'],
            unsold: ['sales.rpt.unsold_item', 'Unsold Items-103'],
          };
          const [rKey, rLabel] = rightMap[tab] || rightMap.max;
          if (!guardReady() || !need(rKey, rLabel)) return;
          const ex = windows.find((w) => w.title === 'Sold & Unsold Items');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setTab?.(tab);
            return;
          }
          openWindow('Sold & Unsold Items', 'Retail Sale › Sale Reports', 'soldItems', {
            width: 1220,
            height: 680,
            props: { startTab: tab },
          });
          break;
        }
        case 'openRecoverySheet': {
          if (!guardReady() || !need('sales.rpt.customer_balances', 'Recovery Sheet')) return;
          openWindow('Recovery Sheet', 'Retail Sale › Sale Reports › Customer Reports', 'recoverySheet', {
            width: 1180,
            height: 680,
          });
          break;
        }
        case 'openOutstandingReports': {
          const id = String(arg || 'all');
          const r = OR_REPORTS.find((x) => x.id === id) || OR_REPORTS[0];
          if (!guardReady() || !need(OR_RIGHT, r.title)) return;
          const ex = windows.find((w) => w.title === 'Outstanding & Recovery Reports');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setReport?.(r.id);
            return;
          }
          openWindow('Outstanding & Recovery Reports', 'Retail Sale › Sale Reports › Customer Reports', 'outstandingReports', {
            width: 1240,
            height: 700,
            props: { startId: r.id },
          });
          break;
        }
        case 'openCustLedger': {
          if (!guardReady() || !need(R_CLEDGER, 'Customer Ledger')) return;
          const ex = windows.find((w) => w.title === 'Customer Ledger');
          if (ex) {
            focusWin(ex.id);
            if (arg) ex.api?.setCustomer?.(arg);
            return;
          }
          openWindow('Customer Ledger', '', 'custLedger', {
            width: 1180,
            height: 660,
            props: { initKey: arg },
          });
          break;
        }
        case 'openCustomerReports': {
          const id = String(arg || 'bills');
          const rights: Record<string, string> = {
            bills: 'sales.rpt.customer_bill_detail',
            receipt: 'sales.rpt.customer_cash_receipts_detail',
            debit: 'sales.rpt.customer_debit_notes_detail',
            credit: 'sales.rpt.customer_credit_notes_detail',
            one: 'sales.rpt.customer_bill_detail',
            company: 'sales.rpt.customer_bill_detail',
          };
          if (!guardReady() || !need(rights[id] || 'sales.rpt.customer_bill_detail', 'Customer Reports')) return;
          const ex = windows.find((w) => w.title === 'Customer Reports');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setReport?.(id);
            return;
          }
          openWindow('Customer Reports', 'Retail Sale › Sale Reports › Customer Reports', 'customerReports', {
            width: 1240,
            height: 700,
            props: { startId: id },
          });
          break;
        }
        case 'openKitMaster': {
          if (!guardReady() || !need('sales.sale_bill', 'Kit Set Master')) return;
          openWindow('Kit Set Master', 'Kit Set', 'kitMaster', {
            width: 1060,
            height: 650,
            center: true,
            bodyClass: 'flush',
          });
          break;
        }
        case 'openSyllabus': {
          if (!guardReady() || !need('sales.sale_bill', 'School Syllabus')) return;
          openWindow('School Syllabus', 'Kit Set', 'syllabus', {
            width: 1260,
            height: 720,
            center: true,
            bodyClass: 'flush',
          });
          break;
        }
        case 'openVoucher': {
          if (!guardReady()) return;
          const kind = (arg as 'payment' | 'debit' | 'credit') || 'payment';
          const prefixes: Record<string, string> = {
            payment: 'Supplier Payment# ',
            debit: 'Supplier Debit Note# ',
            credit: 'Supplier Credit Note# ',
          };
          openFreeWindow(prefixes[kind] || prefixes.payment, '', 'supplierVoucher', {
            width: 1240,
            height: 860,
            center: true,
            bodyClass: 'flush',
            props: { kind },
          });
          break;
        }
        case 'openSuppliers': {
          if (!guardReady()) return;
          openWindow('Suppliers', '', 'suppliers', {
            width: 1080,
            height: 620,
            center: true,
            bodyClass: 'flush',
          });
          break;
        }
        case 'openCities': {
          if (!guardReady()) return;
          openWindow('Cities', '', 'cities', {
            width: 580,
            height: 500,
            center: true,
          });
          break;
        }
        case 'openSupplierLedger': {
          if (!guardReady() || !need(R_LEDGER, 'Supplier Ledger')) return;
          const ex = windows.find((w) => w.title === 'Supplier Ledger');
          if (ex) {
            focusWin(ex.id);
            if (arg) ex.api?.setSupplier?.(arg);
            return;
          }
          openWindow('Supplier Ledger', '', 'supplierLedger', {
            width: 1150,
            height: 660,
            props: { initKey: arg },
          });
          break;
        }
        case 'openPurchaseRegister': {
          if (!guardReady()) return;
          openWindow('Purchase Register', '', 'purchaseRegister', {
            width: 1180,
            height: 620,
          });
          break;
        }
        case 'openPurchaseReport': {
          const no = Number(arg) || 1;
          const r = no >= 1 && no <= PR_TITLES.length ? no : 1;
          if (!guardReady()) return;
          const ex = windows.find((w) => w.title === 'Purchase Reports');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setNo?.(r);
            return;
          }
          openWindow('Purchase Reports', 'Purchases › Purchase Reports', 'purchaseReports', {
            width: 1220,
            height: 680,
            props: { startNo: r },
          });
          break;
        }
        case 'openItemList': {
          const which = (arg as string) || 'all';
          const L = ITEM_LISTS.find((x) => x[0] === which) || ITEM_LISTS[0];
          if (!guardReady() || !need(L[2], which !== 'all' ? L[1] + ' List' : 'Item List')) return;
          const ex = windows.find((w) => w.title === 'Item List');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setList?.(L[0]);
            return;
          }
          openWindow('Item List', 'Inventory › Item List', 'itemList', {
            width: 1240,
            height: 600,
            props: { initialList: L[0] },
          });
          break;
        }
        case 'openNewItem': {
          if (!guardReady() || !need('inventory.new_item', 'New Item')) return;
          openWindow('New Item', 'Inventory › Add New Item', 'itemForm', {
            width: 1500,
            height: 1000,
            center: true,
            bodyClass: 'flush',
            fitDone: true,
            props: { editCode: null },
          });
          break;
        }
        case 'openEditItem': {
          const code = Number(arg);
          if (!guardReady() || !items.some((it) => it.code === code) || !need('inventory.edit_item', 'Edit Item')) return;
          openWindow('Edit Item ' + code, 'Inventory › Item List', 'itemForm', {
            width: 1500,
            height: 1000,
            center: true,
            bodyClass: 'flush',
            fitDone: true,
            props: { editCode: code },
          });
          break;
        }
        case 'openStockPosition': {
          const opts = (arg as { mode?: string; value?: boolean }) || {};
          const mode = opts.mode || 'all';
          const value = !!opts.value;
          if (!guardReady() || !need(value ? 'inventory.rpt.stock_position_with_values' : R_STOCK, 'Stock Position')) return;
          const ex = windows.find((w) => w.title === 'Stock Position');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setFilter?.(mode, value);
            return;
          }
          openWindow('Stock Position', 'Inventory › Stock Position', 'stockPosition', {
            width: 1220,
            height: 680,
            props: { startMode: mode, startValue: value },
          });
          break;
        }
        case 'openStockAdj': {
          if (!guardReady()) return;
          const type = (arg as 'in' | 'out' | 'audit') || 'in';
          const titles: Record<string, string> = {
            in: 'Stock In',
            out: 'Stock Out',
            audit: 'Stock Audit',
          };
          const rights: Record<string, string> = {
            in: 'inventory.transfer_in',
            out: 'inventory.transfer_out',
            audit: 'inventory.stock_audit_sheet',
          };
          if (!need(rights[type], titles[type])) return;
          openFreeWindow(titles[type] + '# ', 'Inventory › Stock Adjustment', 'stockAdj', {
            width: 1180,
            height: 680,
            center: true,
            props: { type },
          });
          break;
        }
        case 'openAdjReport': {
          if (!guardReady()) return;
          const type = (arg as 'in' | 'out' | 'audit') || 'in';
          const titles: Record<string, string> = {
            in: 'Stock In Report',
            out: 'Stock Out Report',
            audit: 'Stock Audit Report',
          };
          openWindow(titles[type], 'Inventory › Stock Adjustment', 'adjReport', {
            width: 1180,
            height: 680,
            props: { type },
          });
          break;
        }
        case 'openWhEntry': {
          if (!guardReady()) return;
          const type = (arg as 'in' | 'out') || 'in';
          const titles: Record<string, string> = {
            in: 'Warehouse Stock In',
            out: 'Warehouse Stock Out',
          };
          const rights: Record<string, string> = {
            in: 'inventory.wh.warehouse_stock_in',
            out: 'inventory.wh.warehouse_stock_out',
          };
          if (!need(rights[type], titles[type])) return;
          openFreeWindow(titles[type] + '# ', 'Inventory › Warehouse', 'whEntry', {
            width: 1160,
            height: 660,
            center: true,
            props: { type },
          });
          break;
        }
        case 'openWhStock': {
          if (!guardReady() || !need('inventory.wh.warehouse_stock_report', 'Warehouse Stock (Total Qty)')) return;
          openWindow('Warehouse Stock', 'Inventory › Warehouse', 'whStock', {
            width: 1140,
            height: 660,
          });
          break;
        }
        case 'openWhRegister': {
          if (!guardReady()) return;
          openWindow('Warehouse In / Out Register', 'Inventory › Warehouse', 'whRegister', {
            width: 1180,
            height: 680,
          });
          break;
        }
        case 'openOrderBook': {
          if (!guardReady() || !need('inventory.order_book', 'Order Book')) return;
          openWindow('Order Book', 'Inventory › Order Book', 'orderBook', {
            width: 1220,
            height: 700,
          });
          break;
        }
        case 'openCashRec': {
          if (!guardReady()) return;
          openWindow('Cash Rec Worker', '', 'cashRec', {
            width: 1240,
            height: 740,
            center: true,
            bodyClass: 'flush',
          });
          break;
        }
        case 'openBarcodeLabels': {
          if (!guardReady() || !need('inventory.bar_code_stickers', 'Bar Code Label Print')) return;
          const layout = String(arg || 'one');
          const ex = windows.find((w) => w.title === 'Bar Code Label Print');
          if (ex) {
            focusWin(ex.id);
            ex.api?.setLayout?.(layout);
            return;
          }
          openWindow('Bar Code Label Print', '', 'barcodeLabels', {
            width: 1300,
            height: 720,
            props: { layout },
          });
          break;
        }
        case 'openItemMovement': {
          if (!guardReady() || !need('inventory.rpt.stock_movement', 'Item Movement')) return;
          const code = typeof arg === 'number' ? arg : undefined;
          const ex = windows.find((w) => w.type === 'itemMovement');
          if (ex) {
            focusWin(ex.id);
            if (code != null) ex.api?.setItem?.(code);
            return;
          }
          openWindow('Item Movement', 'Inventory › Reports', 'itemMovement', {
            width: 1220,
            height: 700,
            props: { initCode: code },
          });
          break;
        }
        case 'openPrinterSettings': {
          if (!guardReady()) return;
          openWindow('Application Configuration', 'System › Printer Settings', 'printerSettings', {
            width: 660,
            height: 740,
            center: true,
            bodyClass: 'flush',
          });
          break;
        }
        case 'openUsers': {
          if (!guardReady()) return;
          if (!isAdmin()) {
            message('Users & Rights', 'Only the administrator can open Users & Rights.');
            return;
          }
          openWindow('Users & Rights', '', 'usersRights', {
            width: 960,
            height: 650,
            center: true,
          });
          break;
        }
        case 'openLedger': {
          if (!guardReady()) return;
          openWindow('Accounts Ledger', 'System › Accounts Ledger', 'accountsLedger', {
            width: 1240,
            height: 740,
            center: true,
            bodyClass: 'flush',
          });
          break;
        }
        case 'showAbout': {
          openWindow('About', 'System › About', 'about', {
            width: 640,
            height: 360,
            center: true,
          });
          break;
        }
        case 'backup':
          backup();
          break;
        case 'restore':
          openActionDialog('restore');
          break;
        case 'openAutoBackup':
          if (guardReady()) openActionDialog('autoBackup');
          break;
        case 'changePassword':
          openActionDialog('changePw');
          break;
        case 'loadDemoData':
          if (guardReady()) openActionDialog('loadDemo');
          break;
        case 'resetData':
          if (guardReady()) openActionDialog('resetData');
          break;
        case 'importOrielItems':
          if (guardReady()) openActionDialog('importItems');
          break;
        case 'importSuppliersDbf':
          if (guardReady()) openActionDialog('importSuppliers');
          break;
        case 'importSupplierHistory':
          if (guardReady()) openActionDialog('importSupHist');
          break;
        case 'importPurchaseItems':
          if (guardReady()) openActionDialog('importPurItems');
          break;
        case 'importOrielCustomers':
          if (guardReady()) openActionDialog('importCustomers');
          break;
        case 'askLogOff':
          openActionDialog('logOff');
          break;
        case 'askExit':
          openActionDialog('exit');
          break;
        case 'cascade':
          cascadeWindows();
          break;
        case 'tile':
          tileWindows();
          break;
        case 'closeAll':
          closeAllWindows();
          break;
        default:
          if (fallbackTitle) {
            openWindow(fallbackTitle, fallbackCrumb || '', 'placeholder', {
              props: { title: fallbackTitle, crumb: fallbackCrumb },
            });
          }
      }
    },
    [
      guardReady,
      need,
      isAdmin,
      message,
      openWindow,
      openFreeWindow,
      windows,
      focusWin,
      cascadeWindows,
      tileWindows,
      closeAllWindows,
      backup,
      openActionDialog,
      items,
    ]
  );

  return { dispatchAction };
}
