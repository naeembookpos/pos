import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow } from '../../types/pos';
import { sameText } from '../../utils/format';

export const SalesmenWindow: React.FC<{ win: PosWindow }> = () => {
  const { lists, setLists, can, dbTx, dialog, toast, openAction, bumpRefresh } = usePos();
  const [q, setQ] = useState('');
  const [selName, setSelName] = useState<string | null>(null);

  const canNew = can('sales.new_salesmen');
  const canEdit = can('sales.edit_salesmen');

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return lists.salesman
      .filter((n) => !s || n.toLowerCase().includes(s))
      .map((name) => {
        const info = lists.smInfo.find((x) => sameText(x.name, name)) || { name };
        return info;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [lists, q]);

  const selected = rows.find((r) => r.name === selName) || rows[0];

  const handleDelete = (name: string) => {
    if (!canEdit) {
      toast('Permission denied', true);
      return;
    }
    dialog({
      title: 'Delete Salesman',
      text: `Remove salesman "${name}" from list?`,
      buttons: [
        { label: 'Cancel', value: 'no' },
        {
          label: 'Delete',
          primary: true,
          value: 'yes',
          onClick: () => {
            void (async () => {
              const next = {
                ...lists,
                salesman: lists.salesman.filter((n) => !sameText(n, name)),
                smInfo: lists.smInfo.filter((x) => !sameText(x.name, name)),
              };
              await dbTx([{ store: 'meta', op: 'put', key: 'lists', value: next }]);
              setLists(next);
              bumpRefresh();
              toast(`Salesman "${name}" removed`);
            })();
          },
        },
      ],
    });
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <input
          type="search"
          className="il-q"
          autoFocus
          placeholder="Search salesman..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <span className="sp" />
        {canNew && (
          <button
            type="button"
            className="wbtn sm primary"
            onClick={() => openAction('openSalesmanForm', { name: null })}
          >
            + New Salesman
          </button>
        )}
        {canEdit && (
          <>
            <button
              type="button"
              className="wbtn sm"
              disabled={!selected}
              onClick={() => selected && openAction('openSalesmanForm', { name: selected.name })}
            >
              Edit
            </button>
            <button
              type="button"
              className="wbtn sm"
              disabled={!selected}
              onClick={() => selected && handleDelete(selected.name)}
            >
              Delete
            </button>
          </>
        )}
      </div>

      <div className="il-wrap">
        <table className="il-tbl">
          <thead>
            <tr>
              <th>Salesman Name</th>
              <th>Phone</th>
              <th>CNIC</th>
              <th>Address</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={4}>No salesmen added yet.</td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr
                  key={r.name}
                  className={selected?.name === r.name ? 'sel' : ''}
                  onClick={() => setSelName(r.name)}
                  onDoubleClick={() =>
                    canEdit && openAction('openSalesmanForm', { name: r.name })
                  }
                >
                  <td>{r.name}</td>
                  <td>{r.tel || ''}</td>
                  <td>{r.cnic || ''}</td>
                  <td>{r.address || ''}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="h-foot">{rows.length} salesmen</div>
    </div>
  );
};
