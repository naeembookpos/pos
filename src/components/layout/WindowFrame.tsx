import React, { useCallback, useEffect, useRef } from 'react';
import { usePos } from '../../context/PosContext';
import { PosWindow } from '../../types/pos';

const FIT_MIN = 0.5;
const BZ_MIN = 0.6;
const BZ_MAX = 1.35;
const BZ_ROWS_MIN = 5;
const BZ_ROWS_WANT = 12;

export const WindowFrame: React.FC<{
  win: PosWindow;
  isActive: boolean;
  children: React.ReactNode;
}> = ({ win, isActive, children }) => {
  const { focusWin, closeWin, toggleMax, updateWinGeom, deskRef } = usePos();
  const winRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const fitWin = useCallback(
    (grow: boolean) => {
      if (win.fitDone || !winRef.current || !bodyRef.current) return;
      const body = bodyRef.current;
      const root = body.firstElementChild as HTMLElement | null;
      if (!root || !body.clientWidth || !body.clientHeight) return;
      const was = parseFloat(root.style.zoom) || 1;
      if (grow) root.style.zoom = '';
      const z0 = grow ? 1 : was;
      const cs = getComputedStyle(body);
      const padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const padH = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const ch = body.clientHeight - padV;
      const cw = body.clientWidth - padH;
      const sh = body.scrollHeight - padV;
      const sw = body.scrollWidth - padH;
      let z = z0;
      if (sh > ch + 1 || sw > cw + 1) {
        z = Math.max(
          FIT_MIN,
          Math.floor(z0 * Math.min(ch / sh, cw / sw) * 1000) / 1000
        );
      }
      root.style.zoom = z < 0.999 ? String(z) : '';
    },
    [win.fitDone]
  );

  // Fit regular windows
  useEffect(() => {
    if (win.fitDone || !winRef.current || !bodyRef.current) return;
    const el = winRef.current;
    const body = bodyRef.current;
    let rt = 0;
    let mt = 0;
    Promise.resolve().then(() => fitWin(true));
    const raf = requestAnimationFrame(() => fitWin(true));
    const t0 = window.setTimeout(() => fitWin(true), 200);
    const ro = window.ResizeObserver
      ? new ResizeObserver(() => {
          window.clearTimeout(rt);
          rt = window.setTimeout(() => fitWin(true), 40);
        })
      : null;
    if (ro) ro.observe(el);
    const mo = window.MutationObserver
      ? new MutationObserver(() => {
          window.clearTimeout(mt);
          mt = window.setTimeout(() => fitWin(false), 150);
        })
      : null;
    if (mo) {
      mo.observe(body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['hidden', 'open'],
      });
    }
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t0);
      window.clearTimeout(rt);
      window.clearTimeout(mt);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [win.fitDone, fitWin]);

  // Fit Retail / Trade Bill zoom
  useEffect(() => {
    const isSaleBill =
      win.type === 'billForm' &&
      (win.props?.kind === 'retail' || win.props?.kind === 'trade');
    if (!isSaleBill || !bodyRef.current) return;
    const body = bodyRef.current;
    const apply = () => {
      const root = body.firstElementChild as HTMLElement | null;
      if (!root || !body.isConnected || !body.clientWidth || !body.clientHeight) return;
      body.style.overflow = 'hidden';
      root.style.zoom = '';
      const cw = body.clientWidth;
      const ch = body.clientHeight;
      let needW = parseFloat(getComputedStyle(root).minWidth) || 1100;
      const keys = root.querySelector('.ts-keys') as HTMLElement | null;
      if (keys) {
        keys.style.flexWrap = 'nowrap';
        keys.style.width = 'max-content';
        needW = Math.max(needW, keys.offsetWidth + 4);
        keys.style.width = '';
      }
      const gw = root.querySelector('.g-wrap') as HTMLElement | null;
      let fixedH = root.scrollHeight;
      let headH = 36;
      let rowH = 38;
      if (gw) {
        fixedH -= gw.offsetHeight;
        const hr = gw.querySelector('thead tr') as HTMLElement | null;
        const br = gw.querySelector('tbody tr') as HTMLElement | null;
        if (hr && hr.offsetHeight) headH = hr.offsetHeight;
        if (br && br.offsetHeight) rowH = br.offsetHeight;
      }
      if (keys) keys.style.flexWrap = '';
      const zH = (n: number) => ch / (fixedH + headH + n * rowH + 2);
      const zW = cw / needW;
      let z = Math.min(BZ_MAX, zW, zH(BZ_ROWS_WANT));
      if (z < 1) z = Math.min(1, zW, zH(BZ_ROWS_MIN));
      z = Math.max(BZ_MIN, Math.floor(z * 1000) / 1000);
      root.style.zoom = Math.abs(z - 1) < 0.005 ? '' : String(z);
      body.style.overflow = '';
    };
    apply();
    const raf = requestAnimationFrame(apply);
    const t = window.setTimeout(apply, 250);
    const ro = window.ResizeObserver ? new ResizeObserver(apply) : null;
    if (ro) ro.observe(body);
    else window.addEventListener('resize', apply);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
      ro?.disconnect();
      if (!ro) window.removeEventListener('resize', apply);
    };
  }, [win.type, win.props?.kind]);

  // Dragging
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (
      e.button !== 0 ||
      (e.target as HTMLElement).closest('button') ||
      (e.target as HTMLElement).closest('.wz') ||
      win.maximized
    ) {
      return;
    }
    focusWin(win.id);
    const el = winRef.current;
    const desk = deskRef.current;
    if (!el || !desk) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = el.offsetLeft;
    const oy = el.offsetTop;

    const move = (ev: PointerEvent) => {
      let x = ox + ev.clientX - sx;
      let y = oy + ev.clientY - sy;
      x = Math.min(Math.max(x, 80 - el.offsetWidth), desk.clientWidth - 80);
      y = Math.min(Math.max(y, 0), desk.clientHeight - 32);
      updateWinGeom(win.id, { left: x, top: y });
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  // Track CSS resize handle
  const onMouseUp = () => {
    const el = winRef.current;
    if (!el || win.maximized) return;
    if (el.offsetWidth !== win.width || el.offsetHeight !== win.height) {
      updateWinGeom(win.id, { width: el.offsetWidth, height: el.offsetHeight });
    }
  };

  return (
    <div
      ref={winRef}
      className={'win' + (win.maximized ? ' max' : '') + (!isActive ? ' inactive' : '')}
      style={{
        width: win.width + 'px',
        height: win.height + 'px',
        left: win.left + 'px',
        top: win.top + 'px',
        zIndex: win.zIndex,
      }}
      onMouseDown={() => focusWin(win.id)}
      onMouseUp={onMouseUp}
    >
      <div
        className="tbar"
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).closest('button') && !(e.target as HTMLElement).closest('.wz')) {
            toggleMax(win.id);
          }
        }}
        onPointerDown={startDrag}
      >
        <span className="ttl">{win.title}</span>
        {/* Slot for ItemForm's Screen Size control (.wz) via portal or flex */}
        <div className="wz-slot" id={'wz-' + win.id} style={{ display: 'contents' }} />
        <div className="ctl">
          <button
            type="button"
            className="bmax"
            title={win.maximized ? 'Restore' : 'Maximize'}
            onClick={(e) => {
              e.stopPropagation();
              toggleMax(win.id);
            }}
          >
            {win.maximized ? '❐' : '□'}
          </button>
          <button
            type="button"
            className="bclose"
            title="Close"
            onClick={(e) => {
              e.stopPropagation();
              closeWin(win.id);
            }}
          >
            ✕
          </button>
        </div>
      </div>
      <div
        ref={bodyRef}
        className={'wbody' + (win.bodyClass ? ' ' + win.bodyClass : '')}
      >
        {children}
      </div>
    </div>
  );
};
