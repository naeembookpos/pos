import React, { useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow } from '../../types/pos';
import { cleanText, sameText } from '../../utils/format';

export interface SalesmanFormProps {
  name?: string | null;
}

export const SalesmanFormWindow: React.FC<{
  win: PosWindow;
  props?: SalesmanFormProps;
}> = ({ win, props }) => {
  const { lists, setLists, can, dbTx, confirmSave, toast, bumpRefresh, closeWin } = usePos();
  const oldName = props?.name || null;
  const info = oldName ? lists.smInfo.find((x) => sameText(x.name, oldName)) : undefined;

  const [name, setName] = useState(oldName || '');
  const [tel, setTel] = useState(info?.tel || '');
  const [cnic, setCnic] = useState(info?.cnic || '');
  const [address, setAddress] = useState(info?.address || '');

  const handleSave = () => {
    if (!oldName && !can('sales.new_salesmen')) {
      toast('Permission denied: New Salesman', true);
      return;
    }
    if (oldName && !can('sales.edit_salesmen')) {
      toast('Permission denied: Edit Salesman', true);
      return;
    }
    const nm = cleanText(name);
    if (!nm) {
      toast('Salesman Name is required', true);
      return;
    }
    if (lists.salesman.some((x) => sameText(x, nm) && (!oldName || !sameText(x, oldName)))) {
      toast(`Salesman "${nm}" already exists`, true);
      return;
    }
    confirmSave(async () => {
      const nextNames = oldName
        ? lists.salesman.map((x) => (sameText(x, oldName) ? nm : x))
        : [...lists.salesman, nm];
      const nextInfo = [
        ...lists.smInfo.filter((x) => !sameText(x.name, nm) && (!oldName || !sameText(x.name, oldName))),
        { name: nm, tel: cleanText(tel), cnic: cleanText(cnic), address: cleanText(address) },
      ];
      const next = { ...lists, salesman: nextNames, smInfo: nextInfo };
      await dbTx([{ store: 'meta', op: 'put', key: 'lists', value: next }]);
      setLists(next);
      bumpRefresh();
      toast(`Salesman "${nm}" saved`);
      closeWin(win.id, true);
    }, `save salesman "${nm}"`);
  };

  return (
    <div className="supform">
      <div className="sf-grid">
        <label>Salesman Name *</label>
        <input type="text" autoFocus value={name} onChange={(e) => setName(e.target.value)} />

        <label>Phone</label>
        <input type="text" value={tel} onChange={(e) => setTel(e.target.value)} />

        <label>CNIC</label>
        <input type="text" value={cnic} onChange={(e) => setCnic(e.target.value)} />

        <label>Address</label>
        <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} />
      </div>
      <div className="sf-bot">
        <button type="button" className="wbtn primary" onClick={handleSave}>
          Save Salesman
        </button>
        <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>
    </div>
  );
};
