import React, { useState } from 'react';
import { usePos } from '../../context/PosContext';
import { COUNTER_BOOKED_BY } from '../../constants/storeConfig';
import type { Customer, PosWindow } from '../../types/pos';
import { cleanText, custKey, round2, sameText, toNum, todayISO } from '../../utils/format';
import { CASH_KEY } from '../../utils/posCalculations';

export interface CustomerFormProps {
  custKey?: string | null;
}

export const CustomerFormWindow: React.FC<{
  win: PosWindow;
  props?: CustomerFormProps;
}> = ({ win, props }) => {
  const {
    customers,
    setCustomers,
    bills,
    setBills,
    receipts,
    setReceipts,
    custNotes,
    setCustNotes,
    lists,
    setLists,
    findCustomer,
    can,
    dbTx,
    confirmSave,
    toast,
    openAction,
    bumpRefresh,
    closeWin,
  } = usePos();

  const existing = props?.custKey ? findCustomer(props.custKey) : undefined;
  const isNew = !existing;
  const isCash = existing?.key === CASH_KEY;

  const [name, setName] = useState(existing?.name || '');
  const [person, setPerson] = useState(existing?.person || '');
  const [address, setAddress] = useState(existing?.address || '');
  const [address2, setAddress2] = useState(String(existing?.address2 || ''));
  const [town, setTown] = useState(existing?.town || '');
  const [custType, setCustType] = useState(existing?.custType || '');
  const [salesman, setSalesman] = useState(existing?.salesman || COUNTER_BOOKED_BY);
  const [tel, setTel] = useState(existing?.tel || '');
  const [mobile, setMobile] = useState(existing?.mobile || '');
  const [email, setEmail] = useState(existing?.email || '');
  const [cnic, setCnic] = useState(existing?.cnic || '');
  const [ntn, setNtn] = useState(existing?.ntn || '');
  const [creditLimit, setCreditLimit] = useState(String(existing?.creditLimit ?? ''));
  const [opening, setOpening] = useState(String(existing?.opening ?? 0));
  const [note, setNote] = useState(existing?.note || '');

  const townOpts = Array.from(new Set([...lists.town, ...(town ? [town] : [])])).sort((a, b) =>
    a.localeCompare(b),
  );
  const typeOpts = Array.from(new Set([...lists.custType, ...(custType ? [custType] : [])])).sort((a, b) =>
    a.localeCompare(b),
  );
  const smOpts = Array.from(new Set([COUNTER_BOOKED_BY, ...lists.salesman, ...(salesman ? [salesman] : [])]));

  const addTown = async () => {
    if (!can('sales.new_town')) {
      toast('Permission denied: New Town', true);
      return;
    }
    const t = cleanText(window.prompt('New Town:') || '');
    if (!t) return;
    if (!lists.town.some((x) => sameText(x, t))) {
      const next = { ...lists, town: [...lists.town, t] };
      await dbTx([{ store: 'meta', op: 'put', key: 'lists', value: next }]);
      setLists(next);
    }
    setTown(t);
  };

  const handleSave = () => {
    if (isNew && !can('sales.new_customer')) {
      toast('Permission denied: New Customer', true);
      return;
    }
    if (!isNew && !can('sales.edit_customer')) {
      toast('Permission denied: Edit Customer', true);
      return;
    }
    const nm = cleanText(name);
    if (!nm) {
      toast('Customer Name is required', true);
      return;
    }
    const key = custKey(nm);
    const clash = customers.find((x) => x.key === key && (!existing || x.key !== existing.key));
    if (clash) {
      toast(`Customer "${clash.name}" already exists`, true);
      return;
    }
    const lim = toNum(creditLimit);
    const rec: Customer = {
      ...(existing || {}),
      key,
      name: nm,
      person: cleanText(person),
      address: cleanText(address),
      address2: cleanText(address2),
      town: cleanText(town),
      custType: cleanText(custType),
      salesman: cleanText(salesman),
      tel: cleanText(tel),
      mobile: cleanText(mobile),
      email: cleanText(email),
      cnic: cleanText(cnic),
      ntn: cleanText(ntn),
      creditLimit: lim && lim > 0 ? round2(lim) : '',
      opening: Number(toNum(opening) || 0),
      note: cleanText(note),
      createdOn: existing?.createdOn || todayISO(),
      updatedOn: todayISO(),
    };

    confirmSave(async () => {
      const ops: Parameters<typeof dbTx>[0] = [{ store: 'customers', op: 'put', value: rec }];
      const renamed = existing && existing.key !== key;
      let nextBills = bills;
      let nextRecs = receipts;
      let nextNotes = custNotes;

      if (renamed) {
        ops.push({ store: 'customers', op: 'delete', key: existing.key });
        nextBills = bills.map((b) => {
          const match =
            b.kind === 'trade'
              ? sameText(b.customer, existing.name)
              : (b.custKey || '') === existing.key || sameText(b.name, existing.name);
          if (!match) return b;
          const upd = b.kind === 'trade' ? { ...b, customer: nm } : { ...b, name: nm, custKey: key };
          ops.push({ store: 'bills', op: 'put', value: upd });
          return upd;
        });
        nextRecs = receipts.map((r) =>
          r.lines.some((l) => l.key === existing.key)
            ? { ...r, lines: r.lines.map((l) => (l.key === existing.key ? { ...l, key, name: nm } : l)) }
            : r,
        );
        nextNotes = custNotes.map((n) =>
          n.lines.some((l) => l.key === existing.key)
            ? { ...n, lines: n.lines.map((l) => (l.key === existing.key ? { ...l, key, name: nm } : l)) }
            : n,
        );
        ops.push({ store: 'meta', op: 'put', key: 'custreceipts', value: nextRecs });
        ops.push({ store: 'meta', op: 'put', key: 'custnotes', value: nextNotes });
      }

      await dbTx(ops);
      setCustomers((prev) =>
        prev.filter((x) => x.key !== key && (!existing || x.key !== existing.key)).concat([rec]),
      );
      if (renamed) {
        setBills(nextBills);
        setReceipts(nextRecs);
        setCustNotes(nextNotes);
      }
      bumpRefresh();
      toast(`Customer ${rec.name} ${existing ? 'updated' : 'added'}`);
      closeWin(win.id, true);
    }, `save customer "${nm}"`);
  };

  return (
    <div className="supform">
      <div className="sf-grid">
        <label>Customer Name *</label>
        <input
          type="text"
          autoFocus
          readOnly={isCash}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <label>Contact Person</label>
        <input type="text" value={person} onChange={(e) => setPerson(e.target.value)} />

        <label>Address 1</label>
        <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} />

        <label>Address 2</label>
        <input type="text" value={address2} onChange={(e) => setAddress2(e.target.value)} />

        <label>Town</label>
        <div className="row-plus">
          <select value={town} onChange={(e) => setTown(e.target.value)}>
            <option value=""></option>
            {townOpts.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="wbtn sm"
            disabled={!can('sales.new_town')}
            onClick={() => void addTown()}
          >
            +
          </button>
        </div>

        <label>Customer Type</label>
        <div className="row-plus">
          <select value={custType} onChange={(e) => setCustType(e.target.value)}>
            <option value=""></option>
            {typeOpts.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="wbtn sm"
            onClick={() => openAction('openNameList', 'custType')}
          >
            ...
          </button>
        </div>

        <label>Salesman</label>
        <select value={salesman} onChange={(e) => setSalesman(e.target.value)}>
          {smOpts.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <label>Phone</label>
        <input type="text" value={tel} onChange={(e) => setTel(e.target.value)} />

        <label>Mobile</label>
        <input type="text" value={mobile} onChange={(e) => setMobile(e.target.value)} />

        <label>Email</label>
        <input type="text" value={email} onChange={(e) => setEmail(e.target.value)} />

        <label>CNIC</label>
        <input type="text" value={cnic} onChange={(e) => setCnic(e.target.value)} />

        <label>NTN</label>
        <input type="text" value={ntn} onChange={(e) => setNtn(e.target.value)} />

        <label>Credit Limit</label>
        <input
          type="number"
          step="0.01"
          value={creditLimit}
          onChange={(e) => setCreditLimit(e.target.value)}
        />

        <label>Opening Balance</label>
        <input
          type="number"
          step="0.01"
          value={opening}
          onChange={(e) => setOpening(e.target.value)}
        />

        <label>Note</label>
        <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>

      <div className="sf-bot">
        <button type="button" className="wbtn primary" onClick={handleSave}>
          Save Customer
        </button>
        <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>
    </div>
  );
};
