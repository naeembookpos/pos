import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { CashRecEntry, CashRecLists, PosWindow } from '../../types/pos';
import { todayISO } from '../../utils/format';

const DENOMS = [5000, 1000, 500, 100, 50, 20, 10, 5, 2, 1] as const;

export const CashRecWorkerWindow: React.FC<{ win: PosWindow }> = () => {
  const { cashRec, setCashRec, cashRecLists, setCashRecLists, dbTx, toast } = usePos();

  const [emp, setEmp] = useState('');
  const [route, setRoute] = useState('');
  const [date, setDate] = useState(todayISO());
  const [party, setParty] = useState('');
  const [notes, setNotes] = useState<Record<string, number>>({});
  const [selId, setSelId] = useState<number | string | null>(null);

  const [fEmp, setFEmp] = useState('');
  const [fRoute, setFRoute] = useState('');
  const [fFrom, setFFrom] = useState('');
  const [fTo, setFTo] = useState('');

  const [printModalEntry, setPrintModalEntry] = useState<CashRecEntry | null>(null);
  const [manageKind, setManageKind] = useState<'emps' | 'routes' | null>(null);
  const [newListName, setNewListName] = useState('');

  const uniqueNames = (kind: 'emps' | 'routes') => {
    const key = kind === 'emps' ? 'emp' : 'route';
    const seen = new Map<string, string>();
    [...(cashRecLists[kind] || []), ...cashRec.map((e) => e[key] || '')].forEach((n) => {
      const s = String(n || '').trim();
      if (s && !seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s);
    });
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  };

  const empNames = useMemo(() => uniqueNames('emps'), [cashRecLists, cashRec]);
  const routeNames = useMemo(() => uniqueNames('routes'), [cashRecLists, cashRec]);

  const noteTotal = useMemo(() => {
    let sum = Number(notes.nMobi || 0);
    DENOMS.forEach((d) => {
      sum += (Number(notes[`n${d}`]) || 0) * d;
    });
    return sum;
  }, [notes]);

  const filtered = useMemo(
    () =>
      cashRec.filter(
        (e) =>
          (!fEmp || (e.emp || '') === fEmp) &&
          (!fRoute || (e.route || '') === fRoute) &&
          (!fFrom || (e.date || '') >= fFrom) &&
          (!fTo || (e.date || '') <= fTo),
      ),
    [cashRec, fEmp, fRoute, fFrom, fTo],
  );

  const stats = useMemo(
    () => ({
      count: filtered.length,
      routes: new Set(filtered.map((e) => e.route).filter(Boolean)).size,
      emps: new Set(filtered.map((e) => e.emp).filter(Boolean)).size,
      grandTotal: filtered.reduce((s, e) => s + (e.total || 0), 0),
    }),
    [filtered],
  );

  const persistEntries = async (next: CashRecEntry[]) => {
    await dbTx([{ store: 'meta', op: 'put', key: 'cashrec', value: next }]);
    setCashRec(next);
  };

  const persistLists = async (next: CashRecLists) => {
    await dbTx([{ store: 'meta', op: 'put', key: 'cashreclists', value: next }]);
    setCashRecLists(next);
  };

  const clearForm = (resetSel = true) => {
    if (resetSel) setSelId(null);
    setEmp('');
    setRoute('');
    setDate(todayISO());
    setParty('');
    setNotes({});
  };

  const handleSave = async () => {
    const p = party.trim();
    if (!p) {
      toast('Please enter Received From name', true);
      return;
    }
    const cleanNotes: Record<string, number> = { nMobi: Number(notes.nMobi || 0) };
    DENOMS.forEach((d) => {
      cleanNotes[`n${d}`] = Number(notes[`n${d}`]) || 0;
    });
    const entry: CashRecEntry = {
      id: Date.now(),
      emp: emp.trim(),
      route: route.trim(),
      date: date || todayISO(),
      party: p,
      notes: cleanNotes,
      total: noteTotal,
    };
    const next = [...cashRec, entry];
    await persistEntries(next);
    setSelId(entry.id);
    clearForm(false);
    toast('Cash entry saved');
  };

  const handleSelectEntry = (e: CashRecEntry) => {
    setSelId(e.id);
    setEmp(e.emp || '');
    setRoute(e.route || '');
    setDate(e.date || todayISO());
    setParty(e.party || '');
    setNotes({ ...(e.notes || {}) });
  };

  const handleDeleteEntry = async () => {
    if (!selId) {
      toast('Select an entry first', true);
      return;
    }
    const next = cashRec.filter((e) => e.id !== selId);
    await persistEntries(next);
    clearForm(true);
    toast('Entry deleted');
  };

  const handleAddListName = async () => {
    if (!manageKind) return;
    const nm = newListName.trim().replace(/\s+/g, ' ');
    if (!nm) return;
    const existing = uniqueNames(manageKind);
    if (existing.some((x) => x.toLowerCase() === nm.toLowerCase())) {
      toast(`"${nm}" is already in the list`, true);
      return;
    }
    const next: CashRecLists = {
      ...cashRecLists,
      [manageKind]: [...(cashRecLists[manageKind] || []), nm],
    };
    await persistLists(next);
    setNewListName('');
    if (manageKind === 'emps') setEmp(nm);
    else setRoute(nm);
  };

  const handleDelListName = async (nm: string) => {
    if (!manageKind) return;
    const next: CashRecLists = {
      ...cashRecLists,
      [manageKind]: (cashRecLists[manageKind] || []).filter(
        (x) => x.toLowerCase() !== nm.toLowerCase(),
      ),
    };
    await persistLists(next);
  };

  const selectedEntry = cashRec.find((e) => e.id === selId) || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#f0f4ff', color: '#1a2340', overflow: 'auto' }}>
      <div
        style={{
          background: 'linear-gradient(90deg, #6a11cb, #2575fc, #0cbaba)',
          borderBottom: '3px solid #f5a623',
          padding: '10px 18px',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div>
          <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: 1 }}>CASH DETAIL SYSTEM</div>
          <div style={{ fontSize: 12, opacity: 0.9 }}>Note Breakdown · Worker Cash Entry · 3" Slip</div>
        </div>
        <div
          style={{
            background: '#f5a623',
            color: '#000',
            padding: '4px 14px',
            borderRadius: 6,
            fontWeight: 700,
          }}
        >
          {new Date().toLocaleDateString('en-PK')}
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 390px',
          gap: 14,
          padding: 14,
          flex: 1,
          minHeight: 0,
        }}
      >
        {/* Left Entry Card */}
        <div
          style={{
            background: '#fff',
            border: '1px solid #c9d8f5',
            borderRadius: 10,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              EMPLOYEE / WORKER
              <div style={{ display: 'flex', gap: 4 }}>
                <select style={{ flex: 1 }} value={emp} onChange={(e) => setEmp(e.target.value)}>
                  <option value="">— Select Employee —</option>
                  {empNames.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <button type="button" className="wbtn sm" onClick={() => setManageKind('emps')}>
                  +
                </button>
              </div>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              ROUTE / AREA
              <div style={{ display: 'flex', gap: 4 }}>
                <select style={{ flex: 1 }} value={route} onChange={(e) => setRoute(e.target.value)}>
                  <option value="">— Select Route —</option>
                  {routeNames.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                <button type="button" className="wbtn sm" onClick={() => setManageKind('routes')}>
                  +
                </button>
              </div>
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              DATE
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              RECEIVED FROM (PARTY) *
              <input
                type="text"
                placeholder="Customer / Shop Name"
                value={party}
                onChange={(e) => setParty(e.target.value)}
              />
            </label>
          </div>

          <div
            style={{
              background: '#fffaf0',
              border: '2px solid #e05c00',
              borderRadius: 8,
              padding: 10,
            }}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#e05c00', color: '#fff' }}>
                  <th style={{ padding: 5 }}>Denomination</th>
                  <th style={{ padding: 5 }}>Notes Count</th>
                  <th style={{ padding: 5, textAlign: 'right' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {DENOMS.map((d) => {
                  const cnt = Number(notes[`n${d}`] || 0);
                  const amt = cnt * d;
                  return (
                    <tr key={d} style={{ borderBottom: '1px solid #e2e8f0' }}>
                      <td style={{ padding: '4px 8px', fontWeight: 700, color: '#e05c00', textAlign: 'center' }}>
                        {d}
                      </td>
                      <td style={{ padding: '4px 8px', textAlign: 'center' }}>
                        <input
                          type="number"
                          min={0}
                          style={{ width: 90, textAlign: 'center', fontWeight: 700 }}
                          value={cnt || ''}
                          placeholder="0"
                          onChange={(e) =>
                            setNotes((prev) => ({
                              ...prev,
                              [`n${d}`]: parseInt(e.target.value, 10) || 0,
                            }))
                          }
                        />
                      </td>
                      <td style={{ padding: '4px 8px', textAlign: 'right', fontWeight: 700, color: '#1a8a3c' }}>
                        {amt ? amt.toLocaleString() : '0'}
                      </td>
                    </tr>
                  );
                })}
                <tr style={{ background: '#fdf4ff' }}>
                  <td style={{ padding: '4px 8px', fontWeight: 700, textAlign: 'center' }}>MobiCash / Bank</td>
                  <td style={{ padding: '4px 8px', textAlign: 'center' }}>
                    <input
                      type="number"
                      min={0}
                      style={{ width: 110, textAlign: 'center', fontWeight: 700 }}
                      value={notes.nMobi || ''}
                      placeholder="0"
                      onChange={(e) =>
                        setNotes((prev) => ({ ...prev, nMobi: parseFloat(e.target.value) || 0 }))
                      }
                    />
                  </td>
                  <td style={{ padding: '4px 8px', textAlign: 'right', fontWeight: 700, color: '#1a8a3c' }}>
                    {(notes.nMobi || 0).toLocaleString()}
                  </td>
                </tr>
                <tr style={{ background: '#eef2ff', fontWeight: 900, fontSize: 16 }}>
                  <td colSpan={2} style={{ padding: '6px 8px', textAlign: 'right' }}>
                    GRAND TOTAL:
                  </td>
                  <td style={{ padding: '6px 8px', textAlign: 'right', color: '#0077cc' }}>
                    Rs. {noteTotal.toLocaleString()}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="wbtn primary" onClick={() => void handleSave()}>
              Save Entry
            </button>
            <button
              type="button"
              className="wbtn"
              disabled={!selectedEntry}
              onClick={() => selectedEntry && setPrintModalEntry(selectedEntry)}
            >
              Preview / Print Slip
            </button>
            <button type="button" className="wbtn" onClick={() => clearForm(true)}>
              Clear
            </button>
            <button
              type="button"
              className="wbtn"
              disabled={!selId}
              onClick={() => void handleDeleteEntry()}
            >
              Delete
            </button>
          </div>
        </div>

        {/* Right List & Summary */}
        <div
          style={{
            background: '#fff',
            border: '1px solid #c9d8f5',
            borderRadius: 10,
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            minHeight: 0,
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 6 }}>
            <div style={{ background: '#f0f4ff', padding: 8, borderRadius: 6, textAlign: 'center' }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#0077cc' }}>{stats.count}</div>
              <div style={{ fontSize: 11 }}>Entries</div>
            </div>
            <div style={{ background: '#f0f4ff', padding: 8, borderRadius: 6, textAlign: 'center' }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#0077cc' }}>{stats.emps}</div>
              <div style={{ fontSize: 11 }}>Workers</div>
            </div>
            <div style={{ background: '#f0f4ff', padding: 8, borderRadius: 6, textAlign: 'center' }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: '#0077cc' }}>{stats.routes}</div>
              <div style={{ fontSize: 11 }}>Routes</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <select value={fEmp} onChange={(e) => setFEmp(e.target.value)}>
              <option value="">All Workers</option>
              {empNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <select value={fRoute} onChange={(e) => setFRoute(e.target.value)}>
              <option value="">All Routes</option>
              {routeNames.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <input type="date" value={fFrom} onChange={(e) => setFFrom(e.target.value)} />
            <input type="date" value={fTo} onChange={(e) => setFTo(e.target.value)} />
          </div>

          <div style={{ flex: 1, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {filtered.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>
                No entries found.
              </div>
            ) : (
              filtered.map((e) => (
                <div
                  key={e.id}
                  onClick={() => handleSelectEntry(e)}
                  onDoubleClick={() => setPrintModalEntry(e)}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 6,
                    border: '1px solid #c9d8f5',
                    borderLeft: `4px solid ${selId === e.id ? '#0077cc' : 'transparent'}`,
                    background: selId === e.id ? '#dbeafe' : '#f8fafc',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ fontWeight: 700 }}>
                    {e.party} {e.emp ? `• ${e.emp}` : ''}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#475569' }}>
                    <span>
                      {e.route || '—'} | {e.date}
                    </span>
                    <b style={{ color: '#1a8a3c' }}>Rs.{(e.total || 0).toLocaleString()}</b>
                  </div>
                </div>
              ))
            )}
          </div>

          <div
            style={{
              border: '1px solid #e05c00',
              background: '#fffaf0',
              padding: '8px 12px',
              borderRadius: 6,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <b style={{ color: '#e05c00' }}>TOTAL RECEIVED</b>
            <b style={{ fontSize: 18, color: '#e05c00' }}>
              Rs.{stats.grandTotal.toLocaleString()}
            </b>
          </div>
        </div>
      </div>

      {/* Manage Employees / Routes Modal */}
      {manageKind && (
        <div className="modal-bg" onClick={() => setManageKind(null)}>
          <div className="modal" style={{ width: 400 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-h">
              <b>{manageKind === 'emps' ? 'Employees' : 'Routes'}</b>
              <button type="button" className="wbtn sm" onClick={() => setManageKind(null)}>
                &times;
              </button>
            </div>
            <div className="modal-b">
              <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                <input
                  type="text"
                  autoFocus
                  style={{ flex: 1, padding: '4px 8px' }}
                  placeholder={manageKind === 'emps' ? 'New employee name' : 'New route / area'}
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleAddListName();
                  }}
                />
                <button type="button" className="wbtn primary sm" onClick={() => void handleAddListName()}>
                  Add
                </button>
              </div>
              <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid #cbd5e1' }}>
                {(manageKind === 'emps' ? empNames : routeNames).map((n) => (
                  <div
                    key={n}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '5px 8px',
                      borderBottom: '1px solid #e2e8f0',
                    }}
                  >
                    <span>{n}</span>
                    <button
                      type="button"
                      className="wbtn sm"
                      onClick={() => void handleDelListName(n)}
                    >
                      &times;
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Print Receipt Modal */}
      {printModalEntry && (
        <div className="modal-bg" onClick={() => setPrintModalEntry(null)}>
          <div className="modal" style={{ width: 340 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-h">
              <b>Cash Receipt Slip</b>
              <button type="button" className="wbtn sm" onClick={() => setPrintModalEntry(null)}>
                &times;
              </button>
            </div>
            <div className="modal-b" style={{ fontFamily: 'monospace', fontSize: 13 }}>
              <div style={{ textAlign: 'center', fontWeight: 700, borderBottom: '1px solid #000', paddingBottom: 4 }}>
                {printModalEntry.date}
              </div>
              <div style={{ margin: '6px 0' }}>
                <div>
                  <b>From:</b> {printModalEntry.party}
                </div>
                {printModalEntry.emp && (
                  <div>
                    <b>Worker:</b> {printModalEntry.emp}
                  </div>
                )}
                {printModalEntry.route && (
                  <div>
                    <b>Route:</b> {printModalEntry.route}
                  </div>
                )}
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {DENOMS.map((d) => {
                    const cnt = printModalEntry.notes?.[`n${d}`] || 0;
                    if (!cnt) return null;
                    return (
                      <tr key={d} style={{ borderBottom: '1px solid #ddd' }}>
                        <td>{d}</td>
                        <td style={{ textAlign: 'center' }}>x {cnt}</td>
                        <td style={{ textAlign: 'right' }}>{(cnt * d).toLocaleString()}</td>
                      </tr>
                    );
                  })}
                  {(printModalEntry.notes?.nMobi || 0) > 0 && (
                    <tr>
                      <td colSpan={2}>MobiCash</td>
                      <td style={{ textAlign: 'right' }}>
                        {(printModalEntry.notes?.nMobi || 0).toLocaleString()}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              <div
                style={{
                  marginTop: 8,
                  borderTop: '2px solid #000',
                  paddingTop: 4,
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 16,
                  fontWeight: 900,
                }}
              >
                <span>TOTAL</span>
                <span>Rs. {printModalEntry.total.toLocaleString()}</span>
              </div>
            </div>
            <div className="modal-f">
              <button type="button" className="wbtn primary" onClick={() => window.print()}>
                Print
              </button>
              <button type="button" className="wbtn" onClick={() => setPrintModalEntry(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
