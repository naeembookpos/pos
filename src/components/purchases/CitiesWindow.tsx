import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { ListsData, PosWindow } from '../../types/pos';
import { errText } from '../../utils/format';

export const CitiesWindow: React.FC<{ win: PosWindow }> = () => {
  const { lists, setLists, suppliers, can, need, dbTx, message, toast, bumpRefresh } = usePos();
  const [newCity, setNewCity] = useState('');
  const [selCity, setSelCity] = useState<string | null>(null);
  const inpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTimeout(() => inpRef.current?.focus(), 0);
  }, []);

  const cities = useMemo(
    () => (lists.city || []).slice().sort((a, b) => a.localeCompare(b)),
    [lists.city],
  );
  const activeSel = selCity && cities.includes(selCity) ? selCity : null;
  const usedCount = (c: string) => suppliers.filter((s) => (s.city || '') === c).length;

  const saveCities = async (nextCities: string[], msg: string) => {
    const before = lists.city;
    const next: ListsData = { ...lists, city: nextCities };
    try {
      await dbTx([{ store: 'meta', op: 'put', key: 'lists', value: next }]);
      setLists(next);
      bumpRefresh();
      toast(msg);
    } catch (e) {
      setLists({ ...lists, city: before });
      toast(`Not saved: ${errText(e)}`, true);
    }
  };

  const handleAdd = () => {
    if (!need('purchases.new_city', 'New City')) return;
    const v = newCity.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!v) {
      inpRef.current?.focus();
      return;
    }
    if (cities.some((c) => c.toLowerCase() === v.toLowerCase())) {
      toast(`${v} is already in the list.`);
      return;
    }
    const nextCities = [...cities, v].sort((a, b) => a.localeCompare(b));
    setNewCity('');
    void saveCities(nextCities, `City ${v} added.`);
    inpRef.current?.focus();
  };

  const handleDel = () => {
    if (activeSel === null) return;
    const n = usedCount(activeSel);
    if (n) {
      message(
        'Delete City',
        `${activeSel} is used by ${n} supplier(s), so it cannot be deleted.`,
      );
      return;
    }
    const c = activeSel;
    setSelCity(null);
    void saveCities(
      cities.filter((x) => x !== c),
      `City ${c} deleted.`,
    );
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <input
          ref={inpRef}
          className="il-q"
          placeholder="New city name"
          maxLength={40}
          autoComplete="off"
          value={newCity}
          onChange={(e) => setNewCity(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
        />
        <button type="button" className="wbtn sm" onClick={handleAdd}>
          Add City
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={activeSel === null || !can('purchases.edit_city')}
          onClick={handleDel}
        >
          Delete
        </button>
      </div>

      <div className="il-wrap">
        <table>
          <thead>
            <tr>
              <th>City</th>
              <th className="n">Suppliers</th>
            </tr>
          </thead>
          <tbody>
            {cities.length === 0 ? (
              <tr className="empty">
                <td colSpan={2}>No cities yet. Type a name above and press Add City.</td>
              </tr>
            ) : (
              cities.map((c) => (
                <tr
                  key={c}
                  className={c === activeSel ? 'sel' : undefined}
                  onClick={() => setSelCity(c)}
                >
                  <td>{c}</td>
                  <td className="n">{usedCount(c)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="h-foot ct-foot">
        {cities.length} {cities.length === 1 ? 'city' : 'cities'}
      </div>
    </div>
  );
};
