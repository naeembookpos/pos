import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LOGO_DATA_URL } from '../../assets/embedded';
import { R_REPORT, R_STOCK } from '../../constants/permissions';
import { MONTHS, STORE } from '../../constants/storeConfig';
import { usePos } from '../../context/PosContext';
import { usePosActions } from '../../hooks/usePosActions';
import { fmt0, fmtDate, fmtK, isoOf, pad2, round2, todayISO, toNum } from '../../utils/format';
import { billCost, costOf } from '../../utils/posCalculations';

const PIE_COLORS = ['#0b2a6b', '#1e40af', '#2563eb', '#60a5fa', '#93c5fd', '#bfdbfe'];
const PIE_TEXT = ['#fff', '#fff', '#fff', '#191919', '#191919', '#191919'];

const DI = {
  basket: (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 10h18l-2 10H5L3 10z" /><path d="M8 10l4-6 4 6" /><path d="M9 14h6" />
    </svg>
  ),
  profit: (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 2h9l5 5v15H6z" /><path d="M15 2v5h5" /><path d="M9 17l3-3 2 2 3-4" />
    </svg>
  ),
  cart: (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="20" r="1.5" /><circle cx="18" cy="20" r="1.5" /><path d="M2 3h3l3 12h11l2-8H6.5" />
    </svg>
  ),
  ret: (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 14L4 9l5-5" /><path d="M4 9h11a5 5 0 010 10h-3" />
    </svg>
  ),
  money: (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="3" />
    </svg>
  ),
  users: (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="9" cy="8" r="4" /><path d="M2 21c0-4 3-7 7-7s7 3 7 7" /><path d="M17 4a4 4 0 010 8M22 21c0-3-2-5-4-6" />
    </svg>
  ),
  receipt: (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 2h12v20l-3-2-3 2-3-2-3 2z" /><path d="M9 7h6M9 11h6M9 15h4" />
    </svg>
  ),
  refresh: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M20 11a8 8 0 10-2.3 5.7" /><path d="M20 4v7h-7" />
    </svg>
  ),
  open: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M14 4h6v6" /><path d="M20 4l-8 8" /><path d="M10 20H4v-6" /><path d="M4 20l8-8" />
    </svg>
  ),
};

function niceStep(raw: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

export const Dashboard: React.FC = () => {
  const {
    dataReady,
    items,
    bills,
    purchases,
    suppliers,
    customers,
    itemMap,
    stockOf,
    supBalance,
    custBalance,
    can,
    canAny,
    toast,
    bumpRefresh,
    refreshTick,
  } = usePos();
  const { dispatchAction } = usePosActions();

  const [dashMode, setDashMode] = useState<'day' | 'month'>('day');
  const [todayText, setTodayText] = useState('');
  const [plotSize, setPlotSize] = useState({ w: 0, h: 0 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const plotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updateDate = () => {
      const d = new Date();
      setTodayText(pad2(d.getDate()) + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear());
    };
    updateDate();
    const t = window.setInterval(updateDate, 60000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const measure = () => {
      if (plotRef.current) {
        setPlotSize({ w: plotRef.current.clientWidth, h: plotRef.current.clientHeight });
      }
    };
    measure();
    const t = window.setTimeout(measure, 80);
    let rt = 0;
    const onResize = () => {
      window.clearTimeout(rt);
      rt = window.setTimeout(measure, 150);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(rt);
      window.removeEventListener('resize', onResize);
    };
  }, [dataReady, refreshTick]);

  const metrics = useMemo(() => {
    const today = todayISO();
    const year = today.slice(0, 4);
    const month = today.slice(0, 7);

    const sum = (pred: (b: (typeof bills)[number]) => boolean) => {
      let sales = 0;
      let cost = 0;
      bills.forEach((b) => {
        if (!pred(b)) return;
        const s = b.isReturn ? -1 : 1;
        sales += s * (+b.net || 0);
        cost += s * billCost(b, itemMap);
      });
      return { sales, profit: sales - cost };
    };

    const yr = sum((b) => b.date.slice(0, 4) === year);
    const td = sum((b) => b.date === today);
    const billsTodayCount = bills.filter((b) => b.date === today).length;
    const pm = purchases.filter((p) => (p.invoiceDate || p.date).slice(0, 7) === month);
    const pCount = pm.filter((p) => !p.isReturn).length;
    const rCount = pm.filter((p) => p.isReturn).length;
    const pAmt = pm.reduce((a, p) => a + (p.isReturn ? -1 : 1) * (+p.net || 0), 0);
    const payable = suppliers.reduce((a, s) => {
      const b = supBalance(s.key);
      return a + (b < 0 ? -b : 0);
    }, 0);
    const receivable = customers.reduce((a, c) => {
      const b = custBalance(c.name);
      return a + (b > 0 ? b : 0);
    }, 0);

    let inStock = 0;
    let low = 0;
    let value = 0;
    items.forEach((it) => {
      if (it.flags && it.flags.nonInventory) return;
      const bal = stockOf(it.code);
      const lvl = toNum(it.stockLevel);
      value += bal * costOf(it);
      if (bal > 0 && (lvl === null || bal >= lvl)) inStock++;
      else low++;
    });

    // Top selling items this year
    const tm = new Map<number, { name: string; v: number }>();
    bills.forEach((b) => {
      if (b.date.slice(0, 4) !== year) return;
      const ls = b.lines.reduce((a, l) => a + (+l.net || 0), 0);
      const f = ls ? (+b.net || 0) / ls : 1;
      const s = b.isReturn ? -1 : 1;
      b.lines.forEach((l) => {
        const k = +l.code;
        if (!tm.has(k)) {
          tm.set(k, { name: (itemMap.get(k) || {}).itemName || l.name || String(k), v: 0 });
        }
        tm.get(k)!.v += s * (+l.net || 0) * f;
      });
    });
    const ranked = Array.from(tm.values())
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v);
    const pie = ranked
      .slice(0, 6)
      .map((x, i) => ({ label: x.name, v: x.v, color: PIE_COLORS[i], text: PIE_TEXT[i] }));
    const rest = ranked.slice(6).reduce((a, x) => a + x.v, 0);
    if (rest > 0) pie.push({ label: 'Others', v: rest, color: '#9c9c9c', text: '#191919' });

    return {
      today,
      year,
      yr,
      td,
      billsTodayCount,
      pCount,
      rCount,
      pAmt,
      payable,
      receivable,
      inStock,
      low,
      value,
      pie,
    };
  }, [bills, purchases, suppliers, customers, items, itemMap, stockOf, supBalance, custBalance, refreshTick]);

  const series = useMemo(() => {
    const now = new Date();
    const pts: { key: string; label: string; long: string; v: number }[] = [];
    const prev: string[] = [];
    if (dashMode === 'day') {
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        pts.push({
          key: isoOf(d),
          label: d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3),
          long: fmtDate(isoOf(d), '/'),
          v: 0,
        });
        prev.push(isoOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i - 30)));
      }
    } else {
      for (let i = 11; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        pts.push({
          key: isoOf(d).slice(0, 7),
          label: MONTHS[d.getMonth()].slice(0, 3) + " '" + String(d.getFullYear()).slice(2),
          long: MONTHS[d.getMonth()] + ' ' + d.getFullYear(),
          v: 0,
        });
        prev.push(isoOf(new Date(now.getFullYear(), now.getMonth() - i - 12, 1)).slice(0, 7));
      }
    }
    const cur = new Map(pts.map((p) => [p.key, 0]));
    const old = new Map(prev.map((k) => [k, 0]));
    bills.forEach((b) => {
      const k = dashMode === 'day' ? b.date : b.date.slice(0, 7);
      const v = (b.isReturn ? -1 : 1) * (+b.net || 0);
      if (cur.has(k)) cur.set(k, (cur.get(k) || 0) + v);
      else if (old.has(k)) old.set(k, (old.get(k) || 0) + v);
    });
    pts.forEach((p) => {
      p.v = round2(cur.get(p.key) || 0);
    });
    const total = pts.reduce((a, p) => a + p.v, 0);
    const before = Array.from(old.values()).reduce((a, v) => a + v, 0);
    return { pts, total, before };
  }, [bills, dashMode, refreshTick]);

  const dSales = can(R_REPORT);
  const dProfit = can('sales.rpt.pls_date_to_date');
  const dPurch = canAny([
    'purchases.rpt.date_wise_purchase_summary',
    'purchases.rpt.supplier_wise_purchase_summary',
  ]);
  const dPay = can('purchases.rpt.supplier_balances');
  const dStock = canAny([
    'inventory.qry.total_stock_value',
    'inventory.rpt.stock_position_with_values',
  ]);
  const dCust = can('sales.rpt.customer_balances');
  const dChart = canAny([R_REPORT, 'sales.rpt.date_wise_sale_summary']);
  const dTop = canAny([R_REPORT, 'sales.rpt.maximum_sold_item']);

  const openPanel = (which: 'sales' | 'purch' | 'stock' | 'cust' | 'top') => {
    const permMap: Record<string, string | string[]> = {
      sales: 'sales.rpt.sale_bill_summary',
      purch: 'purchases.rpt.date_wise_purchase_summary',
      stock: R_STOCK,
      cust: R_REPORT,
      top: 'purchases.rpt.item_purchase_detail',
    };
    if (!canAny(permMap[which])) {
      toast('You do not have the right to open this report.', true);
      return;
    }
    if (which === 'sales') dispatchAction('openHistory', 'all');
    else if (which === 'purch') dispatchAction('openPurchaseReport', 1);
    else if (which === 'stock') dispatchAction('openStockPosition', { mode: 'all' });
    else if (which === 'cust') dispatchAction('openHistory', 'trade');
    else if (which === 'top') dispatchAction('openPurchaseReport', 19);
  };

  const renderStat = (
    ic: React.ReactNode,
    cls: string,
    label: string,
    v: string,
    neg?: boolean
  ) => (
    <div className="stat">
      <div className={'ic ' + cls}>{ic}</div>
      <div style={{ minWidth: 0 }}>
        <div className="lb">{label}</div>
        <div className={'vl' + (neg ? ' neg' : '')} title={v}>
          {v}
        </div>
      </div>
    </div>
  );

  const renderHead = (
    title: string,
    sub: React.ReactNode,
    openKey?: 'sales' | 'purch' | 'stock' | 'cust' | 'top'
  ) => (
    <div className="card-h">
      <h3>{title}</h3>
      {sub}
      <div className="acts">
        <button type="button" title="Refresh" onClick={bumpRefresh}>
          {DI.refresh}
        </button>
        {openKey && (
          <button type="button" title="Open" onClick={() => openPanel(openKey)}>
            {DI.open}
          </button>
        )}
      </div>
    </div>
  );

  const renderGauge = () => {
    const cx = 100;
    const cy = 100;
    const r = 78;
    const tot = metrics.inStock + metrics.low;
    const pt = (a: number) =>
      (cx - r * Math.cos(a)).toFixed(2) + ' ' + (cy - r * Math.sin(a)).toFixed(2);
    const arc = (a0: number, a1: number, col: string) => (
      <path
        key={col + a0}
        d={`M${pt(a0)} A${r} ${r} 0 0 1 ${pt(a1)}`}
        fill="none"
        stroke={col}
        strokeWidth="24"
      />
    );
    const segs: React.ReactNode[] = [];
    if (!tot) {
      segs.push(arc(0, Math.PI, '#e6e6ee'));
    } else {
      const f = metrics.inStock / tot;
      const gap = 0.02;
      if (metrics.inStock) {
        segs.push(arc(0, Math.max(0, f * Math.PI - (metrics.low ? gap : 0)), '#1d4ed8'));
      }
      if (metrics.low) {
        segs.push(arc(Math.min(Math.PI, f * Math.PI + (metrics.inStock ? gap : 0)), Math.PI, '#93c5fd'));
      }
    }
    return (
      <div className="gauge">
        <svg viewBox="0 0 200 112" role="img" aria-label="Stock">
          {segs}
          <text x="100" y="88" textAnchor="middle" fontSize="19" fontWeight="700" fill="#191919">
            {fmtK(metrics.value)}
          </text>
          <text x="100" y="105" textAnchor="middle" fontSize="11" fill="#666">
            Stock Value (Rs)
          </text>
        </svg>
        <div className="legend">
          <span>
            <span className="sw" style={{ background: '#1d4ed8' }} />
            In Stock: {metrics.inStock} items
          </span>
          <span>
            <span className="sw" style={{ background: '#93c5fd' }} />
            Low / Out of Stock: {metrics.low} items
          </span>
        </div>
      </div>
    );
  };

  const renderPie = () => {
    const data = metrics.pie;
    const tot = data.reduce((a, d) => a + d.v, 0);
    const cx = 120;
    const cy = 120;
    const r = 110;
    let a0 = -Math.PI / 2;
    const paths: React.ReactNode[] = [];
    const labels: React.ReactNode[] = [];
    if (data.length === 1) {
      paths.push(
        <circle key="full" cx={cx} cy={cy} r={r} fill={data[0].color}>
          <title>{data[0].label}</title>
        </circle>
      );
      labels.push(
        <text
          key="lbl"
          x={cx}
          y={cy + 5}
          textAnchor="middle"
          fontSize="14"
          fontWeight="700"
          fill={data[0].text}
        >
          100%
        </text>
      );
    } else {
      data.forEach((d, idx) => {
        const frac = d.v / tot;
        const a1 = a0 + frac * 2 * Math.PI;
        const big = frac > 0.5 ? 1 : 0;
        const p = (a: number, rr: number) =>
          (cx + rr * Math.cos(a)).toFixed(2) + ' ' + (cy + rr * Math.sin(a)).toFixed(2);
        paths.push(
          <path
            key={idx}
            d={`M${cx} ${cy} L${p(a0, r)} A${r} ${r} 0 ${big} 1 ${p(a1, r)} Z`}
            fill={d.color}
            stroke="#fff"
            strokeWidth="2"
          >
            <title>
              {d.label}: {fmt0(d.v)} ({(frac * 100).toFixed(1)}%)
            </title>
          </path>
        );
        if (frac >= 0.06) {
          const am = (a0 + a1) / 2;
          labels.push(
            <text
              key={'t' + idx}
              x={(cx + r * 0.64 * Math.cos(am)).toFixed(1)}
              y={(cy + r * 0.64 * Math.sin(am) + 4).toFixed(1)}
              textAnchor="middle"
              fontSize="12"
              fontWeight="700"
              fill={d.text}
              pointerEvents="none"
            >
              {Math.round(frac * 100)}%
            </text>
          );
        }
        a0 = a1;
      });
    }
    return (
      <>
        <svg viewBox="0 0 240 240" role="img" aria-label="Top selling items">
          {paths}
          {labels}
        </svg>
        <div className="pie-legend">
          {data.map((d, idx) => (
            <div key={idx} title={d.label}>
              <span className="sw" style={{ background: d.color }} />
              <span className="nm">{d.label}</span>
              <span className="pc">
                {Math.round((d.v / tot) * 100)}% &middot; {fmt0(d.v)}
              </span>
            </div>
          ))}
        </div>
      </>
    );
  };

  const renderAreaChart = () => {
    const W = plotSize.w;
    const H = plotSize.h;
    const pts = series.pts;
    if (!W || !H || !pts.length) return null;
    const m = { l: 58, r: 16, t: 14, b: 26 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const n = pts.length;
    let max = Math.max(0, ...pts.map((p) => p.v));
    let min = Math.min(0, ...pts.map((p) => p.v));
    const step = niceStep((max - min) / 4 || 1000);
    max = Math.ceil(max / step) * step || step;
    min = Math.floor(min / step) * step;
    const x = (i: number) => m.l + (n < 2 ? iw / 2 : (i * iw) / (n - 1));
    const y = (v: number) => m.t + ((max - v) / (max - min)) * ih;

    const gridLines: React.ReactNode[] = [];
    for (let v = min; v <= max + step / 2; v += step) {
      gridLines.push(
        <React.Fragment key={'g' + v}>
          <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke="#ececf3" />
          <text x={m.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#666">
            {fmtK(v)}
          </text>
        </React.Fragment>
      );
    }
    const every = Math.max(1, Math.ceil(n / 8));
    const line = pts
      .map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1))
      .join(' ');
    const y0 = y(0).toFixed(1);
    const hv = hoverIdx !== null ? pts[hoverIdx] : null;
    const px = hoverIdx !== null ? x(hoverIdx) : 0;
    const py = hv ? y(hv.v) : 0;

    return (
      <>
        <svg
          width={W}
          height={H}
          role="img"
          aria-label="Sales chart"
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const idx = Math.max(
              0,
              Math.min(n - 1, Math.round(((e.clientX - r.left - m.l) / (iw || 1)) * (n - 1)))
            );
            setHoverIdx(idx);
          }}
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="dashGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#1d4ed8" stopOpacity=".28" />
              <stop offset="1" stopColor="#1d4ed8" stopOpacity="0" />
            </linearGradient>
          </defs>
          {gridLines}
          {pts.map((p, i) =>
            i % every === 0 ? (
              <text key={p.key} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="#666">
                {p.label}
              </text>
            ) : null
          )}
          <path
            d={`${line} L${x(n - 1).toFixed(1)} ${y0} L${x(0).toFixed(1)} ${y0} Z`}
            fill="url(#dashGrad)"
          />
          <path d={line} fill="none" stroke="#1d4ed8" strokeWidth="2" strokeLinejoin="round" />
          {hv && (
            <>
              <line y1={m.t} y2={H - m.b} x1={px} x2={px} stroke="#999" strokeDasharray="3 3" />
              <circle cx={px} cy={py} r="5" fill="#1d4ed8" stroke="#fff" strokeWidth="2" />
            </>
          )}
          <rect x={m.l} y={0} width={iw} height={H} fill="transparent" />
        </svg>
        {hv && (
          <div
            className="tip"
            style={{
              left: Math.max(60, Math.min(W - 60, px)) + 'px',
              top: py + 'px',
            }}
          >
            <b>{fmt0(hv.v)}</b>
            {hv.long}
          </div>
        )}
      </>
    );
  };

  const chg = series.before ? ((series.total - series.before) / Math.abs(series.before)) * 100 : null;
  const locked = <div className="empty-note">You do not have the right to see this.</div>;

  return (
    <section className="dash" id="dash">
      <header className="dh">
        <img className="dh-logo" id="logo" alt="New Naeem Book Depot logo" src={LOGO_DATA_URL} />
        <div className="dh-t">
          <h1 id="storeName">{STORE.name}</h1>
          <div className="dh-sub">
            <span id="storeAddr">{STORE.address}</span>
            {'   '}
            <span id="storePhone">Ph#: {STORE.phone}</span>
          </div>
        </div>
        <div className="dh-date" id="today">
          {todayText}
        </div>
      </header>
      <div className="dgrid" id="dgrid">
        {dataReady && (
          <>
            <div className="card">
              {renderHead('Sales Overview', null, dSales ? 'sales' : undefined)}
              {!dSales && !dProfit ? (
                locked
              ) : (
                <div className="stats">
                  {dSales && renderStat(DI.basket, 'c1', `Annual Sales (${metrics.year})`, fmt0(metrics.yr.sales))}
                  {dProfit && renderStat(DI.profit, 'c2', 'Annual Profit', fmt0(metrics.yr.profit), metrics.yr.profit < 0)}
                  {dSales && renderStat(DI.basket, 'c3', "Today's Sales", fmt0(metrics.td.sales))}
                  {dProfit && renderStat(DI.profit, 'c4', "Today's Profit", fmt0(metrics.td.profit), metrics.td.profit < 0)}
                </div>
              )}
            </div>

            <div className="card">
              {renderHead(
                'Purchase Overview',
                <span className="sub">this month</span>,
                can('purchases.rpt.date_wise_purchase_summary') ? 'purch' : undefined
              )}
              {!dPurch && !dPay ? (
                locked
              ) : (
                <div className="stats">
                  {dPurch && renderStat(DI.cart, 'c5', 'No. of Purchases', String(metrics.pCount))}
                  {dPay && renderStat(DI.money, 'c6', 'Payable to Suppliers', fmt0(metrics.payable))}
                  {dPurch && (
                    <>
                      {renderStat(DI.receipt, 'c3', 'Purchase Amount', fmt0(metrics.pAmt))}
                      {renderStat(DI.ret, 'c6', 'Returns', String(metrics.rCount))}
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="card">
              {renderHead('Stock', null, canAny(R_STOCK) ? 'stock' : undefined)}
              {dStock ? renderGauge() : locked}
            </div>

            <div className="card">
              {renderHead('Customers', null, dSales ? 'cust' : undefined)}
              <div className="stats" style={{ gridTemplateColumns: '1fr' }}>
                {dCust && renderStat(DI.users, 'c1', 'Receivable from Customers', fmt0(metrics.receivable))}
                {renderStat(DI.receipt, 'c3', 'Bills Today', String(metrics.billsTodayCount))}
              </div>
            </div>

            <div className="card chart-card">
              {renderHead(
                'Sales Statistics',
                !dChart ? null : (
                  <>
                    <span className="seg">
                      <button
                        type="button"
                        className={dashMode === 'day' ? 'on' : ''}
                        onClick={() => setDashMode('day')}
                      >
                        30 Days
                      </button>
                      <button
                        type="button"
                        className={dashMode === 'month' ? 'on' : ''}
                        onClick={() => setDashMode('month')}
                      >
                        12 Months
                      </button>
                    </span>
                    <span className="kpi">
                      <b>{fmt0(series.total)}</b>
                      {chg === null ? (
                        'no sales in the period before'
                      ) : (
                        <>
                          <span className={chg >= 0 ? 'up' : 'down'}>
                            {chg >= 0 ? '↗ ' : '↘ '}
                            {Math.abs(chg).toFixed(0)}% {chg >= 0 ? 'more' : 'less'}
                          </span>{' '}
                          than the {dashMode === 'day' ? '30 days' : '12 months'} before
                        </>
                      )}
                    </span>
                  </>
                ),
                dSales ? 'sales' : undefined
              )}
              {dChart ? (
                <div className="plot" id="dashPlot" ref={plotRef}>
                  {renderAreaChart()}
                </div>
              ) : (
                locked
              )}
            </div>

            <div className="card top-card">
              {renderHead(
                'Top Selling Items',
                <span className="sub">{metrics.year}, by sales value</span>,
                can('purchases.rpt.item_purchase_detail') ? 'top' : undefined
              )}
              <div className="pie-wrap">
                {!dTop ? (
                  locked
                ) : metrics.pie.length ? (
                  renderPie()
                ) : (
                  <div className="empty-note">
                    No sales yet this year.
                    <br />
                    Top items will show here after the first bills.
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
};
