export const esc = (s: unknown): string =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c)
  );

export const pad2 = (n: number | string): string => String(n).padStart(2, '0');

export const todayISO = (): string => {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
};

export const isoOf = (d: Date): string =>
  d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());

export const fmtDate = (iso: string | undefined | null, sep = '-'): string => {
  if (!iso) return '';
  const p = String(iso).split('-');
  return p.length === 3 ? p[2] + sep + p[1] + sep + p[0] : String(iso);
};

export const toNum = (v: unknown): number | null => {
  if (v === '' || v == null || typeof v === 'boolean') return null;
  const n = parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const fmtN = (v: unknown): string => {
  const n = toNum(v);
  return n === null ? '' : n.toFixed(2);
};

export const fmtM = (n: number): string =>
  (n < 0 ? '-' : '') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmt0 = (n: number): string =>
  (n < 0 ? '-' : '') + 'Rs ' + Math.round(Math.abs(n)).toLocaleString('en-US');

export const fmtK = (n: number): string => {
  const a = Math.abs(n);
  if (a >= 1e7) return (n / 1e7).toFixed(1).replace(/\.0$/, '') + ' Cr';
  if (a >= 1e5) return (n / 1e5).toFixed(1).replace(/\.0$/, '') + ' Lac';
  if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n));
};

export const fmtQty = (v: unknown): string => {
  const n = toNum(v) || 0;
  return Number.isInteger(n) ? String(n) : String(round2(n));
};

export const numStr = (v: unknown): string => {
  const n = toNum(v);
  return n === null ? '' : String(Math.round(n * 10000) / 10000);
};

export const cleanNum = (s: string): string =>
  s.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');

export const timeOf = (b: { createdAt?: string } | null | undefined): string => {
  try {
    if (!b?.createdAt) return '';
    return new Date(b.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

export const time12 = (x: { createdAt?: string } | null | undefined): string => {
  try {
    if (!x?.createdAt) return '';
    return new Date(x.createdAt).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
};

export const errText = (e: unknown): string => {
  const err = e as { name?: string; message?: string } | null | undefined;
  return err && err.name === 'QuotaExceededError'
    ? 'storage is full'
    : (err && (err.message || err.name)) || 'unknown error';
};

export function getPath(o: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>(
    (c, k) => (c == null ? undefined : (c as Record<string, unknown>)[k]),
    o
  );
}

export function setPath(o: Record<string, unknown>, path: string, v: unknown): void {
  const ks = path.split('.');
  let c: Record<string, unknown> = o;
  for (let i = 0; i < ks.length - 1; i++) {
    if (c[ks[i]] == null) {
      c[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {};
    }
    c = c[ks[i]] as Record<string, unknown>;
  }
  c[ks[ks.length - 1]] = v;
}

export function inWords(amount: number): string {
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (x: number): string =>
    x < 20 ? ones[x] : tens[Math.floor(x / 10)] + (x % 10 ? ' ' + ones[x % 10] : '');
  const three = (x: number): string =>
    (x >= 100 ? ones[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') +
    (x % 100 ? two(x % 100) : '');
  function conv(x: number): string {
    if (x === 0) return 'Zero';
    const parts: string[] = [];
    const crore = Math.floor(x / 1e7);
    x %= 1e7;
    const lac = Math.floor(x / 1e5);
    x %= 1e5;
    const th = Math.floor(x / 1e3);
    x %= 1e3;
    if (crore) parts.push(conv(crore) + ' Crore');
    if (lac) parts.push(two(lac) + ' Lac');
    if (th) parts.push(two(th) + ' Thousand');
    if (x) parts.push(three(x));
    return parts.join(' ');
  }
  const n = round2(Math.abs(amount));
  const rs = Math.floor(n);
  const ps = Math.round((n - rs) * 100);
  return 'Rupees ' + conv(rs) + (ps ? ' and ' + two(ps) + ' Paisa' : '') + ' Only';
}

export const custKey = (name: unknown): string =>
  String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();

export const cleanText = (s: unknown): string =>
  String(s || '').trim().replace(/\s+/g, ' ');

export const sameText = (a: unknown, b: unknown): boolean =>
  cleanText(a).toLowerCase() === cleanText(b).toLowerCase();

export const balText = (v: number): string => {
  const n = round2(v);
  return fmtM(Math.abs(n)) + (n < 0 ? ' Cr' : n > 0 ? ' Dr' : '');
};

export const URDU_KEYS: Record<string, string> = {
  a: 'ا', A: 'آ', b: 'ب', B: 'بھ', c: 'چ', C: 'ث', d: 'د', D: 'ڈ',
  e: 'ے', E: 'ع', f: 'ف', F: 'ٖ', g: 'گ', G: 'غ', h: 'ہ', H: 'ح',
  i: 'ی', I: 'ئ', j: 'ج', J: 'ض', k: 'ک', K: 'خ', l: 'ل', L: 'ل',
  m: 'م', M: 'ں', n: 'ن', N: 'ں', o: 'و', O: 'ۇ', p: 'پ', P: 'ص',
  q: 'ق', Q: 'ء', r: 'ر', R: 'ڑ', s: 'س', S: 'ش', t: 'ت', T: 'ٹ',
  u: 'ُ', U: 'ُ', v: 'ط', V: 'ظ', w: 'و', W: 'ؤ', x: 'خ', X: 'ژ',
  y: 'ی', Y: 'ۓ', z: 'ز', Z: 'ذ', ',': '،', ';': '؛', '?': '؟', '.': '۔',
};
