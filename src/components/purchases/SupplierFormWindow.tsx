import React, { useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow, Supplier } from '../../types/pos';
import { cleanText, cleanNum, todayISO, URDU_KEYS } from '../../utils/format';
import { custKey } from '../../utils/format';

export interface SupplierFormProps {
  supKey?: string | null;
  onSaved?: (key: string) => void;
}

export const SupplierFormWindow: React.FC<{
  win: PosWindow;
  props?: SupplierFormProps;
}> = ({ win, props }) => {
  const {
    suppliers,
    setSuppliers,
    lists,
    setLists,
    findSupplier,
    can,
    dbTx,
    confirmSave,
    toast,
    bumpRefresh,
    closeWin,
  } = usePos();

  const existing = props?.supKey ? findSupplier(props.supKey) : undefined;
  const isNew = !existing;

  const [name, setName] = useState(existing?.name || '');
  const [nameUrdu, setNameUrdu] = useState(existing?.nameUrdu || existing?.urduName || '');
  const [city, setCity] = useState(existing?.city || '');
  const [address, setAddress] = useState(existing?.address || '');
  const [address2, setAddress2] = useState(existing?.address2 || '');
  const [person, setPerson] = useState(existing?.person || '');
  const [salesRep, setSalesRep] = useState(existing?.salesRep || '');
  const [manager, setManager] = useState(existing?.manager || '');
  const [tel, setTel] = useState(existing?.tel || '');
  const [mobile, setMobile] = useState(existing?.mobile || '');
  const [email, setEmail] = useState(existing?.email || '');
  const [banks, setBanks] = useState(existing?.banks || '');
  const [opening, setOpening] = useState(String(existing?.opening ?? 0));
  const [note, setNote] = useState(existing?.note || '');

  const handleUrduKey: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1) return;
    const mapped = URDU_KEYS[e.key];
    if (!mapped) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    setNameUrdu((prev) => prev.slice(0, start) + mapped + prev.slice(end));
  };

  const addCity = async () => {
    if (!can('purchases.new_city')) {
      toast('Permission denied: Add City', true);
      return;
    }
    const c = cleanText(window.prompt('New City Name:') || '');
    if (!c) return;
    if (!lists.city.some((x) => x.toLowerCase() === c.toLowerCase())) {
      const next = { ...lists, city: [...lists.city, c] };
      await dbTx([{ store: 'meta', op: 'put', key: 'lists', value: next }]);
      setLists(next);
    }
    setCity(c);
  };

  const handleSave = () => {
    if (isNew && !can('purchases.new_supplier')) {
      toast('Permission denied: New Supplier', true);
      return;
    }
    if (!isNew && !can('purchases.supplier_edit')) {
      toast('Permission denied: Edit Supplier', true);
      return;
    }
    const nm = cleanText(name);
    if (!nm) {
      toast('Supplier Name is required', true);
      return;
    }
    const key = existing?.key || custKey(nm);
    if (isNew && suppliers.some((s) => s.key === key)) {
      toast('A supplier with this name already exists', true);
      return;
    }
    const rec: Supplier = {
      ...(existing || {}),
      key,
      name: nm,
      nameUrdu: cleanText(nameUrdu),
      city: cleanText(city),
      address: cleanText(address),
      address2: cleanText(address2),
      person: cleanText(person),
      salesRep: cleanText(salesRep),
      manager: cleanText(manager),
      tel: cleanText(tel),
      mobile: cleanText(mobile),
      email: cleanText(email),
      banks: cleanText(banks),
      opening: Number(cleanNum(opening) || 0),
      note: cleanText(note),
      createdOn: existing?.createdOn || todayISO(),
      updatedOn: todayISO(),
    };
    confirmSave(async () => {
      await dbTx([{ store: 'suppliers', op: 'put', value: rec }]);
      setSuppliers((prev) =>
        isNew ? [...prev, rec] : prev.map((x) => (x.key === key ? rec : x)),
      );
      bumpRefresh();
      toast(`Supplier "${nm}" saved`);
      props?.onSaved?.(key);
      closeWin(win.id, true);
    }, `save supplier "${nm}"`);
  };

  const cityOpts = Array.from(new Set([...lists.city, ...(city ? [city] : [])])).sort((a, b) =>
    a.localeCompare(b),
  );

  return (
    <div className="supform">
      <div className="sf-grid">
        <label>Supplier Name *</label>
        <input type="text" autoFocus value={name} onChange={(e) => setName(e.target.value)} />

        <label>Urdu Name</label>
        <input
          type="text"
          dir="rtl"
          className="urdu"
          value={nameUrdu}
          onChange={(e) => setNameUrdu(e.target.value)}
          onKeyDown={handleUrduKey}
        />

        <label>City</label>
        <div className="row-plus">
          <select value={city} onChange={(e) => setCity(e.target.value)}>
            <option value=""></option>
            {cityOpts.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button type="button" className="wbtn sm" onClick={() => void addCity()}>
            +
          </button>
        </div>

        <label>Address 1</label>
        <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} />

        <label>Address 2</label>
        <input type="text" value={address2} onChange={(e) => setAddress2(e.target.value)} />

        <label>Contact Person</label>
        <input type="text" value={person} onChange={(e) => setPerson(e.target.value)} />

        <label>Sales Rep</label>
        <input type="text" value={salesRep} onChange={(e) => setSalesRep(e.target.value)} />

        <label>Manager</label>
        <input type="text" value={manager} onChange={(e) => setManager(e.target.value)} />

        <label>Phone</label>
        <input type="text" value={tel} onChange={(e) => setTel(e.target.value)} />

        <label>Mobile</label>
        <input type="text" value={mobile} onChange={(e) => setMobile(e.target.value)} />

        <label>Email</label>
        <input type="text" value={email} onChange={(e) => setEmail(e.target.value)} />

        <label>Banks</label>
        <input type="text" value={banks} onChange={(e) => setBanks(e.target.value)} />

        <label>Opening Balance</label>
        <input type="number" step="0.01" value={opening} onChange={(e) => setOpening(e.target.value)} />

        <label>Note</label>
        <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>

      <div className="sf-bot">
        <button type="button" className="wbtn primary" onClick={handleSave}>
          Save Supplier
        </button>
        <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>
    </div>
  );
};
