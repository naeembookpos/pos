import React, { useEffect, useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Bill, PosWindow, PrintKind } from '../../types/pos';
import { a4BillHTML, billHTML, tokenHTML } from '../../utils/billTemplates';
import { fmtDate, timeOf } from '../../utils/format';
import { poweredBy, printDocs, printHTML } from '../../utils/printEngine';
import { billTypeLabel } from '../../utils/posCalculations';

export interface DocViewerProps {
  html: string;
  title: string;
  printKind: PrintKind;
  subtitle?: string;
  bill?: Bill;
}

function wrapA4Preview(rawHtml: string): string {
  return rawHtml
    .replace(
      '</head>',
      '<style>html{background:#888}body{width:210mm;min-height:297mm;margin:8px auto!important;padding:8mm!important;background:#fff;zoom:var(--z,1)}</style></head>',
    )
    .replace(
      '</body>',
      '<script>function z(){document.body.style.setProperty("--z",Math.min(1,(innerWidth-24)/794))}z();addEventListener("resize",z)</script></body>',
    );
}

export const DocViewerWindow: React.FC<{ win: PosWindow; props: DocViewerProps }> = ({
  win,
  props,
}) => {
  const { bill, html, printKind, subtitle, title } = props;
  const { prn, billTemplateCtx, curName, registerWinHandlers, closeWin, updateWinGeom, toast } = usePos();
  const [viewMode, setViewMode] = useState<'roll' | 'a4'>('roll');

  const srcDoc = useMemo(() => {
    if (bill) {
      const ctx = billTemplateCtx;
      const base =
        viewMode === 'a4'
          ? wrapA4Preview(a4BillHTML(bill, false, ctx))
          : billHTML(bill, ctx);
      return poweredBy(base);
    }
    return printKind === 'thermal' || printKind === 'bill' || printKind === 'doc' || printKind === 'report'
      ? poweredBy(html)
      : html;
  }, [bill, viewMode, html, printKind, billTemplateCtx]);

  const handlePrint = async () => {
    try {
      if (bill) {
        const ctx = billTemplateCtx;
        if (bill.kind === 'retail' && !bill.isReturn && prn.tokenOn) {
          await printDocs(
            [
              { html: billHTML(bill, ctx), kind: 'thermal' },
              { html: tokenHTML(bill, curName()), kind: 'token' },
            ],
            prn,
          );
        } else {
          await printHTML(billHTML(bill, ctx), 'thermal', prn);
        }
      } else {
        await printHTML(html, printKind, prn);
      }
    } catch (e) {
      toast('Print failed: ' + (e instanceof Error ? e.message : String(e)), true);
    }
  };

  const handlePrintA4 = async () => {
    if (!bill) return;
    try {
      await printHTML(a4BillHTML(bill, true, billTemplateCtx), 'bill', prn);
    } catch (e) {
      toast('Print failed: ' + (e instanceof Error ? e.message : String(e)), true);
    }
  };

  const handlePrintToken = async () => {
    if (!bill) return;
    try {
      await printHTML(tokenHTML(bill, curName()), 'token', prn);
    } catch (e) {
      toast('Print failed: ' + (e instanceof Error ? e.message : String(e)), true);
    }
  };

  const switchBillMode = (mode: 'roll' | 'a4') => {
    setViewMode(mode);
    if (!win.maximized) {
      const desk = document.getElementById('desk');
      const W = desk ? desk.clientWidth : window.innerWidth;
      const ww = Math.min(mode === 'a4' ? 900 : 560, W - 8);
      const left = Math.max(0, Math.min(win.left, W - ww));
      updateWinGeom(win.id, { width: ww, left });
    }
  };

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+p': () => void handlePrint(),
        'ctrl+p': () => void handlePrint(),
        ...(bill ? { 'alt+4': () => void handlePrintA4() } : {}),
        'alt+c': () => closeWin(win.id),
      },
    });
  });

  const infoText = bill
    ? `${billTypeLabel(bill)} · ${fmtDate(bill.date, '/')} ${timeOf(bill)}`
    : subtitle || '';

  return (
    <div className="bv">
      <div className="bv-bar">
        {bill && (
          <span className="seg">
            <button
              type="button"
              className={viewMode === 'roll' ? 'on' : ''}
              onClick={() => switchBillMode('roll')}
            >
              3 Inch
            </button>
            <button
              type="button"
              className={viewMode === 'a4' ? 'on' : ''}
              onClick={() => switchBillMode('a4')}
            >
              A4
            </button>
          </span>
        )}
        <button type="button" className="wbtn sm bv-print" onClick={() => void handlePrint()}>
          Print
        </button>
        {bill && (
          <button type="button" className="wbtn sm bv-a4" onClick={() => void handlePrintA4()}>
            Print A4
          </button>
        )}
        {bill && bill.kind === 'retail' && !bill.isReturn && (
          <button type="button" className="wbtn sm bv-token" onClick={() => void handlePrintToken()}>
            Token
          </button>
        )}
        {infoText && <span>{infoText}</span>}
      </div>
      <iframe className="bv-frame" title={title} srcDoc={srcDoc} />
    </div>
  );
};
