import { STORE } from '../constants/storeConfig';
import { Item, LabelSizeConfig, PrinterSettings } from '../types/pos';
import { cleanText, esc, round2, toNum } from './format';

export const C128 = [
  '11011001100', '11001101100', '11001100110', '10010011000', '10010001100', '10001001100',
  '10011001000', '10011000100', '10001100100', '11001001000', '11001000100', '11000100100',
  '10110011100', '10011011100', '10011001110', '10111001100', '10011101100', '10011100110',
  '11001110010', '11001011100', '11001001110', '11011100100', '11001110100', '11101101110',
  '11101001100', '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
  '11011011000', '11011000110', '11000110110', '10100011000', '10001011000', '10001000110',
  '10110001000', '10001101000', '10001100010', '11010001000', '11000101000', '11000100010',
  '10110111000', '10110001110', '10001101110', '10111011000', '10111000110', '10001110110',
  '11101110110', '11010001110', '11000101110', '11011101000', '11011100010', '11011101110',
  '11101011000', '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
  '11101111010', '11001000010', '11110001010', '10100110000', '10100001100', '10010110000',
  '10010000110', '10000101100', '10000100110', '10110010000', '10110000100', '10011010000',
  '10011000010', '10000110100', '10000110010', '11000010010', '11001010000', '11110111010',
  '11000010100', '10001111010', '10100111100', '10010111100', '10010011110', '10111100100',
  '10011110100', '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
  '11011110110', '11110110110', '10101111000', '10100011110', '10001011110', '10111101000',
  '10111100010', '11110101000', '11110100010', '10111011110', '10111101110', '11101011110',
  '11110101110', '11010000100', '11010010000', '11010011100',
];

export function barcodeSVG(digits: string | number): string {
  const d = String(digits).replace(/\D/g, '');
  if (!d) return '';
  const codes = [104];
  for (let i = 0; i < d.length; i++) codes.push(d.charCodeAt(i) - 32);
  let sum = codes[0];
  for (let i = 1; i < codes.length; i++) sum += codes[i] * i;
  codes.push(sum % 103);
  const bits = codes.map((c) => C128[c]).join('') + '1100011101011';
  const x = 10;
  let rects = '';
  for (let i = 0; i < bits.length; ) {
    let j = i;
    while (j < bits.length && bits[j] === bits[i]) j++;
    if (bits[i] === '1') rects += '<rect x="' + (x + i) + '" y="0" width="' + (j - i) + '" height="60"/>';
    i = j;
  }
  const w = bits.length + 20;
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' 60" preserveAspectRatio="none" width="' +
    Math.round(w * 2) + '" height="50" shape-rendering="crispEdges" fill="#000">' + rects + '</svg>'
  );
}

export const LABEL_LAYOUTS: [string, string, string][] = [
  ['one', 'Single Column', 'Bar Code Label Print (Single Column)'],
  ['two', 'Two Column', 'Bar Code Label Print (Two Column)'],
  ['three', 'Three Column', 'Bar Code Label Print (Three Column)'],
  ['sheet', 'Sticker Sheet', 'Bar Code Label Print (Sticker Sheet)'],
];

export const LABEL_DEFAULTS: Record<string, LabelSizeConfig> = {
  one: { w: 38, h: 25, cols: 1, gx: 0 },
  two: { w: 38, h: 25, cols: 2, gx: 3 },
  three: { w: 32, h: 25, cols: 3, gx: 3 },
  sheet: { w: 38.1, h: 21.2, cols: 5, rows: 13, gx: 2.5, gy: 0, top: 10.7, left: 4.7 },
};

export const SHEET_PRESETS: [string, string, LabelSizeConfig][] = [
  ['65', '65 per sheet (5 x 13), 38.1 x 21.2 mm', { w: 38.1, h: 21.2, cols: 5, rows: 13, gx: 2.5, gy: 0, top: 10.7, left: 4.7 }],
  ['40', '40 per sheet (4 x 10), 48.5 x 25.4 mm', { w: 48.5, h: 25.4, cols: 4, rows: 10, gx: 0, gy: 0, top: 21.5, left: 8 }],
  ['24', '24 per sheet (3 x 8), 64 x 33.9 mm', { w: 64, h: 33.9, cols: 3, rows: 8, gx: 2, gy: 0, top: 12.9, left: 7 }],
  ['21', '21 per sheet (3 x 7), 63.5 x 38.1 mm', { w: 63.5, h: 38.1, cols: 3, rows: 7, gx: 2.5, gy: 0, top: 15.15, left: 7.25 }],
];

export const LABEL_FIELDS: Record<string, [number, number, string]> = {
  w: [10, 120, 'Label Width'],
  h: [8, 100, 'Label Height'],
  gx: [0, 20, 'Gap Between Labels'],
  cols: [1, 10, 'Labels Across'],
  rows: [1, 30, 'Labels Down'],
  gy: [0, 20, 'Gap Between Rows'],
  top: [0, 60, 'Top Margin'],
  left: [0, 60, 'Left Margin'],
};

export const labelCfg = (prn: PrinterSettings, k: string): LabelSizeConfig =>
  Object.assign({}, LABEL_DEFAULTS[k], ((prn.labels || {}).size || {})[k]);

export const labelOpt = (prn: PrinterSettings): { digits: boolean } =>
  Object.assign({ digits: true }, (prn.labels || {}).opt);

export const rollWidth = (c: LabelSizeConfig): number =>
  round2(c.cols * c.w + (c.cols - 1) * c.gx);

export function code128Bits(text: string): string {
  const s = String(text).replace(/[^\x20-\x7e]/g, '');
  if (!s) return '';
  const codes: number[] = [];
  if (/^\d{2,}$/.test(s)) {
    const even = s.length - (s.length % 2);
    codes.push(105);
    for (let i = 0; i < even; i += 2) codes.push(+s.substr(i, 2));
    if (even < s.length) codes.push(100, s.charCodeAt(even) - 32);
  } else {
    codes.push(104);
    for (let i = 0; i < s.length; i++) codes.push(s.charCodeAt(i) - 32);
  }
  let sum = codes[0];
  for (let i = 1; i < codes.length; i++) sum += codes[i] * i;
  codes.push(sum % 103);
  return codes.map((c) => C128[c]).join('') + '1100011101011';
}

export function labelBarcodeSVG(text: string): string {
  const bits = code128Bits(text);
  if (!bits) return '';
  let rects = '';
  for (let i = 0; i < bits.length; ) {
    let j = i;
    while (j < bits.length && bits[j] === bits[i]) j++;
    if (bits[i] === '1') rects += '<rect x="' + i + '" y="0" width="' + (j - i) + '" height="10"/>';
    i = j;
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + bits.length + ' 10" preserveAspectRatio="none" shape-rendering="crispEdges" fill="#000">' + rects + '</svg>';
}

export const labelBarcodeValue = (it: Item): string =>
  cleanText((it.barcodes || []).find((b) => cleanText(b))) || String(it.code);

export const labelPrice = (n: number): string =>
  Number.isInteger(n) ? String(n) : n.toFixed(2);

export interface LabelCell {
  name: string;
  bc: string;
  price: number | null;
  title: boolean;
  exp: string;
}

export function labelData(it: Item, r: { price: boolean; title: boolean; exp: string }): LabelCell {
  const st = it.sticker || {};
  const rp = toNum(it.rp);
  return {
    name: cleanText(st.name) || it.itemName || '',
    bc: labelBarcodeValue(it),
    price: r.price && rp !== null ? rp : null,
    title: !!r.title,
    exp: st.expiry ? cleanText(r.exp) : '',
  };
}

export const LABEL_CSS =
  '.lb{box-sizing:border-box;width:100%;height:100%;padding:.7mm 1.5mm;display:flex;flex-direction:column;overflow:hidden;' +
  'font-family:Arial,Helvetica,sans-serif;color:#000;background:#fff;text-align:center;line-height:1.12}' +
  '.lt{flex:none;font-weight:bold;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
  '.ln{flex:none;font-weight:bold;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}' +
  '.lbc{flex:1 1 auto;min-height:3mm;padding:.5mm .5mm 0}.lbc svg{display:block;width:100%;height:100%}' +
  '.ld{flex:none;letter-spacing:.25mm}' +
  '.lp{flex:none;display:flex;justify-content:space-between;align-items:baseline;gap:1mm}.lp.c{justify-content:center}';

export function labelCellHTML(d: LabelCell | null, c: LabelSizeConfig, o: { digits: boolean }): string {
  if (!d) return '<div class="lb"></div>';
  const s = Math.max(0.55, Math.min(c.h / 25, c.w / 38, 1.8));
  const fs = (x: number) => 'font-size:' + (x * s).toFixed(2) + 'mm';
  const lower = d.price !== null || d.exp;
  return (
    '<div class="lb">' +
    (d.title ? '<div class="lt" style="' + fs(2.3) + '">' + esc(STORE.labelTitle || STORE.name) + '</div>' : '') +
    '<div class="ln" style="' + fs(2.5) + '">' + esc(d.name) + '</div>' +
    '<div class="lbc">' + labelBarcodeSVG(d.bc) + '</div>' +
    (o.digits ? '<div class="ld" style="' + fs(2.2) + '">' + esc(d.bc) + '</div>' : '') +
    (lower
      ? '<div class="lp' + (d.price !== null && d.exp ? '' : ' c') + '">' +
        (d.price !== null ? '<b style="' + fs(3.1) + '">Rs. ' + labelPrice(d.price) + '</b>' : '') +
        (d.exp ? '<span style="' + fs(2.1) + '">Exp: ' + esc(d.exp) + '</span>' : '') +
        '</div>'
      : '') +
    '</div>'
  );
}

export function labelsHTML(
  layout: string,
  c: LabelSizeConfig,
  cells: (LabelCell | null)[],
  o: { digits: boolean },
  extraCss?: string
): string {
  const sheet = layout === 'sheet';
  const cols = Math.max(1, Math.round(c.cols));
  const per = sheet ? cols * Math.max(1, Math.round(c.rows || 1)) : cols;
  const pages: (LabelCell | null)[][] = [];
  for (let i = 0; i < cells.length; i += per) pages.push(cells.slice(i, i + per));
  const pw = sheet ? 210 : rollWidth(c);
  const ph = sheet ? 297 : c.h;
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Bar Code Labels</title><style>' +
    '@page{size:' + (sheet ? 'A4 portrait' : pw + 'mm ' + ph + 'mm') + ';margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0;padding:0}' +
    '.pg{box-sizing:border-box;width:' + pw + 'mm;height:' + round2(ph - 0.3) + 'mm;overflow:hidden;break-after:page;page-break-after:always;' +
    (sheet ? 'padding:' + (c.top || 0) + 'mm 0 0 ' + (c.left || 0) + 'mm;' : '') +
    'display:grid;grid-template-columns:repeat(' + cols + ',' + c.w + 'mm);grid-auto-rows:' + c.h + 'mm;column-gap:' + c.gx + 'mm;row-gap:' + (sheet ? c.gy || 0 : 0) + 'mm}' +
    '.pg:last-child{break-after:auto;page-break-after:auto}' +
    LABEL_CSS +
    (extraCss || '') +
    '</style></head><body>' +
    pages.map((p) => '<div class="pg">' + p.map((d) => labelCellHTML(d, c, o)).join('') + '</div>').join('') +
    '</body></html>'
  );
}
