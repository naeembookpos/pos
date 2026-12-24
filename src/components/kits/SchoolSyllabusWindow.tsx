import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { Item, PosWindow, Syllabus, SyllabusClass } from '../../types/pos';
import { cleanText, esc, fmtN, toNum, todayISO } from '../../utils/format';
import { searchItemsList } from '../../utils/posCalculations';
import { printHTML } from '../../utils/printEngine';

const DEFAULT_SUBJECTS = ['English', 'Urdu', 'Math', 'Science', 'Islamiyat', 'S.Studies', 'Computer', 'Drawing'];
const DEFAULT_CLASSES = ['Nursery', 'Prep', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];

function blankSyllabus(): Syllabus {
  return {
    id: '',
    year: String(new Date().getFullYear()),
    school: '',
    type: '',
    cell: '',
    contact: '',
    subjects: [...DEFAULT_SUBJECTS],
    classes: DEFAULT_CLASSES.map((name) => ({
      name,
      nos: '',
      cells: DEFAULT_SUBJECTS.map(() => null),
      rates: DEFAULT_SUBJECTS.map(() => null),
    })),
  };
}

export const SchoolSyllabusWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    items,
    syllabi,
    setSyllabi,
    itemByCode,
    dbTx,
    confirmSave,
    dialog,
    toast,
    bumpRefresh,
    closeWin,
    prn,
  } = usePos();

  const [cur, setCur] = useState<Syllabus>(() =>
    syllabi[0] ? JSON.parse(JSON.stringify(syllabi[0])) : blankSyllabus(),
  );
  const [pickCell, setPickCell] = useState<{ ci: number; si: number } | null>(null);
  const [itemQ, setItemQ] = useState('');

  const pickMatches = useMemo(
    () => (pickCell ? searchItemsList(items, itemQ, 30) : []),
    [items, itemQ, pickCell],
  );

  const loadSyl = (s: Syllabus) => setCur(JSON.parse(JSON.stringify(s)));

  const updateClassField = (ci: number, patch: Partial<SyllabusClass>) => {
    setCur((prev) => ({
      ...prev,
      classes: prev.classes.map((c, i) => (i === ci ? { ...c, ...patch } : c)),
    }));
  };

  const assignBook = (it: Item | null) => {
    if (!pickCell) return;
    const { ci, si } = pickCell;
    setCur((prev) => ({
      ...prev,
      classes: prev.classes.map((c, i) => {
        if (i !== ci) return c;
        const nextCells = c.cells.slice();
        const nextRates = (c.rates || []).slice();
        while (nextRates.length < prev.subjects.length) nextRates.push(null);
        nextCells[si] = it ? it.code : null;
        nextRates[si] = it ? toNum(it.rp) : null;
        return { ...c, cells: nextCells, rates: nextRates };
      }),
    }));
    setPickCell(null);
    setItemQ('');
  };

  const addSubject = () => {
    const name = cleanText(window.prompt('Subject Name:') || '');
    if (!name) return;
    setCur((prev) => ({
      ...prev,
      subjects: [...prev.subjects, name],
      classes: prev.classes.map((c) => ({
        ...c,
        cells: [...c.cells, null],
        rates: [...(c.rates || []), null],
      })),
    }));
  };

  const addClass = () => {
    const name = cleanText(window.prompt('Class Name:') || '');
    if (!name) return;
    setCur((prev) => ({
      ...prev,
      classes: [
        ...prev.classes,
        { name, nos: '', cells: prev.subjects.map(() => null), rates: prev.subjects.map(() => null) },
      ],
    }));
  };

  const handleSave = () => {
    const school = cleanText(cur.school);
    if (!school) {
      toast('School Name is required', true);
      return;
    }
    const id = cur.id || `syl-${Date.now()}`;
    const rec: Syllabus = { ...cur, id, school, updatedOn: todayISO() };
    confirmSave(async () => {
      const exists = syllabi.some((x) => x.id === id);
      const next = exists ? syllabi.map((x) => (x.id === id ? rec : x)) : [...syllabi, rec];
      await dbTx([{ store: 'meta', op: 'put', key: 'syllabi', value: next }]);
      setSyllabi(next);
      setCur(rec);
      bumpRefresh();
      toast(`Syllabus "${school}" saved`);
    }, `save syllabus "${school}"`);
  };

  const handleDelete = () => {
    if (!cur.id) return;
    dialog({
      title: 'Delete Syllabus',
      text: `Delete syllabus "${cur.school}"?`,
      buttons: [
        { label: 'Cancel', value: 'no' },
        {
          label: 'Delete',
          primary: true,
          value: 'yes',
          onClick: () => {
            void (async () => {
              const next = syllabi.filter((x) => x.id !== cur.id);
              await dbTx([{ store: 'meta', op: 'put', key: 'syllabi', value: next }]);
              setSyllabi(next);
              setCur(blankSyllabus());
              bumpRefresh();
              toast('Syllabus deleted');
            })();
          },
        },
      ],
    });
  };

  const handlePrint = () => {
    const ths = cur.subjects.map((s) => `<th>${esc(s)}</th>`).join('');
    const rows = cur.classes
      .map((c) => {
        const tds = cur.subjects
          .map((_, si) => {
            const code = c.cells[si];
            const it = code ? itemByCode(code) : undefined;
            const rate = c.rates?.[si] ?? it?.rp;
            return it
              ? `<td><b>${esc(it.itemName)}</b>${rate ? `<br><small>Rs.${fmtN(rate)}</small>` : ''}</td>`
              : '<td></td>';
          })
          .join('');
        return `<tr><th>${esc(c.name)}${c.nos ? `<br><small>(${esc(String(c.nos))})</small>` : ''}</th>${tds}</tr>`;
      })
      .join('');
    const html =
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>School Syllabus</title><style>` +
      `@page{size:A4 landscape;margin:8mm}body{font-family:Arial,sans-serif;font-size:10px}` +
      `h1{margin:0;text-align:center;font-size:16px}h2{margin:3px 0 6px;text-align:center;font-size:13px}` +
      `table{width:100%;border-collapse:collapse}th,td{border:1px solid #000;padding:3px 4px;vertical-align:top}th{background:#e6e6e6}` +
      `</style></head><body><h1>${esc(STORE.name)}</h1>` +
      `<h2>${esc(cur.school)} — Syllabus ${esc(cur.year)}${cur.contact ? ` (Contact: ${esc(cur.contact)} ${esc(cur.cell || '')})` : ''}</h2>` +
      `<table><thead><tr><th>Class</th>${ths}</tr></thead><tbody>${rows}</tbody></table></body></html>`;
    void printHTML(html, 'report', prn);
  };

  return (
    <div className="sy-wrap">
      <div className="il-bar">
        <label>
          Saved{' '}
          <select
            value={cur.id}
            onChange={(e) => {
              const found = syllabi.find((s) => s.id === e.target.value);
              if (found) loadSyl(found);
            }}
          >
            <option value="">-- New Syllabus --</option>
            {syllabi.map((s) => (
              <option key={s.id} value={s.id}>
                {s.school} ({s.year})
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="wbtn sm" onClick={() => setCur(blankSyllabus())}>
          + New
        </button>
        <button type="button" className="wbtn sm" onClick={addSubject}>
          + Subject
        </button>
        <button type="button" className="wbtn sm" onClick={addClass}>
          + Class
        </button>
        <span className="sp" />
        <button type="button" className="wbtn sm primary" onClick={handleSave}>
          Save
        </button>
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print A4
        </button>
        {cur.id && (
          <button type="button" className="wbtn sm" onClick={handleDelete}>
            Delete
          </button>
        )}
        <button type="button" className="wbtn sm" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>

      <div className="adj-top">
        <label style={{ flex: 2 }}>
          School Name{' '}
          <input
            type="text"
            style={{ width: '100%' }}
            value={cur.school}
            onChange={(e) => setCur((p) => ({ ...p, school: e.target.value }))}
          />
        </label>
        <label>
          Year{' '}
          <input
            type="text"
            style={{ width: 65 }}
            value={cur.year}
            onChange={(e) => setCur((p) => ({ ...p, year: e.target.value }))}
          />
        </label>
        <label>
          Contact Person{' '}
          <input
            type="text"
            value={cur.contact || ''}
            onChange={(e) => setCur((p) => ({ ...p, contact: e.target.value }))}
          />
        </label>
        <label>
          Cell{' '}
          <input
            type="text"
            value={cur.cell || ''}
            onChange={(e) => setCur((p) => ({ ...p, cell: e.target.value }))}
          />
        </label>
      </div>

      <div className="il-wrap" style={{ flex: 1 }}>
        <table className="r-tbl sy-tbl">
          <thead>
            <tr>
              <th style={{ width: 95 }}>Class</th>
              <th style={{ width: 55 }}>Students</th>
              {cur.subjects.map((sub, si) => (
                <th key={si}>{sub}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cur.classes.map((clsRow, ci) => (
              <tr key={ci}>
                <td>
                  <b>{clsRow.name}</b>
                </td>
                <td>
                  <input
                    type="text"
                    style={{ width: 46 }}
                    value={String(clsRow.nos ?? '')}
                    onChange={(e) => updateClassField(ci, { nos: e.target.value })}
                  />
                </td>
                {cur.subjects.map((_, si) => {
                  const code = clsRow.cells[si];
                  const it = code ? itemByCode(code) : undefined;
                  return (
                    <td
                      key={si}
                      className="sy-cell"
                      title="Click to assign or clear book"
                      onClick={() => {
                        setPickCell({ ci, si });
                        setItemQ('');
                      }}
                    >
                      {it ? (
                        <div>
                          <div style={{ fontWeight: 600 }}>{it.itemName}</div>
                          <small style={{ color: '#475569' }}>
                            [{it.code}] Rs.{fmtN(clsRow.rates?.[si] ?? it.rp)}
                          </small>
                        </div>
                      ) : (
                        <span style={{ color: '#94a3b8' }}>+ book</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pickCell && (
        <div className="modal-bg" onClick={() => setPickCell(null)}>
          <div className="modal" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-h">
              <b>
                Assign Book ({cur.classes[pickCell.ci]?.name} · {cur.subjects[pickCell.si]})
              </b>
              <button type="button" className="wbtn sm" onClick={() => setPickCell(null)}>
                &times;
              </button>
            </div>
            <div className="modal-b">
              <input
                type="search"
                autoFocus
                style={{ width: '100%', padding: '5px 8px', marginBottom: 8 }}
                placeholder="Search book code, name or barcode..."
                value={itemQ}
                onChange={(e) => setItemQ(e.target.value)}
              />
              <div style={{ maxHeight: 240, overflow: 'auto', border: '1px solid #999' }}>
                <table className="il-tbl">
                  <tbody>
                    {pickMatches.map((it) => (
                      <tr key={it.code} onClick={() => assignBook(it)}>
                        <td style={{ width: 55 }}>{it.code}</td>
                        <td>{it.itemName}</td>
                        <td className="n">{fmtN(it.rp)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="modal-f">
              <button type="button" className="wbtn" onClick={() => assignBook(null)}>
                Clear Cell
              </button>
              <button type="button" className="wbtn" onClick={() => setPickCell(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
