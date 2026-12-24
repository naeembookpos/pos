import { STORE } from '../constants/storeConfig';
import { esc } from './format';

export function csvCell(v: unknown): string {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function downloadCsv(filename: string, rows: unknown[][]): void {
  const csv = rows.map((l) => l.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export interface ReportHtmlOptions {
  title: string;
  heading: string;
  subline?: string;
  theadHtml: string;
  tbodyHtml: string;
  tfootHtml?: string;
  footerHtml?: string;
  landscape?: boolean;
  extraCss?: string;
}

export function buildReportHtml(opts: ReportHtmlOptions): string {
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' +
    esc(opts.title) +
    '</title><style>' +
    '@page{size:A4' +
    (opts.landscape ? ' landscape' : '') +
    ';margin:9mm}' +
    '*{-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    'body{font-family:Arial,Helvetica,sans-serif;font-size:10.5px;color:#000}' +
    'h1{margin:0;font-size:17px}h2{margin:2px 0 4px;font-size:14px}.f{margin-bottom:6px;color:#333}' +
    'table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{page-break-inside:avoid}' +
    'th,td{padding:3px 4px;border:1px solid #000;text-align:left}th{background:#e6e6e6}.n{text-align:right}.c{text-align:center}' +
    '.r-hdr td{background:#eef3fb;font-weight:bold}.r-sub td{background:#f3f3f3;font-weight:bold}' +
    '.neg{color:#b00000}.pos{color:#1b6e1b}tfoot td{font-weight:bold;background:#e6e6e6}' +
    (opts.extraCss || '') +
    '</style></head><body>' +
    '<h1>' +
    esc(STORE.name) +
    '</h1><h2>' +
    esc(opts.heading) +
    '</h2>' +
    (opts.subline ? '<div class="f">' + esc(opts.subline) + '</div>' : '') +
    '<table><thead>' +
    opts.theadHtml +
    '</thead><tbody>' +
    opts.tbodyHtml +
    '</tbody>' +
    (opts.tfootHtml ? '<tfoot>' + opts.tfootHtml + '</tfoot>' : '') +
    '</table>' +
    (opts.footerHtml ? '<div class="f" style="margin-top:6px;font-weight:bold">' + opts.footerHtml + '</div>' : '') +
    '</body></html>'
  );
}
