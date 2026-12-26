/**
 * Conflict-safe counter/terminal identity and non-overlapping sequence ranges.
 *
 * Counter #1 (default) keeps standard numbers (< 10,000,000, e.g. bills 10001+, items 1001+).
 * Counters #2..#99 allocate inside `[terminalId * 10_000_000, (terminalId + 1) * 10_000_000)`,
 * keeping every counter's offline bills, purchases, receipts, and item codes inside PostgreSQL
 * 32-bit INTEGER bounds with zero primary-key collisions when syncing online.
 */

export const TERMINAL_KEY = 'nbd_terminal_id';
export const DEVICE_ID_KEY = 'nbd_device_id';
export const TERMINAL_BAND = 10_000_000;
export const MAX_TERMINAL_ID = 99;

export function getTerminalId(): number {
  try {
    const raw = Number(localStorage.getItem(TERMINAL_KEY) || '1');
    if (Number.isInteger(raw) && raw >= 1 && raw <= MAX_TERMINAL_ID) return raw;
  } catch {
    // ignore restricted storage
  }
  return 1;
}

export function setTerminalId(id: number): number {
  const clean = Math.min(MAX_TERMINAL_ID, Math.max(1, Math.trunc(Number(id) || 1)));
  try {
    localStorage.setItem(TERMINAL_KEY, String(clean));
  } catch {
    // ignore restricted storage
  }
  return clean;
}

export function getDeviceId(): string {
  try {
    const cur = localStorage.getItem(DEVICE_ID_KEY);
    if (cur) return cur;
    const next =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return 'dev-local';
  }
}

export function formatTerminalLabel(terminalId = getTerminalId()): string {
  return terminalId <= 1 ? 'Counter #1 (Main)' : `Counter #${terminalId}`;
}

/**
 * Compute next non-colliding document/item number within this terminal's numeric band.
 */
export function nextTerminalSeq(
  existingNums: Iterable<number>,
  defaultFirst: number,
  terminalId = getTerminalId(),
): number {
  if (terminalId <= 1) {
    let top = defaultFirst - 1;
    for (const raw of existingNums) {
      const n = Number(raw) || 0;
      if (n > top && n < TERMINAL_BAND) top = n;
    }
    return top + 1;
  }
  const minBand = terminalId * TERMINAL_BAND;
  const maxBand = (terminalId + 1) * TERMINAL_BAND;
  const bandFirst = minBand + defaultFirst;
  let top = bandFirst - 1;
  for (const raw of existingNums) {
    const n = Number(raw) || 0;
    if (n >= minBand && n < maxBand && n > top) top = n;
  }
  return top + 1;
}
