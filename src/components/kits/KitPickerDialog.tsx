import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { Kit } from '../../types/pos';
import { fmtM, toNum } from '../../utils/format';

interface KitPickerDialogProps {
  onPick: (kit: Kit, copies: number) => void;
  onClose: () => void;
}

export const KitPickerDialog: React.FC<KitPickerDialogProps> = ({ onPick, onClose }) => {
  const { kits, itemByCode } = usePos();
  const [q, setQ] = useState('');
  const [copies, setCopies] = useState('1');
  const [selId, setSelId] = useState<string>(kits[0]?.id || '');

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return kits
      .filter((k) => !s || `${k.school} ${k.cls}`.toLowerCase().includes(s))
      .slice()
      .sort((a, b) => a.school.localeCompare(b.school) || a.cls.localeCompare(b.cls));
  }, [kits, q]);

  const chosen = filtered.find((k) => k.id === selId) || filtered[0];

  const handleConfirm = () => {
    if (!chosen) return;
    const n = Math.max(1, Math.round(toNum(copies) || 1));
    onPick(chosen, n);
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" style={{ width: 560, maxWidth: '94vw' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-h">
          <b>Insert Kit Set</b>
          <button type="button" className="wbtn sm" onClick={onClose}>
            &times;
          </button>
        </div>
        <div className="modal-b">
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <input
              type="search"
              autoFocus
              style={{ flex: 1, padding: '5px 8px' }}
              placeholder="Search school or class..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              Sets/Copies{' '}
              <input
                type="number"
                min={1}
                style={{ width: 65, textAlign: 'right', padding: '5px 6px' }}
                value={copies}
                onChange={(e) => setCopies(e.target.value)}
              />
            </label>
          </div>
          <div style={{ maxHeight: 280, overflow: 'auto', border: '1px solid #999' }}>
            <table className="il-tbl">
              <thead>
                <tr>
                  <th>School</th>
                  <th>Class</th>
                  <th className="n">Books</th>
                  <th className="n">Retail Total</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr className="empty">
                    <td colSpan={4}>No matching kits found.</td>
                  </tr>
                ) : (
                  filtered.map((k) => {
                    const tot = k.lines.reduce((s, l) => {
                      const it = itemByCode(l.code);
                      return s + l.qty * (it ? toNum(it.rp) || 0 : 0);
                    }, 0);
                    return (
                      <tr
                        key={k.id}
                        className={chosen?.id === k.id ? 'sel' : ''}
                        onClick={() => setSelId(k.id)}
                        onDoubleClick={handleConfirm}
                      >
                        <td>{k.school}</td>
                        <td>{k.cls}</td>
                        <td className="n">{k.lines.length}</td>
                        <td className="n">{fmtM(tot)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
        <div className="modal-f">
          <button type="button" className="wbtn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="wbtn primary" disabled={!chosen} onClick={handleConfirm}>
            Insert into Bill
          </button>
        </div>
      </div>
    </div>
  );
};
