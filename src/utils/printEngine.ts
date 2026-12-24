import { PrinterSettings } from '../types/pos';
import { errText, esc } from './format';

export type PrintKind = 'thermal' | 'token' | 'bill' | 'doc' | 'report' | 'label' | 'sheet';

export const PRN_FIELD: Record<PrintKind, keyof PrinterSettings> = {
  thermal: 'thermalPrinter',
  token: 'tokenPrinter',
  bill: 'billPrinter',
  doc: 'docPrinter',
  report: 'repPrinter',
  label: 'labelPrinter',
  sheet: 'docPrinter',
};

export const HELPER_URL = 'http://localhost:8766';
export const POWERED_BY = 'Powered by AS@P.O.S';

let toastNotify: (msg: string, isErr?: boolean) => void = () => {};
export function setPrintToastNotifier(fn: (msg: string, isErr?: boolean) => void) {
  toastNotify = fn;
}

export async function helperCall(key: string, path: string, body: string | null, ms: number) {
  if (!key) throw new Error('Print Helper is not set up');
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), ms);
  try {
    const url = HELPER_URL + path + (path.indexOf('?') >= 0 ? '&' : '?') + 'k=' + encodeURIComponent(key);
    const r = await fetch(
      url,
      body == null
        ? { signal: ctl.signal }
        : { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body, signal: ctl.signal }
    );
    const d = await r.json();
    if (!r.ok || d.error) throw new Error(d.error || 'error ' + r.status);
    return d;
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw new Error('Print Helper did not answer');
    if (e instanceof TypeError) throw new Error('Print Helper is not running');
    throw e;
  } finally {
    clearTimeout(tm);
  }
}

export function poweredBy(html: string): string {
  const i = html.lastIndexOf('</body>');
  if (i < 0 || html.indexOf('class="pwd-by"') >= 0) return html;
  return (
    html.slice(0, i) +
    '<div class="pwd-by" style="clear:both;margin-top:6px;padding-top:3px;border-top:1px dashed #888;text-align:center;' +
    'font:italic bold 11px Arial,Helvetica,sans-serif;letter-spacing:.3px;color:#222;break-inside:avoid;page-break-inside:avoid">' +
    esc(POWERED_BY) +
    '</div>' +
    html.slice(i)
  );
}

export function withPrintSettings(html: string, kind: PrintKind, prn: PrinterSettings): string {
  let out = html;
  if (kind === 'thermal' || kind === 'bill' || kind === 'doc' || kind === 'report') {
    out = poweredBy(out);
  }
  let css = '';
  if ((kind === 'thermal' || kind === 'token') && +prn.thermalLeft) {
    css += 'body{position:relative;left:' + +prn.thermalLeft + 'mm}';
  }
  if ((kind === 'label' || kind === 'sheet') && +prn.stickerLeft) {
    css += 'body{position:relative;left:' + +prn.stickerLeft + 'mm}';
  }
  if (kind === 'bill') {
    if (prn.billType === 'half') css += '@page{size:A5;margin:6mm}.pg{zoom:.7}.sig{height:20mm}';
    if (prn.paper === 'printed') css += '.hd img,.ph{visibility:hidden}';
  }
  if (kind === 'doc' && prn.docType === 'full') css += '@page{size:A4 portrait}';
  if (kind === 'doc' && prn.docType === 'half') css += '@page{size:A5 landscape}';
  if (kind === 'report' && prn.repType === 'text') css += '*{background:none!important}';
  return css ? out.replace('</head>', '<style>' + css + '</style></head>') : out;
}

export function joinRoll(list: string[]): string {
  const parts = list.map((h) => {
    const pad = /@page\{[^}]*margin:3mm/.test(h) ? '.bd0{padding-top:3mm}' : '';
    const css = (h.match(/<style>[\s\S]*?<\/style>/g) || [])
      .map((x) => x.slice(7, -8))
      .join('')
      .replace(/@page\{[^}]*\}/g, '')
      .replace(/(^|\})\s*(?:html,)?body\{/g, '$1.bd0{')
      .replace(/(^|\})\s*html\{/g, '$1.ht0{');
    const m = h.match(/<body>([\s\S]*)<\/body>/);
    return '<style>' + css + pad + '</style><div class="bd0">' + (m ? m[1] : '') + '</div>';
  });
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Bill</title><style>@page{margin:0}html,body{margin:0;padding:0}' +
    '.sh{display:block;break-after:page;page-break-after:always}.sh:last-of-type{break-after:auto;page-break-after:auto}</style></head><body>' +
    parts.map(() => '<div class="sh"></div>').join('') +
    '<script>(function(){var P=' +
    JSON.stringify(parts).replace(/</g, '\\u003c') +
    ';document.querySelectorAll(".sh").forEach(function(e,i){' +
    'e.attachShadow({mode:"open"}).innerHTML=P[i]})})()<\/script></body></html>'
  );
}

export function browserPrint(html: string): Promise<void> {
  return new Promise((resolve) => {
    const f = document.createElement('iframe');
    f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    f.onload = () => {
      setTimeout(() => {
        const back = document.activeElement as HTMLElement | null;
        try {
          f.contentWindow?.focus();
          f.contentWindow?.print();
        } catch (e) {
          toastNotify('Could not print: ' + errText(e), true);
        } finally {
          setTimeout(() => f.remove(), 2000);
          setTimeout(() => {
            if (back && back !== document.body && document.contains(back)) back.focus();
            resolve();
          }, 300);
        }
      }, 60);
    };
    f.srcdoc = html;
  });
}

export function helperPrint(key: string, printer: string, html: string) {
  const page = html.replace(
    '</body>',
    '<script>addEventListener("load",function(){setTimeout(function(){window.print();' +
      'setTimeout(function(){window.close()},3000)},400)})<\/script></body>'
  );
  return helperCall(key, '/print?p=' + encodeURIComponent(printer), page, 45000);
}

export async function runPrint(job: { printer: string; pages: string[] }, helperKey: string): Promise<void> {
  const html = job.pages.length > 1 ? joinRoll(job.pages) : job.pages[0];
  if (job.printer) {
    try {
      await helperPrint(helperKey, job.printer, html);
      return;
    } catch (e) {
      toastNotify(job.printer + ': ' + errText(e) + '. Opening the print window.', true);
    }
  }
  await browserPrint(html);
}

let printQ: Promise<void> = Promise.resolve();

export function enqueuePrintJob(job: { printer: string; pages: string[] }, helperKey: string) {
  printQ = printQ.then(() => runPrint(job, helperKey)).catch(() => {});
}

export function printDocs(list: { kind: PrintKind; html: string }[], prn: PrinterSettings): void {
  const jobs: { printer: string; roll: boolean; pages: string[] }[] = [];
  list.forEach((d) => {
    const roll = d.kind === 'thermal' || d.kind === 'token';
    const printer = String(prn[PRN_FIELD[d.kind]] || '');
    const last = jobs[jobs.length - 1];
    const page = withPrintSettings(d.html, d.kind, prn);
    if (last && roll && last.roll && last.printer === printer) last.pages.push(page);
    else jobs.push({ printer, roll, pages: [page] });
  });
  jobs.forEach((j) => {
    printQ = printQ.then(() => runPrint(j, prn.key)).catch(() => {});
  });
}

export function printHTML(html: string, kind: PrintKind, prn: PrinterSettings): void {
  printDocs([{ kind, html }], prn);
}
