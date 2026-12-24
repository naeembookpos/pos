import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LOGO_DATA_URL } from '../../assets/embedded';
import { MONTHS, STORE } from '../../constants/storeConfig';
import { usePos } from '../../context/PosContext';
import {
  adminUser,
  hashPw,
  readRemembered,
  REM_MARK,
  userFromRec,
  writeRemembered,
} from '../../utils/auth';
import { pad2, sameText } from '../../utils/format';

export const LoginScreen: React.FC = () => {
  const {
    loginVisible,
    setLoginVisible,
    dataReady,
    auth,
    users,
    setCurUser,
    bumpRefresh,
  } = usePos();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [err, setErr] = useState('');
  const [errMuted, setErrMuted] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [rememberedRef, setRememberedRef] = useState<{ user: string; hash: string } | null>(null);
  const [dateLabel, setDateLabel] = useState('');

  const userRef = useRef<HTMLInputElement>(null);
  const passRef = useRef<HTMLInputElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  const particles = useMemo(
    () =>
      Array.from({ length: 40 }, (_, i) => ({
        id: i,
        size: Math.random() * 15 + 5,
        left: Math.random() * 100,
        duration: Math.random() * 12 + 8,
        delay: Math.random() * 10,
      })),
    []
  );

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

  const handleRipple = (e: React.MouseEvent<HTMLButtonElement>) => {
    const btn = e.currentTarget;
    const r = btn.getBoundingClientRect();
    const s = Math.max(r.width, r.height);
    const sp = document.createElement('span');
    sp.className = 'ripple';
    sp.style.width = sp.style.height = s + 'px';
    sp.style.left = e.clientX - r.left - s / 2 + 'px';
    sp.style.top = e.clientY - r.top - s / 2 + 'px';
    btn.appendChild(sp);
    window.setTimeout(() => sp.remove(), 600);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dataReady) return;
    const nm = username.trim().toLowerCase();
    const useSaved =
      !!rememberedRef && password === REM_MARK && sameText(rememberedRef.user, username.trim());
    const h = useSaved ? rememberedRef!.hash : await hashPw(password);
    const adm = adminUser(auth);
    let who = null;
    if (nm === adm.key) {
      const ok = auth ? h === auth.hash : h === (await hashPw('admin'));
      if (ok) who = adm;
    } else {
      const rec = users.find((x) => x.key === nm);
      if (rec && h === rec.hash) who = userFromRec(rec);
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
        setErr('Wrong username or password.');
        passRef.current?.select();
      }
      return;
    }

    writeRemembered(remember ? { user: username.trim(), hash: h } : null);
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
  };

  return (
    <div className="login" id="login">
      <div className="particles" id="particles">
        {particles.map((p) => (
          <div
            key={p.id}
            className="particle"
            style={{
              width: p.size + 'px',
              height: p.size + 'px',
              left: p.left + '%',
              animationDuration: p.duration + 's',
              animationDelay: p.delay + 's',
            }}
          />
        ))}
      </div>
      <div className="waves">
        <div className="wave" />
        <div className="wave" />
        <div className="wave" />
      </div>
      <div
        className={'login-container' + (shaking ? ' shake' : '')}
        onAnimationEnd={() => setShaking(false)}
      >
        <div className="login-brand">
          <img className="login-logo" id="loginLogo" alt="New Naeem Book Depot logo" src={LOGO_DATA_URL} />
          <h1 id="lgStoreName">{STORE.name}</h1>
          <div className="lb-addr" id="lgStoreAddr">{STORE.address}</div>
          <div className="lb-phone" id="lgStorePhone">Ph#: {STORE.phone}</div>
          <div className="lb-date" id="lgDate">{dateLabel}</div>
          <div className="lb-tag">Point of Sale</div>
        </div>
        <div className="login-main">
          <div className="login-header">
            <h2>Welcome</h2>
            <p>Sign in to continue</p>
          </div>
          <form id="loginForm" autoComplete="off" noValidate onSubmit={handleSubmit}>
            <div className="input-group">
              <label htmlFor="lgUser">Username</label>
              <input
                ref={userRef}
                id="lgUser"
                autoComplete="username"
                placeholder="Enter your username"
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
            <div className="input-group">
              <label htmlFor="lgPass">Password</label>
              <div className="pw">
                <input
                  ref={passRef}
                  type={showPw ? 'text' : 'password'}
                  id="lgPass"
                  autoComplete="current-password"
                  placeholder="Enter your password"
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
                  className={'pw-eye' + (showPw ? ' on' : '')}
                  id="pwEye"
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  title={showPw ? 'Hide password' : 'Show password'}
                  onClick={() => {
                    setShowPw((s) => !s);
                    passRef.current?.focus();
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                </button>
              </div>
            </div>
            <label className="remember">
              <input
                type="checkbox"
                id="lgRemember"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />{' '}
              Remember username and password
            </label>
            <div
              className="login-err"
              id="lgErr"
              role="alert"
              style={errMuted ? { color: '#555' } : undefined}
            >
              {err}
            </div>
            <button
              ref={btnRef}
              type="submit"
              className="login-btn"
              onClick={handleRipple}
            >
              Sign In
            </button>
          </form>
          <div className="forgot-password">
            <a
              href="#"
              id="lgForgot"
              onClick={(e) => {
                e.preventDefault();
                setErrMuted(true);
                setErr('Ask the person who manages this POS. After signing in, the password can be changed from System › Change Password.');
              }}
            >
              Forgot Password?
            </a>
          </div>
          <div className="signup-link">Point of Sale &middot; Urdu Bazar, Hasilpur</div>
        </div>
      </div>
    </div>
  );
};
