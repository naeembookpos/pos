import type { Item, PurchaseLine } from '../types/pos';
import { cleanText, numStr, round2, toNum } from './format';

export interface AiParsedLine {
  rawDesc: string;
  item: Item | null;
  code: number | null;
  name: string;
  qty: number;
  bon: number;
  rate: number;
  disc: number;
  net: number;
  confidence: 'exact' | 'fuzzy' | 'unmatched';
}

export interface AiParsedBill {
  invoiceNo: string;
  invoiceDate: string;
  supplierHint: string;
  lessPct: number;
  lessAmt: number;
  freight: number;
  staxPct: number;
  staxAmt: number;
  lines: AiParsedLine[];
  rawText: string;
}

declare global {
  interface Window {
    pdfjsLib?: {
      GlobalWorkerOptions?: { workerSrc: string };
      getDocument: (src: unknown) => { promise: Promise<PdfDocProxy> };
    };
  }
}

interface PdfDocProxy {
  numPages: number;
  getPage: (n: number) => Promise<{
    getTextContent: () => Promise<{ items: { str: string; transform: number[]; width?: number }[] }>;
  }>;
}

let pdfLoadPromise: Promise<NonNullable<Window['pdfjsLib']>> | null = null;

export function ensurePdfJs(): Promise<NonNullable<Window['pdfjsLib']>> {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfLoadPromise) return pdfLoadPromise;
  pdfLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = './pdf.min.js';
    s.onload = () => {
      if (window.pdfjsLib) {
        if (window.pdfjsLib.GlobalWorkerOptions) {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = '';
        }
        resolve(window.pdfjsLib);
      } else {
        reject(new Error('PDF.js failed to initialize'));
      }
    };
    s.onerror = () => reject(new Error('Could not load ./pdf.min.js'));
    document.head.appendChild(s);
  });
  return pdfLoadPromise;
}

export async function extractPdfRows(buf: ArrayBuffer): Promise<{ lines: string[]; rawText: string }> {
  const lib = await ensurePdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf), disableWorker: true }).promise;
  const allLines: string[] = [];

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    // Group text items by Y coordinate (~3pt bucket) to reconstruct invoice table rows
    const rowMap = new Map<number, { x: number; str: string }[]>();
    for (const it of tc.items) {
      const txt = it.str;
      if (!txt || !txt.trim()) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      const x = it.transform[4];
      const arr = rowMap.get(y);
      if (arr) arr.push({ x, str: txt });
      else rowMap.set(y, [{ x, str: txt }]);
    }
    const sortedYs = Array.from(rowMap.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const cells = rowMap.get(y)!.sort((a, b) => a.x - b.x);
      const joined = cells.map((c) => c.str.trim()).filter(Boolean).join('  ');
      if (joined) allLines.push(joined);
    }
  }
  return { lines: allLines, rawText: allLines.join('\n') };
}

function normTokens(s: string): string[] {
  return cleanText(s)
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 2);
}

export function matchCatalogItem(desc: string, items: Item[]): { item: Item | null; confidence: 'exact' | 'fuzzy' | 'unmatched' } {
  const cleaned = cleanText(desc);
  if (!cleaned) return { item: null, confidence: 'unmatched' };
  const low = cleaned.toLowerCase();

  // Check exact code or barcode embedded
  const nums = cleaned.match(/\b\d{4,14}\b/g) || [];
  for (const token of nums) {
    const byCode = items.find((it) => String(it.code) === token);
    if (byCode) return { item: byCode, confidence: 'exact' };
    const byBc = items.find((it) => (it.barcodes || []).some((b) => cleanText(b) === token));
    if (byBc) return { item: byBc, confidence: 'exact' };
  }

  const exactName = items.find(
    (it) =>
      it.itemName.toLowerCase() === low ||
      (it.printDesc || '').toLowerCase() === low,
  );
  if (exactName) return { item: exactName, confidence: 'exact' };

  const qToks = normTokens(cleaned);
  if (qToks.length === 0) return { item: null, confidence: 'unmatched' };
  let best: Item | null = null;
  let bestScore = 0;

  for (const it of items) {
    const iToks = normTokens(`${it.itemName} ${it.company || ''}`);
    if (iToks.length === 0) continue;
    let hits = 0;
    for (const qt of qToks) {
      if (iToks.some((t) => t === qt || t.includes(qt) || qt.includes(t))) hits++;
    }
    const score = hits / Math.max(qToks.length, iToks.length);
    if (hits >= 2 && score > bestScore && score >= 0.4) {
      bestScore = score;
      best = it;
    } else if (qToks.length === 1 && hits === 1 && score >= 0.5 && score > bestScore) {
      bestScore = score;
      best = it;
    }
  }
  return best ? { item: best, confidence: 'fuzzy' } : { item: null, confidence: 'unmatched' };
}

function parseInvoiceDate(text: string): string {
  const isoM = text.match(/\b(20\d{2})[-/](0?\d|1[0-2])[-/]([0-2]?\d|3[01])\b/);
  if (isoM) {
    return `${isoM[1]}-${isoM[2].padStart(2, '0')}-${isoM[3].padStart(2, '0')}`;
  }
  const dmyM = text.match(/\b([0-2]?\d|3[01])[-/](0?\d|1[0-2])[-/](20\d{2})\b/);
  if (dmyM) {
    return `${dmyM[3]}-${dmyM[2].padStart(2, '0')}-${dmyM[1].padStart(2, '0')}`;
  }
  return '';
}

export function parseInvoiceLines(rawLines: string[], items: Item[]): AiParsedBill {
  const rawText = rawLines.join('\n');
  let invoiceNo = '';
  const invM = rawText.match(/(?:inv(?:oice)?|bill|doc)\s*(?:no\.?|#|:)\s*([A-Za-z0-9\-/]+)/i);
  if (invM) invoiceNo = invM[1];
  const invoiceDate = parseInvoiceDate(rawText);

  const lines: AiParsedLine[] = [];
  const skipRe = /^(sr\.?#?|code|item|description|qty|rate|amount|total|sub\s*total|net|grand|discount|page|phone|address|ntn|gst)/i;

  for (const row of rawLines) {
    const trimmed = cleanText(row);
    if (!trimmed || skipRe.test(trimmed)) continue;
    // Match trailing numeric columns: Qty, Rate, [Disc%], Amount/Net
    const numsMatch = trimmed.match(
      /^(.+?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:,\d{3})*(?:\.\d+)?)(?:\s+(\d+(?:\.\d+)?)%?)?(?:\s+(\d+(?:,\d{3})*(?:\.\d+)?))?$/,
    );
    if (!numsMatch) continue;
    const desc = cleanText(numsMatch[1].replace(/^\d+[\.\)]\s*/, ''));
    if (!desc || desc.length < 3 || /^\d+$/.test(desc)) continue;

    const n1 = toNum(numsMatch[2].replace(/,/g, '')) || 0;
    const n2 = toNum(numsMatch[3].replace(/,/g, '')) || 0;
    const n3 = numsMatch[4] ? toNum(numsMatch[4].replace(/,/g, '')) : null;
    const n4 = numsMatch[5] ? toNum(numsMatch[5].replace(/,/g, '')) : null;

    let qty = n1;
    let rate = n2;
    let disc = 0;
    let net = 0;

    if (n4 !== null && n3 !== null) {
      disc = n3 <= 100 ? n3 : 0;
      net = n4;
    } else if (n3 !== null) {
      net = n3;
    } else {
      net = round2(qty * rate);
    }

    if (qty <= 0 || (rate <= 0 && net <= 0)) continue;
    if (rate === 0 && qty > 0 && net > 0) rate = round2(net / qty);
    if (net === 0 && qty > 0 && rate > 0) net = round2(qty * rate * (1 - disc / 100));

    const matched = matchCatalogItem(desc, items);
    lines.push({
      rawDesc: desc,
      item: matched.item,
      code: matched.item ? matched.item.code : null,
      name: matched.item ? matched.item.itemName : desc,
      qty,
      bon: 0,
      rate,
      disc,
      net: round2(net),
      confidence: matched.confidence,
    });
  }

  return {
    invoiceNo,
    invoiceDate,
    supplierHint: rawLines.slice(0, 4).join(' '),
    lessPct: 0,
    lessAmt: 0,
    freight: 0,
    staxPct: 0,
    staxAmt: 0,
    lines,
    rawText,
  };
}

export async function parseBillWithClaude(
  rawText: string,
  apiKey: string,
  items: Item[],
): Promise<AiParsedBill> {
  const catalogHint = items
    .slice(0, 200)
    .map((it) => `${it.code}|${it.itemName}`)
    .join('\n');

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: 'claude-3-5-sonnet-20241022',
      max_tokens: 2048,
      messages: [
        {
          role: 'user',
          content:
            'Extract supplier purchase invoice into strict JSON: ' +
            '{"invoiceNo":"","invoiceDate":"YYYY-MM-DD","supplier":"","freight":0,"lessAmt":0,"lines":[{"code":null,"desc":"","qty":1,"bon":0,"rate":0,"disc":0,"net":0}]}. ' +
            'Match item code from catalog if clear:\n' +
            catalogHint +
            '\n\nINVOICE TEXT:\n' +
            rawText.slice(0, 12000),
        },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`API error ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as { content?: { text?: string }[] };
  const text = data.content?.[0]?.text || '';
  const jsonM = text.match(/\{[\s\S]*\}/);
  if (!jsonM) throw new Error('Could not parse AI JSON response');
  const parsed = JSON.parse(jsonM[0]) as {
    invoiceNo?: string;
    invoiceDate?: string;
    supplier?: string;
    freight?: number;
    lessAmt?: number;
    lines?: { code?: number | null; desc?: string; qty?: number; bon?: number; rate?: number; disc?: number; net?: number }[];
  };

  const lines: AiParsedLine[] = (parsed.lines || []).map((l) => {
    const byCode = l.code ? items.find((x) => x.code === Number(l.code)) || null : null;
    const matched = byCode
      ? { item: byCode, confidence: 'exact' as const }
      : matchCatalogItem(l.desc || '', items);
    const qty = Number(l.qty || 0);
    const rate = Number(l.rate || 0);
    const disc = Number(l.disc || 0);
    const net = Number(l.net || round2(qty * rate * (1 - disc / 100)));
    return {
      rawDesc: l.desc || '',
      item: matched.item,
      code: matched.item ? matched.item.code : null,
      name: matched.item ? matched.item.itemName : l.desc || '',
      qty,
      bon: Number(l.bon || 0),
      rate,
      disc,
      net: round2(net),
      confidence: matched.confidence,
    };
  });

  return {
    invoiceNo: parsed.invoiceNo || '',
    invoiceDate: parsed.invoiceDate || '',
    supplierHint: parsed.supplier || '',
    lessPct: 0,
    lessAmt: Number(parsed.lessAmt || 0),
    freight: Number(parsed.freight || 0),
    staxPct: 0,
    staxAmt: 0,
    lines,
    rawText,
  };
}

export function aiLinesToPurchaseLines(lines: AiParsedLine[]): PurchaseLine[] {
  return lines
    .filter((l) => l.item && l.qty > 0)
    .map((l) => {
      const it = l.item!;
      const gross = round2(l.qty * l.rate);
      const discAmt = round2((gross * l.disc) / 100);
      const net = round2(l.net || gross - discAmt);
      const totQty = l.qty + (l.bon || 0);
      const nrv = totQty > 0 ? round2(net / totQty) : l.rate;
      return {
        code: it.code,
        name: it.itemName || numStr(it.code),
        qty: l.qty,
        bon: l.bon || 0,
        rate: l.rate,
        disc: l.disc,
        discAmt,
        net,
        nrv,
      };
    });
}
