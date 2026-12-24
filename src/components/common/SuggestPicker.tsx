import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cleanText, sameText } from '../../utils/format';

export interface PickerItem {
  name: string;
  sub?: string;
  right?: string;
  fresh?: boolean;
}

interface SuggestPickerProps {
  value: string;
  onChange: (val: string) => void;
  onPick?: (val: string) => void;
  onEnterAfter?: () => void;
  items: PickerItem[] | (() => PickerItem[]);
  freshText?: string;
  emptyText?: string;
  placeholder?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
  readOnly?: boolean;
  inputRef?: React.RefObject<HTMLInputElement>;
  onFocus?: React.FocusEventHandler<HTMLInputElement>;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}

export const SuggestPicker: React.FC<SuggestPickerProps> = ({
  value,
  onChange,
  onPick,
  onEnterAfter,
  items,
  freshText = 'New entry',
  emptyText = 'No matches',
  placeholder,
  className = '',
  id,
  disabled,
  readOnly,
  inputRef,
  onFocus,
  onBlur,
  onKeyDown,
}) => {
  const localRef = useRef<HTMLInputElement>(null);
  const elRef = inputRef || localRef;
  const popRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [geom, setGeom] = useState({ left: 0, top: 0, width: 520, maxHeight: 300 });

  const allItems = useMemo(() => (typeof items === 'function' ? items() : items), [items, open, value]);

  const rows = useMemo(() => {
    if (!open) return [];
    const typed = cleanText(value);
    const q = showAll ? '' : typed.toLowerCase();
    const words = q.split(' ').filter(Boolean);
    let filtered = allItems.filter((x) =>
      words.every((wd) => (x.name + ' ' + (x.sub || '')).toLowerCase().includes(wd)),
    );
    if (q) {
      filtered = filtered
        .map((x, i) => ({ first: x.name.toLowerCase().startsWith(q) ? 0 : 1, i, x }))
        .sort((a, b) => a.first - b.first || a.i - b.i)
        .map((r) => r.x);
    }
    const exact = filtered.findIndex((x) => sameText(x.name, typed));
    if (q && exact < 0 && typed) {
      filtered = [...filtered, { name: typed, fresh: true, sub: freshText }];
    }
    return filtered;
  }, [open, showAll, value, allItems, freshText]);

  const measurePopup = () => {
    const inp = elRef.current;
    if (!inp) return;
    const r = inp.getBoundingClientRect();
    const wdt = Math.max(r.width, 520);
    const below = window.innerHeight - r.bottom;
    setGeom({
      left: Math.max(0, Math.min(r.left, window.innerWidth - wdt - 4)),
      top: r.bottom,
      width: wdt,
      maxHeight: Math.max(140, Math.min(360, below - 8)),
    });
  };

  const openList = (all: boolean) => {
    if (disabled || readOnly) return;
    measurePopup();
    setShowAll(all);
    setOpen(true);
    const typed = cleanText(value);
    const exact = allItems.findIndex((x) => sameText(x.name, typed));
    setActiveIdx(all ? (exact >= 0 ? exact : -1) : 0);
  };

  useEffect(() => {
    if (!open || activeIdx < 0 || !popRef.current) return;
    const cur = popRef.current.querySelector('.on') as HTMLElement | null;
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }, [open, activeIdx, rows.length]);

  const commitPick = (name: string) => {
    setOpen(false);
    onChange(name);
    onPick?.(name);
  };

  const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.altKey || e.ctrlKey) {
      onKeyDown?.(e);
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        openList(true);
      } else if (rows.length > 0) {
        const d = e.key === 'ArrowDown' ? 1 : -1;
        setActiveIdx((prev) => (prev < 0 ? (d > 0 ? 0 : rows.length - 1) : (prev + d + rows.length) % rows.length));
      }
      return;
    }
    if (e.key === 'Enter') {
      if (open && activeIdx >= 0 && rows[activeIdx]) {
        commitPick(rows[activeIdx].name);
      } else {
        setOpen(false);
      }
      onEnterAfter?.();
      onKeyDown?.(e);
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      return;
    }
    onKeyDown?.(e);
  };

  return (
    <>
      <input
        ref={elRef}
        id={id}
        type="text"
        className={`has-list ${className}`.trim()}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        autoComplete="off"
        onClick={() => {
          if (!open && !disabled && !readOnly) {
            elRef.current?.select();
            openList(true);
          }
        }}
        onChange={(e) => {
          onChange(e.target.value);
          if (!open) measurePopup();
          setShowAll(false);
          setOpen(true);
          setActiveIdx(0);
        }}
        onFocus={onFocus}
        onBlur={(e) => {
          setTimeout(() => {
            if (document.activeElement !== elRef.current) setOpen(false);
          }, 150);
          onBlur?.(e);
        }}
        onKeyDown={handleKeyDown}
      />
      {open &&
        createPortal(
          <div
            ref={popRef}
            className="g-pop"
            style={{
              left: geom.left,
              top: geom.top,
              width: geom.width,
              maxHeight: geom.maxHeight,
            }}
          >
            {rows.length > 0 ? (
              rows.map((x, j) => (
                <div
                  key={`${x.name}-${j}`}
                  className={`pop-i pop-s${j === activeIdx ? ' on' : ''}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitPick(x.name);
                    onEnterAfter?.();
                  }}
                >
                  <span className="pn">{x.name}</span>
                  <span>{x.sub || ''}</span>
                  <span className="pb">{x.right || ''}</span>
                </div>
              ))
            ) : (
              <div className="pop-empty">{emptyText}</div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
};
