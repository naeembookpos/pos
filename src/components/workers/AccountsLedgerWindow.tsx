import React, { useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import type { PosWindow } from '../../types/pos';
import { todayISO } from '../../utils/format';

interface AccItem {
  id: string;
  name: string;
  open: number;
}
interface AtxItem {
  ref: string;
  d: string;
  acc: string;
  amt: number;
  note: string;
}
interface SaleLogItem {
  id: string;
  d: string;
  t: number;
  n: string;
  q?: number;
  r?: number;
  c?: number;
  amt: number;
  acc: string;
}
interface ExpItem {
  id: string;
  d: string;
  t?: number;
  cat: string;
  amt: number;
  acc: string;
  note: string;
}
interface WorkerItem {
  id: string;
  n: string;
  s: number;
}
interface SalItem {
  id: string;
  d: string;
  w: string;
  t: string;
  amt: number;
  acc: string;
  note?: string;
}

interface LedgerState {
  acc: AccItem[];
  atx: AtxItem[];
  exp: ExpItem[];
  cats: string[];
  wrk: WorkerItem[];
  sal: SalItem[];
  sl: SaleLogItem[];
  op: number;
  cur: string;
  [k: string]: unknown;
}

const DEFAULT_CATS = [
  'Electricity / Bills',
  'Shop Rent',
  'Tea / Food',
  'Transport / Fuel',
  'Repairs',
  'Stationery',
  'Daily Labour',
  'Other',
];

const CURS: Record<string, string> = {
  PKR: 'Rs',
  AED: 'AED',
  USD: 'US$',
  AUD: 'A$',
  CNY: 'CNY',
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const AccountsLedgerWindow: React.FC<{ win: PosWindow }> = () => {
  const { ledger, setLedger, dbTx, toast } = usePos();
  const today = todayISO();

  const S: LedgerState = useMemo(
    () => ({
      acc: Array.isArray(ledger?.acc) ? (ledger.acc as AccItem[]) : [],
      atx: Array.isArray(ledger?.atx) ? (ledger.atx as AtxItem[]) : [],
      exp: Array.isArray(ledger?.exp) ? (ledger.exp as ExpItem[]) : [],
      cats: Array.isArray(ledger?.cats) ? (ledger.cats as string[]) : [],
      wrk: Array.isArray(ledger?.wrk) ? (ledger.wrk as WorkerItem[]) : [],
      sal: Array.isArray(ledger?.sal) ? (ledger.sal as SalItem[]) : [],
      sl: Array.isArray(ledger?.sl) ? (ledger.sl as SaleLogItem[]) : [],
      op: Number(ledger?.op || 0),
      cur: String(ledger?.cur || 'PKR'),
    }),
    [ledger],
  );

  const [tab, setTab] = useState<'dash' | 'bank' | 'sale' | 'bledger' | 'exp' | 'sal'>('dash');
  const [dark, setDark] = useState(false);

  // Form states
  const [accNameIn, setAccNameIn] = useState('');
  const [accOpenIn, setAccOpenIn] = useState('0');
  const [tfAcc, setTfAcc] = useState('');
  const [ttAcc, setTtAcc] = useState('');
  const [tAmt, setTAmt] = useState('');
  const [tNote, setTNote] = useState('');

  const [caAcc, setCaAcc] = useState('');
  const [caSign, setCaSign] = useState<'1' | '-1'>('1');
  const [caAmt, setCaAmt] = useState('');
  const [caNote, setCaNote] = useState('');

  const [opIn, setOpIn] = useState(String(S.op));
  const [dsDate, setDsDate] = useState(today);
  const [dsDesc, setDsDesc] = useState('');
  const [dsAmt, setDsAmt] = useState('');
  const [dsFrom, setDsFrom] = useState('');
  const [dsTo, setDsTo] = useState('');

  const [bLedgerAcc, setBLedgerAcc] = useState('');
  const [lFrom, setLFrom] = useState(today.slice(0, 8) + '01');
  const [lTo, setLTo] = useState(today);

  const [expDate, setExpDate] = useState(today);
  const [expCat, setExpCat] = useState(DEFAULT_CATS[0]);
  const [expAmt, setExpAmt] = useState('');
  const [expAcc, setExpAcc] = useState('');
  const [expNote, setExpNote] = useState('');

  const [wrkName, setWrkName] = useState('');
  const [wrkSal, setWrkSal] = useState('');
  const [salMonth, setSalMonth] = useState(today.slice(0, 7));
  const [payWrk, setPayWrk] = useState('');
  const [payType, setPayType] = useState('Salary');
  const [payAmt, setPayAmt] = useState('');
  const [payAcc, setPayAcc] = useState('');

  const curSym = CURS[S.cur] || 'Rs';
  const N = (v: number) => `${curSym} ${Math.round(+v || 0).toLocaleString('en-PK')}`;

  const saveState = async (next: LedgerState) => {
    const merged = { ...(ledger || {}), ...next };
    await dbTx([{ store: 'meta', op: 'put', key: 'ledger', value: merged }]);
    setLedger(merged);
  };

  const accBal = (a: AccItem) =>
    +a.open +
    S.atx.filter((x) => x.acc === a.id).reduce((s, x) => s + x.amt, 0) -
    S.exp.filter((x) => x.acc === a.id).reduce((s, x) => s + x.amt, 0) -
    S.sal.filter((x) => x.acc === a.id).reduce((s, x) => s + x.amt, 0) +
    S.sl.filter((x) => x.acc === a.id).reduce((s, x) => s + x.amt, 0);

  const totalBankBal = S.acc.reduce((s, a) => s + accBal(a), 0);
  const todaySale = S.sl.filter((x) => x.d === today).reduce((s, x) => s + x.amt, 0);
  const todayExp = S.exp.filter((x) => x.d === today).reduce((s, x) => s + x.amt, 0);
  const monthSale = S.sl
    .filter((x) => x.d.slice(0, 7) === today.slice(0, 7))
    .reduce((s, x) => s + x.amt, 0);
  const monthExp = S.exp
    .filter((x) => x.d.slice(0, 7) === today.slice(0, 7))
    .reduce((s, x) => s + x.amt, 0);
  const cashInHand =
    +S.op +
    S.sl.reduce((s, x) => s + x.amt, 0) -
    S.exp.reduce((s, x) => s + x.amt, 0);

  const allCats = Array.from(new Set([...DEFAULT_CATS, ...S.cats]));

  const dsRows = useMemo(() => {
    const out: { d: string; t: number; id: string; n: string; s: number; b: number; k: 'sale' | 'exp' }[] = [];
    S.sl.forEach((x) => out.push({ d: x.d, t: x.t || 0, id: x.id, n: x.n, s: x.amt, b: 0, k: 'sale' }));
    S.exp.forEach((x) =>
      out.push({
        d: x.d,
        t: x.t || 0,
        id: x.id,
        n: (x.cat && x.cat !== 'Bill' ? `${x.cat}${x.note ? ' - ' : ''}` : '') + (x.note || ''),
        s: 0,
        b: x.amt,
        k: 'exp',
      }),
    );
    return out.sort((p, q) => p.d.localeCompare(q.d) || p.t - q.t);
  }, [S.sl, S.exp]);

  const activeBankId = bLedgerAcc && S.acc.some((a) => a.id === bLedgerAcc) ? bLedgerAcc : S.acc[0]?.id || '';
  const activeBank = S.acc.find((a) => a.id === activeBankId);

  const bg = dark ? '#06142b' : '#eef5fb';
  const cardBg = dark ? '#0e2547' : '#fff';
  const ink = dark ? '#e6f0ff' : '#172b3a';
  const line = dark ? '#1f3d6b' : '#d8e4ef';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: bg, color: ink, overflow: 'auto' }}>
      <div
        style={{
          background: 'linear-gradient(110deg,#0a3270 0%,#1673d8 55%,#5cb9ff 100%)',
          color: '#fff',
          padding: '10px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '3px solid #38bdf8',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: 17 }}>ACCOUNTS FOR ALL</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              ['dash', 'Dashboard'],
              ['bank', 'Bank Accounts'],
              ['sale', 'Daily Sale'],
              ['bledger', 'Bank Ledger'],
              ['exp', 'Daily Expenses'],
              ['sal', 'Salaries'],
            ] as const
          ).map(([id, lbl]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              style={{
                border: 0,
                borderRadius: 999,
                padding: '5px 12px',
                cursor: 'pointer',
                fontWeight: 600,
                background: tab === id ? '#fff' : 'rgba(255,255,255,.18)',
                color: tab === id ? '#0a3270' : '#fff',
              }}
            >
              {lbl}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            style={{
              border: 0,
              borderRadius: 999,
              padding: '5px 10px',
              cursor: 'pointer',
              background: 'rgba(255,255,255,.22)',
              color: '#fff',
            }}
          >
            {dark ? 'Light' : 'Dark'}
          </button>
        </div>
      </div>

      <div style={{ padding: 14, flex: 1 }}>
        {tab === 'dash' && (
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10, marginBottom: 14 }}>
              {[
                ['Cash in Hand', N(cashInHand), '#2563eb'],
                ['Bank Accounts Total', N(totalBankBal), '#7c3aed'],
                ["Today's Sale", N(todaySale), '#059669'],
                ["Today's Expense", N(todayExp), '#ea580c'],
                ['Month Sale', N(monthSale), '#0891b2'],
                ['Month Expense', N(monthExp), '#db2777'],
              ].map(([lbl, val, clr]) => (
                <div
                  key={lbl}
                  style={{
                    background: clr,
                    color: '#fff',
                    borderRadius: 10,
                    padding: 14,
                  }}
                >
                  <div style={{ fontSize: 12, opacity: 0.9 }}>{lbl}</div>
                  <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{val}</div>
                </div>
              ))}
            </div>
            <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 14 }}>
              <h3 style={{ margin: '0 0 10px' }}>Bank &amp; Cash Accounts Overview</h3>
              {S.acc.length === 0 ? (
                <div style={{ opacity: 0.7 }}>No bank accounts yet. Add them in the Bank Accounts tab.</div>
              ) : (
                <table className="r-tbl">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th className="n">Opening</th>
                      <th className="n">Current Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {S.acc.map((a) => (
                      <tr key={a.id}>
                        <td>{a.name}</td>
                        <td className="n">{N(a.open)}</td>
                        <td className="n">
                          <b>{N(accBal(a))}</b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {tab === 'bank' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12 }}>
              <h3 style={{ margin: '0 0 8px' }}>New Bank / Cash Account</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  type="text"
                  placeholder="Account Name (e.g. HBL / Meezan / Cash)"
                  value={accNameIn}
                  onChange={(e) => setAccNameIn(e.target.value)}
                />
                <input
                  type="number"
                  placeholder="Opening Balance"
                  value={accOpenIn}
                  onChange={(e) => setAccOpenIn(e.target.value)}
                />
                <button
                  type="button"
                  className="wbtn primary"
                  onClick={() => {
                    if (!accNameIn.trim()) return;
                    void saveState({
                      ...S,
                      acc: [...S.acc, { id: uid(), name: accNameIn.trim(), open: Number(accOpenIn) || 0 }],
                    });
                    setAccNameIn('');
                    setAccOpenIn('0');
                  }}
                >
                  Add Account
                </button>
              </div>
            </div>

            {S.acc.length > 0 && (
              <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12 }}>
                <h3 style={{ margin: '0 0 8px' }}>Deposit / Withdraw or Transfer</h3>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                  <select value={caAcc || S.acc[0].id} onChange={(e) => setCaAcc(e.target.value)}>
                    {S.acc.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <select value={caSign} onChange={(e) => setCaSign(e.target.value as '1' | '-1')}>
                    <option value="1">Deposit (+)</option>
                    <option value="-1">Withdrawal (-)</option>
                  </select>
                  <input
                    type="number"
                    placeholder="Amount"
                    value={caAmt}
                    onChange={(e) => setCaAmt(e.target.value)}
                  />
                  <input
                    type="text"
                    placeholder="Note"
                    value={caNote}
                    onChange={(e) => setCaNote(e.target.value)}
                  />
                  <button
                    type="button"
                    className="wbtn primary sm"
                    onClick={() => {
                      const amt = Number(caAmt) || 0;
                      if (amt <= 0) return;
                      const aid = caAcc || S.acc[0].id;
                      const s = Number(caSign);
                      void saveState({
                        ...S,
                        atx: [
                          ...S.atx,
                          {
                            ref: uid(),
                            d: today,
                            acc: aid,
                            amt: s * amt,
                            note: caNote || (s > 0 ? 'Deposit' : 'Withdrawal'),
                          },
                        ],
                      });
                      setCaAmt('');
                      setCaNote('');
                    }}
                  >
                    Save Entry
                  </button>
                </div>

                {S.acc.length >= 2 && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <select value={tfAcc || S.acc[0].id} onChange={(e) => setTfAcc(e.target.value)}>
                      {S.acc.map((a) => (
                        <option key={a.id} value={a.id}>
                          From: {a.name}
                        </option>
                      ))}
                    </select>
                    <select value={ttAcc || S.acc[1].id} onChange={(e) => setTtAcc(e.target.value)}>
                      {S.acc.map((a) => (
                        <option key={a.id} value={a.id}>
                          To: {a.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      placeholder="Transfer Amount"
                      value={tAmt}
                      onChange={(e) => setTAmt(e.target.value)}
                    />
                    <input
                      type="text"
                      placeholder="Note"
                      value={tNote}
                      onChange={(e) => setTNote(e.target.value)}
                    />
                    <button
                      type="button"
                      className="wbtn sm"
                      onClick={() => {
                        const f = tfAcc || S.acc[0].id;
                        const t = ttAcc || S.acc[1].id;
                        const a = Number(tAmt) || 0;
                        if (f === t || a <= 0) {
                          toast('Select different accounts and positive amount', true);
                          return;
                        }
                        const r = uid();
                        const fromName = S.acc.find((x) => x.id === f)?.name || '';
                        const toName = S.acc.find((x) => x.id === t)?.name || '';
                        void saveState({
                          ...S,
                          atx: [
                            ...S.atx,
                            { ref: r, d: today, acc: f, amt: -a, note: `Transfer to ${toName} ${tNote}` },
                            { ref: r, d: today, acc: t, amt: a, note: `Transfer from ${fromName} ${tNote}` },
                          ],
                        });
                        setTAmt('');
                        setTNote('');
                      }}
                    >
                      Transfer
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'sale' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label>
                Opening Cash Balance{' '}
                <input type="number" value={opIn} onChange={(e) => setOpIn(e.target.value)} style={{ width: 120 }} />
              </label>
              <button
                type="button"
                className="wbtn sm"
                onClick={() => void saveState({ ...S, op: Number(opIn) || 0 })}
              >
                Set Opening
              </button>
              <span className="sp" />
              <b>Cash In Hand: {N(cashInHand)}</b>
            </div>

            <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input type="date" value={dsDate} onChange={(e) => setDsDate(e.target.value)} />
              <input
                type="text"
                placeholder="Description (DIS)"
                value={dsDesc}
                onChange={(e) => setDsDesc(e.target.value)}
              />
              <input
                type="number"
                placeholder="Amount"
                value={dsAmt}
                onChange={(e) => setDsAmt(e.target.value)}
              />
              <button
                type="button"
                className="wbtn primary sm"
                onClick={() => {
                  const amt = Number(dsAmt) || 0;
                  if (amt <= 0) return;
                  void saveState({
                    ...S,
                    sl: [...S.sl, { id: uid(), d: dsDate || today, t: Date.now(), n: dsDesc || 'Sale', amt, acc: '' }],
                  });
                  setDsAmt('');
                  setDsDesc('');
                }}
              >
                + Add Sale
              </button>
              <button
                type="button"
                className="wbtn sm"
                onClick={() => {
                  const amt = Number(dsAmt) || 0;
                  if (amt <= 0) return;
                  void saveState({
                    ...S,
                    exp: [
                      ...S.exp,
                      { id: uid(), d: dsDate || today, t: Date.now(), cat: 'Bill', amt, acc: '', note: dsDesc || 'Bill' },
                    ],
                  });
                  setDsAmt('');
                  setDsDesc('');
                }}
              >
                - Add Bill
              </button>
            </div>

            <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12 }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                <label>
                  From <input type="date" value={dsFrom} onChange={(e) => setDsFrom(e.target.value)} />
                </label>
                <label>
                  To <input type="date" value={dsTo} onChange={(e) => setDsTo(e.target.value)} />
                </label>
              </div>
              <table className="r-tbl">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Description</th>
                    <th className="n">Sale</th>
                    <th className="n">Bill</th>
                    <th className="n">Balance</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    let run = +S.op + dsRows.filter((x) => dsFrom && x.d < dsFrom).reduce((s, x) => s + x.s - x.b, 0);
                    return dsRows
                      .filter((x) => (!dsFrom || x.d >= dsFrom) && (!dsTo || x.d <= dsTo))
                      .map((r) => {
                        run += r.s - r.b;
                        return (
                          <tr key={r.id}>
                            <td>{r.d}</td>
                            <td>{r.n}</td>
                            <td className="n pos">{r.s ? r.s.toLocaleString() : ''}</td>
                            <td className="n neg">{r.b ? r.b.toLocaleString() : ''}</td>
                            <td className="n">
                              <b>{Math.round(run).toLocaleString()}</b>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="wbtn sm"
                                onClick={() =>
                                  void saveState({
                                    ...S,
                                    sl: r.k === 'sale' ? S.sl.filter((y) => y.id !== r.id) : S.sl,
                                    exp: r.k === 'exp' ? S.exp.filter((y) => y.id !== r.id) : S.exp,
                                  })
                                }
                              >
                                &times;
                              </button>
                            </td>
                          </tr>
                        );
                      });
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'bledger' && (
          <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12 }}>
            {!activeBank ? (
              <div>Create an account in Bank Accounts tab first.</div>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <select value={activeBank.id} onChange={(e) => setBLedgerAcc(e.target.value)}>
                    {S.acc.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <input type="date" value={lFrom} onChange={(e) => setLFrom(e.target.value)} />
                  <input type="date" value={lTo} onChange={(e) => setLTo(e.target.value)} />
                </div>
                <table className="r-tbl">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Details</th>
                      <th className="n">In</th>
                      <th className="n">Out</th>
                      <th className="n">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const rows: { d: string; n: string; i: number; o: number }[] = [];
                      S.atx
                        .filter((x) => x.acc === activeBank.id)
                        .forEach((x) => rows.push({ d: x.d, n: x.note, i: x.amt > 0 ? x.amt : 0, o: x.amt < 0 ? -x.amt : 0 }));
                      S.exp
                        .filter((x) => x.acc === activeBank.id)
                        .forEach((x) => rows.push({ d: x.d, n: `Expense: ${x.cat} ${x.note}`, i: 0, o: x.amt }));
                      S.sal
                        .filter((x) => x.acc === activeBank.id)
                        .forEach((x) => rows.push({ d: x.d, n: `${x.t}`, i: 0, o: x.amt }));
                      rows.sort((a, b) => a.d.localeCompare(b.d));
                      let run = +activeBank.open + rows.filter((x) => x.d < lFrom).reduce((s, x) => s + x.i - x.o, 0);
                      return rows
                        .filter((x) => (!lFrom || x.d >= lFrom) && (!lTo || x.d <= lTo))
                        .map((x, idx) => {
                          run += x.i - x.o;
                          return (
                            <tr key={idx}>
                              <td>{x.d}</td>
                              <td>{x.n}</td>
                              <td className="n pos">{x.i ? N(x.i) : ''}</td>
                              <td className="n neg">{x.o ? N(x.o) : ''}</td>
                              <td className="n">{N(run)}</td>
                            </tr>
                          );
                        });
                    })()}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )}

        {tab === 'exp' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
              <select value={expCat} onChange={(e) => setExpCat(e.target.value)}>
                {allCats.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input type="number" placeholder="Amount" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} />
              <select value={expAcc} onChange={(e) => setExpAcc(e.target.value)}>
                <option value="">Cash in hand</option>
                {S.acc.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <input type="text" placeholder="Note" value={expNote} onChange={(e) => setExpNote(e.target.value)} />
              <button
                type="button"
                className="wbtn primary sm"
                onClick={() => {
                  const a = Number(expAmt) || 0;
                  if (a <= 0) return;
                  void saveState({
                    ...S,
                    exp: [...S.exp, { id: uid(), d: expDate || today, cat: expCat, amt: a, acc: expAcc, note: expNote }],
                  });
                  setExpAmt('');
                  setExpNote('');
                }}
              >
                Save Expense
              </button>
            </div>
            <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12 }}>
              <table className="r-tbl">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Category</th>
                    <th>Note</th>
                    <th className="n">Amount</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {S.exp
                    .filter((e) => e.d === expDate)
                    .map((e) => (
                      <tr key={e.id}>
                        <td>{e.d}</td>
                        <td>{e.cat}</td>
                        <td>{e.note}</td>
                        <td className="n neg">{N(e.amt)}</td>
                        <td>
                          <button
                            type="button"
                            className="wbtn sm"
                            onClick={() => void saveState({ ...S, exp: S.exp.filter((x) => x.id !== e.id) })}
                          >
                            &times;
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'sal' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input type="text" placeholder="Worker Name" value={wrkName} onChange={(e) => setWrkName(e.target.value)} />
              <input type="number" placeholder="Monthly Salary" value={wrkSal} onChange={(e) => setWrkSal(e.target.value)} />
              <button
                type="button"
                className="wbtn primary sm"
                onClick={() => {
                  if (!wrkName.trim()) return;
                  void saveState({
                    ...S,
                    wrk: [...S.wrk, { id: uid(), n: wrkName.trim(), s: Number(wrkSal) || 0 }],
                  });
                  setWrkName('');
                  setWrkSal('');
                }}
              >
                Add Worker
              </button>
              <span className="sp" />
              <input type="month" value={salMonth} onChange={(e) => setSalMonth(e.target.value)} />
            </div>

            {S.wrk.length > 0 && (
              <>
                <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <select value={payWrk || S.wrk[0].id} onChange={(e) => setPayWrk(e.target.value)}>
                    {S.wrk.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.n}
                      </option>
                    ))}
                  </select>
                  <select value={payType} onChange={(e) => setPayType(e.target.value)}>
                    <option>Salary</option>
                    <option>Advance</option>
                    <option>Bonus</option>
                  </select>
                  <input type="number" placeholder="Amount" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} />
                  <select value={payAcc} onChange={(e) => setPayAcc(e.target.value)}>
                    <option value="">Cash in hand</option>
                    {S.acc.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="wbtn primary sm"
                    onClick={() => {
                      const a = Number(payAmt) || 0;
                      if (a <= 0) return;
                      void saveState({
                        ...S,
                        sal: [
                          ...S.sal,
                          { id: uid(), d: today, w: payWrk || S.wrk[0].id, t: payType, amt: a, acc: payAcc },
                        ],
                      });
                      setPayAmt('');
                    }}
                  >
                    Pay
                  </button>
                </div>

                <div style={{ background: cardBg, border: `1px solid ${line}`, borderRadius: 10, padding: 12 }}>
                  <table className="r-tbl">
                    <thead>
                      <tr>
                        <th>Worker</th>
                        <th className="n">Salary</th>
                        <th className="n">Paid ({salMonth})</th>
                        <th className="n">Remaining</th>
                      </tr>
                    </thead>
                    <tbody>
                      {S.wrk.map((w) => {
                        const paid = S.sal
                          .filter((x) => x.w === w.id && x.d.slice(0, 7) === salMonth)
                          .reduce((s, x) => s + x.amt, 0);
                        return (
                          <tr key={w.id}>
                            <td>{w.n}</td>
                            <td className="n">{N(w.s)}</td>
                            <td className="n">{N(paid)}</td>
                            <td className={`n ${w.s - paid > 0 ? 'neg' : 'pos'}`}>{N(w.s - paid)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
