import React, { useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Item, PosWindow, Purchase } from '../../types/pos';
import { cleanText, fmtM, fmtN, fmtQty, round2, todayISO } from '../../utils/format';
import {
  aiLinesToPurchaseLines,
  extractPdfRows,
  parseBillWithClaude,
  parseInvoiceLines,
  type AiParsedBill,
  type AiParsedLine,
} from '../../utils/aiBillParser';
import { nextPurchaseNo, searchItemsList } from '../../utils/posCalculations';

const AI_KEY_STORAGE = 'nbd_ai_bill_key';

export const AiPurchaseBillWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    items,
    suppliers,
    purchases,
    setPurchases,
    setItems,
    supBalance,
    dbTx,
    confirmSave,
    toast,
    dialog,
    bumpRefresh,
    closeWin,
    openAction,
  } = usePos();

  const [rawText, setRawText] = useState('');
  const [supplierKey, setSupplierKey] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayISO());
  const [freight, setFreight] = useState(0);
  const [lessAmt, setLessAmt] = useState(0);
  const [lines, setLines] = useState<AiParsedLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [pickRow, setPickRow] = useState<number | null>(null);
  const [pickQ, setPickQ] = useState('');
  const fileInpRef = useRef<HTMLInputElement>(null);

  const pickMatches = useMemo(
    () => (pickRow !== null ? searchItemsList(items, pickQ, 25) : []),
    [items, pickQ, pickRow],
  );

  const applyParsed = (res: AiParsedBill) => {
    setLines(res.lines);
    if (res.invoiceNo) setInvoiceNo(res.invoiceNo);
    if (res.invoiceDate) setInvoiceDate(res.invoiceDate);
    if (res.freight) setFreight(res.freight);
    if (res.lessAmt) setLessAmt(res.lessAmt);
    if (res.supplierHint && !supplierKey) {
      const low = res.supplierHint.toLowerCase();
      const sup = suppliers.find((s) => low.includes(s.name.toLowerCase()));
      if (sup) setSupplierKey(sup.key);
    }
    toast(`Extracted ${res.lines.length} lines (${res.lines.filter((x) => x.item).length} matched)`);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      let text = '';
      let rawLines: string[] = [];
      if (f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf') {
        const buf = await f.arrayBuffer();
        const ext = await extractPdfRows(buf);
        text = ext.rawText;
        rawLines = ext.lines;
      } else {
        text = await f.text();
        rawLines = text.split(/\r?\n/);
      }
      setRawText(text);
      const apiKey = localStorage.getItem(AI_KEY_STORAGE) || '';
      if (apiKey) {
        try {
          const aiRes = await parseBillWithClaude(text, apiKey, items);
          applyParsed(aiRes);
          setBusy(false);
          return;
        } catch (err) {
          toast('AI API fallback to offline parser: ' + (err instanceof Error ? err.message : ''), true);
        }
      }
      applyParsed(parseInvoiceLines(rawLines, items));
    } catch (err) {
      toast('Could not read file: ' + (err instanceof Error ? err.message : String(err)), true);
    } finally {
      setBusy(false);
    }
  };

  const handleParseText = async () => {
    if (!rawText.trim()) {
      toast('Paste invoice text or load a PDF first', true);
      return;
    }
    setBusy(true);
    try {
      const apiKey = localStorage.getItem(AI_KEY_STORAGE) || '';
      if (apiKey) {
        try {
          applyParsed(await parseBillWithClaude(rawText, apiKey, items));
          setBusy(false);
          return;
        } catch (err) {
          toast('AI API fallback to offline parser: ' + (err instanceof Error ? err.message : ''), true);
        }
      }
      applyParsed(parseInvoiceLines(rawText.split(/\r?\n/), items));
    } finally {
      setBusy(false);
    }
  };

  const openAiSettings = () => {
    let keyVal = localStorage.getItem(AI_KEY_STORAGE) || '';
    dialog({
      title: 'AI Bill Reader Settings',
      body: (
        <div>
          <p style={{ margin: '0 0 8px' }}>
            Offline PDF positional parsing runs automatically with zero API key. Optionally provide an Anthropic API key for complex scanned/unstructured bills:
          </p>
          <input
            type="password"
            defaultValue={keyVal}
            placeholder="sk-ant-... (optional)"
            style={{ width: '100%', padding: '5px 8px' }}
            onChange={(e) => {
              keyVal = e.target.value;
            }}
          />
        </div>
      ),
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        {
          label: 'Save Key',
          primary: true,
          value: 'ok',
          onClick: () => {
            if (keyVal.trim()) localStorage.setItem(AI_KEY_STORAGE, keyVal.trim());
            else localStorage.removeItem(AI_KEY_STORAGE);
            toast('AI Bill settings updated');
          },
        },
      ],
    });
  };

  const unmatchedCount = lines.filter((l) => !l.item).length;
  const subNet = round2(lines.reduce((s, l) => s + l.net, 0));
  const grandNet = round2(subNet - lessAmt + freight);

  const handleSavePurchase = () => {
    if (!supplierKey) {
      toast('Select a supplier before saving', true);
      return;
    }
    const validLines = aiLinesToPurchaseLines(lines);
    if (validLines.length === 0) {
      toast('Match at least one item before saving', true);
      return;
    }
    const sup = suppliers.find((s) => s.key === supplierKey);
    if (!sup) return;
    const no = nextPurchaseNo(purchases, suppliers);
    const pur: Purchase = {
      no,
      date: todayISO(),
      createdAt: new Date().toISOString(),
      supplier: sup.name,
      supplierKey: sup.key,
      invoiceNo: cleanText(invoiceNo),
      invoiceDate: invoiceDate || todayISO(),
      remarks: 'Imported via AI Purchase Bill',
      lines: validLines,
      totalQty: round2(validLines.reduce((s, l) => s + l.qty, 0)),
      totalBon: round2(validLines.reduce((s, l) => s + (l.bon || 0), 0)),
      gross: round2(validLines.reduce((s, l) => s + l.qty * l.rate, 0)),
      lineDisc: round2(validLines.reduce((s, l) => s + (l.discAmt || 0), 0)),
      netValue: subNet,
      lessPct: 0,
      lessAmt,
      freight,
      staxPct: 0,
      staxAmt: 0,
      adjust: 0,
      net: grandNet,
      prevBalance: supBalance(sup.key),
    };

    confirmSave(async () => {
      const updatedItems = items.slice();
      const itemOps: Parameters<typeof dbTx>[0] = [{ store: 'purchases', op: 'add', value: pur }];
      pur.lines.forEach((l) => {
        const idx = updatedItems.findIndex((it) => it.code === l.code);
        if (idx >= 0 && l.nrv) {
          const updated: Item = { ...updatedItems[idx], pp: l.rate, cost: l.nrv, costUpdatedOn: todayISO() };
          updatedItems[idx] = updated;
          itemOps.push({ store: 'items', op: 'put', value: updated });
        }
      });
      await dbTx(itemOps);
      setPurchases((prev) => [...prev, pur]);
      setItems(updatedItems);
      bumpRefresh();
      toast(`Purchase #${pur.no} saved`);
      closeWin(win.id, true);
    }, `save Purchase #${no} (${validLines.length} items, Rs. ${fmtM(grandNet)})`);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <input
          ref={fileInpRef}
          type="file"
          accept=".pdf,.txt,.csv"
          hidden
          onChange={(e) => void handleFile(e)}
        />
        <button
          type="button"
          className="wbtn sm primary"
          disabled={busy}
          onClick={() => fileInpRef.current?.click()}
        >
          {busy ? 'Reading...' : 'Load PDF / Text Bill'}
        </button>
        <button type="button" className="wbtn sm" disabled={busy} onClick={() => void handleParseText()}>
          Parse Text
        </button>
        <button type="button" className="wbtn sm" onClick={openAiSettings}>
          AI Settings
        </button>
        <span className="sp" />
        <label>
          Supplier{' '}
          <select value={supplierKey} onChange={(e) => setSupplierKey(e.target.value)}>
            <option value="">-- Select Supplier --</option>
            {suppliers
              .slice()
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Inv#{' '}
          <input
            type="text"
            style={{ width: 95 }}
            value={invoiceNo}
            onChange={(e) => setInvoiceNo(e.target.value)}
          />
        </label>
        <label>
          Inv Date{' '}
          <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
        </label>
      </div>

      <div style={{ display: 'flex', gap: 8, flex: 1, minHeight: 0 }}>
        <div style={{ width: '28%', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <b style={{ fontSize: 12 }}>Extracted / Pasted Invoice Text</b>
          <textarea
            style={{ flex: 1, fontFamily: 'Consolas, monospace', fontSize: 11, padding: 6 }}
            placeholder="Load a PDF bill above or paste invoice text lines here..."
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
          />
        </div>

        <div className="il-wrap" style={{ flex: 1 }}>
          <table className="il-tbl">
            <thead>
              <tr>
                <th>#</th>
                <th>PDF Description</th>
                <th>Matched Catalog Item</th>
                <th className="n">Qty</th>
                <th className="n">Bon</th>
                <th className="n">Rate</th>
                <th className="n">Disc%</th>
                <th className="n">Net</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr className="empty">
                  <td colSpan={9}>Load a PDF invoice or paste text and click Parse Text.</td>
                </tr>
              ) : (
                lines.map((l, i) => (
                  <tr key={i} style={{ background: l.item ? undefined : '#fff5f5' }}>
                    <td>{i + 1}</td>
                    <td style={{ fontSize: 12 }}>{l.rawDesc}</td>
                    <td
                      style={{ cursor: 'pointer', fontWeight: l.item ? 600 : 400, color: l.item ? '#065f46' : '#b91c1c' }}
                      onClick={() => {
                        setPickRow(i);
                        setPickQ(l.rawDesc.split(' ')[0] || '');
                      }}
                    >
                      {l.item ? `[${l.item.code}] ${l.item.itemName}` : 'Click to match item...'}
                    </td>
                    <td className="n">
                      <input
                        type="number"
                        style={{ width: 55, textAlign: 'right' }}
                        value={l.qty}
                        onChange={(e) => {
                          const q = Number(e.target.value) || 0;
                          setLines((prev) =>
                            prev.map((x, j) =>
                              j === i
                                ? { ...x, qty: q, net: round2(q * x.rate * (1 - x.disc / 100)) }
                                : x,
                            ),
                          );
                        }}
                      />
                    </td>
                    <td className="n">
                      <input
                        type="number"
                        style={{ width: 45, textAlign: 'right' }}
                        value={l.bon}
                        onChange={(e) => {
                          const bon = Number(e.target.value) || 0;
                          setLines((prev) => prev.map((x, j) => (j === i ? { ...x, bon } : x)));
                        }}
                      />
                    </td>
                    <td className="n">
                      <input
                        type="number"
                        step="0.01"
                        style={{ width: 65, textAlign: 'right' }}
                        value={l.rate}
                        onChange={(e) => {
                          const r = Number(e.target.value) || 0;
                          setLines((prev) =>
                            prev.map((x, j) =>
                              j === i
                                ? { ...x, rate: r, net: round2(x.qty * r * (1 - x.disc / 100)) }
                                : x,
                            ),
                          );
                        }}
                      />
                    </td>
                    <td className="n">
                      <input
                        type="number"
                        step="0.01"
                        style={{ width: 50, textAlign: 'right' }}
                        value={l.disc}
                        onChange={(e) => {
                          const d = Number(e.target.value) || 0;
                          setLines((prev) =>
                            prev.map((x, j) =>
                              j === i
                                ? { ...x, disc: d, net: round2(x.qty * x.rate * (1 - d / 100)) }
                                : x,
                            ),
                          );
                        }}
                      />
                    </td>
                    <td className="n">{fmtN(l.net)}</td>
                    <td>
                      <button
                        type="button"
                        className="wbtn sm"
                        onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}
                      >
                        &times;
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="adj-bot">
        <span>
          Lines: <b>{lines.length}</b> · Unmatched:{' '}
          <b style={{ color: unmatchedCount ? '#b91c1c' : '#065f46' }}>{unmatchedCount}</b> · Net Total:{' '}
          <b>{fmtM(grandNet)}</b>
        </span>
        <span className="sp" />
        <label>
          Less{' '}
          <input
            type="number"
            style={{ width: 70, textAlign: 'right' }}
            value={lessAmt}
            onChange={(e) => setLessAmt(Number(e.target.value) || 0)}
          />
        </label>
        <label>
          Freight{' '}
          <input
            type="number"
            style={{ width: 70, textAlign: 'right' }}
            value={freight}
            onChange={(e) => setFreight(Number(e.target.value) || 0)}
          />
        </label>
        <button type="button" className="wbtn sm" onClick={() => openAction('openNewItem')}>
          + New Item
        </button>
        <button type="button" className="wbtn primary" onClick={handleSavePurchase}>
          Save Purchase Bill
        </button>
        <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>

      {pickRow !== null && (
        <div className="modal-bg" onClick={() => setPickRow(null)}>
          <div className="modal" style={{ width: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-h">
              <b>Match Item: {lines[pickRow]?.rawDesc}</b>
              <button type="button" className="wbtn sm" onClick={() => setPickRow(null)}>
                &times;
              </button>
            </div>
            <div className="modal-b">
              <input
                type="search"
                autoFocus
                style={{ width: '100%', padding: '5px 8px', marginBottom: 8 }}
                placeholder="Search item code, name or barcode..."
                value={pickQ}
                onChange={(e) => setPickQ(e.target.value)}
              />
              <div style={{ maxHeight: 260, overflow: 'auto', border: '1px solid #999' }}>
                <table className="il-tbl">
                  <tbody>
                    {pickMatches.map((it) => (
                      <tr
                        key={it.code}
                        onClick={() => {
                          setLines((prev) =>
                            prev.map((x, j) =>
                              j === pickRow
                                ? { ...x, item: it, code: it.code, name: it.itemName, confidence: 'exact' }
                                : x,
                            ),
                          );
                          setPickRow(null);
                        }}
                      >
                        <td style={{ width: 55 }}>{it.code}</td>
                        <td>{it.itemName}</td>
                        <td>{it.company || ''}</td>
                        <td className="n">{fmtQty(Number(it.pp || it.cost || 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
