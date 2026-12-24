import React, { useState } from 'react';
import { LOGO_DATA_URL } from '../../assets/embedded';
import { usePos } from '../../context/PosContext';
import { STORE } from '../../constants/storeConfig';
import type { PosWindow } from '../../types/pos';
import { checkNeonHealth, syncSnapshotToNeon } from '../../db/neonSync';

export const AboutWindow: React.FC<{ win: PosWindow }> = ({ win }) => {
  const {
    items,
    bills,
    purchases,
    customers,
    suppliers,
    lists,
    prn,
    storageMode,
    toast,
    closeWin,
  } = usePos();

  const [syncBusy, setSyncBusy] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<string>('');

  const handleCheck = async () => {
    setSyncBusy(true);
    try {
      const h = await checkNeonHealth();
      setCloudStatus(
        h.ok && h.counts
          ? `Connected (${h.db}): ${h.counts.items} items, ${h.counts.bills} bills, ${h.counts.purchases} purchases`
          : 'Connected',
      );
    } catch {
      setCloudStatus('API offline (run "npm run api" to connect Neon Cloud SQL)');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSync = async () => {
    setSyncBusy(true);
    try {
      const res = await syncSnapshotToNeon({
        items,
        bills,
        purchases,
        customers,
        suppliers,
        lists,
        prn,
      });
      setCloudStatus(`Synced to Neon Cloud SQL at ${res.syncedAt}`);
      toast('Synced POS data to Neon PostgreSQL Cloud');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setCloudStatus(msg);
      toast('Cloud sync failed (is "npm run api" running?): ' + msg, true);
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <div style={{ padding: 20, textAlign: 'center', lineHeight: 1.7 }}>
      <img src={LOGO_DATA_URL} alt={STORE.name} style={{ width: 92, height: 92, objectFit: 'contain' }} />
      <h2 style={{ margin: '8px 0 4px', color: '#1b50a5' }}>{STORE.name}</h2>
      <div style={{ color: '#475569' }}>
        {STORE.address} · Ph#: {STORE.phone}
      </div>
      <div style={{ margin: '12px auto', maxWidth: 420, padding: 12, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8, textAlign: 'left', fontSize: 13 }}>
        <div><b>Engine:</b> React 18 + TypeScript + IndexedDB ({storageMode})</div>
        <div><b>Cloud SQL:</b> Neon PostgreSQL (35 tables &amp; views)</div>
        <div><b>Items:</b> {items.length.toLocaleString()}</div>
        <div><b>Sale Bills:</b> {bills.length.toLocaleString()}</div>
        <div><b>Purchases:</b> {purchases.length.toLocaleString()}</div>
        <div><b>Customers / Suppliers:</b> {customers.length.toLocaleString()} / {suppliers.length.toLocaleString()}</div>
        <div><b>Powered by:</b> AS@P.O.S</div>
        {cloudStatus && (
          <div style={{ marginTop: 6, color: '#0f172a', fontWeight: 600 }}>{cloudStatus}</div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
        <button type="button" className="wbtn" disabled={syncBusy} onClick={() => void handleCheck()}>
          Check Cloud DB
        </button>
        <button type="button" className="wbtn primary" disabled={syncBusy} onClick={() => void handleSync()}>
          {syncBusy ? 'Syncing...' : 'Sync to Neon SQL'}
        </button>
        <button type="button" className="wbtn" onClick={() => closeWin(win.id)}>
          Close
        </button>
      </div>
    </div>
  );
};
