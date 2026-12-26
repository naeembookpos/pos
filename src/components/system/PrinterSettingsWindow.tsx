import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PRINT_HELPER_BAT } from '../../assets/embedded';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { PosWindow, PrinterSettings } from '../../types/pos';
import { errText, fmtDate, toNum, todayISO } from '../../utils/format';
import { esc } from '../../utils/format';
import { labelCfg, labelOpt, labelsHTML } from '../../utils/barcode';
import { helperCall, runPrint } from '../../utils/printEngine';
import { IconClose, IconSave } from '../layout/Icons';

const ON_SAVE: [PrinterSettings['saveRetail'], string][] = [
  ['thermal', '3 Inch Thermal Print'],
  ['a4', 'Laser (A4) Print'],
  ['both', 'Thermal + Laser (A4)'],
  ['none', 'No bill print'],
];

interface HelperPrinter {
  name: string;
  network?: boolean;
}

type PrinterField =
  | 'billPrinter'
  | 'thermalPrinter'
  | 'tokenPrinter'
  | 'docPrinter'
  | 'repPrinter'
  | 'labelPrinter';

export const PrinterSettingsWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const { prn, savePrn, toast, dialog, confirmSave, closeWin, registerWinHandlers } = usePos();

  const [form, setForm] = useState<PrinterSettings>(() => ({ ...prn }));
  const [thermalLeftStr, setThermalLeftStr] = useState(() => String(prn.thermalLeft ?? 0));
  const [stickerLeftStr, setStickerLeftStr] = useState(() => String(prn.stickerLeft ?? 0));
  const [found, setFound] = useState<HelperPrinter[]>([]);
  const [statusCls, setStatusCls] = useState<'on' | 'off' | ''>('');
  const [statusMsg, setStatusMsg] = useState('');
  const [showGetHelper, setShowGetHelper] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const parseMargin = (raw: string) => {
    const n = toNum(String(raw).replace(/[^\d.-]/g, ''));
    return n === null ? 0 : Math.max(-20, Math.min(40, n));
  };

  const readCurrent = (): PrinterSettings => ({
    ...prn,
    ...form,
    thermalLeft: parseMargin(thermalLeftStr),
    stickerLeft: parseMargin(stickerLeftStr),
  });

  const isChanged = () => {
    const cur = readCurrent();
    return (Object.keys(cur) as (keyof PrinterSettings)[]).some((k) => {
      if (k === 'labels') return false;
      return cur[k] !== prn[k];
    });
  };

  const findPrinters = useCallback(async () => {
    if (!prn.key) {
      setStatusCls('off');
      setStatusMsg('To choose printers by name, get the Print Helper once on this computer.');
      setShowGetHelper(true);
      return;
    }
    setStatusCls('');
    setStatusMsg('Looking for printers...');
    setShowGetHelper(false);
    try {
      const d = (await helperCall(prn.key, '/printers', null, 8000)) as {
        printers?: (string | HelperPrinter)[];
      };
      if (!mountedRef.current) return;
      const list: HelperPrinter[] = (d.printers || []).map((p) =>
        typeof p === 'string' ? { name: p, network: false } : p,
      );
      setFound(list);
      setStatusCls('on');
      setStatusMsg(`Print Helper is running. Printers found: ${list.length}`);
      setShowGetHelper(false);
    } catch (e) {
      if (!mountedRef.current) return;
      setStatusCls('off');
      setStatusMsg(`${errText(e)}. Open "NBD Print Helper", then press Refresh.`);
      setShowGetHelper(true);
    }
  }, [prn.key]);

  useEffect(() => {
    void findPrinters();
  }, [findPrinters]);

  const getHelper = async () => {
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([PRINT_HELPER_BAT], { type: 'text/plain' }));
      a.download = 'NBD-Print-Helper.bat';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      toast(`Could not download: ${errText(e)}`, true);
      return;
    }
    dialog({
      title: 'Print Helper',
      html:
        'The file <b>NBD-Print-Helper.bat</b> has been downloaded.<br><br>1. Open it. A black window opens: minimize it, do not close it.<br>' +
        '2. Come back here and press <b>Refresh</b>. The printers of this computer will appear in the lists.<br><br>Open it every day before using the POS.',
      buttons: [{ label: 'OK', primary: true, cancel: true }],
    });
    setStatusCls('off');
    setStatusMsg('Open "NBD Print Helper", then press Refresh.');
    setShowGetHelper(true);
  };

  const doSaveAsync = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await savePrn(readCurrent());
    } catch (e) {
      busyRef.current = false;
      toast(`Not saved: ${errText(e)}`, true);
      return;
    }
    busyRef.current = false;
    toast('Printer settings saved.');
    closeWin(win.id, true);
  };

  const handleSave = () => {
    if (busyRef.current) return;
    confirmSave(() => {
      void doSaveAsync();
    }, 'setting');
  };

  const testPrinter = (k: PrinterField) => {
    const roll = k === 'thermalPrinter' || k === 'tokenPrinter';
    const name = String(form[k] || '');
    if (k === 'labelPrinter') {
      const lp = labelsHTML(
        'one',
        labelCfg(prn, 'one'),
        [
          {
            name: `TEST LABEL ${name || 'PRINT WINDOW'}`,
            bc: '1001',
            price: 100,
            title: true,
            exp: '',
          },
        ],
        labelOpt(prn),
      );
      const sh = parseMargin(stickerLeftStr);
      const pg = sh
        ? lp.replace('</head>', `<style>body{position:relative;left:${sh}mm}</style></head>`)
        : lp;
      void runPrint({ printer: name, pages: [pg] }, prn.key).catch(() => {});
      return;
    }
    const thLeft = parseMargin(thermalLeftStr);
    const page =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Test Print</title><style>@page{margin:${
        roll ? 0 : '12mm'
      }}body{${
        roll ? `width:66mm;margin:0 auto;position:relative;left:${thLeft}mm;` : ''
      }font-family:Arial,sans-serif;text-align:center}</style></head><body><h2>${esc(
        STORE.name,
      )}</h2><p>Printer test</p><p><b>${esc(name || 'Print window')}</b></p><p>${fmtDate(
        todayISO(),
        '/',
      )}</p></body></html>`;
    void runPrint({ printer: name, pages: [page] }, prn.key).catch(() => {});
  };

  const printerOptionsFor = (field: PrinterField): string[] => {
    const cur = String(form[field] || '');
    const list =
      field === 'billPrinter'
        ? found.filter((p) => !!p.network === (form.location === 'network'))
        : found;
    const names = list.map((p) => p.name);
    if (cur && !names.includes(cur)) names.unshift(cur);
    return names;
  };

  const prRow = (k: PrinterField, disabled?: boolean) => (
    <div className="pz-pr">
      <select
        disabled={disabled}
        value={String(form[k] || '')}
        onChange={(e) => setForm((p) => ({ ...p, [k]: e.target.value }))}
      >
        <option value="">Print window (ask printer)</option>
        {printerOptionsFor(k).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="tbtn"
        title="Print a test page on this printer"
        onClick={() => testPrinter(k)}
      >
        Test
      </button>
    </div>
  );

  const handlersRef = useRef({
    save: handleSave,
    beforeClose: () => {
      if (!isChanged()) return true;
      dialog({
        title: 'Printer Settings',
        html: 'The settings were changed but not saved. Close without saving?',
        buttons: [
          { label: 'Yes', primary: true, onClick: () => closeWin(win.id, true) },
          { label: 'No', cancel: true },
        ],
      });
      return false;
    },
  });
  handlersRef.current = {
    save: handleSave,
    beforeClose: () => {
      if (!isChanged()) return true;
      dialog({
        title: 'Printer Settings',
        html: 'The settings were changed but not saved. Close without saving?',
        buttons: [
          { label: 'Yes', primary: true, onClick: () => closeWin(win.id, true) },
          { label: 'No', cancel: true },
        ],
      });
      return false;
    },
  };
  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+s': () => handlersRef.current.save(),
        'ctrl+s': () => handlersRef.current.save(),
        'alt+c': () => closeWin(win.id),
      },
      beforeClose: () => handlersRef.current.beforeClose(),
    });
  }, [win.id, registerWinHandlers, closeWin]);

  return (
    <div className="pz">
      <h1>Printer Settings</h1>
      <div className={`pz-st${statusCls ? ` ${statusCls}` : ''}`}>
        <span className="pz-msg">{statusMsg}</span>
        {showGetHelper && (
          <button type="button" className="tbtn pz-get" onClick={() => void getHelper()}>
            Get Print Helper
          </button>
        )}
        <button type="button" className="tbtn pz-ref" onClick={() => void findPrinters()}>
          Refresh
        </button>
      </div>

      <fieldset>
        <legend>Bill Print Setting</legend>
        <div className="pz-g">
          <div className="pz-f">
            <label>Bill Printer Location:</label>
            <select
              value={form.location}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  location: e.target.value as 'local' | 'network',
                }))
              }
            >
              <option value="local">Local</option>
              <option value="network">Network</option>
            </select>
          </div>
          <div className="pz-f">
            <label>Bill Paper Type:</label>
            <select
              value={form.paper}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  paper: e.target.value as 'plain' | 'printed',
                }))
              }
            >
              <option value="plain">Plain</option>
              <option value="printed">Printed Letter Pad (no header)</option>
            </select>
          </div>
        </div>
      </fieldset>

      <div className="pz-g pz-in">
        <div className="pz-f">
          <label>Bill PaperType</label>
          <select
            value={form.billType}
            onChange={(e) =>
              setForm((p) => ({ ...p, billType: e.target.value as 'full' | 'half' }))
            }
          >
            <option value="full">1 Laser Full page</option>
            <option value="half">2 Laser Half page</option>
          </select>
        </div>
        <div className="pz-f">
          <label>Select Bill Printer:</label>
          {prRow('billPrinter')}
        </div>
      </div>

      <div className="pz-box">
        <div className="pz-g">
          <div className="pz-f">
            <label>When Retail Bill is Saved</label>
            <select
              value={form.saveRetail}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  saveRetail: e.target.value as PrinterSettings['saveRetail'],
                }))
              }
            >
              {ON_SAVE.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>

          <div className="pz-f">
            <label>Select 3 Inch Thermal Printer</label>
            {prRow('thermalPrinter')}
          </div>

          <div className="pz-f">
            <label>When Trade Bill is Saved</label>
            <select
              value={form.saveTrade}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  saveTrade: e.target.value as PrinterSettings['saveTrade'],
                }))
              }
            >
              {ON_SAVE.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <label className="pz-ck">
              <input
                type="checkbox"
                checked={!!form.ask}
                onChange={(e) => setForm((p) => ({ ...p, ask: e.target.checked }))}
              />
              Ask before printing
            </label>
          </div>

          <div className="pz-f">
            <label className="pz-ck">
              <input
                type="checkbox"
                checked={!!form.tokenOn}
                onChange={(e) => setForm((p) => ({ ...p, tokenOn: e.target.checked }))}
              />
              Print Bill Token
            </label>
            {prRow('tokenPrinter', !form.tokenOn)}
          </div>

          <div className="pz-f">
            <label>Documents Paper Type</label>
            <select
              value={form.docType}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  docType: e.target.value as 'laser' | 'full' | 'half',
                }))
              }
            >
              <option value="laser">Laser</option>
              <option value="full">Laser Full page (A4)</option>
              <option value="half">Laser Half page (A5)</option>
            </select>
          </div>

          <div className="pz-f">
            <label>Select Document Printer:</label>
            {prRow('docPrinter')}
          </div>

          <div className="pz-f">
            <label>Reports Paper Type</label>
            <select
              value={form.repType}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  repType: e.target.value as 'graphics' | 'text',
                }))
              }
            >
              <option value="graphics">Laser (Graphics)</option>
              <option value="text">Laser (Text only)</option>
            </select>
          </div>

          <div className="pz-f">
            <label>Select Report Printer:</label>
            {prRow('repPrinter')}
          </div>

          <div className="pz-f">
            <label>Select Bar Code Label Printer:</label>
            {prRow('labelPrinter')}
          </div>
        </div>
      </div>

      <div className="pz-bot">
        <div className="pz-mg">
          <label>Thermal Bill Print Left Margin</label>
          <input
            inputMode="decimal"
            title="Millimetres. Minus moves the print to the left."
            value={thermalLeftStr}
            onChange={(e) => setThermalLeftStr(e.target.value)}
          />
          <label>Bar Code Sticker Left Margin:</label>
          <input
            inputMode="decimal"
            title="Millimetres. Moves bar code labels and sticker sheets to the right (minus moves them left)."
            value={stickerLeftStr}
            onChange={(e) => setStickerLeftStr(e.target.value)}
          />
        </div>
        <button type="button" className="pz-btn pz-save" onClick={handleSave}>
          <IconSave />
          <span>
            <u>S</u>ave
          </span>
        </button>
        <button type="button" className="pz-btn pz-close" onClick={() => closeWin(win.id)}>
          <IconClose />
          <span>
            <u>C</u>lose
          </span>
        </button>
      </div>
    </div>
  );
};
