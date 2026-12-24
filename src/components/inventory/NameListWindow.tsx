import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { LIST_LABELS } from '../../constants/storeConfig';
import { ADD_RIGHT } from '../../constants/permissions';
import type { ListsData, PosWindow } from '../../types/pos';
import { cleanText, sameText } from '../../utils/format';

export type ListFieldKey = 'company' | 'group' | 'category' | 'type' | 'city' | 'town' | 'custType';

export interface NameListProps {
  kind: ListFieldKey;
}

const EDIT_RIGHT: Record<ListFieldKey, string> = {
  company: 'inventory.edit_company',
  group: 'inventory.edit_item_group',
  category: 'inventory.edit_category',
  type: 'inventory.edit_item_variants',
  city: 'purchases.edit_city',
  town: 'sales.edit_town',
  custType: 'sales.edit_customer',
};

export const NameListWindow: React.FC<{ win: PosWindow; props: NameListProps }> = ({ props }) => {
  const { kind } = props;
  const {
    lists,
    setLists,
    items,
    setItems,
    customers,
    setCustomers,
    suppliers,
    setSuppliers,
    can,
    dbTx,
    dialog,
    toast,
    bumpRefresh,
  } = usePos();

  const [newVal, setNewVal] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const label = LIST_LABELS[kind] || kind;
  const canAdd = can(ADD_RIGHT[kind] || '');
  const canEdit = can(EDIT_RIGHT[kind] || '');

  const values = useMemo(() => {
    const arr = (lists[kind] || []) as string[];
    return arr.slice().sort((a, b) => a.localeCompare(b));
  }, [lists, kind]);

  const countUses = (name: string): number => {
    if (kind === 'company' || kind === 'group' || kind === 'category' || kind === 'type') {
      return items.filter((it) => sameText(String(it[kind] || ''), name)).length;
    }
    if (kind === 'town' || kind === 'custType') {
      return customers.filter((c) => sameText(String(c[kind] || ''), name)).length;
    }
    if (kind === 'city') {
      return suppliers.filter((s) => sameText(String(s.city || ''), name)).length;
    }
    return 0;
  };

  const handleAdd = async () => {
    if (!canAdd) {
      toast(`Permission denied: Add ${label}`, true);
      return;
    }
    const v = cleanText(newVal);
    if (!v) return;
    const arr = (lists[kind] || []) as string[];
    if (arr.some((x) => sameText(x, v))) {
      toast(`${label} already exists`, true);
      return;
    }
    const next: ListsData = { ...lists, [kind]: [...arr, v] };
    await dbTx([{ store: 'meta', op: 'put', key: 'lists', value: next }]);
    setLists(next);
    setNewVal('');
    bumpRefresh();
    toast(`${label} added`);
  };

  const handleRename = (oldName: string) => {
    if (!canEdit) {
      toast(`Permission denied: Edit ${label}`, true);
      return;
    }
    let renamed = oldName;
    dialog({
      title: `Rename ${label}`,
      body: (
        <div>
          <label style={{ display: 'block', marginBottom: 4 }}>New name for "{oldName}":</label>
          <input
            type="text"
            autoFocus
            defaultValue={oldName}
            style={{ width: '100%', padding: '5px 8px' }}
            onChange={(e) => {
              renamed = e.target.value;
            }}
          />
        </div>
      ),
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        {
          label: 'Save',
          primary: true,
          value: 'save',
          onClick: () => {
            void (async () => {
              const v = cleanText(renamed);
              if (!v || v === oldName) return;
              const arr = ((lists[kind] || []) as string[]).map((x) =>
                sameText(x, oldName) ? v : x,
              );
              const nextLists: ListsData = { ...lists, [kind]: Array.from(new Set(arr)) };
              const ops: Parameters<typeof dbTx>[0] = [
                { store: 'meta', op: 'put', key: 'lists', value: nextLists },
              ];
              if (kind === 'company' || kind === 'group' || kind === 'category' || kind === 'type') {
                const changed = items.filter((it) => sameText(String(it[kind] || ''), oldName));
                changed.forEach((it) => {
                  ops.push({ store: 'items', op: 'put', value: { ...it, [kind]: v } });
                });
                setItems((prev) =>
                  prev.map((it) => (sameText(String(it[kind] || ''), oldName) ? { ...it, [kind]: v } : it)),
                );
              } else if (kind === 'town' || kind === 'custType') {
                const changed = customers.filter((c) => sameText(String(c[kind] || ''), oldName));
                changed.forEach((c) => {
                  ops.push({ store: 'customers', op: 'put', value: { ...c, [kind]: v } });
                });
                setCustomers((prev) =>
                  prev.map((c) => (sameText(String(c[kind] || ''), oldName) ? { ...c, [kind]: v } : c)),
                );
              } else if (kind === 'city') {
                const changed = suppliers.filter((s) => sameText(String(s.city || ''), oldName));
                changed.forEach((s) => {
                  ops.push({ store: 'suppliers', op: 'put', value: { ...s, city: v } });
                });
                setSuppliers((prev) =>
                  prev.map((s) => (sameText(String(s.city || ''), oldName) ? { ...s, city: v } : s)),
                );
              }
              await dbTx(ops);
              setLists(nextLists);
              setSelected(v);
              bumpRefresh();
              toast(`${label} renamed`);
            })();
          },
        },
      ],
    });
  };

  const handleDelete = (name: string) => {
    if (!canEdit) {
      toast(`Permission denied: Delete ${label}`, true);
      return;
    }
    const uses = countUses(name);
    if (uses > 0) {
      toast(`Cannot delete: used by ${uses} record(s). Rename instead.`, true);
      return;
    }
    dialog({
      title: `Delete ${label}`,
      text: `Remove "${name}" from ${label} list?`,
      buttons: [
        { label: 'Cancel', value: 'no' },
        {
          label: 'Delete',
          primary: true,
          value: 'yes',
          onClick: () => {
            void (async () => {
              const arr = ((lists[kind] || []) as string[]).filter((x) => !sameText(x, name));
              const nextLists: ListsData = { ...lists, [kind]: arr };
              await dbTx([{ store: 'meta', op: 'put', key: 'lists', value: nextLists }]);
              setLists(nextLists);
              if (selected === name) setSelected(null);
              bumpRefresh();
              toast(`${label} removed`);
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
          type="text"
          style={{ flex: 1, padding: '4px 8px' }}
          placeholder={`Add new ${label}...`}
          value={newVal}
          disabled={!canAdd}
          onChange={(e) => setNewVal(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void handleAdd();
          }}
        />
        <button type="button" className="wbtn sm" disabled={!canAdd} onClick={() => void handleAdd()}>
          Add
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!canEdit || !selected}
          onClick={() => selected && handleRename(selected)}
        >
          Rename
        </button>
        <button
          type="button"
          className="wbtn sm"
          disabled={!canEdit || !selected}
          onClick={() => selected && handleDelete(selected)}
        >
          Delete
        </button>
      </div>
      <div className="il-wrap">
        <table className="il-tbl">
          <thead>
            <tr>
              <th style={{ width: 50 }}>#</th>
              <th>{label}</th>
              <th className="n" style={{ width: 80 }}>
                In Use
              </th>
            </tr>
          </thead>
          <tbody>
            {values.length === 0 ? (
              <tr className="empty">
                <td colSpan={3}>No entries yet.</td>
              </tr>
            ) : (
              values.map((v, i) => (
                <tr
                  key={v}
                  className={selected === v ? 'sel' : ''}
                  onClick={() => setSelected(v)}
                  onDoubleClick={() => handleRename(v)}
                >
                  <td>{i + 1}</td>
                  <td>{v}</td>
                  <td className="n">{countUses(v)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="h-foot">{values.length} entries · Double-click to rename</div>
    </div>
  );
};
