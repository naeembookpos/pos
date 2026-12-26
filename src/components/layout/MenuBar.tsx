import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MENU_ICONS, MENUS, MenuItemDef, SEP } from '../../constants/menus';
import { menuAllowed } from '../../constants/permissions';
import { usePos } from '../../context/PosContext';
import { usePosActions } from '../../hooks/usePosActions';
import { useOfflinePwa } from '../../pwa/offlinePwa';
import { triggerManualSync, useSyncStatus } from '../../db/syncEngine';
import { formatTerminalLabel } from '../../utils/terminal';
import { esc } from '../../utils/format';

export const MenuBar: React.FC = () => {
  const {
    curUser,
    windows,
    activeWinId,
    focusWin,
    cascadeWindows,
    tileWindows,
    closeAllWindows,
    dialogConfig,
    loginVisible,
    closedScreen,
    toast,
  } = usePos();
  const { dispatchAction } = usePosActions();
  const pwa = useOfflinePwa();
  const sync = useSyncStatus();

  const barRef = useRef<HTMLElement>(null);
  const [openIdx, setOpenIdx] = useState<number>(-1);
  const [activePath, setActivePath] = useState<string>('');
  const [openSubs, setOpenSubs] = useState<Set<string>>(new Set());

  const closeMenu = useCallback(() => {
    setOpenIdx(-1);
    setActivePath('');
    setOpenSubs(new Set());
  }, []);

  const getMenuItems = useCallback(
    (idx: number): MenuItemDef[] => {
      const m = MENUS[idx];
      if (!m) return [];
      if (m.key === 'W') {
        const none = !windows.length;
        const out: MenuItemDef[] = [
          { label: 'Cascade', action: 'cascade', disabled: none },
          { label: 'Tile', action: 'tile', disabled: none },
          { label: 'Close All Windows', action: 'closeAll', disabled: none },
          SEP,
        ];
        if (none) out.push({ label: 'No open windows', disabled: true });
        else {
          windows.forEach((w, i) =>
            out.push({
              label: i + 1 + '  ' + w.title,
              checked: w.id === activeWinId,
              action: 'focusWin:' + w.id,
            })
          );
        }
        return out;
      }
      return m.items();
    },
    [windows, activeWinId]
  );

  const isItemAllowed = useCallback(
    (it: MenuItemDef, path: string[]): boolean => {
      if (it.sub) {
        return it.sub.some((x) => x.label && isItemAllowed(x, path.concat(x.label)));
      }
      return menuAllowed(curUser, path);
    },
    [curUser]
  );

  // Build shortcuts map
  const shortcuts = useMemo(() => {
    const map: Record<string, () => void> = {};
    MENUS.forEach((m) => {
      if (m.key === 'W') return;
      const walk = (list: MenuItemDef[], path: string[]) => {
        list.forEach((it) => {
          if (it.sub && it.label) walk(it.sub, path.concat(it.label));
          else if (it.sc && it.label) {
            const full = path.concat(it.label);
            map[it.sc] = () => {
              if (!menuAllowed(curUser, full)) {
                toast('You do not have the right to open this screen.', true);
                return;
              }
              dispatchAction(it.action, it.actionArg, it.label, full.join(' › '));
            };
          }
        });
      };
      walk(m.items(), [m.label]);
    });
    return map;
  }, [curUser, dispatchAction, toast]);

  const activateItem = useCallback(
    (it: MenuItemDef, path: string[]) => {
      closeMenu();
      if (it.action?.startsWith('focusWin:')) {
        focusWin(it.action.slice(9));
        return;
      }
      if (it.action === 'cascade') {
        cascadeWindows();
        return;
      }
      if (it.action === 'tile') {
        tileWindows();
        return;
      }
      if (it.action === 'closeAll') {
        closeAllWindows();
        return;
      }
      dispatchAction(it.action, it.actionArg, it.label, path.join(' › '));
    },
    [closeMenu, focusWin, cascadeWindows, tileWindows, closeAllWindows, dispatchAction]
  );

  // Close menu on outside mousedown
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (openIdx >= 0 && barRef.current && !barRef.current.contains(e.target as Node)) {
        closeMenu();
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openIdx, closeMenu]);

  // Global keyboard handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (closedScreen || loginVisible || dialogConfig) return;

      if (e.key === 'Alt') document.body.classList.add('show-acc');

      // Active window keys first when no menu is open
      if (openIdx < 0 && activeWinId) {
        const win = windows.find((w) => w.id === activeWinId);
        if (win && win.keys) {
          const combo =
            (e.ctrlKey ? 'ctrl+' : '') +
            (e.altKey ? 'alt+' : '') +
            e.key.toLowerCase();
          const fn = win.keys[combo];
          if (fn) {
            e.preventDefault();
            fn();
            return;
          }
        }
      }

      if (e.altKey && !e.ctrlKey && e.key.length === 1) {
        const k = e.key.toUpperCase();
        const mi = MENUS.findIndex((m) => m.key === k);
        if (mi >= 0) {
          e.preventDefault();
          setOpenIdx(mi);
          setOpenSubs(new Set());
          const list = getMenuItems(mi);
          const first = list.findIndex((x) => !x.sep && !x.header && !x.disabled && isItemAllowed(x, [MENUS[mi].label, x.label || '']));
          setActivePath(first >= 0 ? String(first) : '');
          return;
        }
      }

      if (openIdx >= 0) {
        // Resolve current list from activePath
        const rootList = getMenuItems(openIdx);
        const parts = activePath ? activePath.split('.').map(Number) : [];
        const getLevel = (depth: number): { list: MenuItemDef[]; prefix: string; pathLabels: string[] } => {
          let list = rootList;
          const labels = [MENUS[openIdx].label];
          const pfx: number[] = [];
          for (let d = 0; d < depth; d++) {
            const idx = parts[d];
            const item = list[idx];
            if (!item || !item.sub) break;
            labels.push(item.label || '');
            list = item.sub;
            pfx.push(idx);
          }
          return { list, prefix: pfx.join('.'), pathLabels: labels };
        };

        const curDepth = Math.max(0, parts.length - 1);
        const { list, prefix, pathLabels } = getLevel(curDepth);
        const enabledIndices = list
          .map((it, idx) => ({ it, idx }))
          .filter(
            ({ it }) =>
              !it.sep &&
              !it.header &&
              !it.disabled &&
              (MENUS[openIdx].key === 'W' || isItemAllowed(it, pathLabels.concat(it.label || '')))
          )
          .map((x) => x.idx);

        const curIdx = parts.length ? parts[curDepth] : -1;
        const curItem = curIdx >= 0 ? list[curIdx] : undefined;
        const fullKey = (idx: number) => (prefix ? prefix + '.' + idx : String(idx));

        switch (e.key) {
          case 'ArrowDown': {
            e.preventDefault();
            if (!enabledIndices.length) return;
            const pos = enabledIndices.indexOf(curIdx);
            const nextIdx = pos < 0 ? enabledIndices[0] : enabledIndices[(pos + 1) % enabledIndices.length];
            setActivePath(fullKey(nextIdx));
            return;
          }
          case 'ArrowUp': {
            e.preventDefault();
            if (!enabledIndices.length) return;
            const pos = enabledIndices.indexOf(curIdx);
            const nextIdx =
              pos < 0
                ? enabledIndices[enabledIndices.length - 1]
                : enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length];
            setActivePath(fullKey(nextIdx));
            return;
          }
          case 'ArrowRight': {
            e.preventDefault();
            if (curItem && curItem.sub) {
              const key = fullKey(curIdx);
              setOpenSubs((prev) => new Set(prev).add(key));
              const subLabels = pathLabels.concat(curItem.label || '');
              const firstSub = curItem.sub.findIndex(
                (x) => !x.sep && !x.header && !x.disabled && isItemAllowed(x, subLabels.concat(x.label || ''))
              );
              setActivePath(key + '.' + (firstSub >= 0 ? firstSub : 0));
            } else {
              const nextMenu = (openIdx + 1) % MENUS.length;
              setOpenIdx(nextMenu);
              setOpenSubs(new Set());
              setActivePath('0');
            }
            return;
          }
          case 'ArrowLeft': {
            e.preventDefault();
            if (curDepth > 0) {
              const parentKey = parts.slice(0, curDepth).join('.');
              setOpenSubs((prev) => {
                const n = new Set(prev);
                n.delete(parentKey);
                return n;
              });
              setActivePath(parentKey);
            } else {
              const prevMenu = (openIdx - 1 + MENUS.length) % MENUS.length;
              setOpenIdx(prevMenu);
              setOpenSubs(new Set());
              setActivePath('0');
            }
            return;
          }
          case 'Enter':
          case ' ': {
            e.preventDefault();
            if (curItem) {
              if (curItem.sub) {
                const key = fullKey(curIdx);
                setOpenSubs((prev) => new Set(prev).add(key));
                setActivePath(key + '.0');
              } else {
                activateItem(curItem, pathLabels.concat(curItem.label || ''));
              }
            }
            return;
          }
          case 'Escape': {
            e.preventDefault();
            if (curDepth > 0) {
              const parentKey = parts.slice(0, curDepth).join('.');
              setOpenSubs((prev) => {
                const n = new Set(prev);
                n.delete(parentKey);
                return n;
              });
              setActivePath(parentKey);
            } else {
              closeMenu();
            }
            return;
          }
        }
      }

      const fn = shortcuts[e.key];
      if (fn && !e.altKey && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault();
        closeMenu();
        fn();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') document.body.classList.remove('show-acc');
    };
    const onBlur = () => document.body.classList.remove('show-acc');

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    closedScreen,
    loginVisible,
    dialogConfig,
    openIdx,
    activeWinId,
    windows,
    activePath,
    shortcuts,
    getMenuItems,
    isItemAllowed,
    activateItem,
    closeMenu,
  ]);

  const accLabel = (label: string, key: string) => {
    let i = label.indexOf(key);
    if (i < 0) i = label.toLowerCase().indexOf(key.toLowerCase());
    if (i < 0) return esc(label);
    return (
      esc(label.slice(0, i)) +
      '<span class="acc">' +
      esc(label[i]) +
      '</span>' +
      esc(label.slice(i + 1))
    );
  };

  const renderDropdown = (menuItems: MenuItemDef[], path: string[], keyPrefix: string, isSub: boolean) => (
    <ul
      className={'dropdown' + (isSub ? ' sub' : '')}
      role="menu"
      ref={(ul) => {
        if (ul && isSub) {
          ul.classList.remove('flip');
          ul.style.top = '';
          const r = ul.getBoundingClientRect();
          if (r.width > 0) {
            if (r.right > window.innerWidth - 4) ul.classList.add('flip');
            const over = r.bottom - (window.innerHeight - 4);
            if (over > 0) ul.style.top = -4 - Math.min(over, Math.max(0, r.top - 4)) + 'px';
          }
        }
      }}
    >
      {menuItems.map((rawIt, idx) => {
        const itemKey = keyPrefix ? keyPrefix + '.' + idx : String(idx);
        if (rawIt.header) {
          return (
            <li key={itemKey} className="mhead" role="presentation">
              {rawIt.header}
            </li>
          );
        }
        if (rawIt.sep) {
          return <li key={itemKey} className="sep" role="separator" />;
        }
        const itemPath = path.concat(rawIt.label || '');
        const allowed = MENUS[openIdx]?.key === 'W' || isItemAllowed(rawIt, itemPath);
        const disabled = !!rawIt.disabled || !allowed;
        const isActive = activePath === itemKey || activePath.startsWith(itemKey + '.');
        const isOpen = openSubs.has(itemKey);

        return (
          <li
            key={itemKey}
            className={
              'item' +
              (disabled ? ' disabled' : '') +
              (rawIt.sub ? ' has-sub' : '') +
              (isActive ? ' active' : '') +
              (isOpen ? ' open' : '')
            }
            role="menuitem"
            onMouseEnter={() => {
              if (disabled) return;
              setActivePath(itemKey);
              setOpenSubs((prev) => {
                const next = new Set<string>();
                prev.forEach((p) => {
                  if (itemKey.startsWith(p + '.') || p === keyPrefix) next.add(p);
                });
                if (rawIt.sub) next.add(itemKey);
                return next;
              });
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (disabled) return;
              if (rawIt.sub) {
                setOpenSubs((prev) => new Set(prev).add(itemKey));
                return;
              }
              activateItem(rawIt, itemPath);
            }}
          >
            <span className="chk">{rawIt.checked ? '✓' : ''}</span>
            <span className="lbl">{rawIt.label}</span>
            {rawIt.sc && <span className="sc">{rawIt.sc}</span>}
            {rawIt.sub && renderDropdown(rawIt.sub, itemPath, itemKey, true)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <nav className="menubar" id="menubar" role="menubar" aria-label="Main menu" ref={barRef}>
      {MENUS.map((m, i) => {
        const isExit = m.key === 'X';
        const isOpen = openIdx === i;
        return (
          <React.Fragment key={m.key}>
            {isExit && (
              <>
                <button
                  type="button"
                  className={
                    'mb-net ' +
                    (!sync.online
                      ? 'is-off'
                      : sync.phase === 'syncing'
                        ? 'is-sync'
                        : sync.phase === 'error'
                          ? 'is-err'
                          : sync.pendingOps > 0
                            ? 'is-pend'
                            : 'is-on')
                  }
                  title={
                    `[${formatTerminalLabel()}] ` +
                    (!sync.online
                      ? `Offline Mode (${sync.pendingOps} queued change(s) saved locally in IndexedDB)`
                      : sync.phase === 'syncing'
                        ? `Syncing ${sync.pendingOps} queued change(s) with Neon SQL...`
                        : sync.phase === 'error'
                          ? `Sync issue: ${sync.lastError || 'API offline'} (${sync.pendingOps} pending) — click to retry`
                          : sync.pendingOps > 0
                            ? `Online • ${sync.pendingOps} change(s) queued — click to sync now`
                            : (sync.lastSyncedAt
                                ? `Online • Synced (${new Date(sync.lastSyncedAt).toLocaleTimeString()})`
                                : 'Online • Ready') + (pwa.offlineReady ? ' • Offline cached' : ''))
                  }
                  onClick={() => {
                    if (!sync.online) {
                      toast(
                        `Offline mode: ${sync.pendingOps} change(s) queued safely in IndexedDB.`,
                      );
                      return;
                    }
                    if (sync.busy) {
                      toast('Sync already in progress — please wait...');
                      return;
                    }
                    void triggerManualSync({ fullSnapshot: false }).then((res) => {
                      if (res.ok) {
                        toast('Synced changes with Neon SQL.');
                      } else if (res.alreadyBusy) {
                        toast('Sync still finishing — please wait...');
                      } else {
                        toast(
                          `Sync paused: ${res.error || 'API offline'} — changes stay queued safely.`,
                          true,
                        );
                      }
                    });
                  }}
                >
                  <span className="mb-net-dot" aria-hidden="true" />
                  <span className="mb-net-txt">
                    {!sync.online
                      ? sync.pendingOps > 0
                        ? `Offline · ${sync.pendingOps} pending`
                        : 'Offline'
                      : sync.phase === 'syncing'
                        ? sync.pendingOps > 0
                          ? `Syncing (${sync.pendingOps})...`
                          : 'Syncing...'
                        : sync.phase === 'error'
                          ? sync.pendingOps > 0
                            ? `Retry · ${sync.pendingOps} pending`
                            : 'Sync Retry'
                          : sync.pendingOps > 0
                            ? `Online · ${sync.pendingOps} pending`
                            : sync.lastSyncedAt
                              ? 'Online · Synced'
                              : 'Online'}
                  </span>
                </button>
                <div
                  className="mb-user"
                  hidden={!curUser?.name}
                  title={curUser?.name ? 'Signed in: ' + curUser.name : undefined}
                >
                  <span className="mb-ic">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="12" cy="8" r="4" />
                      <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />
                    </svg>
                  </span>
                  <span className="mb-un">{curUser?.name || ''}</span>
                </div>
              </>
            )}
            <div className={'top' + (isExit ? ' top-x' : '') + (isOpen ? ' open' : '')}>
              <button
                type="button"
                role="menuitem"
                aria-haspopup="true"
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (openIdx === i) closeMenu();
                  else {
                    setOpenIdx(i);
                    setActivePath('');
                    setOpenSubs(new Set());
                  }
                }}
                onMouseEnter={() => {
                  if (openIdx >= 0 && openIdx !== i) {
                    setOpenIdx(i);
                    setActivePath('');
                    setOpenSubs(new Set());
                  }
                }}
                dangerouslySetInnerHTML={{
                  __html:
                    '<span class="mb-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                    (MENU_ICONS[m.key] || '') +
                    '</svg></span><span>' +
                    accLabel(m.label, m.key) +
                    '</span>' +
                    '<svg class="mb-ar" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 3.5L5 7l3.5-3.5"/></svg>',
                }}
              />
              {isOpen && renderDropdown(getMenuItems(i), [m.label], '', false)}
            </div>
          </React.Fragment>
        );
      })}
    </nav>
  );
};
