import React, { useState } from 'react';
import { LOGO_DATA_URL } from '../../assets/embedded';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import { applyPwaUpdate, promptPwaInstall, useOfflinePwa } from '../../pwa/offlinePwa';
import type { PosWindow } from '../../types/pos';
import { checkNeonHealth, getApiBaseUrl, setApiBaseUrl } from '../../db/neonSync';
import { triggerManualSync, useSyncStatus } from '../../db/syncEngine';
import { formatTerminalLabel, getTerminalId, setTerminalId, TERMINAL_BAND } from '../../utils/terminal';

export const AboutWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    items,
    bills,
    purchases,
    customers,
    suppliers,
    storageMode,
    toast,
    closeWin,
    bumpRefresh,
  } = usePos();
  const pwa = useOfflinePwa();
  const sync = useSyncStatus();

  const [checkBusy, setCheckBusy] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<string>('');
  const [terminalId, setTerminalIdState] = useState<number>(() => getTerminalId());
  const [apiUrlInput, setApiUrlInput] = useState<string>(() => getApiBaseUrl());

  const handleTerminalChange = (nextId: number) => {
    const saved = setTerminalId(nextId);
    setTerminalIdState(saved);
    bumpRefresh();
    toast(`Active terminal set to ${formatTerminalLabel(saved)}`);
  };

  const handleSaveApiUrl = async () => {
    const clean = setApiBaseUrl(apiUrlInput);
    setApiUrlInput(clean);
    toast(clean ? `Cloud API URL set to ${clean}` : 'Using local /api proxy');
    await handleCheck();
  };

  const handleCheck = async () => {
    if (!pwa.online) {
      setCloudStatus('Device is currently Offline — working locally via IndexedDB');
      return;
    }
    setCheckBusy(true);
    try {
      const h = await checkNeonHealth();
      setCloudStatus(
        h.ok && h.counts
          ? `Connected (${h.db}): ${h.counts.items} items, ${h.counts.bills} bills, ${h.counts.purchases} purchases`
          : 'Connected',
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setCloudStatus(msg);
    } finally {
      setCheckBusy(false);
    }
  };

  const handleSync = async () => {
    if (!pwa.online) {
      setCloudStatus(
        `Offline — ${sync.pendingOps} change(s) queued in IndexedDB and will auto-sync when online`,
      );
      toast('You are offline. Changes are queued safely in IndexedDB.', true);
      return;
    }
    const res = await triggerManualSync({ fullSnapshot: true });
    if (res.ok) {
      setCloudStatus(`Push & pull sync complete at ${new Date().toLocaleTimeString()}`);
      toast('Synced POS data with Neon PostgreSQL Cloud');
    } else {
      const msg = res.error || 'Sync failed (is "npm run api" running?)';
      setCloudStatus(msg);
      toast('Cloud sync failed: ' + msg, true);
    }
  };

  const handlePull = async () => {
    if (!pwa.online) {
      setCloudStatus('Device is Offline — connect to internet before pulling from cloud.');
      toast('You are offline.', true);
      return;
    }
    const res = await triggerManualSync({ fullPull: true });
    if (res.ok) {
      setCloudStatus(`Pulled latest Neon Cloud snapshot at ${new Date().toLocaleTimeString()}`);
      toast('Downloaded latest data from Neon PostgreSQL Cloud');
    } else {
      const msg = res.error || 'Pull failed (is "npm run api" running?)';
      setCloudStatus(msg);
      toast('Cloud pull failed: ' + msg, true);
    }
  };

  const pwaLabel = pwa.offlineReady
    ? 'Cached & Ready Offline (Service Worker Active)'
    : pwa.swSupported
      ? import.meta.env.DEV
        ? 'Dev server mode (build with "npm run build" for Service Worker cache)'
        : 'Caching app shell...'
      : 'Service Worker unavailable in this browser context';

  const autoSyncLabel = !sync.online
    ? `Offline • ${sync.pendingOps} queued operation(s) waiting`
    : sync.busy
      ? `Syncing (${sync.pendingOps} pending)...`
      : sync.pendingOps > 0
        ? `${sync.pendingOps} queued operation(s)${sync.lastError ? ` • Retry pending (${sync.lastError})` : ''}`
        : sync.lastError
          ? `Sync error: ${sync.lastError}`
          : sync.lastSyncedAt
            ? `Synced (push: ${new Date(sync.lastSyncedAt).toLocaleTimeString()}${sync.lastPulledAt ? `, pull: ${new Date(sync.lastPulledAt).toLocaleTimeString()}` : ''})`
            : 'Idle • Push & pull sync active';

  const rangePreview =
    terminalId <= 1
      ? 'Standard #10001+ bills / #1001+ items'
      : `Band #${(terminalId * TERMINAL_BAND).toLocaleString()}+ (no multi-counter collision)`;

  return (
    <div style={{ padding: 20, textAlign: 'center', lineHeight: 1.7 }}>
      <img src={LOGO_DATA_URL} alt={STORE.name} style={{ width: 92, height: 92, objectFit: 'contain' }} />
      <h2 style={{ margin: '8px 0 4px', color: '#1b50a5' }}>{STORE.name}</h2>
      <div style={{ color: '#475569' }}>
        {STORE.address} · Ph#: {STORE.phone}
      </div>
      <div style={{ margin: '12px auto', maxWidth: 480, padding: 12, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8, textAlign: 'left', fontSize: 13 }}>
        <div><b>Engine:</b> React 18 + TypeScript + IndexedDB ({storageMode})</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2, marginBottom: 2 }}>
          <b>Terminal:</b>
          <select
            value={terminalId}
            onChange={(e) => handleTerminalChange(Number(e.target.value))}
            style={{ fontSize: 12.5, padding: '2px 6px', borderRadius: 4, border: '1px solid #94a3b8' }}
          >
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) => (
              <option key={id} value={id}>
                {formatTerminalLabel(id)}
              </option>
            ))}
          </select>
          <span style={{ color: '#475569', fontSize: 11.5 }}>{rangePreview}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, marginBottom: 4 }}>
          <b>API Server:</b>
          <input
            type="url"
            placeholder="Auto (/api local proxy) or https://your-api.onrender.com"
            value={apiUrlInput}
            onChange={(e) => setApiUrlInput(e.target.value)}
            style={{ flex: 1, minWidth: 0, fontSize: 12, padding: '3px 6px', borderRadius: 4, border: '1px solid #94a3b8' }}
          />
          <button type="button" className="wbtn" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => void handleSaveApiUrl()}>
            Save
          </button>
        </div>
        <div><b>Connection:</b> <span style={{ color: pwa.online ? '#047857' : '#b45309', fontWeight: 700 }}>{pwa.online ? 'Online' : 'Offline Mode'}</span></div>
        <div><b>Auto-Sync Queue:</b> <span style={sync.lastError ? { color: '#b91c1c', fontWeight: 600 } : undefined}>{autoSyncLabel}</span></div>
        <div><b>Offline App (PWA):</b> {pwaLabel}</div>
        <div><b>Cloud SQL:</b> Neon PostgreSQL (36 tables &amp; views)</div>
        <div><b>Items:</b> {items.length.toLocaleString()}</div>
        <div><b>Sale Bills:</b> {bills.length.toLocaleString()}</div>
        <div><b>Purchases:</b> {purchases.length.toLocaleString()}</div>
        <div><b>Customers / Suppliers:</b> {customers.length.toLocaleString()} / {suppliers.length.toLocaleString()}</div>
        <div><b>Powered by:</b> AS@P.O.S</div>
        {cloudStatus && (
          <div style={{ marginTop: 6, color: '#0f172a', fontWeight: 600 }}>{cloudStatus}</div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="wbtn" disabled={checkBusy || sync.busy} onClick={() => void handleCheck()}>
          Check Cloud DB
        </button>
        <button type="button" className="wbtn" disabled={checkBusy || sync.busy} onClick={() => void handlePull()}>
          Pull from Cloud
        </button>
        <button type="button" className="wbtn primary" disabled={checkBusy || sync.busy} onClick={() => void handleSync()}>
          {sync.busy ? 'Syncing...' : 'Sync to Neon SQL'}
        </button>
        {pwa.canInstall && !pwa.installed && (
          <button type="button" className="wbtn" onClick={() => void promptPwaInstall()}>
            Install App
          </button>
        )}
        {pwa.needRefresh && (
          <button type="button" className="wbtn" onClick={() => void applyPwaUpdate()}>
            Reload Update
          </button>
        )}
        <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>
    </div>
  );
};
