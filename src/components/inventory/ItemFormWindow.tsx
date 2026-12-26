import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePos } from '../../context/PosContext';
import { ADD_RIGHT } from '../../constants/permissions';
import { LIST_LABELS, PCT_FIELDS } from '../../constants/storeConfig';
import { IconClose, IconSave } from '../layout/Icons';
import type { Item, ItemSlab, PosWindow } from '../../types/pos';
import {
  cleanNum,
  cleanText,
  fmtDate,
  getPath,
  numStr,
  round2,
  setPath,
  toNum,
  todayISO,
  URDU_KEYS,
} from '../../utils/format';
import { nextCode } from '../../utils/posCalculations';

export interface ItemFormProps {
  editCode: number | null;
}

const ISZ_KEY = 'nbd_item_size';
const ISZ_MIN = 50;
const ISZ_MAX = 150;
const ISZ_STEP = 10;

const SLAB_EMPTY: ItemSlab = {};

function readStoredSize(): string {
  try {
    const v = localStorage.getItem(ISZ_KEY);
    if (v === 'fit' || (v && +v >= ISZ_MIN && +v <= ISZ_MAX && +v % ISZ_STEP === 0)) {
      return v;
    }
  } catch {
    /* storage blocked */
  }
  return 'fit';
}

function cloneItem(it: Item): Record<string, unknown> {
  return JSON.parse(JSON.stringify(it)) as Record<string, unknown>;
}

function emptyItem(code: number): Record<string, unknown> {
  return {
    code,
    itemName: '',
    printDesc: '',
    company: '',
    group: '',
    category: '',
    type: '',
    packing: '',
    stockLevel: '',
    shelf: 'NA',
    note: '',
    rp: '',
    discount: '',
    tp: '',
    tpDisc: '',
    pp: '',
    cost: '',
    wp: '',
    wpDisc: '',
    cartonQty: '1',
    smComm: '',
    companyRate: '',
    barcodes: Array(15).fill(''),
    barcodeQtys: Array(15).fill(''),
    flags: {},
    sticker: {},
    rpSlabs: [{}, {}, {}],
    tpSlabs: [{}, {}, {}],
    tdSlabs: [{}, {}, {}],
  };
}

function initFormState(existing: Item | undefined, nextItemCode: number): Record<string, unknown> {
  if (!existing) return emptyItem(nextItemCode);
  const copy = cloneItem(existing);
  const bcs = Array.isArray(copy.barcodes) ? [...copy.barcodes] : [];
  const qtys = Array.isArray(copy.barcodeQtys) ? [...copy.barcodeQtys] : [];
  while (bcs.length < 15) bcs.push('');
  while (qtys.length < 15) qtys.push('');
  copy.barcodes = bcs.slice(0, 15);
  copy.barcodeQtys = qtys.slice(0, 15);
  for (const sk of ['rpSlabs', 'tpSlabs', 'tdSlabs']) {
    const arr = Array.isArray(copy[sk]) ? [...(copy[sk] as ItemSlab[])] : [];
    while (arr.length < 3) arr.push({ ...SLAB_EMPTY });
    copy[sk] = arr.slice(0, 3);
  }
  if (!copy.flags || typeof copy.flags !== 'object') copy.flags = {};
  if (!copy.sticker || typeof copy.sticker !== 'object') copy.sticker = {};
  for (const p of PCT_FIELDS) {
    const raw = getPath(copy, p);
    if (raw !== undefined && raw !== null && raw !== '') {
      const n = toNum(raw);
      if (n !== null) setPath(copy, p, numStr(n));
    }
  }
  return copy;
}

export const ItemFormWindow: React.FC<{ win: PosWindow; props: ItemFormProps }> = ({
  win,
  props,
}) => {
  const {
    items,
    setItems,
    lists,
    setLists,
    bills,
    purchases,
    itemByCode,
    can,
    isAdmin,
    canSeeCost,
    dbTx,
    toast,
    dialog,
    confirmSave,
    closeWin,
    registerWinHandlers,
    bumpRefresh,
    deskRef,
    updateWinGeom,
  } = usePos();

  const existing = props.editCode != null ? itemByCode(props.editCode) : undefined;
  const isNew = !existing;
  const showCost = canSeeCost();

  const [form, setForm] = useState<Record<string, unknown>>(() =>
    initFormState(existing, nextCode(items)),
  );
  const [urduOn, setUrduOn] = useState(true);
  const [itemSize, setItemSize] = useState<string>(readStoredSize);
  const [zoomNow, setZoomNow] = useState<number>(100);
  const [status, setStatus] = useState<{ msg: string; kind: '' | 'ok' | 'err' | 'warn' }>({
    msg: '',
    kind: '',
  });
  const [wzHost, setWzHost] = useState<HTMLElement | null>(null);

  const formRef = useRef<HTMLFormElement>(null);
  const companyRef = useRef<HTMLSelectElement>(null);
  const snapRef = useRef('');
  const baseWantRef = useRef<[number, number]>([...win.want]);

  useEffect(() => {
    snapRef.current = JSON.stringify(form);
    setWzHost(document.getElementById('wz-' + win.id));
    requestAnimationFrame(() => companyRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win.id]);

  // Fit Screen / Screen Size control matching NBD_POS addSizeControl()
  const runFit = useCallback((sizeChoice: string) => {
    const el = formRef.current;
    const body = el?.parentElement;
    if (!el || !body || !body.isConnected || !body.clientWidth || !body.clientHeight) return;

    if (sizeChoice === 'fit') {
      const over = body.style.overflow;
      body.style.overflow = 'hidden';
      el.style.minHeight = '0';
      const best = (wide: boolean, minW: number) => {
        el.classList.toggle('wide', wide);
        let lo = 40;
        let hi = Math.min(ISZ_MAX, Math.floor((body.clientWidth / minW) * 100));
        while (lo < hi) {
          const p = Math.ceil((lo + hi) / 2);
          el.style.zoom = String(p / 100);
          if (
            el.getBoundingClientRect().height <= body.getBoundingClientRect().height &&
            body.scrollWidth <= body.clientWidth
          ) {
            lo = p;
          } else {
            hi = p - 1;
          }
        }
        return lo;
      };
      const pw = best(true, 1800);
      const pn = best(false, 1250);
      const now = Math.max(pw, pn);
      el.classList.toggle('wide', pw > pn);
      el.style.zoom = String(now / 100);
      el.style.minHeight = '';
      body.style.overflow = over;
      setZoomNow(now);
    } else {
      const now = Number(sizeChoice) || 100;
      el.classList.remove('wide');
      el.style.zoom = now === 100 ? '' : String(now / 100);
      setZoomNow(now);
    }
  }, []);

  const applyWindowSize = useCallback(
    (sizeChoice: string) => {
      const isFit = sizeChoice === 'fit';
      const k = isFit ? 1 : (Number(sizeChoice) || 100) / 100;
      const base = baseWantRef.current;
      const W = deskRef.current?.clientWidth || window.innerWidth;
      const H = deskRef.current?.clientHeight || window.innerHeight;
      const wantW = isFit ? Math.max(base[0], W) : Math.round(base[0] * k);
      const wantH = isFit ? Math.max(base[1], H) : Math.round(base[1] * k);
      if (!win.maximized && W && H) {
        const ww = Math.max(320, Math.min(wantW, W - 8));
        const hh = Math.max(180, Math.min(wantH, H - 8));
        updateWinGeom(win.id, {
          width: ww,
          height: hh,
          left: Math.max(0, (W - ww) / 2),
          top: Math.max(0, (H - hh) / 2),
          want: [wantW, wantH],
          set: [ww, hh],
        });
      }
    },
    [deskRef, updateWinGeom, win.id, win.maximized],
  );

  const chooseSize = useCallback(
    (next: string | number) => {
      const v = String(next);
      setItemSize(v);
      try {
        localStorage.setItem(ISZ_KEY, v);
      } catch {
        /* storage blocked */
      }
      applyWindowSize(v);
      requestAnimationFrame(() => runFit(v));
    },
    [applyWindowSize, runFit],
  );

  useLayoutEffect(() => {
    if (itemSize !== '100') {
      applyWindowSize(itemSize);
    }
    const raf = requestAnimationFrame(() => runFit(itemSize));
    return () => cancelAnimationFrame(raf);
    // Apply initial sizing once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    runFit(itemSize);
    const winEl = formRef.current?.closest('.win');
    if (!winEl || !window.ResizeObserver) return;
    let rt = 0;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(rt);
      rt = window.setTimeout(() => {
        if (itemSize === 'fit' && formRef.current?.isConnected) {
          runFit('fit');
        }
      }, 40);
    });
    ro.observe(winEl);
    return () => {
      ro.disconnect();
      window.clearTimeout(rt);
    };
  }, [itemSize, runFit]);

  const setField = useCallback((path: string, val: unknown) => {
    setForm((prev) => {
      const next = JSON.parse(JSON.stringify(prev)) as Record<string, unknown>;
      setPath(next, path, val);
      return next;
    });
  }, []);

  const getStr = (path: string): string => {
    const v = getPath(form, path);
    return v === undefined || v === null ? '' : String(v);
  };

  const getBool = (path: string): boolean => Boolean(getPath(form, path));

  // Lock fields by granular permission when editing an existing item
  const isFieldLocked = useCallback(
    (path: string): boolean => {
      if (isAdmin() || isNew) return false;
      const check = (perm: string) => !can(perm);
      if (path === 'itemName') return check('inventory.edit.item_name');
      if (path === 'printDesc') return check('inventory.edit.print_name');
      if (path === 'rp') return check('inventory.edit.retail_price') && check('inventory.edit.print_rate');
      if (path === 'discount') return check('inventory.edit.sale_discount');
      if (path === 'tp') return check('inventory.edit.trade_price');
      if (path === 'tpDisc') return check('inventory.edit.purchase_discount');
      if (path === 'wp' || path === 'wpDisc') return check('inventory.edit.w_sale_price');
      if (path === 'pp' || path === 'cost') return check('inventory.edit.cost_price_nrv');
      if (path === 'stockLevel') return check('inventory.edit.minimum_level');
      if (path === 'smComm') return check('inventory.edit.sm_commission');
      if (path === 'company') return check('inventory.edit.company');
      if (path === 'group') return check('inventory.edit.item_group');
      if (path === 'shelf') return check('inventory.edit.shelf_no');
      if (path.startsWith('rpSlabs')) return check('inventory.edit.retail_price_slabs');
      if (path.startsWith('tpSlabs') || path.startsWith('tdSlabs')) {
        return check('inventory.edit.w_sale_price_slabs');
      }
      if (path.startsWith('barcodes') || path.startsWith('barcodeQtys')) {
        return check('inventory.edit.bar_code');
      }
      return false;
    },
    [can, isAdmin, isNew],
  );

  const addListValue = (field: 'company' | 'group' | 'category' | 'type') => {
    const right = ADD_RIGHT[field];
    if (right && !can(right)) {
      toast('You do not have permission to add ' + (LIST_LABELS[field] || field) + '.', true);
      return;
    }
    const label = LIST_LABELS[field] || field;
    let typed = '';
    dialog({
      title: 'Add ' + label,
      body: (
        <div>
          <label style={{ display: 'block', marginBottom: 4 }}>New {label}:</label>
          <input
            type="text"
            autoFocus
            style={{ width: '100%', padding: '5px 8px', fontSize: 13 }}
            onChange={(e) => {
              typed = e.target.value;
            }}
          />
        </div>
      ),
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        {
          label: 'Add',
          primary: true,
          value: 'ok',
          onClick: () => {
            void (async () => {
              const v = cleanText(typed);
              if (!v) return;
              const curArr = lists[field] || [];
              if (!curArr.some((x) => x.toLowerCase() === v.toLowerCase())) {
                const nextLists = { ...lists, [field]: [...curArr, v] };
                await dbTx([{ store: 'meta', op: 'put', key: 'lists', value: nextLists }]);
                setLists(nextLists);
                bumpRefresh();
              }
              setField(field, v);
            })();
          },
        },
      ],
    });
  };

  const buildCleanedRecord = (): Item | null => {
    const name = cleanText(String(form.itemName || ''));
    if (!name) {
      setStatus({ msg: 'Please enter Item Name.', kind: 'err' });
      toast('Item Name is required', true);
      return null;
    }
    const code = Number(form.code);
    const out: Record<string, unknown> = {
      ...cloneItem(form as unknown as Item),
      code,
      itemName: name,
      printDesc: cleanText(String(form.printDesc || '')) || name,
      packing: cleanText(String(form.packing || '')),
      shelf: cleanText(String(form.shelf || '')),
      note: cleanText(String(form.note || '')),
    };

    const numKeys = [
      'stockLevel', 'rp', 'discount', 'tp', 'tpDisc', 'pp', 'cost',
      'wp', 'wpDisc', 'cartonQty', 'smComm', 'companyRate',
    ];
    for (const k of numKeys) {
      if (!showCost && existing && (k === 'pp' || k === 'cost')) {
        out[k] = existing[k] ?? '';
        continue;
      }
      const rawStr = String(out[k] ?? '').trim();
      if (rawStr !== '' && toNum(rawStr) === null) {
        setStatus({ msg: `Invalid number in ${k}.`, kind: 'err' });
        toast(`Invalid number in ${k}`, true);
        return null;
      }
      out[k] = cleanNum(rawStr);
    }

    for (const p of PCT_FIELDS) {
      const raw = getPath(form, p);
      if (raw !== '' && raw !== undefined && raw !== null) {
        const n = toNum(raw);
        if (n === null || n < 0 || n > 100) {
          setStatus({ msg: `Percentage field (${p}) must be between 0 and 100.`, kind: 'err' });
          toast('Percentage values must be between 0 and 100', true);
          return null;
        }
      }
    }

    const rawBcs = (form.barcodes as string[]) || [];
    const rawQtys = (form.barcodeQtys as (string | number)[]) || [];
    const cleanBcs: string[] = [];
    const cleanQtys: (string | number)[] = [];
    const seenLocal = new Set<string>();
    for (let i = 0; i < 15; i++) {
      const bc = cleanText(rawBcs[i] || '');
      const qStr = String(rawQtys[i] ?? '').trim();
      if (i >= 10 && qStr !== '') {
        const qNum = toNum(qStr);
        if (qNum === null || qNum <= 0) {
          setStatus({ msg: `Barcode ${i + 1} Qty must be greater than 0.`, kind: 'err' });
          toast(`Barcode ${i + 1} Qty must be greater than 0`, true);
          return null;
        }
      }
      const bq = cleanNum(qStr);
      cleanBcs.push(bc);
      cleanQtys.push(bc ? bq : '');
      if (bc) {
        if (seenLocal.has(bc)) {
          setStatus({ msg: `Duplicate barcode "${bc}" in this item.`, kind: 'err' });
          toast(`Duplicate barcode "${bc}" in this item`, true);
          return null;
        }
        seenLocal.add(bc);
        const dup = items.find(
          (it) => it.code !== code && (it.barcodes || []).some((x) => cleanText(x) === bc),
        );
        if (dup) {
          setStatus({
            msg: `Barcode "${bc}" already belongs to [${dup.code}] ${dup.itemName}.`,
            kind: 'err',
          });
          toast(`Barcode "${bc}" is already assigned to [${dup.code}] ${dup.itemName}`, true);
          return null;
        }
      }
    }
    out.barcodes = cleanBcs;
    out.barcodeQtys = cleanQtys;

    for (const sk of ['rpSlabs', 'tpSlabs', 'tdSlabs']) {
      const arr = ((form[sk] as ItemSlab[]) || []).map((s) => ({
        qty: cleanNum(String(s.qty ?? '')),
        rate: cleanNum(String(s.rate ?? '')),
        ...(sk !== 'tpSlabs' ? { disc: cleanNum(String(s.disc ?? '')) } : {}),
      }));
      out[sk] = arr;
    }

    const st = (form.sticker as Record<string, unknown>) || {};
    out.sticker = {
      price: Boolean(st.price),
      title: Boolean(st.title),
      expiry: Boolean(st.expiry),
      name: cleanText(String(st.name || '')),
    };

    const today = todayISO();
    if (isNew) {
      out.createdOn = today;
      out.createdAt = new Date().toISOString();
    } else {
      out.updatedOn = today;
    }
    if (!existing || String(out.cost) !== String(existing.cost ?? '')) {
      out.costUpdatedOn = today;
    }
    return out as unknown as Item;
  };

  const handleSave = (andClose = false) => {
    if (isNew && !can('inventory.new_item')) {
      toast('Permission denied: New Item', true);
      return;
    }
    if (!isNew && !can('inventory.edit_item')) {
      toast('Permission denied: Edit Item', true);
      return;
    }
    const rec = buildCleanedRecord();
    if (!rec) return;
    confirmSave(async () => {
      await dbTx([{ store: 'items', op: 'put', value: rec }]);
      const idx = items.findIndex((x) => x.code === rec.code);
      const nextItems =
        idx >= 0
          ? [...items.slice(0, idx), rec, ...items.slice(idx + 1)]
          : [...items, rec];
      setItems(nextItems);
      bumpRefresh();
      toast(isNew ? `Item ${rec.code} added` : `Item ${rec.code} updated`);
      if (isNew && !andClose) {
        const nextForm = emptyItem(nextCode(nextItems));
        setForm(nextForm);
        snapRef.current = JSON.stringify(nextForm);
        setStatus({ msg: `Saved item ${rec.code} (${rec.itemName}).`, kind: 'ok' });
        requestAnimationFrame(() => companyRef.current?.focus());
      } else {
        snapRef.current = JSON.stringify(form);
        closeWin(win.id, true);
      }
    }, isNew ? `add item ${rec.code}` : `save changes to item ${rec.code}`);
  };

  const handleDelete = () => {
    if (isNew || !existing) return;
    if (!can('inventory.delete_item')) {
      toast('Permission denied: Delete Item', true);
      return;
    }
    const usedInBill = bills.some((b) => b.lines.some((l) => l.code === existing.code));
    const usedInPur = purchases.some((p) => p.lines.some((l) => l.code === existing.code));
    if (usedInBill || usedInPur) {
      toast('Cannot delete: item is used in existing bills or purchases.', true);
      return;
    }
    dialog({
      title: 'Delete Item',
      text: `Delete item [${existing.code}] ${existing.itemName}?`,
      buttons: [
        { label: 'Cancel', value: 'no' },
        {
          label: 'Delete',
          primary: true,
          value: 'yes',
          onClick: () => {
            void (async () => {
              await dbTx([{ store: 'items', op: 'delete', key: existing.code }]);
              setItems((prev) => prev.filter((x) => x.code !== existing.code));
              bumpRefresh();
              toast(`Item ${existing.code} deleted`);
              closeWin(win.id, true);
            })();
          },
        },
      ],
    });
  };

  // Keep latest handlers in refs so registerWinHandlers runs only once per window
  const latestRef = useRef({
    form,
    handleSave,
    handleDelete,
    buildCleanedRecord,
  });
  latestRef.current = { form, handleSave, handleDelete, buildCleanedRecord };

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+s': () => latestRef.current.handleSave(false),
        'ctrl+s': () => latestRef.current.handleSave(false),
        'alt+d': () => latestRef.current.handleDelete(),
        'alt+c': () => closeWin(win.id),
      },
      beforeClose: () => {
        if (JSON.stringify(latestRef.current.form) === snapRef.current) return true;
        dialog({
          title: 'Unsaved changes',
          text: 'Save changes to this item before closing?',
          buttons: [
            { label: 'Cancel', cancel: true },
            { label: 'Discard', onClick: () => closeWin(win.id, true) },
            {
              label: 'Save',
              primary: true,
              onClick: () => {
                const rec = latestRef.current.buildCleanedRecord();
                if (!rec) return false;
                void dbTx([{ store: 'items', op: 'put', value: rec }]).then(() => {
                  setItems((prev) => {
                    const idx = prev.findIndex((x) => x.code === rec.code);
                    return idx >= 0
                      ? [...prev.slice(0, idx), rec, ...prev.slice(idx + 1)]
                      : [...prev, rec];
                  });
                  bumpRefresh();
                  closeWin(win.id, true);
                });
              },
            },
          ],
        });
        return false;
      },
    });
  }, [win.id, registerWinHandlers, closeWin, dialog, dbTx, setItems, bumpRefresh]);

  // Enter moves to next editable field
  const handleFormKeyDown: React.KeyboardEventHandler<HTMLFormElement> = (e) => {
    if (e.key !== 'Enter') return;
    const t = e.target as HTMLElement;
    if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'SELECT')) return;
    if ((t as HTMLInputElement).type === 'checkbox') return;
    e.preventDefault();
    const els = Array.from(
      formRef.current?.querySelectorAll<HTMLElement>(
        'input:not([disabled]):not([readonly]):not([type="checkbox"]), select:not([disabled])',
      ) || [],
    ).filter((el) => el.offsetParent !== null);
    const i = els.indexOf(t);
    if (i >= 0 && i + 1 < els.length) {
      els[i + 1].focus();
      if (els[i + 1] instanceof HTMLInputElement) {
        (els[i + 1] as HTMLInputElement).select();
      }
    }
  };

  // Phonetic Urdu typing on Print Description (اردو) + Ctrl+Space toggle
  const handlePrintDescKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.ctrlKey && e.code === 'Space') {
      e.preventDefault();
      setUrduOn((u) => !u);
      return;
    }
    if (!urduOn || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1) return;
    const mapped = URDU_KEYS[e.key];
    if (!mapped) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const nextVal = el.value.slice(0, start) + mapped + el.value.slice(end);
    setField('printDesc', nextVal);
    requestAnimationFrame(() => {
      el.setSelectionRange(start + mapped.length, start + mapped.length);
    });
  };

  const renderCombo = (
    field: 'company' | 'group' | 'category' | 'type',
    selectRef?: React.RefObject<HTMLSelectElement>,
  ) => {
    const val = getStr(field);
    const opts = Array.from(new Set([...(lists[field] || []), ...(val ? [val] : [])]));
    const locked = isFieldLocked(field);
    return (
      <div key={field}>
        <span className="cap b">{LIST_LABELS[field]}</span>
        <div className="combo">
          <button
            type="button"
            className="plus"
            data-add={field}
            tabIndex={-1}
            title={'Add new ' + LIST_LABELS[field]}
            disabled={locked}
            onClick={() => addListValue(field)}
          >
            +
          </button>
          <select
            ref={selectRef}
            name={field}
            data-list={field}
            value={val}
            disabled={locked}
            onChange={(e) => setField(field, e.target.value)}
          >
            <option value=""></option>
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  };

  const netText = (ratePath: string, discPath: string): string => {
    const r = toNum(getPath(form, ratePath));
    if (r === null || r <= 0) return '';
    const dStr = getStr(discPath);
    const d = toNum(dStr);
    if (d === null || d === 0) return '';
    return 'Net: ' + numStr(round2(r * (1 - d / 100)));
  };

  const renderBox = (
    label: string,
    name: string,
    width: number,
    opts?: { num?: boolean; maxLength?: number; hidden?: boolean; after?: React.ReactNode },
  ) => {
    const locked = isFieldLocked(name);
    const masked = opts?.hidden;
    return (
      <div
        className="f"
        style={{ width, ...(masked ? { visibility: 'hidden' } : undefined) }}
      >
        <span className="cap">{label}</span>
        <input
          type="text"
          name={name}
          className={
            (opts?.num ? 'num r' : '') + (locked ? ' locked' : '')
          }
          inputMode={opts?.num ? 'decimal' : undefined}
          maxLength={opts?.maxLength}
          disabled={locked || masked}
          value={masked ? '' : getStr(name)}
          onChange={(e) => setField(name, e.target.value)}
        />
        {opts?.after}
      </div>
    );
  };

  const hasName = Boolean(cleanText(getStr('itemName')));
  const saveAllowed = isNew ? can('inventory.new_item') : can('inventory.edit_item');
  const saveDisabled = !hasName || !saveAllowed;

  const barcodes = (form.barcodes as string[]) || [];
  const barcodeQtys = (form.barcodeQtys as (string | number)[]) || [];
  const rpSlabs = (form.rpSlabs as ItemSlab[]) || [{}, {}, {}];
  const tpSlabs = (form.tpSlabs as ItemSlab[]) || [{}, {}, {}];
  const tdSlabs = (form.tdSlabs as ItemSlab[]) || [{}, {}, {}];

  const sizeOptions: number[] = [];
  for (let p = ISZ_MIN; p <= ISZ_MAX; p += ISZ_STEP) sizeOptions.push(p);

  return (
    <>
      {wzHost &&
        createPortal(
          <div
            className="wz"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <span>Screen Size:</span>
            <button
              type="button"
              title="Smaller"
              disabled={zoomNow <= ISZ_MIN}
              onClick={() =>
                chooseSize(Math.max(ISZ_MIN, (Math.ceil(zoomNow / ISZ_STEP) - 1) * ISZ_STEP))
              }
            >
              &minus;
            </button>
            <select
              title="Size of this screen"
              value={itemSize}
              onChange={(e) => chooseSize(e.target.value)}
            >
              <option value="fit">
                {itemSize === 'fit' ? `Fit (${Math.round(zoomNow)}%)` : 'Fit Screen'}
              </option>
              {sizeOptions.map((p) => (
                <option key={p} value={String(p)}>
                  {p}%
                </option>
              ))}
            </select>
            <button
              type="button"
              title="Larger"
              disabled={zoomNow >= ISZ_MAX}
              onClick={() =>
                chooseSize(Math.min(ISZ_MAX, (Math.floor(zoomNow / ISZ_STEP) + 1) * ISZ_STEP))
              }
            >
              +
            </button>
          </div>,
          wzHost,
        )}

      <form
        ref={formRef}
        className="itemform"
        autoComplete="off"
        noValidate
        onKeyDown={handleFormKeyDown}
        onSubmit={(e) => {
          e.preventDefault();
          handleSave(false);
        }}
      >
        <div className="if-head">
          <h1 className="if-title">{isNew ? 'New Item' : 'Edit Item'}</h1>
          <div className="if-date">
            Date: {fmtDate(existing?.createdOn || todayISO())}
          </div>
          <label className="if-note">
            <span className="b">Note:</span>
            <textarea
              name="note"
              maxLength={500}
              value={getStr('note')}
              onChange={(e) => setField('note', e.target.value)}
            />
          </label>
        </div>

        <div className="if-combos">
          {renderCombo('company', companyRef)}
          {renderCombo('group')}
          {renderCombo('category')}
          {renderCombo('type')}
        </div>

        <div className="if-row">
          <div className="f" style={{ width: 120 }}>
            <span className="cap">Item Code</span>
            <input
              type="text"
              className="codebox"
              readOnly
              tabIndex={-1}
              value={getStr('code')}
            />
          </div>
          <div className="f" style={{ flex: 1 }}>
            <span className="cap">Item Name</span>
            <input
              type="text"
              name="itemName"
              maxLength={120}
              className={isFieldLocked('itemName') ? 'locked' : undefined}
              disabled={isFieldLocked('itemName')}
              value={getStr('itemName')}
              onChange={(e) => setField('itemName', e.target.value)}
            />
          </div>
          <div className="f" style={{ flex: 1 }}>
            <span className="cap">
              Print Description (اردو){' '}
              <button
                type="button"
                tabIndex={-1}
                className="urdu-tg"
                title="Urdu typing on/off (Ctrl+Space)"
                onClick={() => setUrduOn((u) => !u)}
              >
                {urduOn ? 'Urdu: ON' : 'Urdu: OFF'}
              </button>
            </span>
            <input
              type="text"
              className={'urdu' + (isFieldLocked('printDesc') ? ' locked' : '')}
              name="printDesc"
              maxLength={120}
              dir="rtl"
              lang="ur"
              spellCheck={false}
              autoComplete="off"
              placeholder="اردو میں نام"
              disabled={isFieldLocked('printDesc')}
              value={getStr('printDesc')}
              onKeyDown={handlePrintDescKeyDown}
              onChange={(e) => setField('printDesc', e.target.value)}
            />
          </div>
          {renderBox('Packing', 'packing', 150, { maxLength: 30 })}
          <div className="gp" style={{ width: 24, flex: 'none' }} />
          {renderBox('Stock Level', 'stockLevel', 160, { num: true })}
          {renderBox('Shelf#', 'shelf', 130, { maxLength: 20 })}
        </div>

        <div className="if-main">
          <div className="if-left">
            <div className="if-row top">
              {renderBox('Retail (RP)', 'rp', 118, { num: true })}
              {renderBox('Retail Disc %', 'discount', 96, {
                num: true,
                after: <div className="netrp">{netText('rp', 'discount')}</div>,
              })}
              {renderBox('Trade (TP)', 'tp', 118, { num: true })}
              {renderBox('TP Disc %', 'tpDisc', 96, {
                num: true,
                after: <div className="nettp">{netText('tp', 'tpDisc')}</div>,
              })}
              {renderBox('Purchase (PP)', 'pp', 118, { num: true, hidden: !showCost })}
              {renderBox('Cost Price', 'cost', 118, {
                num: true,
                hidden: !showCost,
                after: <div className="costnote">Avg, updated by purchases</div>,
              })}
              {renderBox('W/Sale (WP)', 'wp', 118, { num: true })}
              {renderBox('Trade Disc %', 'wpDisc', 96, {
                num: true,
                after: <div className="netwp">{netText('wp', 'wpDisc')}</div>,
              })}
            </div>

            <div className="if-row">
              {renderBox('Carton Qty', 'cartonQty', 104, { num: true })}
              <div className="gp" style={{ width: 210, flex: 'none' }} />
              {renderBox('SM Comm%', 'smComm', 90, { num: true })}
              <div className="gp" style={{ width: 160, flex: 'none' }} />
              {renderBox('Company Rate', 'companyRate', 116, { num: true })}
            </div>

            <div className="if-lower">
              <fieldset className="grp">
                <legend>Bar Codes</legend>
                <div className="bc">
                  {Array.from({ length: 10 }, (_, i) => (
                    <React.Fragment key={i}>
                      <span>{i + 1}:</span>
                      <input
                        type="text"
                        className={
                          'bsingle' + (isFieldLocked('barcodes') ? ' locked' : '')
                        }
                        name={'barcodes.' + i}
                        maxLength={40}
                        placeholder="Scan barcode"
                        disabled={isFieldLocked('barcodes')}
                        value={barcodes[i] ?? ''}
                        onChange={(e) => setField('barcodes.' + i, e.target.value)}
                      />
                    </React.Fragment>
                  ))}
                </div>
              </fieldset>

              <div className="if-third">
                <fieldset className="grp sticks">
                  <legend>Bar Codes Stickers</legend>
                  <label className="ck">
                    <input
                      type="checkbox"
                      name="sticker.price"
                      checked={getBool('sticker.price')}
                      onChange={(e) => setField('sticker.price', e.target.checked)}
                    />
                    Price Print
                  </label>
                  <label className="ck">
                    <input
                      type="checkbox"
                      name="sticker.title"
                      checked={getBool('sticker.title')}
                      onChange={(e) => setField('sticker.title', e.target.checked)}
                    />
                    Title Print
                  </label>
                  <label className="ck">
                    <input
                      type="checkbox"
                      name="sticker.expiry"
                      checked={getBool('sticker.expiry')}
                      onChange={(e) => setField('sticker.expiry', e.target.checked)}
                    />
                    Expiry Date Print
                  </label>
                  <span className="cap" style={{ marginTop: 6 }}>
                    Bar Code Sticker Name
                  </span>
                  <input
                    type="text"
                    name="sticker.name"
                    maxLength={40}
                    autoComplete="off"
                    value={getStr('sticker.name')}
                    onChange={(e) => setField('sticker.name', e.target.value)}
                  />
                </fieldset>

                <fieldset className="grp">
                  <legend>Trade Price Slabs</legend>
                  <div className="sgrid" style={{ gridTemplateColumns: 'auto 1fr 1.5fr' }}>
                    <span />
                    <span className="sh">Qty</span>
                    <span className="sh">Rate</span>
                    {[0, 1, 2].map((i) => (
                      <React.Fragment key={i}>
                        <span className="sl">Slab {i + 1}:</span>
                        <input
                          type="text"
                          name={'tpSlabs.' + i + '.qty'}
                          className={'num r' + (isFieldLocked('tpSlabs') ? ' locked' : '')}
                          inputMode="decimal"
                          disabled={isFieldLocked('tpSlabs')}
                          value={String(tpSlabs[i]?.qty ?? '')}
                          onChange={(e) => setField('tpSlabs.' + i + '.qty', e.target.value)}
                        />
                        <input
                          type="text"
                          name={'tpSlabs.' + i + '.rate'}
                          className={'num r' + (isFieldLocked('tpSlabs') ? ' locked' : '')}
                          inputMode="decimal"
                          disabled={isFieldLocked('tpSlabs')}
                          value={String(tpSlabs[i]?.rate ?? '')}
                          onChange={(e) => setField('tpSlabs.' + i + '.rate', e.target.value)}
                        />
                      </React.Fragment>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="grp">
                  <legend>Retail Price Slabs</legend>
                  <div className="sgrid" style={{ gridTemplateColumns: 'auto 1fr 1.2fr 1.2fr' }}>
                    <span />
                    <span className="sh">Qty</span>
                    <span className="sh">Rate</span>
                    <span className="sh">Discount%</span>
                    {[0, 1, 2].map((i) => (
                      <React.Fragment key={i}>
                        <span className="sl">Slab {i + 1}:</span>
                        <input
                          type="text"
                          name={'rpSlabs.' + i + '.qty'}
                          className={'num r' + (isFieldLocked('rpSlabs') ? ' locked' : '')}
                          inputMode="decimal"
                          disabled={isFieldLocked('rpSlabs')}
                          value={String(rpSlabs[i]?.qty ?? '')}
                          onChange={(e) => setField('rpSlabs.' + i + '.qty', e.target.value)}
                        />
                        <input
                          type="text"
                          name={'rpSlabs.' + i + '.rate'}
                          className={'num r' + (isFieldLocked('rpSlabs') ? ' locked' : '')}
                          inputMode="decimal"
                          disabled={isFieldLocked('rpSlabs')}
                          value={String(rpSlabs[i]?.rate ?? '')}
                          onChange={(e) => setField('rpSlabs.' + i + '.rate', e.target.value)}
                        />
                        <input
                          type="text"
                          name={'rpSlabs.' + i + '.disc'}
                          className={'num r' + (isFieldLocked('rpSlabs') ? ' locked' : '')}
                          inputMode="decimal"
                          disabled={isFieldLocked('rpSlabs')}
                          value={String(rpSlabs[i]?.disc ?? '')}
                          onChange={(e) => setField('rpSlabs.' + i + '.disc', e.target.value)}
                        />
                      </React.Fragment>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="grp">
                  <legend>Trade Discount Slabs</legend>
                  <div className="sgrid" style={{ gridTemplateColumns: 'auto 1fr 1.3fr' }}>
                    <span />
                    <span className="sh">Qty</span>
                    <span className="sh">Discount%</span>
                    {[0, 1, 2].map((i) => (
                      <React.Fragment key={i}>
                        <span className="sl">Slab {i + 1}:</span>
                        <input
                          type="text"
                          name={'tdSlabs.' + i + '.qty'}
                          className={'num r' + (isFieldLocked('tdSlabs') ? ' locked' : '')}
                          inputMode="decimal"
                          disabled={isFieldLocked('tdSlabs')}
                          value={String(tdSlabs[i]?.qty ?? '')}
                          onChange={(e) => setField('tdSlabs.' + i + '.qty', e.target.value)}
                        />
                        <input
                          type="text"
                          name={'tdSlabs.' + i + '.disc'}
                          className={'num r' + (isFieldLocked('tdSlabs') ? ' locked' : '')}
                          inputMode="decimal"
                          disabled={isFieldLocked('tdSlabs')}
                          value={String(tdSlabs[i]?.disc ?? '')}
                          onChange={(e) => setField('tdSlabs.' + i + '.disc', e.target.value)}
                        />
                      </React.Fragment>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="grp">
                  <legend>Barcodes with Qty</legend>
                  <div className="bc">
                    <span />
                    <span className="bh">Barcode</span>
                    <span className="bh">Qty</span>
                    {Array.from({ length: 5 }, (_, k) => {
                      const i = 10 + k;
                      return (
                        <React.Fragment key={i}>
                          <span>{i + 1}:</span>
                          <input
                            type="text"
                            name={'barcodes.' + i}
                            maxLength={40}
                            placeholder="Scan barcode"
                            className={isFieldLocked('barcodes') ? 'locked' : undefined}
                            disabled={isFieldLocked('barcodes')}
                            value={barcodes[i] ?? ''}
                            onChange={(e) => setField('barcodes.' + i, e.target.value)}
                          />
                          <input
                            type="text"
                            name={'barcodeQtys.' + i}
                            className={
                              'num r' + (isFieldLocked('barcodeQtys') ? ' locked' : '')
                            }
                            inputMode="decimal"
                            maxLength={8}
                            placeholder="1"
                            title="Qty picked in Retail, Trade Sale and Purchase when this barcode is scanned"
                            disabled={isFieldLocked('barcodeQtys')}
                            value={String(barcodeQtys[i] ?? '')}
                            onChange={(e) => setField('barcodeQtys.' + i, e.target.value)}
                          />
                        </React.Fragment>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
            </div>
          </div>

          <div className="if-side">
            <div className="if-btns">
              <button type="submit" className="wbtn save" disabled={saveDisabled}>
                <IconSave />
                <span>
                  <u>S</u>ave
                </span>
              </button>
              <button
                type="button"
                className="wbtn close"
                onClick={() => closeWin(win.id)}
              >
                <IconClose />
                <span>
                  <u>C</u>lose
                </span>
              </button>
            </div>
          </div>
        </div>

        <div className={'if-status' + (status.kind ? ' ' + status.kind : '')}>
          {status.msg}
        </div>
      </form>
    </>
  );
};
