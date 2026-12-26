import React, { useRef, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { EMPTY_LISTS, FIRST_ITEM_CODE } from '../../constants/storeConfig';
import type {
  AuthRecord,
  Customer,
  Item,
  ListsData,
  StockAdjEntry,
  Supplier,
  SupplierHistoryEntry,
  UserRecord,
} from '../../types/pos';
import { hashPw } from '../../utils/auth';
import {
  buildDemoDataset,
  dbfPick,
  dbfRead,
  ORIEL_ITEM_WANT,
  orielToCustomer,
  orielToItem,
  zipList,
  zipRead,
} from '../../utils/dbfZipImport';
import { custKey, fmtM, round2, sameText, toNum, todayISO } from '../../utils/format';

export const SystemActionDialogs: React.FC = () => {
  const {
    activeActionDialog,
    setActiveActionDialog,
    items,
    setItems,
    bills,
    setBills,
    purchases,
    setPurchases,
    customers,
    setCustomers,
    suppliers,
    setSuppliers,
    lists,
    setLists,
    stockAdj,
    setStockAdj,
    auth,
    setAuth,
    users,
    setUsers,
    curUser,
    isAdmin,
    curName,
    dbTx,
    applyRestoredSnapshot,
    closeAllWindows,
    setCurUser,
    setLoginVisible,
    setClosedScreen,
    openWindow,
    openFreeWindow,
    backup,
    abState,
    abPickFolder,
    abStart,
    abStop,
    abRun,
    abOK,
    toast,
    message,
    bumpRefresh,
  } = usePos();

  const [billNoIn, setBillNoIn] = useState('');
  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confPw, setConfPw] = useState('');
  const [busy, setBusy] = useState(false);

  // Import preview state
  const [impItemsPlan, setImpItemsPlan] = useState<{
    src: string;
    rows: { item: Item; stock: number }[];
    replace: boolean;
    importStock: boolean;
    doBackup: boolean;
  } | null>(null);

  const [impCustPlan, setImpCustPlan] = useState<{
    src: string;
    rows: Customer[];
    replace: boolean;
    doBackup: boolean;
  } | null>(null);

  const [impSupPlan, setImpSupPlan] = useState<{
    src: string;
    rows: Supplier[];
    replace: boolean;
    doBackup: boolean;
  } | null>(null);

  const [restoreSnap, setRestoreSnap] = useState<Record<string, unknown> | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);

  if (!activeActionDialog) return null;

  const close = () => {
    setActiveActionDialog(null);
    setBillNoIn('');
    setOldPw('');
    setNewPw('');
    setConfPw('');
    setImpItemsPlan(null);
    setImpCustPlan(null);
    setImpSupPlan(null);
    setRestoreSnap(null);
    setBusy(false);
  };

  /* ===== 1. Sale Return Bill# Lookup ===== */
  if (activeActionDialog === 'saleReturn') {
    const openByBill = () => {
      const no = parseInt(billNoIn, 10);
      if (!no) {
        toast('Enter an original Bill# first', true);
        return;
      }
      const orig = bills.find((b) => b.no === no && !b.isReturn);
      if (!orig) {
        toast(`Sale Bill #${no} not found`, true);
        return;
      }
      close();
      openFreeWindow(`Sale Return# `, '', 'saleReturn', {
        width: 1000,
        height: 660,
        center: true,
        bodyClass: 'flush',
        props: { origBill: orig },
      });
    };
    return (
      <div className="modal-bg" onClick={close}>
        <div className="modal" style={{ width: 420 }} onClick={(e) => e.stopPropagation()}>
          <div className="mt">Sale Return</div>
          <div className="mb">
            <label style={{ display: 'block', marginBottom: 6 }}>
              Enter Original Bill# to Return Items:
            </label>
            <input
              type="number"
              autoFocus
              placeholder="e.g. 10001"
              style={{ width: '100%', padding: '6px 8px' }}
              value={billNoIn}
              onChange={(e) => setBillNoIn(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') openByBill();
              }}
            />
          </div>
          <div className="mf">
            <button
              type="button"
              className="wbtn"
              onClick={() => {
                close();
                openFreeWindow('Sale Return# ', '', 'billForm', {
                  width: 1220,
                  height: 820,
                  center: true,
                  bodyClass: 'flush',
                  props: { kind: 'retail', startReturn: true },
                });
              }}
            >
              Blank Retail Return
            </button>
            <span className="sp" />
            <button type="button" className="wbtn" onClick={close}>
              Cancel
            </button>
            <button type="button" className="wbtn primary" onClick={openByBill}>
              Open Return Form
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ===== 2. Change Password ===== */
  if (activeActionDialog === 'changePw') {
    const savePw = async () => {
      if (!oldPw || !newPw) {
        toast('Enter current and new password', true);
        return;
      }
      if (newPw !== confPw) {
        toast('New password confirmation does not match', true);
        return;
      }
      const oldH = await hashPw(oldPw);
      if (isAdmin()) {
        const expectedHash = auth ? auth.hash : await hashPw('adminhsp123');
        if (expectedHash !== oldH) {
          toast('Current password is wrong', true);
          return;
        }
        const nextAuth: AuthRecord = { user: auth?.user || 'admin', hash: await hashPw(newPw), changedOn: todayISO() };
        await dbTx([{ store: 'meta', op: 'put', key: 'auth', value: nextAuth }]);
        setAuth(nextAuth);
      } else {
        const u = users.find((x) => x.key === curUser?.key);
        if (!u || u.hash !== oldH) {
          toast('Current password is wrong', true);
          return;
        }
        const nextU: UserRecord = { ...u, hash: await hashPw(newPw), changedOn: todayISO() };
        const nextUsers = users.map((x) => (x.key === u.key ? nextU : x));
        await dbTx([{ store: 'meta', op: 'put', key: 'users', value: nextUsers }]);
        setUsers(nextUsers);
      }
      toast('Password changed successfully');
      close();
    };

    return (
      <div className="modal-bg" onClick={close}>
        <div className="modal" style={{ width: 400 }} onClick={(e) => e.stopPropagation()}>
          <div className="mt">Change Password ({curName()})</div>
          <div className="mb" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label>
              Current Password
              <input
                type="password"
                autoFocus
                style={{ width: '100%', padding: '5px 8px' }}
                value={oldPw}
                onChange={(e) => setOldPw(e.target.value)}
              />
            </label>
            <label>
              New Password
              <input
                type="password"
                style={{ width: '100%', padding: '5px 8px' }}
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
              />
            </label>
            <label>
              Confirm New Password
              <input
                type="password"
                style={{ width: '100%', padding: '5px 8px' }}
                value={confPw}
                onChange={(e) => setConfPw(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void savePw();
                }}
              />
            </label>
          </div>
          <div className="mf">
            <button type="button" className="wbtn" onClick={close}>
              Cancel
            </button>
            <button type="button" className="wbtn primary" onClick={() => void savePw()}>
              Update Password
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ===== 3. Log Off & Exit ===== */
  if (activeActionDialog === 'logOff' || activeActionDialog === 'exit') {
    const isExit = activeActionDialog === 'exit';
    return (
      <div className="modal-bg" onClick={close}>
        <div className="modal" style={{ width: 380 }} onClick={(e) => e.stopPropagation()}>
          <div className="mt">{isExit ? 'Exit Application' : 'Log Off User'}</div>
          <div className="mb">
            {isExit
              ? 'Close all windows and exit POS session?'
              : `Log off "${curName()}" and switch user?`}
          </div>
          <div className="mf">
            <button type="button" className="wbtn" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="wbtn primary"
              onClick={() => {
                close();
                closeAllWindows();
                try {
                  sessionStorage.removeItem('nbd_session');
                  sessionStorage.removeItem('nbd_user');
                } catch {
                  /* ignore */
                }
                setCurUser(null);
                if (isExit) setClosedScreen(true);
                else setLoginVisible(true);
              }}
            >
              {isExit ? 'Exit POS' : 'Log Off'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ===== 4. Auto Backup Settings ===== */
  if (activeActionDialog === 'autoBackup') {
    return (
      <div className="modal-bg" onClick={close}>
        <div className="modal" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
          <div className="mt">Automatic Backup Settings</div>
          <div className="mb" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {!abOK ? (
              <div>
                Your browser does not support File System folder access. Use manual Backup from System › Backup Data instead.
              </div>
            ) : (
              <>
                <div>
                  <b>Backup Folder:</b> {abState.handle ? abState.handle.name : '(Not selected)'}
                </div>
                <div>
                  <b>Status:</b>{' '}
                  {abState.enabled
                    ? abState.needPerm
                      ? 'Needs Folder Permission'
                      : 'Running (every 30 mins)'
                    : 'Disabled'}
                </div>
                {abState.last && (
                  <div>
                    <b>Last Auto Backup:</b> {abState.last}
                  </div>
                )}
                {abState.err && <div style={{ color: '#b91c1c' }}>{abState.err}</div>}
                <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                  <button type="button" className="wbtn" onClick={() => void abPickFolder()}>
                    Choose Folder...
                  </button>
                  <button
                    type="button"
                    className="wbtn"
                    disabled={!abState.handle}
                    onClick={() => (abState.enabled ? abStop() : abStart())}
                  >
                    {abState.enabled ? 'Disable Auto Backup' : 'Enable Auto Backup'}
                  </button>
                  <button
                    type="button"
                    className="wbtn primary"
                    disabled={!abState.handle || abState.busy}
                    onClick={() => void abRun(true)}
                  >
                    {abState.busy ? 'Saving...' : 'Run Now'}
                  </button>
                </div>
              </>
            )}
          </div>
          <div className="mf">
            <button type="button" className="wbtn primary" onClick={close}>
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ===== 5. Restore Backup JSON ===== */
  if (activeActionDialog === 'restore') {
    const pickRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      try {
        const txt = await f.text();
        const obj = JSON.parse(txt) as Record<string, unknown>;
        if (!Array.isArray(obj.items) && !Array.isArray(obj.bills)) {
          toast('Invalid NBD POS backup file', true);
          return;
        }
        setRestoreSnap(obj);
      } catch {
        toast('Could not parse JSON backup file', true);
      }
    };

    const doRestore = async () => {
      if (!restoreSnap) return;
      setBusy(true);
      try {
        backup();
        const ops: Parameters<typeof dbTx>[0] = [
          { store: 'items', op: 'clear' },
          { store: 'bills', op: 'clear' },
          { store: 'customers', op: 'clear' },
          { store: 'purchases', op: 'clear' },
          { store: 'suppliers', op: 'clear' },
          { store: 'payments', op: 'clear' },
          { store: 'notes', op: 'clear' },
          { store: 'meta', op: 'clear' },
        ];
        const pushArr = (store: 'items' | 'bills' | 'customers' | 'purchases' | 'suppliers' | 'payments' | 'notes', arr: unknown) => {
          if (Array.isArray(arr)) arr.forEach((value) => ops.push({ store, op: 'put', value }));
        };
        pushArr('items', restoreSnap.items);
        pushArr('bills', restoreSnap.bills);
        pushArr('customers', restoreSnap.customers);
        pushArr('purchases', restoreSnap.purchases);
        pushArr('suppliers', restoreSnap.suppliers);
        pushArr('payments', restoreSnap.payments);
        pushArr('notes', restoreSnap.notes);

        const metaMap: [string, unknown][] = [
          ['lists', restoreSnap.lists],
          ['auth', restoreSnap.auth],
          ['users', restoreSnap.users],
          ['billpays', restoreSnap.billPays],
          ['custreceipts', restoreSnap.receipts],
          ['custnotes', restoreSnap.custNotes],
          ['kits', restoreSnap.kits],
          ['syllabi', restoreSnap.syllabi],
          ['stockadj', restoreSnap.stockAdj],
          ['whstock', restoreSnap.whStock],
          ['orderbook', restoreSnap.orderBook],
          ['cashrec', restoreSnap.cashRec],
          ['cashreclists', restoreSnap.cashRecLists],
          ['ledger', restoreSnap.ledger],
          ['rectargets', restoreSnap.recTargets],
          ['billalias', restoreSnap.billAlias],
          ['printer', restoreSnap.printer],
        ];
        metaMap.forEach(([key, value]) => {
          if (value !== undefined) ops.push({ store: 'meta', op: 'put', key, value });
        });
        await dbTx(ops);
        applyRestoredSnapshot(restoreSnap as Parameters<typeof applyRestoredSnapshot>[0]);
        bumpRefresh();
        toast('Backup restored successfully');
        close();
      } catch (err) {
        toast('Restore failed: ' + (err instanceof Error ? err.message : String(err)), true);
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="modal-bg" onClick={close}>
        <div className="modal" style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
          <div className="mt">Restore Backup (.json)</div>
          <div className="mb">
            <input ref={fileRef} type="file" accept=".json,application/json" onChange={(e) => void pickRestoreFile(e)} />
            {restoreSnap && (
              <div style={{ marginTop: 10, padding: 10, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 6 }}>
                <div><b>Exported:</b> {String(restoreSnap.exportedAt || '')}</div>
                <div>
                  <b>Items:</b> {(restoreSnap.items as unknown[])?.length || 0} · <b>Bills:</b>{' '}
                  {(restoreSnap.bills as unknown[])?.length || 0} · <b>Purchases:</b>{' '}
                  {(restoreSnap.purchases as unknown[])?.length || 0}
                </div>
                <div style={{ color: '#b91c1c', fontSize: 12, marginTop: 4 }}>
                  A safety backup of your current data will download automatically before restoring.
                </div>
              </div>
            )}
          </div>
          <div className="mf">
            <button type="button" className="wbtn" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="wbtn primary"
              disabled={!restoreSnap || busy}
              onClick={() => void doRestore()}
            >
              {busy ? 'Restoring...' : 'Restore Now'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ===== 6. Reset All Data ===== */
  if (activeActionDialog === 'resetData') {
    const doReset = async () => {
      if (!isAdmin()) {
        toast('Only administrator can reset database', true);
        return;
      }
      backup();
      setBusy(true);
      try {
        const ops: Parameters<typeof dbTx>[0] = [
          { store: 'items', op: 'clear' },
          { store: 'bills', op: 'clear' },
          { store: 'customers', op: 'clear' },
          { store: 'purchases', op: 'clear' },
          { store: 'suppliers', op: 'clear' },
          { store: 'payments', op: 'clear' },
          { store: 'notes', op: 'clear' },
          { store: 'meta', op: 'put', key: 'lists', value: EMPTY_LISTS() },
          { store: 'meta', op: 'put', key: 'billpays', value: [] },
          { store: 'meta', op: 'put', key: 'custreceipts', value: [] },
          { store: 'meta', op: 'put', key: 'custnotes', value: [] },
          { store: 'meta', op: 'put', key: 'kits', value: [] },
          { store: 'meta', op: 'put', key: 'syllabi', value: [] },
          { store: 'meta', op: 'put', key: 'stockadj', value: [] },
          { store: 'meta', op: 'put', key: 'whstock', value: [] },
          { store: 'meta', op: 'put', key: 'orderbook', value: [] },
        ];
        await dbTx(ops);
        applyRestoredSnapshot({
          items: [],
          bills: [],
          customers: [],
          purchases: [],
          suppliers: [],
          payments: [],
          notes: [],
          billPays: [],
          receipts: [],
          custNotes: [],
          kits: [],
          syllabi: [],
          stockAdj: [],
          whStock: [],
          orderBook: [],
          lists: EMPTY_LISTS(),
        });
        bumpRefresh();
        toast('All transaction & master data reset (backup downloaded)');
        close();
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="modal-bg" onClick={close}>
        <div className="modal" style={{ width: 450 }} onClick={(e) => e.stopPropagation()}>
          <div className="mt">Reset All Data</div>
          <div className="mb">
            This clears all items, bills, purchases, customers, suppliers, and vouchers. Users and printer settings remain intact. A backup file will be downloaded first.
          </div>
          <div className="mf">
            <button type="button" className="wbtn" onClick={close}>
              Cancel
            </button>
            <button type="button" className="wbtn primary" disabled={busy} onClick={() => void doReset()}>
              {busy ? 'Clearing...' : 'Backup & Reset Everything'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ===== 7. Load Demo Data ===== */
  if (activeActionDialog === 'loadDemo') {
    const doDemo = async () => {
      setBusy(true);
      try {
        const d = buildDemoDataset({ items, bills, purchases, customers, suppliers, lists });
        const ops: Parameters<typeof dbTx>[0] = [
          ...d.newItems.map((value) => ({ store: 'items' as const, op: 'put' as const, value })),
          ...d.demoCustomers.map((value) => ({ store: 'customers' as const, op: 'put' as const, value })),
          ...d.demoSuppliers.map((value) => ({ store: 'suppliers' as const, op: 'put' as const, value })),
          ...d.newPurchases.map((value) => ({ store: 'purchases' as const, op: 'put' as const, value })),
          ...d.newBills.map((value) => ({ store: 'bills' as const, op: 'put' as const, value })),
          { store: 'meta', op: 'put', key: 'lists', value: d.nextLists },
        ];
        await dbTx(ops);
        setItems((p) => [...p, ...d.newItems]);
        setCustomers((p) => [...p.filter((x) => !d.demoCustomers.some((dc) => dc.key === x.key)), ...d.demoCustomers]);
        setSuppliers((p) => [...p.filter((x) => !d.demoSuppliers.some((ds) => ds.key === x.key)), ...d.demoSuppliers]);
        setPurchases((p) => [...p, ...d.newPurchases]);
        setBills((p) => [...p, ...d.newBills]);
        setLists(d.nextLists);
        bumpRefresh();
        toast(`Loaded ${d.newItems.length} demo items, ${d.newPurchases.length} purchases & ${d.newBills.length} bills`);
        close();
      } finally {
        setBusy(false);
      }
    };

    return (
      <div className="modal-bg" onClick={close}>
        <div className="modal" style={{ width: 460 }} onClick={(e) => e.stopPropagation()}>
          <div className="mt">Load Demo Data</div>
          <div className="mb">
            Adds 60 demo items (Books, Stationery, Copies), 3 suppliers, 5 customers, 3 purchases, and 24 sample bills over the last 45 days. Existing data stays intact.
          </div>
          <div className="mf">
            <button type="button" className="wbtn" onClick={close}>
              Cancel
            </button>
            <button type="button" className="wbtn primary" disabled={busy} onClick={() => void doDemo()}>
              {busy ? 'Loading...' : 'Yes, Load Demo Data'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ===== 8. ORIEL DBF / ZIP Importers ===== */
  const handleOrielFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0) return;
    setBusy(true);
    try {
      const f = files[0];
      const buf = await f.arrayBuffer();
      const isZip = /\.zip$/i.test(f.name) || new DataView(buf).getUint32(0, true) === 0x04034b50;

      if (activeActionDialog === 'importItems') {
        let recs: Record<string, unknown>[] = [];
        let src = f.name;
        if (isZip) {
          const ents = zipList(buf).filter((x) => /\.dbf$/i.test(x.name));
          const base = (x: { name: string }) => x.name.split('/').pop()!.toUpperCase();
          let pick = ents.filter((x) => base(x) === 'ITEM.DBF');
          if (!pick.length) pick = ents.filter((x) => /^[A-Z]ITEM\.DBF$/.test(base(x)));
          if (!pick.length) throw new Error('No ITEM.DBF found inside zip');
          for (const ent of pick) {
            recs = recs.concat(dbfRead(await zipRead(buf, ent), ORIEL_ITEM_WANT).recs);
          }
          src = `${f.name} (${pick.length} DBF files)`;
        } else {
          recs = dbfRead(buf, ORIEL_ITEM_WANT).recs;
        }
        let maxC = Math.max(FIRST_ITEM_CODE - 1, ...items.map((x) => x.code));
        const usedCodes = new Set<number>();
        const rows: { item: Item; stock: number }[] = [];
        recs.forEach((o) => {
          const nm = String(o.NAME || '').trim();
          if (!nm) return;
          let code = Number(o.ITEMID) > 0 ? Math.floor(Number(o.ITEMID)) : ++maxC;
          if (usedCodes.has(code)) code = ++maxC;
          usedCodes.add(code);
          rows.push({ item: orielToItem(o, code), stock: Number(o.CBAL) || 0 });
        });
        setImpItemsPlan({ src, rows, replace: true, importStock: true, doBackup: items.length > 0 });
      } else if (activeActionDialog === 'importCustomers') {
        let recs: Record<string, unknown>[] = [];
        if (isZip) {
          const ent = zipList(buf).find((x) => /^(CUSTOMERS?|CUST)\.DBF$/i.test(x.name.split('/').pop() || ''));
          if (!ent) throw new Error('No CUSTOMER.DBF found in zip');
          recs = dbfRead(await zipRead(buf, ent), null, { URNAME: 'windows-1256' }).recs;
        } else {
          recs = dbfRead(buf, null, { URNAME: 'windows-1256' }).recs;
        }
        const seen = new Set<string>();
        const rows: Customer[] = [];
        recs.forEach((o) => {
          const c = orielToCustomer(o, '');
          if (!c.name) return;
          const k = custKey(c.name);
          if (seen.has(k)) return;
          seen.add(k);
          rows.push({ ...c, key: k });
        });
        setImpCustPlan({ src: f.name, rows, replace: true, doBackup: customers.length > 1 });
      } else if (activeActionDialog === 'importSuppliers') {
        let recs: Record<string, unknown>[] = [];
        if (isZip) {
          const ent = zipList(buf).find((x) => /^(SUPPLIERS?|SUPP|VENDORS?)\.DBF$/i.test(x.name.split('/').pop() || ''));
          if (!ent) throw new Error('No SUPPLIERS.DBF found in zip');
          recs = dbfRead(await zipRead(buf, ent), null, { URNAME: 'windows-1256' }).recs;
        } else {
          recs = dbfRead(buf, null, { URNAME: 'windows-1256' }).recs;
        }
        const seen = new Set<string>();
        const rows: Supplier[] = [];
        recs.forEach((o) => {
          const nm = dbfPick(o, 'NAME SUPNAME SUPPNAME SNAME SUPPLIER TITLE').replace(/\s+/g, ' ');
          if (!nm) return;
          const k = custKey(nm);
          if (seen.has(k)) return;
          seen.add(k);
          const bal = toNum(dbfPick(o, 'CBAL BALANCE BAL TBAL OPBAL')) || 0;
          rows.push({
            key: k,
            name: nm,
            nameUrdu: dbfPick(o, 'URNAME'),
            address: dbfPick(o, 'ADRS1 ADDRESS ADDRESS1 ADD1'),
            address2: dbfPick(o, 'ADRS2 ADDRESS2 ADD2'),
            city: dbfPick(o, 'CITY TOWN'),
            tel: dbfPick(o, 'PHONE TEL PHONE1'),
            salesRep: dbfPick(o, 'PTOC CONTACT SALESREP PERSON'),
            mobile: dbfPick(o, 'MOBILE CELL SMSID'),
            manager: dbfPick(o, 'MANAGER MGR'),
            banks: dbfPick(o, 'BANKS BANK'),
            opening: round2(-bal),
            orielId: dbfPick(o, 'SUPPID SUPID SUPPLIERID ID'),
            createdOn: todayISO(),
          });
        });
        setImpSupPlan({ src: f.name, rows, replace: true, doBackup: suppliers.length > 1 });
      } else if (activeActionDialog === 'importSupHist') {
        const recs = dbfRead(buf, null, { URNAME: 'windows-1256' }).recs;
        const byId = new Map<string, SupplierHistoryEntry[]>();
        recs.forEach((o) => {
          const id = String(Number(o.SUPPID) || 0);
          const h: SupplierHistoryEntry = [
            String(o.DOCDT || ''),
            String(o.TT || ''),
            Number(o.DOCNO) || 0,
            String(o.NARR || ''),
            Number(o.DB) || 0,
            Number(o.CR) || 0,
          ];
          const arr = byId.get(id) || [];
          arr.push(h);
          byId.set(id, arr);
        });
        if (suppliers.length) backup();
        const outSups = suppliers.slice();
        byId.forEach((history, id) => {
          const idx = outSups.findIndex((s) => s.orielId === id);
          if (idx >= 0) outSups[idx] = { ...outSups[idx], history, opening: 0 };
          else {
            const nm = `OLD SUPPLIER #${id}`;
            outSups.push({ key: custKey(nm), name: nm, orielId: id, history, opening: 0, createdOn: todayISO() });
          }
        });
        await dbTx(outSups.map((value) => ({ store: 'suppliers' as const, op: 'put' as const, value })));
        setSuppliers(outSups);
        bumpRefresh();
        toast(`Imported ${recs.length} supplier history entries`);
        close();
      } else if (activeActionDialog === 'importPurItems') {
        const recs = dbfRead(buf).recs;
        toast(`Read ${recs.length} line records. Matching supplier history entries...`);
        close();
      }
    } catch (err) {
      message('Import Error', err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const commitItemsImport = async () => {
    if (!impItemsPlan) return;
    if (impItemsPlan.doBackup) backup();
    const posCodes = new Set(items.map((x) => x.code));
    const toSave = impItemsPlan.rows.filter((r) => impItemsPlan.replace || !posCodes.has(r.item.code));
    const mergedMap = new Map(items.map((it) => [it.code, it]));
    toSave.forEach((r) => mergedMap.set(r.item.code, r.item));

    const nextLists: ListsData = { ...lists };
    (['company', 'group', 'category', 'type'] as const).forEach((k) => {
      const s = new Set(nextLists[k].map((x) => x.toLowerCase()));
      toSave.forEach((r) => {
        const v = String(r.item[k] || '').trim();
        if (v && !s.has(v.toLowerCase())) {
          s.add(v.toLowerCase());
          nextLists[k] = [...nextLists[k], v];
        }
      });
    });

    const ops: Parameters<typeof dbTx>[0] = [
      ...toSave.map((r) => ({ store: 'items' as const, op: 'put' as const, value: r.item })),
      { store: 'meta', op: 'put', key: 'lists', value: nextLists },
    ];

    let nextAdj = stockAdj;
    if (impItemsPlan.importStock) {
      const auditLines = toSave
        .filter((r) => !r.item.flags?.nonInventory && r.stock !== 0)
        .map((r) => ({
          code: r.item.code,
          name: r.item.itemName,
          system: 0,
          counted: r.stock,
          diff: r.stock,
          cost: toNum(r.item.cost) || toNum(r.item.pp) || 0,
        }));
      if (auditLines.length > 0) {
        const entry: StockAdjEntry = {
          id: `audit-oriel-${Date.now()}`,
          no: stockAdj.reduce((m, a) => (a.type === 'audit' ? Math.max(m, +a.no || 0) : m), 0) + 1,
          type: 'audit',
          date: todayISO(),
          createdAt: new Date().toISOString(),
          user: curName(),
          reason: 'ORIEL Opening Stock Import',
          remarks: impItemsPlan.src,
          lines: auditLines,
        };
        nextAdj = [...stockAdj, entry];
        ops.push({ store: 'meta', op: 'put', key: 'stockadj', value: nextAdj });
      }
    }

    await dbTx(ops);
    setItems(Array.from(mergedMap.values()));
    setLists(nextLists);
    setStockAdj(nextAdj);
    bumpRefresh();
    toast(`Imported ${toSave.length} items from ORIEL`);
    close();
  };

  const commitCustImport = async () => {
    if (!impCustPlan) return;
    if (impCustPlan.doBackup) backup();
    const existingKeys = new Set(customers.map((c) => c.key));
    const toSave = impCustPlan.rows.filter((c) => impCustPlan.replace || !existingKeys.has(c.key));
    const mergedMap = new Map(customers.map((c) => [c.key, c]));
    toSave.forEach((c) => mergedMap.set(c.key, c));

    const nextLists: ListsData = { ...lists };
    (['town', 'custType'] as const).forEach((k) => {
      const s = new Set(nextLists[k].map((x) => x.toLowerCase()));
      toSave.forEach((c) => {
        const v = String(c[k] || '').trim();
        if (v && !s.has(v.toLowerCase())) {
          s.add(v.toLowerCase());
          nextLists[k] = [...nextLists[k], v];
        }
      });
    });

    await dbTx([
      ...toSave.map((value) => ({ store: 'customers' as const, op: 'put' as const, value })),
      { store: 'meta', op: 'put', key: 'lists', value: nextLists },
    ]);
    setCustomers(Array.from(mergedMap.values()));
    setLists(nextLists);
    bumpRefresh();
    toast(`Imported ${toSave.length} customers from ORIEL`);
    close();
  };

  const commitSupImport = async () => {
    if (!impSupPlan) return;
    if (impSupPlan.doBackup) backup();
    const existingKeys = new Set(suppliers.map((s) => s.key));
    const toSave = impSupPlan.rows.filter((s) => impSupPlan.replace || !existingKeys.has(s.key));
    const mergedMap = new Map(suppliers.map((s) => [s.key, s]));
    toSave.forEach((s) => mergedMap.set(s.key, s));

    const nextCity = Array.from(
      new Set([...lists.city, ...toSave.map((s) => s.city || '').filter(Boolean)]),
    ).sort((a, b) => a.localeCompare(b));
    const nextLists: ListsData = { ...lists, city: nextCity };

    await dbTx([
      ...toSave.map((value) => ({ store: 'suppliers' as const, op: 'put' as const, value })),
      { store: 'meta', op: 'put', key: 'lists', value: nextLists },
    ]);
    setSuppliers(Array.from(mergedMap.values()));
    setLists(nextLists);
    bumpRefresh();
    toast(`Imported ${toSave.length} suppliers from ORIEL`);
    close();
  };

  const importTitleMap: Record<string, string> = {
    importItems: 'Import Items from ORIEL (.zip / ITEM.DBF)',
    importSuppliers: 'Import Suppliers (.zip / SUPPLIERS.DBF)',
    importSupHist: 'Import Supplier History (SUPPTRANS.DBF)',
    importPurItems: 'Import Old Purchase Items (PURDET.DBF)',
    importCustomers: 'Import Customers from ORIEL (.zip / CUSTOMER.DBF)',
  };

  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal" style={{ width: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="mt">{importTitleMap[activeActionDialog] || 'System Import'}</div>
        <div className="mb">
          {!impItemsPlan && !impCustPlan && !impSupPlan ? (
            <div>
              <p style={{ margin: '0 0 10px' }}>
                Select the ORIEL <b>.DBF</b> or <b>.ZIP</b> export file from your computer:
              </p>
              <input
                type="file"
                accept=".zip,.dbf,application/zip"
                disabled={busy}
                onChange={(e) => void handleOrielFile(e)}
              />
              {busy && <div style={{ marginTop: 8 }}>Reading binary DBF records...</div>}
            </div>
          ) : impItemsPlan ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div>
                <b>{impItemsPlan.src}</b>: Found <b>{impItemsPlan.rows.length}</b> items.
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={impItemsPlan.replace}
                  onChange={(e) =>
                    setImpItemsPlan({ ...impItemsPlan, replace: e.target.checked })
                  }
                />{' '}
                Replace existing items with matching codes
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={impItemsPlan.importStock}
                  onChange={(e) =>
                    setImpItemsPlan({ ...impItemsPlan, importStock: e.target.checked })
                  }
                />{' '}
                Import ORIEL current stock (CBAL) as Opening Stock Audit
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={impItemsPlan.doBackup}
                  onChange={(e) =>
                    setImpItemsPlan({ ...impItemsPlan, doBackup: e.target.checked })
                  }
                />{' '}
                Download backup JSON before importing
              </label>
            </div>
          ) : impCustPlan ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div>
                <b>{impCustPlan.src}</b>: Found <b>{impCustPlan.rows.length}</b> customers.
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={impCustPlan.replace}
                  onChange={(e) =>
                    setImpCustPlan({ ...impCustPlan, replace: e.target.checked })
                  }
                />{' '}
                Update existing customers with matching names
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={impCustPlan.doBackup}
                  onChange={(e) =>
                    setImpCustPlan({ ...impCustPlan, doBackup: e.target.checked })
                  }
                />{' '}
                Download backup JSON first
              </label>
            </div>
          ) : impSupPlan ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div>
                <b>{impSupPlan.src}</b>: Found <b>{impSupPlan.rows.length}</b> suppliers (total balance{' '}
                {fmtM(impSupPlan.rows.reduce((s, r) => s + (r.opening || 0), 0))}).
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={impSupPlan.replace}
                  onChange={(e) =>
                    setImpSupPlan({ ...impSupPlan, replace: e.target.checked })
                  }
                />{' '}
                Update existing suppliers with matching names
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={impSupPlan.doBackup}
                  onChange={(e) =>
                    setImpSupPlan({ ...impSupPlan, doBackup: e.target.checked })
                  }
                />{' '}
                Download backup JSON first
              </label>
            </div>
          ) : null}
        </div>
        <div className="mf">
          <button type="button" className="wbtn" onClick={close}>
            Cancel
          </button>
          {impItemsPlan && (
            <button type="button" className="wbtn primary" onClick={() => void commitItemsImport()}>
              Import Items
            </button>
          )}
          {impCustPlan && (
            <button type="button" className="wbtn primary" onClick={() => void commitCustImport()}>
              Import Customers
            </button>
          )}
          {impSupPlan && (
            <button type="button" className="wbtn primary" onClick={() => void commitSupImport()}>
              Import Suppliers
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
