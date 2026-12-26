import { BILL_HEADER_IMG } from '../assets/embedded';
import { STORE } from '../constants/storeConfig';
import {
  Bill,
  BillLine,
  BillPayment,
  Customer,
  CustReceipt,
  Item,
  Purchase,
  Supplier,
  SupplierVoucher,
} from '../types/pos';
import { barcodeSVG } from './barcode';
import { custKey, esc, fmtDate, fmtM, fmtN, fmtQty, inWords, numStr, round2, timeOf, toNum } from './format';
import {
  CASH_KEY,
  computeCustomerEntries,
  dayNoOf,
  retailCust,
  showsBalance,
} from './posCalculations';

const URDU_RE = /[\u0600-\u06FF]/;

export const BAL_CSS =
  '.bal{margin-top:4px;padding:2px 4px;border-top:2px solid #000;border-bottom:2px solid #000}.bal .rw{display:flex;justify-content:space-between;gap:6px;font-size:14px;white-space:nowrap}' +
  '.bal .tb2{margin-top:2px;padding-top:2px;border-top:1px solid #000;font-size:17px}';

export interface BillTemplateCtx {
  items: Item[];
  bills: Bill[];
  customers: Customer[];
  billPays: BillPayment[];
  receipts: CustReceipt[];
  custNotes: CustReceipt[];
  curUserName: string;
}

export function prevBalanceOf(b: Bill, ctx: BillTemplateCtx): number {
  if (b.prevBalance != null || b.kind === 'trade') return round2(+b.prevBalance! || 0);
  const k = retailCust(b);
  const c = ctx.customers.find((x) => x.key === k);
  let bal = toNum(c && c.opening) || 0;
  for (const e of computeCustomerEntries(k, ctx.bills, ctx.billPays, ctx.receipts, ctx.custNotes)) {
    if (e.bill && e.bill.no === b.no) break;
    bal += e.dr - e.cr;
  }
  return round2(bal);
}

function billItemName(l: BillLine, items: Item[]): string {
  const it = l.code != null ? items.find((x) => x.code === +l.code) : null;
  const d = it && it.printDesc ? String(it.printDesc).trim() : '';
  if (d && URDU_RE.test(d)) {
    return (
      '<span dir="rtl" lang="ur" style="font-family:\'Jameel Noori Nastaleeq\',\'Noori Nastaleeq\',\'Noto Nastaliq Urdu\',\'Urdu Typesetting\',serif;font-size:1.3em;line-height:1.7;display:inline-block">' +
      esc(d) +
      '</span>'
    );
  }
  return esc(l.name);
}

function rowSize(b: Bill): number {
  const n = Math.max(
    0,
    ...b.lines.map(
      (l) =>
        (
          fmtQty(l.qty) +
          ' x' +
          fmtN(l.rate) +
          fmtN(l.printRate) +
          (l.disc ? numStr(l.disc) + '%' : '') +
          fmtN(l.net)
        ).length
    )
  );
  return n <= 25 ? 16 : n <= 29 ? 14 : n <= 33 ? 13 : 12;
}

function balanceBox(b: Bill, ctx: BillTemplateCtx): string {
  if (!showsBalance(b, ctx.customers)) return '<div class="hr"></div>';
  const prev = prevBalanceOf(b, ctx);
  const after = round2(prev + (b.isReturn ? -b.net : b.net));
  const rw = (t: string, v: string) =>
    '<div class="rw"><span>' + t + '</span><span>' + v + '</span></div>';
  return (
    '<div class="bal">' +
    rw('Previous Balance', fmtN(prev)) +
    rw(b.isReturn ? 'This Return' : 'This Bill', (b.isReturn ? '-' : '') + fmtN(b.net)) +
    '<div class="rw tb2"><span>Total Balance</span><span>' +
    fmtN(after) +
    '</span></div></div>'
  );
}

export function retailReceiptHTML(b: Bill, ctx: BillTemplateCtx): string {
  const rows = b.lines
    .map(
      (l) =>
        '<tr><td colspan="5" class="nm">' +
        billItemName(l, ctx.items) +
        '</td></tr>' +
        '<tr class="ln"><td class="q">' +
        fmtQty(l.qty) +
        ' x</td><td class="r">' +
        fmtN(l.rate) +
        '</td><td class="r">' +
        fmtN(l.printRate) +
        '</td>' +
        '<td class="r">' +
        (l.disc ? numStr(l.disc) + '%' : '') +
        '</td><td class="r">' +
        fmtN(l.net) +
        '</td></tr>' +
        '<tr><td colspan="5"><div class="dot"></div></td></tr>'
    )
    .join('');
  const prTotal = round2(
    b.lines.reduce((s, l) => s + (+l.printRate! || 0) * (+l.qty || 0), 0)
  );
  const dp = String(b.date || '').split('-');
  const dshort = dp.length === 3 ? dp[2] + '-' + dp[1] + '-' + dp[0].slice(-2) : '';
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Bill ' +
    b.no +
    '</title><style>' +
    '@page{size:80mm auto;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    'html{padding:0}body{width:66mm;margin:0 auto;padding:2mm 0;overflow:hidden;font-family:"Times New Roman",Times,serif;font-size:13px;font-weight:700;color:#000}' +
    'img.hdr{display:block;width:100%;height:auto;margin:0 0 3px}.c{text-align:center}.r{text-align:right}' +
    '.ph{margin:2px 0;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;white-space:nowrap}' +
    '.hr{margin:4px 0;border-top:1.5px solid #000}.dot{margin:2px 0;border-top:1.5px dotted #000}' +
    '.ttl{margin:4px 0;text-align:center;font-size:17px}' +
    '.top{display:flex;justify-content:space-between;align-items:center}.no{font-size:18px;line-height:1}.no2{margin-left:12px;font-size:14px;line-height:1}.dt{font-size:12px;white-space:nowrap}.tb{padding-right:14mm;font-size:14px;white-space:nowrap}.dn{font-size:11px;font-weight:normal}' +
    '.sold{display:flex;justify-content:space-between;margin-top:3px}' +
    'table{width:100%;border-collapse:collapse}thead{display:table-row-group}td,th{padding:1px 0;vertical-align:top}th{font-size:12px;white-space:nowrap}th.r,td.r{text-align:right}' +
    'th.l{text-align:left}td.nm{font-size:13px;font-weight:700}td.q{padding-left:12px}tr.ln td{font-size:' +
    rowSize(b) +
    'px;font-weight:700;white-space:nowrap}' +
    '.pt{display:flex;justify-content:space-between;margin-top:2px;padding-left:40%}.net{display:flex;justify-content:space-between;align-items:baseline;font-size:19px}' +
    '.bc{margin:6px 0 2px;line-height:0}.bc svg{width:75%;height:48px}' +
    BAL_CSS +
    '.ft{display:flex;justify-content:space-between;margin-top:6px;font-size:12px}.note{margin-top:3px;font-size:10px;font-weight:700;white-space:nowrap;letter-spacing:-0.2px}' +
    '</style></head><body>' +
    '<img class="hdr" src="' +
    BILL_HEADER_IMG +
    '" alt="' +
    esc(STORE.name) +
    '">' +
    '<div class="ph">Ph#: ' +
    esc(STORE.phone) +
    '</div><div class="hr"></div>' +
    '<div class="ttl">' +
    (b.isReturn ? 'Retail Sale Return' : 'Retail Sale Bill') +
    '</div>' +
    '<div class="top"><div style="white-space:nowrap"><span class="no">' +
    dayNoOf(b, ctx.bills) +
    '</span></div>' +
    '<div class="dt">Date: ' +
    dshort +
    '&nbsp; ' +
    timeOf(b) +
    '</div></div>' +
    '<div class="sold"><div>Sold To: ' +
    esc(b.name) +
    '</div><div class="tb">' +
    b.no +
    '</div></div>' +
    (b.ref ? '<div>Ref#: ' + esc(b.ref) + '</div>' : '') +
    (b.saleType && b.saleType !== 'Counter Sale'
      ? '<div>Payment: ' + esc(b.saleType) + '</div>'
      : '') +
    '<div class="hr"></div>' +
    '<table><thead><tr><th class="l" colspan="5">Item Name</th></tr><tr><th class="l">Qty x</th><th class="r">Sold Rate</th><th class="r">Print Rate</th><th class="r">Disc%</th><th class="r">Total</th></tr></thead>' +
    '<tbody><tr><td colspan="5"><div class="hr"></div></td></tr>' +
    rows +
    '</tbody></table>' +
    '<div class="pt"><span>Print Rate Total:</span><span>' +
    fmtN(prTotal) +
    '</span></div><div class="hr"></div>' +
    (b.lineDisc
      ? '<div class="pt"><span>Discount:</span><span>-' +
        fmtN(b.lineDisc) +
        '</span></div>'
      : '') +
    (b.lessAmt
      ? '<div class="pt"><span>Less' +
        (b.lessPct ? ' (' + numStr(round2(b.lessPct)) + '%)' : '') +
        ':</span><span>-' +
        fmtN(b.lessAmt) +
        '</span></div>'
      : '') +
    '<div class="top"><span>Items (' +
    b.lines.length +
    ' ) &nbsp; Qty: ' +
    fmtQty(b.totalQty) +
    '</span></div>' +
    '<div class="net"><span>' +
    (b.isReturn ? 'Refund' : 'Net Payable') +
    '</span><span>' +
    fmtN(b.net) +
    '</span></div><div class="hr"></div>' +
    '<div class="bc c">' +
    barcodeSVG(b.no) +
    '</div>' +
    balanceBox(b, ctx) +
    '<div class="ft"><span>Sold by: ' +
    esc(b.soldBy || ctx.curUserName) +
    '</span><span>Thank You</span></div>' +
    '<div class="note">Note: Imported items are not returnable/changable</div>' +
    '</body></html>'
  );
}

export function tradeInvoiceHTML(b: Bill, ctx: BillTemplateCtx): string {
  const rows = b.lines
    .map(
      (l) =>
        '<tr><td colspan="5" class="nm">' +
        billItemName(l, ctx.items) +
        '</td></tr>' +
        '<tr class="ln"><td class="q">' +
        fmtQty(l.qty) +
        ' x</td><td class="r">' +
        fmtN(l.rate) +
        '</td><td class="r">' +
        fmtN(l.printRate) +
        '</td>' +
        '<td class="r">' +
        (l.disc ? numStr(l.disc) + '%' : '') +
        '</td><td class="r">' +
        fmtN(l.net) +
        '</td></tr>' +
        '<tr><td colspan="5"><div class="dot"></div></td></tr>'
    )
    .join('');
  const prTotal = round2(
    b.lines.reduce((s, l) => s + (+l.printRate! || 0) * (+l.qty || 0), 0)
  );
  const dp = String(b.date || '').split('-');
  const dshort = dp.length === 3 ? dp[2] + '-' + dp[1] + '-' + dp[0].slice(-2) : '';
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Invoice ' +
    b.no +
    '</title><style>' +
    '@page{size:80mm auto;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    'html{padding:0}body{width:66mm;margin:0 auto;padding:2mm 0;overflow:hidden;font-family:"Times New Roman",Times,serif;font-size:13px;font-weight:700;color:#000}' +
    'img.hdr{display:block;width:100%;height:auto;margin:0 0 3px}.c{text-align:center}.r{text-align:right}' +
    '.ph{margin:2px 0;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:700;white-space:nowrap}' +
    '.hr{margin:4px 0;border-top:1.5px solid #000}.dot{margin:2px 0;border-top:1.5px dotted #000}' +
    '.ttl{margin:4px 0;text-align:center;font-size:17px}' +
    '.top{display:flex;justify-content:space-between;align-items:center}.no{font-size:18px;line-height:1}.dt{font-size:12px;white-space:nowrap}' +
    '.sold{display:flex;justify-content:space-between;margin-top:3px}.tb{padding-right:14mm;font-size:14px;white-space:nowrap}' +
    'table{width:100%;border-collapse:collapse}thead{display:table-row-group}td,th{padding:1px 0;vertical-align:top}th{font-size:12px;white-space:nowrap}th.r,td.r{text-align:right}' +
    'th.l{text-align:left}td.nm{font-size:13px;font-weight:700}td.q{padding-left:12px}tr.ln td{font-size:' +
    rowSize(b) +
    'px;font-weight:400;white-space:nowrap}' +
    '.pt{display:flex;justify-content:space-between;margin-top:2px;padding-left:40%}.net{display:flex;justify-content:space-between;align-items:baseline;font-size:19px}' +
    '.bc{margin:6px 0 2px;line-height:0}.bc svg{width:75%;height:48px}' +
    BAL_CSS +
    '.ft{display:flex;justify-content:space-between;margin-top:6px;font-size:12px}.note{margin-top:3px;font-size:10px;font-weight:700;white-space:nowrap;letter-spacing:-0.2px}' +
    '</style></head><body>' +
    '<img class="hdr" src="' +
    BILL_HEADER_IMG +
    '" alt="' +
    esc(STORE.name) +
    '">' +
    '<div class="ph">Ph#: ' +
    esc(STORE.phone) +
    '</div><div class="hr"></div>' +
    '<div class="ttl">' +
    (b.isReturn ? 'Whole Sale Return' : 'Whole Sale Bill') +
    '</div>' +
    '<div class="top"><div><span class="no">' +
    dayNoOf(b, ctx.bills) +
    '</span></div><div class="dt">Date: ' +
    dshort +
    '&nbsp; ' +
    timeOf(b) +
    '</div></div>' +
    '<div class="sold"><div>Sold To: ' +
    esc(b.customer) +
    '</div><div class="tb">' +
    b.no +
    '</div></div>' +
    (b.bookedBy ? '<div>Salesmen: ' + esc(b.bookedBy) + '</div>' : '') +
    (b.note ? '<div>Note: ' + esc(b.note) + '</div>' : '') +
    '<div class="hr"></div>' +
    '<table><thead><tr><th class="l" colspan="5">Item Name</th></tr><tr><th class="l">Qty x</th><th class="r">Sold Rate</th><th class="r">Print Rate</th><th class="r">Disc%</th><th class="r">Total</th></tr></thead>' +
    '<tbody><tr><td colspan="5"><div class="hr"></div></td></tr>' +
    rows +
    '</tbody></table>' +
    '<div class="pt"><span>Print Rate Total:</span><span>' +
    fmtN(prTotal) +
    '</span></div><div class="hr"></div>' +
    (b.lineDisc
      ? '<div class="pt"><span>Discount:</span><span>-' +
        fmtN(b.lineDisc) +
        '</span></div>'
      : '') +
    (b.lessAmt
      ? '<div class="pt"><span>Less' +
        (b.lessPct ? ' (' + numStr(round2(b.lessPct)) + '%)' : '') +
        ':</span><span>-' +
        fmtN(b.lessAmt) +
        '</span></div>'
      : '') +
    '<div class="top"><span>Items (' +
    b.lines.length +
    ' ) &nbsp; Qty: ' +
    fmtQty(b.totalQty) +
    '</span></div>' +
    '<div class="net"><span>' +
    (b.isReturn ? 'Refund' : 'Net Payable') +
    '</span><span>' +
    fmtN(b.net) +
    '</span></div><div class="hr"></div>' +
    '<div class="bc c">' +
    barcodeSVG(b.no) +
    '</div>' +
    balanceBox(b, ctx) +
    '<div class="ft"><span>Sold by: ' +
    esc(b.soldBy || ctx.curUserName) +
    '</span><span>Thank You</span></div>' +
    '<div class="note">Note: Imported items are not returnable/changable</div>' +
    '</body></html>'
  );
}

export const billHTML = (b: Bill, ctx: BillTemplateCtx): string =>
  b.kind === 'trade' ? tradeInvoiceHTML(b, ctx) : retailReceiptHTML(b, ctx);

export function tokenHTML(b: Bill, curUserName: string): string {
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Token ' +
    b.no +
    '</title><style>' +
    '@page{size:80mm auto;margin:3mm}body{width:72mm;margin:0 auto;font-family:Arial,Helvetica,sans-serif;font-size:13px;text-align:center;color:#000}' +
    'h1{margin:0;font-size:14px}.tk{font-size:12px}.nb{display:flex;align-items:center;justify-content:center;gap:8px;margin:2px 0}.no{font-size:24px;line-height:1;font-weight:bold}.hr{margin:3px 0;border-top:1px dashed #000}.nb svg{display:block;width:160px;height:34px}' +
    '</style></head><body><h1>' +
    esc(STORE.name) +
    '</h1><div class="hr"></div><div class="tk">TOKEN</div><div class="nb"><div class="no">' +
    b.no +
    '</div>' +
    barcodeSVG(b.no) +
    '</div>' +
    '<div>' +
    fmtDate(b.date, '/') +
    ' ' +
    timeOf(b) +
    '</div><div class="hr"></div>' +
    '<div>Items: ' +
    b.lines.length +
    ' &middot; Qty: ' +
    fmtQty(b.totalQty) +
    ' &middot; <b>Sold by: ' +
    esc(b.soldBy || curUserName) +
    '</b></div>' +
    '<div style="margin-top:2px;font-size:18px;font-weight:bold">' +
    (b.isReturn ? 'Refund' : 'Payable') +
    ': ' +
    fmtN(b.net) +
    '</div></body></html>'
  );
}

export function a4BillHTML(b: Bill, dup: boolean, ctx: BillTemplateCtx): string {
  const T = b.kind === 'trade';
  const rows = b.lines
    .map(
      (l, i) =>
        '<tr><td class="c">' +
        (i + 1) +
        '</td><td class="c">' +
        esc(l.code == null ? '' : l.code) +
        '</td><td class="nm">' +
        billItemName(l, ctx.items) +
        '</td>' +
        '<td class="r">' +
        fmtQty(l.qty) +
        '</td><td class="r">' +
        fmtN(l.rate) +
        '</td><td class="r">' +
        fmtN(l.printRate) +
        '</td>' +
        '<td class="r">' +
        (l.disc ? numStr(l.disc) : '') +
        '</td><td class="r">' +
        fmtN(l.net) +
        '</td></tr>'
    )
    .join('');
  const prTotal = round2(
    b.lines.reduce((s, l) => s + (+l.printRate! || 0) * (+l.qty || 0), 0)
  );
  const showBal = showsBalance(b, ctx.customers);
  const prev = showBal ? prevBalanceOf(b, ctx) : 0;
  const after = round2(prev + (b.isReturn ? -b.net : b.net));
  const dp = String(b.date || '').split('-');
  const dshort = dp.length === 3 ? dp[2] + '/' + dp[1] + '/' + dp[0].slice(-2) : '';
  const title = T
    ? b.isReturn
      ? 'Whole Sale Return'
      : 'Whole Sale Bill'
    : b.isReturn
    ? 'Sale Return'
    : 'Sale Bill';
  const who = T ? b.customer : b.name;
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Bill ' +
    b.no +
    '</title><style>' +
    '@page{size:A4;margin:8mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    'html,body{margin:0;padding:0}body{font-family:"Times New Roman",Times,serif;font-size:13px;font-weight:400;color:#000}' +
    '.pg{display:block}.end{break-inside:avoid;page-break-inside:avoid;margin-top:6px}' +
    '.hd{position:relative;text-align:center}.hd img{display:block;width:auto;max-width:100%;height:15mm;margin:0 auto}' +
    '.dup{position:absolute;left:4%;bottom:4%;font:bold 14px Arial,Helvetica,sans-serif;text-decoration:underline;background:#fff;padding:0 5px}' +
    '.ph{margin:2px 0 3px;text-align:center;font:bold 12px Arial,Helvetica,sans-serif}' +
    '.ln{border-top:1.5px solid #000}' +
    '.tt{text-align:center;font-size:21px;font-style:italic;margin-top:4px}' +
    '.meta{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin-top:4px;font-size:13.5px}' +
    '.meta-l .r2{display:flex;align-items:baseline;gap:24px;margin-left:14px;font-size:14px}.meta-l .r2 b{font-size:15px}' +
    '.meta-l .r3{margin-top:4px;font-size:13.5px}' +
    '.meta-r{text-align:right;flex-shrink:0}.meta-r .no{font-size:18px;font-weight:700;line-height:1.15;margin-bottom:3px}' +
    'table.it{width:100%;border-collapse:collapse;margin-top:7px}' +
    'table.it th{padding:4px 5px;font-size:12.5px;font-weight:700;border-top:1px solid #000;border-bottom:1px solid #000;text-align:left;white-space:nowrap}' +
    'table.it td{padding:4px 5px;font-size:13px;vertical-align:top;font-variant-numeric:tabular-nums}table.it tbody tr{border-bottom:1.5px dotted #000}' +
    'table.it thead th:nth-child(1){width:5%}table.it thead th:nth-child(2){width:8%}table.it thead th:nth-child(4){width:6%}table.it thead th:nth-child(5){width:10%}table.it thead th:nth-child(6){width:10%}table.it thead th:nth-child(7){width:7%}table.it thead th:nth-child(8){width:13%}' +
    '.c{text-align:center}.r{text-align:right}table.it th.r{text-align:right}table.it th.c{text-align:center}td.nm{width:41%}' +
    'thead{display:table-header-group}tr{page-break-inside:avoid}' +
    '.tots{display:flex;justify-content:flex-end;align-items:baseline;margin-top:6px;gap:26px}' +
    '.tots .pt{font-size:14px;font-weight:700}.tots .net{font-size:22px;font-weight:700}' +
    '.sm{display:flex;justify-content:flex-end;gap:26px;font-size:13px;margin-top:2px}' +
    '.bal{display:flex;border:1.5px solid #000;margin-top:8px;font-size:14px}.bal>div{flex:1;padding:4px 8px}.bal>div+div{border-left:1.5px solid #000}' +
    '.bal .rw{display:flex;justify-content:space-between;gap:8px}' +
    '.ftr{display:flex;justify-content:space-between;align-items:flex-start;border-top:1px solid #000;margin-top:8px;padding-top:4px}' +
    '.terms{font-size:11px;line-height:1.35}.terms .h{font-weight:700;font-size:12px;text-decoration:underline}.terms .l{font-style:italic;font-weight:700}' +
    '.bc{padding:8px 24px 0 0;line-height:0}.bc svg{width:260px;height:50px}' +
    '.sig{display:flex;border:1px solid #000;margin-top:8px;height:34mm}.sig>div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;padding:0 14px 6px}' +
    '.sig>div+div{border-left:1px solid #000}.sig .ln2{width:100%;border-top:1px solid #000;margin-bottom:3px}.sig b{font-size:14px}' +
    '</style></head><body><div class="pg">' +
    '<div class="hd"><img src="' +
    BILL_HEADER_IMG +
    '" alt="' +
    esc(STORE.name) +
    '">' +
    (dup ? '<div class="dup">Duplicate</div>' : '') +
    '</div>' +
    '<div class="ph">Ph#: ' +
    esc(STORE.phone) +
    '</div><div class="ln"></div>' +
    '<div class="tt">' +
    title +
    '</div>' +
    '<div class="meta">' +
    '<div class="meta-l">' +
    '<div class="r2"><span><b>Bill#</b></span><span><b>' +
    dayNoOf(b, ctx.bills) +
    '</b></span><span>Date: ' +
    dshort +
    ' ' +
    timeOf(b) +
    '</span></div>' +
    '<div class="r3"><b>Sold To:</b> ' +
    esc(who) +
    (b.ref ? ' &nbsp; Ref#: ' + esc(b.ref) : '') +
    '</div>' +
    '</div>' +
    '<div class="meta-r">' +
    '<div class="no">' +
    b.no +
    '</div>' +
    '<div>' +
    (T && b.bookedBy ? 'Salesmen: ' + esc(b.bookedBy) + ' &nbsp; ' : '') +
    'Sold by: ' +
    esc(b.soldBy || ctx.curUserName) +
    '</div>' +
    '</div>' +
    '</div>' +
    (T && b.note
      ? '<div style="margin-top:4px;font-size:12px">Note: ' + esc(b.note) + '</div>'
      : '') +
    '<table class="it"><thead><tr><th class="c">Sr#</th><th class="c">Code</th><th>Item Description</th><th class="r">Qty</th><th class="r">Sold Rate</th><th class="r">Print Rate</th><th class="r">Disc%</th><th class="r">Total</th></tr></thead>' +
    '<tbody>' +
    rows +
    '</tbody></table>' +
    '<div class="end"><div class="tots"><span class="pt">Print Rate Total: ' +
    fmtN(prTotal) +
    '</span></div>' +
    (b.lineDisc
      ? '<div class="sm"><span>Discount:</span><span>-' +
        fmtN(b.lineDisc) +
        '</span></div>'
      : '') +
    (b.lessAmt
      ? '<div class="sm"><span>Less' +
        (b.lessPct ? ' (' + numStr(round2(b.lessPct)) + '%)' : '') +
        ':</span><span>-' +
        fmtN(b.lessAmt) +
        '</span></div>'
      : '') +
    '<div class="tots"><span style="font-size:13px">Items: ' +
    b.lines.length +
    ' &nbsp; Qty: ' +
    fmtQty(b.totalQty) +
    '</span><span class="net">' +
    (b.isReturn ? 'Refund' : 'Net Payable') +
    '&nbsp;&nbsp;' +
    fmtN(b.net) +
    '</span></div>' +
    (showBal
      ? '<div class="bal"><div><div class="rw"><span>Previous Balance</span><span>' +
        fmtN(prev) +
        '</span></div>' +
        '<div class="rw"><span>' +
        (b.isReturn ? 'This Return' : 'This Bill') +
        '</span><span>' +
        (b.isReturn ? '-' : '') +
        fmtN(b.net) +
        '</span></div></div>' +
        '<div style="display:flex;align-items:center"><div class="rw" style="width:100%;font-size:18px"><b>Total Balance</b><b>' +
        fmtN(after) +
        '</b></div></div></div>'
      : '') +
    '<div class="ftr"><div class="terms"><div class="h">Terms:</div>1. Imported items are not returnable/changable.<br>2. Leakage/Breakage claim is not acceptable after delivery.<br>' +
    '3. Stock will be supplied according to availability of stock.<br>4. Please check the stock quantity and values as per printed on invoice.<br>' +
    '<span class="l">5. For any calculation error in invoice please inform immediately.</span></div><div class="bc">' +
    barcodeSVG(b.no) +
    '</div></div>' +
    '<div class="sig"><div><div class="ln2"></div><b>Packed By</b></div><div><div class="ln2"></div><b>Checked By</b></div><div><div class="ln2"></div><b>Delivered By</b></div></div>' +
    '</div></div></body></html>'
  );
}

export function purchaseHTML(p: Purchase): string {
  const rows = p.lines
    .map(
      (l, i) =>
        '<tr><td class="c">' +
        (i + 1) +
        '</td><td>' +
        l.code +
        '</td><td>' +
        esc(l.name) +
        '</td>' +
        '<td class="r">' +
        fmtQty(l.ctn) +
        '</td><td class="r">' +
        fmtQty(l.pack) +
        '</td><td class="r">' +
        fmtQty(l.qty) +
        '</td>' +
        '<td class="r">' +
        fmtQty(l.bon) +
        '</td><td class="r">' +
        fmtN(l.rate) +
        '</td><td class="r">' +
        numStr(l.disc) +
        '%</td>' +
        '<td class="r">' +
        fmtN(l.discAmt) +
        '</td><td class="r">' +
        fmtN(l.net) +
        '</td></tr>'
    )
    .join('');
  const prev = +p.prevBalance! || 0;
  const after = round2(prev + (p.isReturn ? p.net : -p.net));
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Purchase ' +
    p.no +
    '</title><style>' +
    '@page{size:A4;margin:12mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    'body{margin:0;padding:10px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#000}' +
    '.head{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:8px;border-bottom:2px solid #000}' +
    'h1{margin:0 0 4px;font-family:"Times New Roman",serif;font-size:24px}.title{padding:4px 12px;font-size:16px;font-weight:bold;text-align:center;border:2px solid #000}' +
    '.meta{margin-top:6px;text-align:right;line-height:1.6}.info{display:grid;grid-template-columns:1fr 1fr;gap:3px 24px;margin-top:10px;line-height:1.5}' +
    'table.items{width:100%;margin-top:12px;border-collapse:collapse}.items th,.items td{padding:4px 5px;border:1px solid #000}.items th{background:#e6e6e6}' +
    '.c{text-align:center}.r{text-align:right}.wrap{display:flex;justify-content:space-between;gap:20px;margin-top:10px}' +
    '.tot{width:330px;border-collapse:collapse}.tot td{padding:4px 6px;border:1px solid #000}.tot .b td{font-size:14px;font-weight:bold}' +
    '.words{font-style:italic}.sign{display:flex;justify-content:space-between;margin-top:70px}.sign div{width:200px;padding-top:4px;text-align:center;border-top:1px solid #000}' +
    '</style></head><body>' +
    '<div class="head"><div><h1>' +
    esc(STORE.name) +
    '</h1><div>' +
    esc(STORE.address) +
    '</div><div>Ph#: ' +
    esc(STORE.phone) +
    '</div></div>' +
    '<div><div class="title">' +
    (p.isReturn ? 'PURCHASE RETURN' : 'PURCHASE INVOICE') +
    '</div>' +
    '<div class="meta">Purchase#: <b>' +
    p.no +
    '</b><br>Entry Date: ' +
    fmtDate(p.date, '/') +
    ' ' +
    (p.old ? '' : timeOf(p)) +
    '</div></div></div>' +
    '<div class="info"><div><b>Supplier:</b> ' +
    esc(p.supplier) +
    '</div><div><b>Invoice#:</b> ' +
    esc(p.invoiceNo) +
    '</div>' +
    '<div><b>Invoice Date:</b> ' +
    fmtDate(p.invoiceDate, '/') +
    '</div><div><b>Remarks:</b> ' +
    esc(p.remarks) +
    '</div></div>' +
    '<table class="items"><thead><tr><th>Sr#</th><th>Code</th><th>Product Name</th><th>Carton</th><th>Pack</th><th>Total Qty</th><th>Bon</th>' +
    '<th>Rate</th><th>Disc%</th><th>Discount</th><th>Net Value</th></tr></thead><tbody>' +
    rows +
    '</tbody></table>' +
    '<div class="wrap"><div style="flex:1">' +
    '<div class="words">' +
    esc(inWords(p.net)) +
    '</div>' +
    (p.old
      ? ''
      : '<table class="tot" style="margin-top:12px"><tr><td>Supplier Balance Before</td><td class="r">' +
        fmtN(prev) +
        '</td></tr>' +
        '<tr><td>' +
        (p.isReturn ? 'This Return' : 'This Purchase') +
        '</td><td class="r">' +
        (p.isReturn ? '' : '-') +
        fmtN(p.net) +
        '</td></tr>' +
        '<tr class="b"><td>Supplier Balance After</td><td class="r">' +
        fmtN(after) +
        '</td></tr></table>') +
    '</div><table class="tot">' +
    '<tr><td>Total Qty' +
    (p.totalBon ? ' (+' + fmtQty(p.totalBon) + ' bonus)' : '') +
    '</td><td class="r">' +
    fmtQty(p.totalQty) +
    '</td></tr>' +
    '<tr><td>Gross Amount</td><td class="r">' +
    fmtN(p.gross) +
    '</td></tr>' +
    '<tr><td>Discount</td><td class="r">' +
    fmtN(p.lineDisc) +
    '</td></tr>' +
    (p.lessAmt
      ? '<tr><td>Less' +
        (p.lessPct ? ' (' + numStr(p.lessPct) + '%)' : '') +
        '</td><td class="r">-' +
        fmtN(p.lessAmt) +
        '</td></tr>'
      : '') +
    (p.freight ? '<tr><td>Freight</td><td class="r">' + fmtN(p.freight) + '</td></tr>' : '') +
    (p.staxAmt
      ? '<tr><td>S.Tax' +
        (p.staxPct ? ' (' + numStr(p.staxPct) + '%)' : '') +
        '</td><td class="r">' +
        fmtN(p.staxAmt) +
        '</td></tr>'
      : '') +
    (p.adjust ? '<tr><td>Bill Adjustment</td><td class="r">' + fmtN(p.adjust) + '</td></tr>' : '') +
    '<tr class="b"><td>Net Payable</td><td class="r">' +
    fmtN(p.net) +
    '</td></tr></table></div>' +
    '<div class="sign"><div>Prepared By</div><div>Checked By</div></div>' +
    '</body></html>'
  );
}

export const VKIND = {
  payment: { win: 'Supplier Payment# ', doc: 'PAYMENT VOUCHER', short: 'PV', name: 'Payment voucher', title: 'Supplier Cash Payment', help: '' },
  debit: {
    win: 'Supplier Debit Note# ',
    title: 'Supplier Debit Note',
    doc: 'DEBIT NOTE',
    short: 'DN',
    name: 'Debit note',
    help: 'Debit Note reduces what we owe the supplier (claim, short supply, rate difference).',
  },
  credit: {
    win: 'Supplier Credit Note# ',
    title: 'Supplier Credit Note',
    doc: 'CREDIT NOTE',
    short: 'CN',
    name: 'Credit note',
    help: 'Credit Note adds to what we owe the supplier (extra charges, correction).',
  },
};

export function paymentHTML(v: SupplierVoucher): string {
  const k = v.kind || 'payment';
  const rows = v.lines
    .map(
      (l, i) =>
        '<tr><td class="c">' +
        (i + 1) +
        '</td><td>' +
        esc(l.supplier) +
        '</td><td>' +
        esc(l.city) +
        '</td><td>' +
        esc(l.desc) +
        '</td><td class="r">' +
        fmtM(l.amount) +
        '</td></tr>'
    )
    .join('');
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Payment ' +
    v.no +
    '</title><style>' +
    '@page{size:A5 landscape;margin:8mm}*{box-sizing:border-box}body{margin:0;padding:8px;font-family:Arial,Helvetica,sans-serif;font-size:12px}' +
    '.head{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:6px}h1{margin:0;font-family:"Times New Roman",serif;font-size:20px}' +
    '.title{padding:3px 10px;font-weight:bold;border:2px solid #000}table{width:100%;margin-top:10px;border-collapse:collapse}th,td{padding:4px 5px;border:1px solid #000}' +
    'th{background:#e6e6e6;-webkit-print-color-adjust:exact;print-color-adjust:exact}.c{text-align:center}.r{text-align:right}' +
    '.sign{display:flex;justify-content:space-between;margin-top:50px}.sign div{width:180px;padding-top:4px;text-align:center;border-top:1px solid #000}' +
    '</style></head><body><div class="head"><div><h1>' +
    esc(STORE.name) +
    '</h1><div>' +
    esc(STORE.address) +
    '  ·  Ph#: ' +
    esc(STORE.phone) +
    '</div></div>' +
    '<div style="text-align:right"><div class="title">' +
    VKIND[k].doc +
    '</div><div style="margin-top:5px">' +
    VKIND[k].short +
    '#: <b>' +
    v.no +
    '</b>  ·  ' +
    fmtDate(v.date, '/') +
    '</div><div>' +
    (k === 'payment' ? 'Mode: ' + esc(v.mode || 'Cash') : '') +
    (v.ref ? (k === 'payment' ? '  ·  ' : '') + 'Ref#: ' + esc(v.ref) : '') +
    '</div></div></div>' +
    '<table><thead><tr><th>Sr#</th><th>Supplier Name</th><th>City</th><th>Description</th><th>Amount</th></tr></thead><tbody>' +
    rows +
    '<tr><td colspan="4" class="r"><b>Total Amount</b></td><td class="r"><b>' +
    fmtM(v.total) +
    '</b></td></tr></tbody></table>' +
    '<div style="margin-top:8px;font-style:italic">' +
    esc(inWords(v.total)) +
    '</div>' +
    '<div class="sign"><div>Prepared By</div><div>Approved By</div><div>Received By</div></div></body></html>'
  );
}

export const CVK = {
  receipt: {
    win: 'Customer Cash Receipts# ',
    title: 'Customer Cash Receipts',
    doc: 'CASH RECEIPT',
    short: 'Receipt',
    name: 'Receipt',
    view: 'Cash Receipt # ',
    bar: 'Cash receipt',
    sign: 'Received By',
    help: '',
  },
  debit: {
    win: 'Customer Debit Note# ',
    title: 'Customer Debit Note',
    doc: 'DEBIT NOTE',
    short: 'DN',
    name: 'Debit note',
    view: 'Customer Debit Note # ',
    bar: 'Customer debit note',
    sign: 'Prepared By',
    help: 'Debit Note adds to what the customer owes us (old balance, rate difference, extra charges).',
  },
  credit: {
    win: 'Customer Credit Note# ',
    title: 'Customer Credit Note',
    doc: 'CREDIT NOTE',
    short: 'CN',
    name: 'Credit note',
    view: 'Customer Credit Note # ',
    bar: 'Customer credit note',
    sign: 'Prepared By',
    help: 'Credit Note reduces what the customer owes us (claim, discount, correction).',
  },
};

export function receiptHTML(v: CustReceipt): string {
  const k = v.kind || 'receipt';
  const cv = CVK[k];
  const rows = v.lines
    .map(
      (l, i) =>
        '<tr><td class="c">' +
        (i + 1) +
        '</td><td>' +
        esc(l.name) +
        '</td><td>' +
        esc(l.town) +
        '</td><td>' +
        esc(l.desc) +
        '</td><td class="r">' +
        fmtM(l.amount) +
        '</td></tr>'
    )
    .join('');
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' +
    cv.name +
    ' ' +
    v.no +
    '</title><style>' +
    '@page{size:A5 landscape;margin:8mm}*{box-sizing:border-box}body{margin:0;padding:8px;font-family:Arial,Helvetica,sans-serif;font-size:12px}' +
    '.head{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:6px}h1{margin:0;font-family:"Times New Roman",serif;font-size:20px}' +
    '.title{padding:3px 10px;font-weight:bold;border:2px solid #000}table{width:100%;margin-top:10px;border-collapse:collapse}th,td{padding:4px 5px;border:1px solid #000}' +
    'th{background:#e6e6e6;-webkit-print-color-adjust:exact;print-color-adjust:exact}.c{text-align:center}.r{text-align:right}' +
    '.sign{display:flex;justify-content:space-between;margin-top:50px}.sign div{width:180px;padding-top:4px;text-align:center;border-top:1px solid #000}' +
    '</style></head><body><div class="head"><div><h1>' +
    esc(STORE.name) +
    '</h1><div>' +
    esc(STORE.address) +
    '  ·  Ph#: ' +
    esc(STORE.phone) +
    '</div></div>' +
    '<div style="text-align:right"><div class="title">' +
    cv.doc +
    '</div><div style="margin-top:5px">' +
    cv.short +
    '#: <b>' +
    v.no +
    '</b>  ·  ' +
    fmtDate(v.date, '/') +
    '</div><div>' +
    (v.ref ? 'Ref#: ' + esc(v.ref) : '') +
    '</div></div></div>' +
    '<table><thead><tr><th>Sr#</th><th>Customer Name</th><th>Town</th><th>Description</th><th>Amount</th></tr></thead><tbody>' +
    rows +
    '<tr><td colspan="4" class="r"><b>Total Amount</b></td><td class="r"><b>' +
    fmtM(v.total) +
    '</b></td></tr></tbody></table>' +
    '<div style="margin-top:8px;font-style:italic">' +
    esc(inWords(v.total)) +
    '</div>' +
    '<div class="sign"><div>' +
    cv.sign +
    ': ' +
    esc(v.by || '') +
    '</div><div>Customer Signature</div></div></body></html>'
  );
}

export function paySlipHTML(b: Bill, p: BillPayment): string {
  const cust = b.kind === 'trade' ? b.customer : b.name;
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Payment ' +
    b.no +
    '</title><style>' +
    '@page{size:80mm auto;margin:3mm}body{width:72mm;margin:0 auto;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#000}' +
    'h1{margin:0;font-size:15px;text-align:center}.c{text-align:center}.hr{margin:6px 0;border-top:1px dashed #000}' +
    '.r{display:flex;justify-content:space-between;margin:4px 0}.big{font-size:18px;font-weight:bold}' +
    '.no{margin:2px 0;font-size:34px;font-weight:bold;text-align:center}.stamp{margin:8px auto 4px;padding:3px 0;width:55%;text-align:center;font-size:20px;font-weight:bold;border:2px solid #000}' +
    '</style></head><body><h1>' +
    esc(STORE.name) +
    '</h1><div class="c">' +
    esc(STORE.address) +
    '</div><div class="hr"></div>' +
    '<div class="c"><b>PAYMENT RECEIPT</b></div><div class="c">Bill / Token #</div><div class="no">' +
    b.no +
    '</div>' +
    '<div class="c">' +
    fmtDate(p.date, '/') +
    ' ' +
    timeOf(p) +
    '</div><div class="hr"></div>' +
    (cust ? '<div class="r"><span>Customer</span><span>' + esc(cust) + '</span></div>' : '') +
    '<div class="r"><span>Items</span><span>' +
    b.lines.length +
    ' &middot; Qty ' +
    fmtQty(b.totalQty) +
    '</span></div><div class="hr"></div>' +
    '<div class="r big"><span>Bill Amount</span><span>' +
    fmtN(p.amount) +
    '</span></div>' +
    '<div class="r big"><span>Cash Received</span><span>' +
    fmtN(p.cash) +
    '</span></div>' +
    '<div class="r"><span>Change Returned</span><span>' +
    fmtN(p.change) +
    '</span></div><div class="hr"></div>' +
    '<div class="stamp">PAID</div><div class="r"><span>Cashier: ' +
    esc(p.cashier) +
    '</span><span>Thank You</span></div></body></html>'
  );
}

export function oldItemNamesMap(items: Item[], suppliers: Supplier[]): (code: number) => string {
  const m = new Map<number, string>();
  items.forEach((it) => m.set(+it.code, it.itemName));
  suppliers.forEach((x) => {
    const names = (x as unknown as { itemNames?: Record<string, string> }).itemNames;
    if (names) {
      Object.entries(names).forEach(([k, v]) => {
        if (!m.has(+k)) m.set(+k, v);
      });
    }
  });
  return (code: number) => m.get(+code) || '#' + code;
}

export function oldPurchase(
  x: Supplier,
  h: NonNullable<Supplier['history']>[number],
  nameFn: (code: number) => string
): Purchase {
  const lines = (h[6] || []).map((l) => ({
    code: l[0],
    name: nameFn(l[0]),
    qty: l[1],
    bon: l[2],
    rate: l[3],
    disc: l[4],
    discAmt: round2(l[1] * l[3] - l[5]),
    net: l[5],
  }));
  const sum = (k: 'discAmt' | 'net' | 'qty' | 'bon') =>
    round2(lines.reduce((a, l) => a + (+l[k]! || 0), 0));
  const ret = h[1] === 'F';
  const net = ret ? h[4] : h[5];
  const gross = round2(lines.reduce((a, l) => a + l.qty * l.rate, 0));
  return {
    old: true,
    no: (ret ? ('R-' + h[2]) : h[2]) as unknown as number,
    isReturn: ret,
    date: h[0],
    invoiceDate: h[0],
    supplier: x.name,
    supplierKey: x.key,
    invoiceNo: h[7] || '',
    remarks: h[3],
    lines,
    net,
    gross: lines.length ? gross : net,
    lineDisc: sum('discAmt'),
    adjust: lines.length ? round2(net - sum('net')) : 0,
    totalQty: sum('qty'),
    totalBon: sum('bon'),
  };
}
