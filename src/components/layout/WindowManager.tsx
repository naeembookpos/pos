import React, { useMemo } from 'react';
import { usePos } from '../../context/PosContext';
import type { Bill, PosWindow } from '../../types/pos';
import { COUNTER_BOOKED_BY } from '../../constants/storeConfig';
import { WindowFrame } from './WindowFrame';
import { DocViewerWindow, type DocViewerProps } from '../common/DocViewerWindow';
import { ItemFormWindow } from '../inventory/ItemFormWindow';
import { ItemListWindow } from '../inventory/ItemListWindow';
import { NameListWindow, type ListFieldKey } from '../inventory/NameListWindow';
import { StockPositionWindow } from '../inventory/StockPositionWindow';
import { StockAdjustmentWindow } from '../inventory/StockAdjustmentWindow';
import { StockAdjReportWindow } from '../inventory/StockAdjReportWindow';
import { WarehouseEntryWindow } from '../inventory/WarehouseEntryWindow';
import { WarehouseStockWindow } from '../inventory/WarehouseStockWindow';
import { WarehouseRegisterWindow } from '../inventory/WarehouseRegisterWindow';
import { OrderBookWindow } from '../inventory/OrderBookWindow';
import { OrderListWindow } from '../inventory/OrderListWindow';
import { ItemMovementWindow } from '../inventory/ItemMovementWindow';
import { BarcodeLabelsWindow } from '../inventory/BarcodeLabelsWindow';
import { KitMasterWindow } from '../kits/KitMasterWindow';
import { SchoolSyllabusWindow } from '../kits/SchoolSyllabusWindow';
import { SupplierVoucherWindow } from '../purchases/SupplierVoucherWindow';
import { SuppliersWindow } from '../purchases/SuppliersWindow';
import { SupplierFormWindow } from '../purchases/SupplierFormWindow';
import { CitiesWindow } from '../purchases/CitiesWindow';
import { SupplierLedgerWindow } from '../purchases/SupplierLedgerWindow';
import { PurchaseRegisterWindow } from '../purchases/PurchaseRegisterWindow';
import { PurchaseReportsWindow } from '../purchases/PurchaseReportsWindow';
import { AiPurchaseBillWindow } from '../purchases/AiPurchaseBillWindow';
import { BillFormWindow } from '../sales/BillFormWindow';
import { SaleReturnWindow } from '../sales/SaleReturnWindow';
import { BillHistoryWindow } from '../sales/BillHistoryWindow';
import { BillPaymentSlipWindow } from '../sales/BillPaymentSlipWindow';
import { CustReceiptWindow } from '../sales/CustReceiptWindow';
import { ReceiptSheetWindow } from '../sales/ReceiptSheetWindow';
import { CustomersWindow } from '../sales/CustomersWindow';
import { CustomerFormWindow } from '../sales/CustomerFormWindow';
import { SalesmenWindow } from '../sales/SalesmenWindow';
import { SalesmanFormWindow } from '../sales/SalesmanFormWindow';
import { RecoverySheetWindow } from '../sales/RecoverySheetWindow';
import { CustomerLedgerWindow } from '../sales/CustomerLedgerWindow';
import { CashSalesReportWindow } from '../sales/reports/CashSalesReportWindow';
import { SaleSummaryReportWindow } from '../sales/reports/SaleSummaryReportWindow';
import { ProfitLossReportsWindow } from '../sales/reports/ProfitLossReportsWindow';
import { ItemSaleDetailWindow } from '../sales/reports/ItemSaleDetailWindow';
import { UserSaleSummaryWindow } from '../sales/reports/UserSaleSummaryWindow';
import { ReturnReportsWindow } from '../sales/reports/ReturnReportsWindow';
import { SoldItemsReportsWindow } from '../sales/reports/SoldItemsReportsWindow';
import { OutstandingReportsWindow } from '../sales/reports/OutstandingReportsWindow';
import { CustomerDetailReportsWindow } from '../sales/reports/CustomerDetailReportsWindow';
import { CashRecWorkerWindow } from '../workers/CashRecWorkerWindow';
import { AccountsLedgerWindow } from '../workers/AccountsLedgerWindow';
import { UsersRightsWindow } from '../system/UsersRightsWindow';
import { PrinterSettingsWindow } from '../system/PrinterSettingsWindow';
import { AboutWindow } from '../system/AboutWindow';

const PlaceholderWindow: React.FC<{ win: PosWindow; title?: string; crumb?: string }> = ({
  win,
  title,
  crumb,
}) => {
  const { closeWin } = usePos();
  return (
    <div style={{ padding: 24, lineHeight: 1.6 }}>
      <h3 style={{ margin: '0 0 6px' }}>{title || win.title}</h3>
      {crumb && <div style={{ color: '#64748b', marginBottom: 12 }}>{crumb}</div>}
      <p style={{ color: '#475569' }}>
        This legacy menu placeholder is not implemented as a separate screen in this edition.
      </p>
      <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
        Close
      </button>
    </div>
  );
};

function renderWindowBody(win: PosWindow): React.ReactNode {
  const p = (win.props || {}) as Record<string, unknown>;
  switch (win.type) {
    case 'billForm':
      return (
        <BillFormWindow
          win={win}
          props={{
            kind: (p.kind as 'retail' | 'trade' | 'purchase') || 'retail',
            startReturn: !!p.startReturn,
            origBill: p.origBill as Bill | undefined,
          }}
        />
      );
    case 'saleReturn':
      return <SaleReturnWindow win={win} props={{ origBill: p.origBill as Bill }} />;
    case 'billHistory':
      return (
        <BillHistoryWindow
          win={win}
          props={{ kindFilter: (p.kindFilter as 'all' | 'retail' | 'trade') || 'all' }}
        />
      );
    case 'billPayment':
      return <BillPaymentSlipWindow win={win} />;
    case 'custReceipt':
      return (
        <CustReceiptWindow
          win={win}
          props={{ kind: (p.kind as 'receipt' | 'debit' | 'credit') || 'receipt' }}
        />
      );
    case 'receiptSheet':
      return (
        <ReceiptSheetWindow
          win={win}
          props={{ kind: (p.kind as 'receipt' | 'debit' | 'credit') || 'receipt' }}
        />
      );
    case 'partyList':
      return <CustomersWindow win={win} />;
    case 'customerForm':
      return <CustomerFormWindow win={win} props={{ custKey: p.custKey as string | null | undefined }} />;
    case 'salesmen':
      return <SalesmenWindow win={win} />;
    case 'salesmanForm':
      return <SalesmanFormWindow win={win} props={{ name: p.name as string | null | undefined }} />;
    case 'nameList':
      return <NameListWindow win={win} props={{ kind: (p.kind as ListFieldKey) || 'company' }} />;
    case 'cashSales':
      return <CashSalesReportWindow win={win} />;
    case 'saleSummary':
      return (
        <SaleSummaryReportWindow
          win={win}
          props={{
            startMode: p.startMode as
              | 'date'
              | 'time'
              | 'bill'
              | 'user'
              | 'dated'
              | 'section'
              | undefined,
          }}
        />
      );
    case 'plsReports':
      return <ProfitLossReportsWindow win={win} props={{ reportId: p.startId as string | undefined }} />;
    case 'itemSaleDetail':
      return (
        <ItemSaleDetailWindow
          win={win}
          props={{
            initCode: p.initCode as number | undefined,
            initFrom: p.initFrom as string | undefined,
            initTo: p.initTo as string | undefined,
            initKind: p.initKind as 'all' | 'retail' | 'trade' | undefined,
          }}
        />
      );
    case 'userSummary':
      return <UserSaleSummaryWindow win={win} />;
    case 'returnReports':
      return (
        <ReturnReportsWindow
          win={win}
          props={{ startTab: (p.startTab as 'stock' | 'item' | 'bill') || 'stock' }}
        />
      );
    case 'soldItems':
      return (
        <SoldItemsReportsWindow
          win={win}
          props={{ mode: (p.startTab as 'max' | 'min' | 'unsold') || 'max' }}
        />
      );
    case 'recoverySheet':
      return <RecoverySheetWindow win={win} />;
    case 'outstandingReports':
      return <OutstandingReportsWindow win={win} props={{ reportId: p.startId as string | undefined }} />;
    case 'custLedger':
      return <CustomerLedgerWindow win={win} props={{ custKey: (p.initKey || p.custKey) as string | undefined }} />;
    case 'customerReports':
      return (
        <CustomerDetailReportsWindow
          win={win}
          props={{
            startId:
              (p.startId as 'bills' | 'receipt' | 'debit' | 'credit' | 'one' | 'company') ||
              'bills',
          }}
        />
      );
    case 'kitMaster':
      return <KitMasterWindow win={win} />;
    case 'syllabus':
      return <SchoolSyllabusWindow win={win} />;
    case 'supplierVoucher':
      return (
        <SupplierVoucherWindow
          win={win}
          props={{ kind: (p.kind as 'payment' | 'debit' | 'credit') || 'payment' }}
        />
      );
    case 'suppliers':
      return <SuppliersWindow win={win} />;
    case 'supplierForm':
      return (
        <SupplierFormWindow
          win={win}
          props={{
            supKey: p.supKey as string | null | undefined,
            onSaved: p.onSaved as ((key: string) => void) | undefined,
          }}
        />
      );
    case 'cities':
      return <CitiesWindow win={win} />;
    case 'supplierLedger':
      return <SupplierLedgerWindow win={win} props={{ supKey: (p.initKey || p.supKey) as string | undefined }} />;
    case 'purchaseRegister':
      return <PurchaseRegisterWindow win={win} />;
    case 'purchaseReports':
      return (
        <PurchaseReportsWindow
          win={win}
          props={{ reportIdx: Math.max(0, (Number(p.startNo) || 1) - 1) }}
        />
      );
    case 'aiPurchaseBill':
      return <AiPurchaseBillWindow win={win} />;
    case 'itemList':
      return <ItemListWindow win={win} props={{ listKind: p.initialList as string | undefined }} />;
    case 'itemForm':
      return <ItemFormWindow win={win} props={{ editCode: (p.editCode as number | null) ?? null }} />;
    case 'stockPosition':
      return (
        <StockPositionWindow
          win={win}
          props={{
            filter: p.startMode as string | undefined,
            value: Boolean(p.startValue),
          }}
        />
      );
    case 'stockAdj':
      return (
        <StockAdjustmentWindow
          win={win}
          props={{ adjType: (p.type as 'in' | 'out' | 'audit') || 'in' }}
        />
      );
    case 'adjReport':
      return (
        <StockAdjReportWindow
          win={win}
          props={{ adjType: (p.type as 'in' | 'out' | 'audit') || 'in' }}
        />
      );
    case 'whEntry':
      return <WarehouseEntryWindow win={win} props={{ whType: (p.type as 'in' | 'out') || 'in' }} />;
    case 'whStock':
      return <WarehouseStockWindow win={win} />;
    case 'whRegister':
      return <WarehouseRegisterWindow win={win} />;
    case 'orderBook':
      return <OrderBookWindow win={win} />;
    case 'orderList':
      return <OrderListWindow win={win} />;
    case 'cashRec':
      return <CashRecWorkerWindow win={win} />;
    case 'barcodeLabels':
      return (
        <BarcodeLabelsWindow
          win={win}
          props={{ layout: (p.layout as 'one' | 'two' | 'three' | 'sheet') || 'one' }}
        />
      );
    case 'itemMovement':
      return <ItemMovementWindow win={win} props={{ initCode: p.initCode as number | undefined }} />;
    case 'printerSettings':
      return <PrinterSettingsWindow win={win} />;
    case 'usersRights':
      return <UsersRightsWindow win={win} />;
    case 'accountsLedger':
      return <AccountsLedgerWindow win={win} />;
    case 'about':
      return <AboutWindow win={win} />;
    case 'docViewer':
      return <DocViewerWindow win={win} props={p as unknown as DocViewerProps} />;
    default:
      return (
        <PlaceholderWindow
          win={win}
          title={p.title as string | undefined}
          crumb={p.crumb as string | undefined}
        />
      );
  }
}

export const WindowManager: React.FC = () => {
  const { windows, activeWinId, items, customers, lists } = usePos();

  const salesmenOpts = useMemo(
    () => [COUNTER_BOOKED_BY, ...lists.salesman],
    [lists.salesman],
  );

  return (
    <>
      {windows.map((w) => (
        <WindowFrame key={w.id} win={w} isActive={w.id === activeWinId}>
          {renderWindowBody(w)}
        </WindowFrame>
      ))}
      <datalist id="dl-salesman">
        {salesmenOpts.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <datalist id="dl-customers">
        {customers.map((c) => (
          <option key={c.key} value={c.name} />
        ))}
      </datalist>
      <datalist id="dl-items">
        {items.slice(0, 400).map((it) => (
          <option key={it.code} value={`${it.code} ${it.itemName}`} />
        ))}
      </datalist>
    </>
  );
};
