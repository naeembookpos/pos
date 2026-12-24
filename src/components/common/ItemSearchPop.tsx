import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Item } from '../../types/pos';
import { fmtN } from '../../utils/format';

interface ItemSearchPopProps {
  anchorEl: HTMLElement | null;
  items: Item[];
  stockOf: (code: number) => number;
  activeIdx: number;
  onSelect: (item: Item) => void;
  showRate?: boolean;
  emptyText?: string;
}

export const ItemSearchPop: React.FC<ItemSearchPopProps> = ({
  anchorEl,
  items,
  stockOf,
  activeIdx,
  onSelect,
  showRate = true,
  emptyText = 'No matching item',
}) => {
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!popRef.current) return;
    const onEl = popRef.current.querySelector('.on') as HTMLElement | null;
    if (onEl) onEl.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, items.length]);

  if (!anchorEl) return null;
  const r = anchorEl.getBoundingClientRect();
  const wdt = Math.max(r.width, 520);
  const left = Math.max(0, Math.min(r.left, window.innerWidth - wdt - 4));
  const below = window.innerHeight - r.bottom;
  const maxHeight = Math.max(140, Math.min(340, below - 8));

  return createPortal(
    <div
      ref={popRef}
      className="g-pop"
      style={{ left, top: r.bottom, width: wdt, maxHeight }}
    >
      {items.length > 0 ? (
        items.map((it, j) => (
          <div
            key={it.code}
            className={`pop-i${j === activeIdx ? ' on' : ''}`}
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(it);
            }}
          >
            <span className="pc">{it.code}</span>
            <span className="pn">{it.itemName}</span>
            <span className="ps">Stk {stockOf(it.code)}</span>
            {showRate && <span className="pr">{fmtN(it.rp)}</span>}
          </div>
        ))
      ) : (
        <div className="pop-empty">{emptyText}</div>
      )}
    </div>,
    document.body,
  );
};
