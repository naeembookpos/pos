import { AuthRecord, SessionUser, UserRecord } from '../types/pos';
import { sameText } from './format';

export const REM_KEY = 'nbd_login';
export const REM_MARK = '••••••••';

export async function hashPw(s: string): Promise<string> {
  try {
    if (window.crypto && crypto.subtle) {
      const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('nbd-pos:' + s));
      return Array.from(new Uint8Array(b))
        .map((x) => x.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // fallback below
  }
  let h = 2166136261;
  for (const ch of 'nbd-pos:' + s) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return 'f' + h.toString(16);
}

export function adminUser(auth: AuthRecord | null): SessionUser {
  const name = (auth && auth.user) || 'admin';
  return { name, key: name.toLowerCase(), admin: true, perms: {} };
}

export function userFromRec(rec: UserRecord): SessionUser {
  return { name: rec.user, key: rec.key, admin: false, perms: rec.perms || {} };
}

export function readRemembered(): { user: string; hash: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(REM_KEY) || 'null');
    return v && v.user && v.hash ? v : null;
  } catch {
    return null;
  }
}

export function writeRemembered(v: { user: string; hash: string } | null): void {
  try {
    if (v) localStorage.setItem(REM_KEY, JSON.stringify({ user: v.user, hash: v.hash }));
    else localStorage.removeItem(REM_KEY);
  } catch {
    // storage blocked
  }
}

export function updateRemembered(oldUser: string, newUser: string, hash: string): void {
  const r = readRemembered();
  if (r && sameText(r.user, oldUser)) writeRemembered({ user: newUser, hash });
}

export function upsertUserRecord(
  users: UserRecord[],
  user: SessionUser,
  hash: string,
  today: string,
): UserRecord[] {
  const existing = users.find((u) => u.key === user.key);
  const nextRec: UserRecord = {
    key: user.key,
    user: user.name,
    hash,
    perms: user.perms || {},
    createdOn: existing?.createdOn || today,
    changedOn: today,
  };
  return existing ? users.map((u) => (u.key === user.key ? nextRec : u)) : [...users, nextRec];
}
