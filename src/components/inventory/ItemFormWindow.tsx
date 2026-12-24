import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePos } from '../../context/PosContext';
import { ADD_RIGHT } from '../../constants/permissions';
import { FLAGS, LIST_LABELS, PCT_FIELDS } from '../../constants/storeConfig';
import type { Item, ItemSlab, PosWindow } from '../../types/pos';
import {
  cleanNum,
  cleanText,
  getPath,
  numStr,
  setPath,
  toNum,
  todayISO,
  URDU_KEYS,
} from '../../utils/format';
import { nextCode } from '../../utils/posCalculations';

export interface ItemFormProps {
  editCode: number | null;
}

const PCT_SET = new Set(PCT_FIELDS);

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
    shelf: '',
    note: '',
    rp: '',
    discount: '',
    tp: '',
    tpDisc: '',
    pp: '',
    cost: '',
    wp: '',
    wpDisc: '',
    cartonQty: '',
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

const SLAB_EMPTY: ItemSlab = {};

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
    setWinMax,
  } = usePos();

  const existing = props.editCode != null ? itemByCode(props.editCode) : undefined;
  const isNew = !existing;
  const showCost = canSeeCost();

  const [form, setForm] = useState<Record<string, unknown>>(() => {
    if (existing) {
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
      return copy;
    }
    return emptyItem(nextCode(items));
  });

  const [urduOn, setUrduOn] = useState(false);
  const [sizePct, setSizePct] = useState('auto');
  const [wzHost, setWzHost] = useState<HTMLElement | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const snapRef = useRef('');

  useEffect(() => {
    snapRef.current = JSON.stringify(form);
  }, []);

  useEffect(() => {
    setWzHost(document.getElementById('wz-' + win.id));
  }, [win.id]);

  // Apply zoom on form body matching addSizeControl behavior
  const bodyZoom = useMemo(() => {
    if (sizePct !== 'auto') return Number(sizePct);
    const desk = document.getElementById('desk');
    const W = desk ? desk.clientWidth : window.innerWidth;
    const H = desk ? desk.clientHeight : window.innerHeight;
    if (W < 960 || H < 620) return 0.78;
    return 1;
  }, [sizePct]);

  const setField = useCallback((path: string, val: unknown) => {
    setForm((prev) => {
      const next = JSON.parse(JSON.stringify(prev)) as Record<string, unknown>;
      setPath(next, path, val);
      return next;
    });
  }, []);

  const getStr = (path: string): string => {
    const v = getPath(form, path);
    if (v === undefined || v === null) return '';
    if (PCT_SET.has(path) && v !== '') {
      const n = toNum(v);
      return n === null ? String(v) : numStr(n);
    }
    return String(v);
  };

  const getBool = (path: string): boolean => Boolean(getPath(form, path));

  // Lock fields by granular permission when editing existing item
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
      if (path.startsWith('tpSlabs') || path.startsWith('tdSlabs'))
        return check('inventory.edit.w_sale_price_slabs');
      if (path.startsWith('barcodes') || path.startsWith('barcodeQtys'))
        return check('inventory.edit.bar_code');
      if (path.startsWith('flags')) return check('inventory.edit.flags');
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
      out[k] = cleanNum(String(out[k] ?? ''));
    }
    if (out.discount !== '') {
      const d = Number(out.discount);
      if (d < 0 || d > 100) {
        toast('Sale Discount % must be between 0 and 100', true);
        return null;
      }
    }

    const rawBcs = (form.barcodes as string[]) || [];
    const rawQtys = (form.barcodeQtys as (string | number)[]) || [];
    const cleanBcs: string[] = [];
    const cleanQtys: (string | number)[] = [];
    for (let i = 0; i < 15; i++) {
      const bc = cleanText(rawBcs[i] || '');
      const bq = cleanNum(String(rawQtys[i] ?? ''));
      cleanBcs.push(bc);
      cleanQtys.push(bc ? bq : '');
      if (bc) {
        const dup = items.find(
          (it) => it.code !== code && (it.barcodes || []).some((x) => cleanText(x) === bc),
        );
        if (dup) {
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

    const today = todayISO();
    if (isNew) {
      out.createdOn = today;
      out.createdAt = new Date().toISOString();
    } else {
      out.updatedOn = today;
    }
    if (existing && String(out.cost) !== String(existing.cost ?? '')) {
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
      setItems((prev) => {
        const idx = prev.findIndex((x) => x.code === rec.code);
        return idx >= 0
          ? [...prev.slice(0, idx), rec, ...prev.slice(idx + 1)]
          : [...prev, rec];
      });
      snapRef.current = JSON.stringify(form);
      bumpRefresh();
      toast(isNew ? `Item ${rec.code} added` : `Item ${rec.code} updated`);
      if (andClose || isNew) {
        if (andClose) {
          closeWin(win.id, true);
        } else {
          // Prepare next new item
          const next = emptyItem(nextCode([...items, rec]));
          setForm(next);
          snapRef.current = JSON.stringify(next);
        }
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

  useEffect(() => {
    registerWinHandlers(win.id, {
      keys: {
        'alt+s': () => handleSave(false),
        'ctrl+s': () => handleSave(false),
        'alt+d': () => handleDelete(),
        'alt+c': () => closeWin(win.id),
      },
      beforeClose: () => {
        if (JSON.stringify(form) === snapRef.current) return true;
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
                const rec = buildCleanedRecord();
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
  });

  // Enter moves to next editable field
  const handleContainerKeyDown: React.KeyboardEventHandler<HTMLDivElement> = (e) => {
    if (e.key !== 'Enter') return;
    const t = e.target as HTMLElement;
    if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'SELECT')) return;
    if ((t as HTMLInputElement).type === 'checkbox') return;
    e.preventDefault();
    const els = Array.from(
      formRef.current?.querySelectorAll<HTMLElement>(
        'input:not([disabled]):not([readonly]):not([type="checkbox"]), select:not([disabled])',
      ) || [],
    );
    const i = els.indexOf(t);
    if (i >= 0 && i + 1 < els.length) {
      els[i + 1].focus();
      if (els[i + 1] instanceof HTMLInputElement) {
        (els[i + 1] as HTMLInputElement).select();
      }
    }
  };

  // Phonetic Urdu keyboard intercept on itemName
  const handleNameKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (!urduOn || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1) return;
    const mapped = URDU_KEYS[e.key];
    if (!mapped) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const nextVal = el.value.slice(0, start) + mapped + el.value.slice(end);
    setField('itemName', nextVal);
    requestAnimationFrame(() => {
      el.setSelectionRange(start + mapped.length, start + mapped.length);
    });
  };

  const renderSelectRow = (
    label: string,
    field: 'company' | 'group' | 'category' | 'type',
  ) => {
    const val = getStr(field);
    const opts = Array.from(new Set([...(lists[field] || []), ...(val ? [val] : [])]));
    const locked = isFieldLocked(field);
    return (
      <React.Fragment key={field}>
        <label>{label}</label>
        <div className="row-plus">
          <select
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
          <button
            type="button"
            className="wbtn sm"
            title={'Add ' + label}
            disabled={locked}
            onClick={() => addListValue(field)}
          >
            +
          </button>
        </div>
      </React.Fragment>
    );
  };

  const barcodes = (form.barcodes as string[]) || [];
  const barcodeQtys = (form.barcodeQtys as (string | number)[]) || [];
  const rpSlabs = (form.rpSlabs as ItemSlab[]) || [{}, {}, {}];
  const tpSlabs = (form.tpSlabs as ItemSlab[]) || [{}, {}, {}];
  const tdSlabs = (form.tdSlabs as ItemSlab[]) || [{}, {}, {}];

  return (
    <div
      ref={formRef}
      className="itemform"
      style={{ zoom: bodyZoom }}
      onKeyDown={handleContainerKeyDown}
    >
      {wzHost &&
        createPortal(
          <div className="wz">
            <label>Size</label>
            <select
              value={sizePct}
              onChange={(e) => {
                setSizePct(e.target.value);
                if (e.target.value === '1') setWinMax(win.id, true);
              }}
            >
              <option value="auto">Auto</option>
              <option value="1">100%</option>
              <option value="0.9">90%</option>
              <option value="0.78">78%</option>
              <option value="0.68">68%</option>
            </select>
          </div>,
          wzHost,
        )}

      <div className="if-top">
        {/* Left column */}
        <div className="if-left">
          <div className="if-grid">
            <label>Item Code</label>
            <div className="if-code-row">
              <input type="text" readOnly value={getStr('code')} style={{ width: 90, fontWeight: 700 }} />
              <label className="chk" style={{ marginLeft: 10 }}>
                <input
                  type="checkbox"
                  checked={urduOn}
                  onChange={(e) => setUrduOn(e.target.checked)}
                />{' '}
                Urdu Phonetic
              </label>
              <label className="chk" style={{ marginLeft: 'auto' }}>
                <input
                  type="checkbox"
                  disabled={isFieldLocked('flags.controlled')}
                  checked={getBool('flags.controlled')}
                  onChange={(e) => setField('flags.controlled', e.target.checked)}
                />{' '}
                Controlled Item
              </label>
            </div>

            <label>Item Name</label>
            <input
              type="text"
              autoFocus
              disabled={isFieldLocked('itemName')}
              value={getStr('itemName')}
              dir={urduOn ? 'rtl' : 'ltr'}
              className={urduOn ? 'urdu' : ''}
              onChange={(e) => setField('itemName', e.target.value)}
              onKeyDown={handleNameKeyDown}
            />

            <label>Print Name</label>
            <div className="row-plus">
              <input
                type="text"
                disabled={isFieldLocked('printDesc')}
                value={getStr('printDesc')}
                onChange={(e) => setField('printDesc', e.target.value)}
              />
              <button
                type="button"
                className="wbtn sm"
                title="Copy from Item Name"
                disabled={isFieldLocked('printDesc')}
                onClick={() => setField('printDesc', getStr('itemName'))}
              >
                &larr;
              </button>
            </div>

            {renderSelectRow('Company', 'company')}
            {renderSelectRow('Group', 'group')}
            {renderSelectRow('Category', 'category')}
            {renderSelectRow('Type / Make', 'type')}

            <label>Packing</label>
            <div className="if-3col">
              <input
                type="text"
                value={getStr('packing')}
                onChange={(e) => setField('packing', e.target.value)}
              />
              <label>Min Level</label>
              <input
                type="number"
                disabled={isFieldLocked('stockLevel')}
                value={getStr('stockLevel')}
                onChange={(e) => setField('stockLevel', e.target.value)}
              />
            </div>

            <label>Shelf No</label>
            <div className="if-3col">
              <input
                type="text"
                disabled={isFieldLocked('shelf')}
                value={getStr('shelf')}
                onChange={(e) => setField('shelf', e.target.value)}
              />
              <label>Note</label>
              <input
                type="text"
                value={getStr('note')}
                onChange={(e) => setField('note', e.target.value)}
              />
            </div>
          </div>

          {/* Flags box */}
          <fieldset className="if-box">
            <legend>Flags</legend>
            <div className="if-flags">
              {FLAGS.map(([fk, label]) => (
                <label key={fk} className="chk">
                  <input
                    type="checkbox"
                    disabled={isFieldLocked('flags.' + fk)}
                    checked={getBool('flags.' + fk)}
                    onChange={(e) => setField('flags.' + fk, e.target.checked)}
                  />{' '}
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          {/* Sticker box */}
          <fieldset className="if-box">
            <legend>Barcode Sticker</legend>
            <div className="if-stk">
              <label className="chk">
                <input
                  type="checkbox"
                  checked={getBool('sticker.price')}
                  onChange={(e) => setField('sticker.price', e.target.checked)}
                />{' '}
                Print Price
              </label>
              <label className="chk">
                <input
                  type="checkbox"
                  checked={getBool('sticker.title')}
                  onChange={(e) => setField('sticker.title', e.target.checked)}
                />{' '}
                Print Title
              </label>
              <label className="chk">
                <input
                  type="checkbox"
                  checked={getBool('sticker.expiry')}
                  onChange={(e) => setField('sticker.expiry', e.target.checked)}
                />{' '}
                Expiry
              </label>
              <input
                type="text"
                placeholder="Sticker short name (optional)"
                value={getStr('sticker.name')}
                onChange={(e) => setField('sticker.name', e.target.value)}
              />
            </div>
          </fieldset>
        </div>

        {/* Middle column: Rates & Slabs */}
        <div className="if-mid">
          <fieldset className="if-box">
            <legend>Pricing</legend>
            <div className="if-rates">
              <label>Retail Price</label>
              <input
                type="number"
                step="0.01"
                disabled={isFieldLocked('rp')}
                value={getStr('rp')}
                onChange={(e) => setField('rp', e.target.value)}
              />
              <label>Sale Disc %</label>
              <input
                type="number"
                step="0.01"
                disabled={isFieldLocked('discount')}
                value={getStr('discount')}
                onChange={(e) => setField('discount', e.target.value)}
              />

              <label>Trade Price</label>
              <input
                type="number"
                step="0.01"
                disabled={isFieldLocked('tp')}
                value={getStr('tp')}
                onChange={(e) => setField('tp', e.target.value)}
              />
              <label>Pur. Disc %</label>
              <input
                type="number"
                step="0.01"
                disabled={isFieldLocked('tpDisc')}
                value={getStr('tpDisc')}
                onChange={(e) => setField('tpDisc', e.target.value)}
              />

              {showCost ? (
                <>
                  <label>Pur. Price</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={isFieldLocked('pp')}
                    value={getStr('pp')}
                    onChange={(e) => setField('pp', e.target.value)}
                  />
                  <label>Avg Cost</label>
                  <input
                    type="number"
                    step="0.01"
                    disabled={isFieldLocked('cost')}
                    value={getStr('cost')}
                    onChange={(e) => setField('cost', e.target.value)}
                  />
                </>
              ) : (
                <>
                  <label>Pur. Price</label>
                  <input type="text" readOnly value="***" />
                  <label>Avg Cost</label>
                  <input type="text" readOnly value="***" />
                </>
              )}

              <label>W/Sale Price</label>
              <input
                type="number"
                step="0.01"
                disabled={isFieldLocked('wp')}
                value={getStr('wp')}
                onChange={(e) => setField('wp', e.target.value)}
              />
              <label>WP Disc %</label>
              <input
                type="number"
                step="0.01"
                disabled={isFieldLocked('wpDisc')}
                value={getStr('wpDisc')}
                onChange={(e) => setField('wpDisc', e.target.value)}
              />

              <label>Carton Qty</label>
              <input
                type="number"
                step="1"
                value={getStr('cartonQty')}
                onChange={(e) => setField('cartonQty', e.target.value)}
              />
              <label>SM Comm %</label>
              <input
                type="number"
                step="0.01"
                disabled={isFieldLocked('smComm')}
                value={getStr('smComm')}
                onChange={(e) => setField('smComm', e.target.value)}
              />

              <label>Company Rate</label>
              <input
                type="number"
                step="0.01"
                value={getStr('companyRate')}
                onChange={(e) => setField('companyRate', e.target.value)}
              />
            </div>
          </fieldset>

          <fieldset className="if-box">
            <legend>Retail Slabs (Qty &ge;)</legend>
            <div className="if-slabs">
              <span>Qty &ge;</span>
              <span>Rate</span>
              <span>Disc %</span>
              {[0, 1, 2].map((i) => (
                <React.Fragment key={i}>
                  <input
                    type="number"
                    disabled={isFieldLocked('rpSlabs')}
                    value={rpSlabs[i]?.qty ?? ''}
                    onChange={(e) => setField(`rpSlabs.${i}.qty`, e.target.value)}
                  />
                  <input
                    type="number"
                    step="0.01"
                    disabled={isFieldLocked('rpSlabs')}
                    value={rpSlabs[i]?.rate ?? ''}
                    onChange={(e) => setField(`rpSlabs.${i}.rate`, e.target.value)}
                  />
                  <input
                    type="number"
                    step="0.01"
                    disabled={isFieldLocked('rpSlabs')}
                    value={rpSlabs[i]?.disc ?? ''}
                    onChange={(e) => setField(`rpSlabs.${i}.disc`, e.target.value)}
                  />
                </React.Fragment>
              ))}
            </div>
          </fieldset>

          <fieldset className="if-box">
            <legend>Trade Slabs (Qty &ge;)</legend>
            <div className="if-slabs">
              <span>Qty &ge;</span>
              <span>Rate</span>
              <span>Disc %</span>
              {[0, 1, 2].map((i) => (
                <React.Fragment key={i}>
                  <input
                    type="number"
                    disabled={isFieldLocked('tdSlabs')}
                    value={tdSlabs[i]?.qty ?? tpSlabs[i]?.qty ?? ''}
                    onChange={(e) => {
                      setField(`tdSlabs.${i}.qty`, e.target.value);
                      setField(`tpSlabs.${i}.qty`, e.target.value);
                    }}
                  />
                  <input
                    type="number"
                    step="0.01"
                    disabled={isFieldLocked('tdSlabs')}
                    value={tdSlabs[i]?.rate ?? tpSlabs[i]?.rate ?? ''}
                    onChange={(e) => {
                      setField(`tdSlabs.${i}.rate`, e.target.value);
                      setField(`tpSlabs.${i}.rate`, e.target.value);
                    }}
                  />
                  <input
                    type="number"
                    step="0.01"
                    disabled={isFieldLocked('tdSlabs')}
                    value={tdSlabs[i]?.disc ?? ''}
                    onChange={(e) => setField(`tdSlabs.${i}.disc`, e.target.value)}
                  />
                </React.Fragment>
              ))}
            </div>
          </fieldset>
        </div>

        {/* Right column: Barcodes 1..15 */}
        <fieldset className="if-box if-bc">
          <legend>Barcodes (1 – 15)</legend>
          <div className="if-bcs">
            <span>#</span>
            <span>Barcode</span>
            <span>Qty</span>
            {Array.from({ length: 15 }, (_, i) => (
              <React.Fragment key={i}>
                <span className="if-bn">{i + 1}</span>
                <input
                  type="text"
                  disabled={isFieldLocked('barcodes')}
                  value={barcodes[i] ?? ''}
                  onChange={(e) => setField(`barcodes.${i}`, e.target.value)}
                />
                <input
                  type="number"
                  min={1}
                  disabled={isFieldLocked('barcodes')}
                  placeholder="1"
                  value={barcodeQtys[i] ?? ''}
                  onChange={(e) => setField(`barcodeQtys.${i}`, e.target.value)}
                />
              </React.Fragment>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="if-bot">
        {existing?.createdOn && (
          <span className="if-meta">
            Created: {existing.createdOn}
            {existing.updatedOn ? `  ·  Updated: ${existing.updatedOn}` : ''}
          </span>
        )}
        <span className="sp" />
        <button type="button" className="wbtn primary" onClick={() => handleSave(false)}>
          Save (Alt+S)
        </button>
        <button type="button" className="wbtn" onClick={() => handleSave(true)}>
          Save &amp; Close
        </button>
        {!isNew && can('inventory.delete_item') && (
          <button type="button" className="wbtn" onClick={handleDelete}>
            Delete (Alt+D)
          </button>
        )}
        <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
          Close (Alt+C)
        </button>
      </div>
    </div>
  );
};
