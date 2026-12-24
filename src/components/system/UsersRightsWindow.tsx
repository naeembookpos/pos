import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { MODS, NOT_MADE, PERM_TABS, permKey, secHeadKey } from '../../constants/permissions';
import type { PosWindow, UserRecord } from '../../types/pos';
import { hashPw } from '../../utils/auth';
import { cleanText, todayISO } from '../../utils/format';

export const UsersRightsWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const { users, setUsers, dbTx, dialog, toast, bumpRefresh, closeWin } = usePos();

  const [selKey, setSelKey] = useState<string>(users[0]?.key || '');
  const [activeTab, setActiveTab] = useState<string>(PERM_TABS[0].id);
  const [draftPerms, setDraftPerms] = useState<Record<string, boolean>>(() => ({
    ...(users[0]?.perms || {}),
  }));

  const selected = useMemo(
    () => users.find((u) => u.key === selKey) || null,
    [users, selKey],
  );

  const selectUser = (u: UserRecord) => {
    setSelKey(u.key);
    setDraftPerms({ ...(u.perms || {}) });
  };

  const handleAddUser = () => {
    let uname = '';
    let pass = '';
    dialog({
      title: 'Create New User',
      body: (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label>
            User Name
            <input
              type="text"
              autoFocus
              style={{ width: '100%', padding: '5px 8px' }}
              onChange={(e) => {
                uname = e.target.value;
              }}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              style={{ width: '100%', padding: '5px 8px' }}
              onChange={(e) => {
                pass = e.target.value;
              }}
            />
          </label>
        </div>
      ),
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        {
          label: 'Create',
          primary: true,
          value: 'ok',
          onClick: () => {
            const run = async () => {
            const nm = cleanText(uname);
            if (!nm || !pass) {
              toast('User name and password are required', true);
              return;
            }
            const key = nm.toLowerCase();
            if (key === 'admin' || users.some((u) => u.key === key)) {
              toast('User already exists', true);
              return;
            }
            const rec: UserRecord = {
              key,
              user: nm,
              hash: await hashPw(pass),
              perms: {},
              createdOn: todayISO(),
            };
            const nextUsers = [...users, rec];
            await dbTx([{ store: 'meta', op: 'put', key: 'users', value: nextUsers }]);
            setUsers(nextUsers);
            selectUser(rec);
            bumpRefresh();
            toast(`User "${nm}" created`);
          }
            void run();
          },
        },
      ],
    });
  };

  const handleResetPw = () => {
    if (!selected) return;
    let pw = '';
    dialog({
      title: `Reset Password — ${selected.user}`,
      body: (
        <div>
          <label>
            New Password
            <input
              type="password"
              autoFocus
              style={{ width: '100%', padding: '5px 8px', marginTop: 4 }}
              onChange={(e) => {
                pw = e.target.value;
              }}
            />
          </label>
        </div>
      ),
      buttons: [
        { label: 'Cancel', value: 'cancel' },
        {
          label: 'Reset Password',
          primary: true,
          value: 'ok',
          onClick: () => {
            void (async () => {
              if (!pw) return;
              const rec: UserRecord = {
                ...selected,
                hash: await hashPw(pw),
                changedOn: todayISO(),
              };
              const nextUsers = users.map((u) => (u.key === rec.key ? rec : u));
              await dbTx([{ store: 'meta', op: 'put', key: 'users', value: nextUsers }]);
              setUsers(nextUsers);
              toast(`Password updated for "${rec.user}"`);
            })();
          },
        },
      ],
    });
  };

  const handleDeleteUser = () => {
    if (!selected) return;
    dialog({
      title: 'Delete User',
      text: `Delete user "${selected.user}"?`,
      buttons: [
        { label: 'Cancel', value: 'no' },
        {
          label: 'Delete',
          primary: true,
          value: 'yes',
          onClick: () => {
            void (async () => {
              const rest = users.filter((u) => u.key !== selected.key);
              await dbTx([{ store: 'meta', op: 'put', key: 'users', value: rest }]);
              setUsers(rest);
              if (rest[0]) selectUser(rest[0]);
              else {
                setSelKey('');
                setDraftPerms({});
              }
              toast(`User "${selected.user}" deleted`);
            })();
          },
        },
      ],
    });
  };

  const handleSavePerms = async () => {
    if (!selected) return;
    const rec: UserRecord = { ...selected, perms: { ...draftPerms }, changedOn: todayISO() };
    const nextUsers = users.map((u) => (u.key === rec.key ? rec : u));
    await dbTx([{ store: 'meta', op: 'put', key: 'users', value: nextUsers }]);
    setUsers(nextUsers);
    bumpRefresh();
    toast(`Permissions saved for "${rec.user}"`);
  };

  const curTab = PERM_TABS.find((t) => t.id === activeTab) || PERM_TABS[0];

  return (
    <div className="ur">
      <div className="ur-top">
        <label>
          User{' '}
          <select
            value={selKey}
            onChange={(e) => {
              const u = users.find((x) => x.key === e.target.value);
              if (u) selectUser(u);
            }}
          >
            {users.length === 0 ? (
              <option value="">-- No non-admin users --</option>
            ) : (
              users.map((u) => (
                <option key={u.key} value={u.key}>
                  {u.user}
                </option>
              ))
            )}
          </select>
        </label>
        <button type="button" className="wbtn sm primary" onClick={handleAddUser}>
          + Add User
        </button>
        <button type="button" className="wbtn sm" disabled={!selected} onClick={handleResetPw}>
          Reset Password
        </button>
        <button type="button" className="wbtn sm" disabled={!selected} onClick={handleDeleteUser}>
          Delete User
        </button>
        <span className="sp" />
        <button type="button" className="wbtn sm primary" disabled={!selected} onClick={() => void handleSavePerms()}>
          Save Rights
        </button>
        <button type="button" className="wbtn sm" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>

      {!selected ? (
        <div style={{ padding: 30, textAlign: 'center', color: '#475569' }}>
          Administrator (<b>admin</b>) always has full rights. Click <b>+ Add User</b> to create operator accounts and assign rights.
        </div>
      ) : (
        <div className="ur-body">
          <div className="ur-mods">
            <b>Top Menus:</b>
            {MODS.map(([mk, mLabel]) => (
              <label key={mk} className="chk">
                <input
                  type="checkbox"
                  checked={!!draftPerms[`mod.${mk}`]}
                  onChange={(e) =>
                    setDraftPerms((prev) => ({ ...prev, [`mod.${mk}`]: e.target.checked }))
                  }
                />{' '}
                {mLabel}
              </label>
            ))}
          </div>

          <div className="ur-tabs">
            {PERM_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={activeTab === t.id ? 'on' : ''}
                style={{ background: activeTab === t.id ? t.bg : undefined }}
                onClick={() => setActiveTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="ur-panel" style={{ background: curTab.panel }}>
            {curTab.secs.map((sec, si) => {
              const allKeys = sec.cols.flat().map((lbl) => permKey(curTab, sec, lbl));
              const headKey = sec.head && sec.title ? secHeadKey(curTab, sec) : '';
              return (
                <div
                  key={si}
                  className={sec.box ? 'ur-sec box' : 'ur-sec'}
                  style={sec.box ? { background: curTab.box } : undefined}
                >
                  {sec.title && (
                    <div className="ur-sec-h">
                      {headKey ? (
                        <label className="chk">
                          <input
                            type="checkbox"
                            checked={!!draftPerms[headKey]}
                            onChange={(e) =>
                              setDraftPerms((prev) => ({ ...prev, [headKey]: e.target.checked }))
                            }
                          />{' '}
                          <b>{sec.title}</b>
                        </label>
                      ) : (
                        <b>{sec.title}</b>
                      )}
                      <button
                        type="button"
                        className="wbtn sm"
                        onClick={() => {
                          const patch: Record<string, boolean> = {};
                          allKeys.forEach((k) => {
                            if (!NOT_MADE.has(k)) patch[k] = true;
                          });
                          setDraftPerms((prev) => ({ ...prev, ...patch }));
                        }}
                      >
                        All
                      </button>
                      <button
                        type="button"
                        className="wbtn sm"
                        onClick={() => {
                          const patch: Record<string, boolean> = {};
                          allKeys.forEach((k) => {
                            patch[k] = false;
                          });
                          setDraftPerms((prev) => ({ ...prev, ...patch }));
                        }}
                      >
                        None
                      </button>
                    </div>
                  )}
                  <div className="ur-cols">
                    {sec.cols.map((col, ci) => (
                      <div key={ci} className="ur-col">
                        {col.map((lbl) => {
                          const k = permKey(curTab, sec, lbl);
                          if (NOT_MADE.has(k)) return null;
                          return (
                            <label key={k} className="chk">
                              <input
                                type="checkbox"
                                checked={!!draftPerms[k]}
                                onChange={(e) =>
                                  setDraftPerms((prev) => ({ ...prev, [k]: e.target.checked }))
                                }
                              />{' '}
                              {lbl}
                            </label>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
