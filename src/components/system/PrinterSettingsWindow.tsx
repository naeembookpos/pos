import React, { useState } from 'react';
import { PRINT_HELPER_BAT } from '../../assets/embedded';
import { usePos } from '../../context/PosContext';
import type { PosWindow, PrinterSettings } from '../../types/pos';
import { helperCall } from '../../utils/printEngine';

export const PrinterSettingsWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const { prn, savePrn, toast, closeWin } = usePos();
  const [form, setForm] = useState<PrinterSettings>(() => ({ ...prn }));
  const [printers, setPrinters] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const loadPrinters = async () => {
    if (!form.key.trim()) {
      toast('Enter your Print Helper key first (same key shown by Helper)', true);
      return;
    }
    setBusy(true);
    try {
      const res = (await helperCall(form.key, '/printers', null, 3500)) as { printers?: string[] };
      const list = Array.isArray(res.printers) ? res.printers : [];
      setPrinters(list);
      toast(`Found ${list.length} printer(s)`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setBusy(false);
    }
  };

  const downloadHelperBat = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([PRINT_HELPER_BAT], { type: 'text/plain' }));
    a.download = 'NBD-Print-Helper.bat';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const handleSave = async () => {
    await savePrn(form);
    toast('Printer settings saved');
    closeWin(win.id, true);
  };

  const printerSelect = (label: string, field: keyof PrinterSettings) => {
    const val = String(form[field] || '');
    const opts = Array.from(new Set([...(val ? [val] : []), ...printers]));
    return (
      <>
        <label>{label}</label>
        <select
          value={val}
          onChange={(e) => setForm((p) => ({ ...p, [field]: e.target.value }))}
        >
          <option value="">Browser Print Dialog</option>
          {opts.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </>
    );
  };

  return (
    <div className="supform">
      <div className="sf-grid">
        <label>Print Mode</label>
        <select
          value={form.location}
          onChange={(e) => setForm((p) => ({ ...p, location: e.target.value as 'local' | 'network' }))}
        >
          <option value="local">Local / Direct Helper</option>
          <option value="network">Network / Browser</option>
        </select>

        <label>Paper Type (A4)</label>
        <select
          value={form.paper}
          onChange={(e) => setForm((p) => ({ ...p, paper: e.target.value as 'plain' | 'printed' }))}
        >
          <option value="plain">Plain Paper (Print Header Logo)</option>
          <option value="printed">Pre-Printed Letterhead</option>
        </select>

        <label>A4 Bill Size</label>
        <select
          value={form.billType}
          onChange={(e) => setForm((p) => ({ ...p, billType: e.target.value as 'full' | 'half' }))}
        >
          <option value="full">Full A4</option>
          <option value="half">Half Page (A5)</option>
        </select>

        <label>Document Size</label>
        <select
          value={form.docType}
          onChange={(e) =>
            setForm((p) => ({ ...p, docType: e.target.value as 'laser' | 'full' | 'half' }))
          }
        >
          <option value="laser">Default Laser</option>
          <option value="full">A4 Portrait</option>
          <option value="half">A5 Landscape</option>
        </select>

        <label>Report Style</label>
        <select
          value={form.repType}
          onChange={(e) => setForm((p) => ({ ...p, repType: e.target.value as 'graphics' | 'text' }))}
        >
          <option value="graphics">Graphics / Shaded</option>
          <option value="text">Text / Plain</option>
        </select>

        <label>Print Helper Key</label>
        <div className="row-plus">
          <input
            type="text"
            placeholder="Secret key from NBD-Print-Helper.bat"
            value={form.key}
            onChange={(e) => setForm((p) => ({ ...p, key: e.target.value }))}
          />
          <button type="button" className="wbtn sm" disabled={busy} onClick={() => void loadPrinters()}>
            {busy ? '...' : 'Detect Printers'}
          </button>
        </div>

        {printerSelect('3" Thermal Printer', 'thermalPrinter')}
        {printerSelect('Token Printer', 'tokenPrinter')}
        {printerSelect('A4 Bill Printer', 'billPrinter')}
        {printerSelect('Voucher / Doc Printer', 'docPrinter')}
        {printerSelect('Report Printer', 'repPrinter')}
        {printerSelect('Barcode Label Printer', 'labelPrinter')}

        <label>Retail Print on Save</label>
        <select
          value={form.saveRetail}
          onChange={(e) =>
            setForm((p) => ({ ...p, saveRetail: e.target.value as PrinterSettings['saveRetail'] }))
          }
        >
          <option value="thermal">3" Thermal</option>
          <option value="a4">A4 Sheet</option>
          <option value="both">Both Thermal &amp; A4</option>
          <option value="none">Do not print automatically</option>
        </select>

        <label>Trade Print on Save</label>
        <select
          value={form.saveTrade}
          onChange={(e) =>
            setForm((p) => ({ ...p, saveTrade: e.target.value as PrinterSettings['saveTrade'] }))
          }
        >
          <option value="thermal">3" Thermal</option>
          <option value="a4">A4 Sheet</option>
          <option value="both">Both Thermal &amp; A4</option>
          <option value="none">Do not print automatically</option>
        </select>

        <label>Token with Retail Bill</label>
        <label className="chk">
          <input
            type="checkbox"
            checked={form.tokenOn}
            onChange={(e) => setForm((p) => ({ ...p, tokenOn: e.target.checked }))}
          />{' '}
          Print kitchen/packing token with retail receipt
        </label>

        <label>Ask before printing</label>
        <label className="chk">
          <input
            type="checkbox"
            checked={form.ask}
            onChange={(e) => setForm((p) => ({ ...p, ask: e.target.checked }))}
          />{' '}
          Prompt Yes/No before auto printing after Save
        </label>

        <label>Thermal Left Offset (mm)</label>
        <input
          type="number"
          step="0.5"
          value={form.thermalLeft}
          onChange={(e) => setForm((p) => ({ ...p, thermalLeft: Number(e.target.value) || 0 }))}
        />

        <label>Sticker Left Offset (mm)</label>
        <input
          type="number"
          step="0.5"
          value={form.stickerLeft}
          onChange={(e) => setForm((p) => ({ ...p, stickerLeft: Number(e.target.value) || 0 }))}
        />
      </div>

      <div className="sf-bot">
        <button type="button" className="wbtn" onClick={downloadHelperBat}>
          Download Windows Print Helper (.bat)
        </button>
        <span className="sp" />
        <button type="button" className="wbtn primary" onClick={() => void handleSave()}>
          Save Settings
        </button>
        <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>
    </div>
  );
};
