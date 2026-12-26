import React, { useEffect, useRef, useState } from 'react';
import { LOGO_DATA_URL } from '../../assets/embedded';
import { MONTHS, STORE } from '../../constants/storeConfig';
import { usePos } from '../../context/PosContext';
import { apiUrl } from '../../db/neonSync';
import { useSyncStatus } from '../../db/syncEngine';
import { promptPwaInstall, useOfflinePwa } from '../../pwa/offlinePwa';
import '../../styles/login3d.css';
import type { AuthRecord, SessionUser } from '../../types/pos';
import {
  adminUser,
  hashPw,
  readRemembered,
  REM_MARK,
  upsertUserRecord,
  userFromRec,
  writeRemembered,
} from '../../utils/auth';
import { pad2, sameText, todayISO } from '../../utils/format';

export const LoginScreen: React.FC = () => {
  const {
    loginVisible,
    setLoginVisible,
    dataReady,
    auth,
    setAuth,
    users,
    setUsers,
    setCurUser,
    dbTx,
    bumpRefresh,
  } = usePos();
  const pwa = useOfflinePwa();
  const sync = useSyncStatus();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState('');
  const [errMuted, setErrMuted] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [rememberedRef, setRememberedRef] = useState<{ user: string; hash: string } | null>(null);
  const [dateLabel, setDateLabel] = useState('');
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const updateDate = () => {
      const d = new Date();
      const todayStr = pad2(d.getDate()) + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
      const dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][
        d.getDay()
      ];
      setDateLabel(dayName + ', ' + todayStr);
    };
    updateDate();
    const timer = window.setInterval(updateDate, 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!loginVisible) return;
    const rem = readRemembered();
    setRememberedRef(rem);
    setRemember(!!rem);
    if (rem) {
      setUsername(rem.user);
      setPassword(REM_MARK);
    } else {
      setPassword('');
    }
    setShowPw(false);
    setErr('');
    setErrMuted(false);
    setTilt({ rx: 0, ry: 0 });
    const t = window.setTimeout(() => {
      if (rem) btnRef.current?.focus();
      else userRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(t);
  }, [loginVisible]);

  if (!loginVisible) return null;

  const triggerShake = () => {
    setShaking(false);
    window.requestAnimationFrame(() => setShaking(true));
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const nx = (e.clientX / window.innerWidth - 0.5) * 2;
    const ny = (e.clientY / window.innerHeight - 0.5) * 2;
    setTilt({
      rx: Number((-ny * 5.5).toFixed(2)),
      ry: Number((nx * 6.5).toFixed(2)),
    });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 0, ry: 0 });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dataReady || submitting) return;
    setSubmitting(true);
    try {
      const cleanName = username.trim();
      const nm = cleanName.toLowerCase();
      const useSaved =
        !!rememberedRef && password === REM_MARK && sameText(rememberedRef.user, cleanName);
      const h = useSaved ? rememberedRef!.hash : await hashPw(password);
      const adm = adminUser(auth);
      let who: SessionUser | null = null;

      if (nm === adm.key || nm === 'admin') {
        const expectedHash = auth ? auth.hash : await hashPw('adminhsp123');
        if (h === expectedHash) who = adm;
      } else {
        const rec = users.find((x) => x.key === nm);
        if (rec && h === rec.hash) who = userFromRec(rec);
      }

      if (!who && pwa.online && cleanName) {
        const ctrl = new AbortController();
        const timer = window.setTimeout(() => ctrl.abort(), 4000);
        try {
          const res = await fetch(apiUrl('/api/auth/login'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: cleanName, passwordHash: h }),
            signal: ctrl.signal,
          });
          if (res.ok) {
            const data = (await res.json()) as { ok?: boolean; user?: SessionUser };
            if (data.ok && data.user) {
              who = data.user;
              // Cache verified online credentials in IndexedDB so future offline logins work
              if (who.admin) {
                const nextAuth: AuthRecord = {
                  user: who.name,
                  hash: h,
                  changedOn: todayISO(),
                };
                try {
                  await dbTx([{ store: 'meta', op: 'put', key: 'auth', value: nextAuth }]);
                } catch {
                  // ignore storage errors in memory fallback mode
                }
                setAuth(nextAuth);
              } else {
                const nextUsers = upsertUserRecord(users, who, h, todayISO());
                try {
                  await dbTx([{ store: 'meta', op: 'put', key: 'users', value: nextUsers }]);
                } catch {
                  // ignore storage errors in memory fallback mode
                }
                setUsers(nextUsers);
              }
            }
          }
        } catch {
          // offline or API unreachable: fall through to local error handling
        } finally {
          window.clearTimeout(timer);
        }
      }

      if (!who) {
        setErrMuted(false);
        triggerShake();
        if (useSaved) {
          setErr('The remembered password is no longer right. Type the password.');
          writeRemembered(null);
          setRememberedRef(null);
          setPassword('');
          passRef.current?.focus();
        } else {
          setErr(
            pwa.online
              ? 'Wrong username or password.'
              : 'Offline mode: username or password not cached on this device.',
          );
          passRef.current?.select();
        }
        return;
      }

      // Ensure default admin credential is cached locally on first sign-in for offline password changes
      if (who.admin && !auth) {
        const nextAuth: AuthRecord = { user: who.name, hash: h, changedOn: todayISO() };
        try {
          await dbTx([{ store: 'meta', op: 'put', key: 'auth', value: nextAuth }]);
        } catch {
          // ignore
        }
        setAuth(nextAuth);
      }

      writeRemembered(remember ? { user: cleanName, hash: h } : null);
      setRememberedRef(remember ? readRemembered() : null);
      setCurUser(who);
      try {
        sessionStorage.setItem('nbd_session', '1');
        sessionStorage.setItem('nbd_user', who.name);
      } catch {
        // ignore
      }
      setLoginVisible(false);
      setPassword('');
      setErr('');
      bumpRefresh();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="login3d"
      id="login"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      <div className="login3d-bg-orbs" aria-hidden="true">
        <div className="login3d-orb o1" />
        <div className="login3d-orb o2" />
        <div className="login3d-orb o3" />
      </div>

      <div
        className={'login3d-card' + (shaking ? ' shake' : '')}
        style={
          shaking
            ? undefined
            : { transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)` }
        }
        onAnimationEnd={() => setShaking(false)}
      >
        {/* Left Panel with 3D Blue Spheres */}
        <div className="login3d-left">
          <div className="sphere-main" aria-hidden="true" />
          <div className="sphere-bl" aria-hidden="true" />
          <div className="sphere-mid" aria-hidden="true" />

          <div className="login3d-brand-content">
            <div className="login3d-logo-ring">
              <img id="loginLogo" alt="New Naeem Book Depot logo" src={LOGO_DATA_URL} />
            </div>
            <h1>WELCOME</h1>
            <div className="login3d-headline" id="lgStoreName">
              {STORE.name}
            </div>
            <div className="login3d-desc">
              Complete Point of Sale, Inventory, Trade &amp; Retail Billing, Supplier Ledgers, and
              Cloud Sync Management System.
            </div>
            <div className="login3d-meta">
              <span id="lgStoreAddr">{STORE.address}</span>
              <span id="lgStorePhone">Ph#: {STORE.phone}</span>
              <span id="lgDate">{dateLabel}</span>
            </div>
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="login3d-right">
          <div className="sphere-br" aria-hidden="true" />

          <div className="login3d-status-row">
            <span className={'login3d-pill ' + (pwa.online ? 'is-on' : 'is-off')}>
              <span className="login3d-dot" aria-hidden="true" />
              {pwa.online ? 'Online' : 'Offline Mode'}
            </span>
            {pwa.offlineReady && (
              <span className="login3d-pill is-ready" title="App shell is cached and opens without internet">
                Offline Ready
              </span>
            )}
            {sync.pendingOps > 0 && (
              <span className="login3d-pill is-off" title="Unsynced offline changes waiting in IndexedDB">
                {sync.pendingOps} pending sync
              </span>
            )}
            {pwa.canInstall && !pwa.installed && (
              <button
                type="button"
                className="login3d-install-btn"
                onClick={() => void promptPwaInstall()}
              >
                Install App
              </button>
            )}
          </div>

          <div className="login3d-header">
            <h2>Sign in</h2>
            <p>Sign in with your POS operator credentials</p>
          </div>

          <form id="loginForm" autoComplete="off" noValidate onSubmit={handleSubmit}>
            <div className="login3d-field">
              <span className="login3d-field-ic" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 12a4.5 4.5 0 1 0-4.5-4.5A4.5 4.5 0 0 0 12 12zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z" />
                </svg>
              </span>
              <input
                ref={userRef}
                id="lgUser"
                autoComplete="username"
                placeholder="User Name"
                spellCheck={false}
                value={username}
                onChange={(e) => {
                  const v = e.target.value;
                  setUsername(v);
                  if (rememberedRef && !sameText(v.trim(), rememberedRef.user)) {
                    setRememberedRef(null);
                    setPassword('');
                  }
                }}
              />
            </div>

            <div className="login3d-field">
              <span className="login3d-field-ic" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2zm-7-2a2 2 0 1 1 4 0v2h-4V7zm3 9.72V18h-2v-1.28a1.75 1.75 0 1 1 2 0z" />
                </svg>
              </span>
              <input
                ref={passRef}
                type={showPw ? 'text' : 'password'}
                id="lgPass"
                autoComplete="current-password"
                placeholder="Password"
                value={password}
                onFocus={() => {
                  if (rememberedRef && password === REM_MARK) passRef.current?.select();
                }}
                onChange={(e) => {
                  const v = e.target.value;
                  setPassword(v);
                  if (rememberedRef && v !== REM_MARK) setRememberedRef(null);
                }}
              />
              <button
                type="button"
                className="login3d-show-btn"
                id="pwEye"
                aria-label={showPw ? 'Hide password' : 'Show password'}
                onClick={() => {
                  setShowPw((s) => !s);
                  passRef.current?.focus();
                }}
              >
                {showPw ? 'HIDE' : 'SHOW'}
              </button>
            </div>

            <div className="login3d-row">
              <label className="login3d-rem">
                <input
                  type="checkbox"
                  id="lgRemember"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                <span>Remember me</span>
              </label>
              <a
                href="#"
                className="login3d-forgot"
                id="lgForgot"
                onClick={(e) => {
                  e.preventDefault();
                  setErrMuted(true);
                  setErr(
                    'Contact your POS administrator or change password after signing in via System › Change Password.',
                  );
                }}
              >
                Forgot Password?
              </a>
            </div>

            <div
              className="login3d-err"
              id="lgErr"
              role="alert"
              style={errMuted ? { color: '#475569' } : undefined}
            >
              {err}
            </div>

            <button ref={btnRef} type="submit" className="login3d-btn" disabled={submitting}>
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <div className="login3d-footer">
            {STORE.name} &middot; {STORE.address}
          </div>
        </div>
      </div>
    </div>
  );
};
