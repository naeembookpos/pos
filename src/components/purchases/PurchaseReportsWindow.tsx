import React, { useEffect, useMemo, useState } from 'react';
import { usePos } from '../../context/PosContext';
import { MONTHS, PR_TITLES, STORE } from '../../constants/storeConfig';
import type { PosWindow, Purchase } from '../../types/pos';
import { esc, fmtDate, fmtM, fmtN, fmtQty, round2, toNum, todayISO } from '../../utils/format';
import { oldItemNamesMap, oldPurchase } from '../../utils/billTemplates';
import { printHTML } from '../../utils/printEngine';
import { buildReportHtml, downloadCsv } from '../../utils/reportExport';

export interface PurchaseReportsProps {
  reportIdx?: number;
}

interface FlatPLine {
  p: Purchase;
  s: number;
  date: string;
  no: number;
  supplier: string;
  supplierKey: string;
  invoiceNo: string;
  isReturn: boolean;
  code: number;
  name: string;
  brand: string;
  category: string;
  qty: number;
  bon: number;
  rate: number;
  discPct: number;
  gross: number;
  discAmt: number;
  net: number;
  landed: number;
  rp: number;
  saleRate: number;
  freight: number;
  staxAmt: number;
}

export const PurchaseReportsWindow: React.FC<{
  win: PosWindow;
  props?: PurchaseReportsProps;
}> = ({ win, props }) => {
  const { purchases, suppliers, items, itemByCode, lists, registerWinHandlers, curName, prn } = usePos();
  const t = todayISO();

  const [repIdx, setRepIdx] = useState<number>(props?.reportIdx ?? 0);

  useEffect(() => {
    registerWinHandlers(win.id, {
      api: {
        setNo: (no: number) => setRepIdx(Math.max(0, (Number(no) || 1) - 1)),
      },
    });
  }, [win.id, registerWinHandlers]);
  const [from, setFrom] = useState(t.slice(0, 8) + '01');
  const [to, setTo] = useState(t);
  const [type, setType] = useState<'all' | 'p' | 'r'>('all');
  const [supKey, setSupKey] = useState('');
  const [brand, setBrand] = useState('');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');

  const allPurchases = useMemo(() => {
    const names = oldItemNamesMap(items, suppliers);
    const oldList: Purchase[] = [];
    suppliers.forEach((s) => {
      (s.history || []).forEach((h) => {
        if (h[1] === 'E' || h[1] === 'F') {
          oldList.push(oldPurchase(s, h, names));
        }
      });
    });
    return [...purchases, ...oldList];
  }, [purchases, suppliers, items]);

  const flatLines = useMemo<FlatPLine[]>(() => {
    const out: FlatPLine[] = [];
    const term = q.trim().toLowerCase();
    allPurchases.forEach((p) => {
      const dt = p.invoiceDate || p.date;
      if (from && dt < from) return;
      if (to && dt > to) return;
      if (type === 'p' && p.isReturn) return;
      if (type === 'r' && !p.isReturn) return;
      if (supKey && p.supplierKey !== supKey) return;

      const nv = p.netValue != null ? +p.netValue : p.lines.reduce((s, l) => s + (+l.net || 0), 0);
      const factor = nv ? (+p.net || 0) / nv : 1;
      const sign = p.isReturn ? -1 : 1;

      p.lines.forEach((ln) => {
        const it = itemByCode(ln.code);
        const br = it?.company || '';
        const ct = it?.category || '';
        if (brand && br !== brand) return;
        if (cat && ct !== cat) return;
        const name = ln.name || it?.itemName || '';
        if (term && !`${ln.code} ${name} ${p.supplier} ${p.invoiceNo || ''} ${p.no}`.toLowerCase().includes(term)) {
          return;
        }
        const qty = +ln.qty || 0;
        const rate = +ln.rate || 0;
        const net = +ln.net || 0;
        const rp = it ? toNum(it.rp) || 0 : 0;
        const saleRate = it ? toNum(it.tp) || rp : 0;
        out.push({
          p,
          s: sign,
          date: dt,
          no: p.no,
          supplier: p.supplier,
          supplierKey: p.supplierKey,
          invoiceNo: p.invoiceNo || '',
          isReturn: !!p.isReturn,
          code: +ln.code,
          name,
          brand: br,
          category: ct,
          qty,
          bon: +(ln.bon ?? 0),
          rate,
          discPct: +ln.disc || 0,
          gross: qty * rate,
          discAmt: +(ln.discAmt ?? 0),
          net,
          landed: net * factor,
          rp,
          saleRate,
          freight: +(p.freight ?? 0),
          staxAmt: +(p.staxAmt ?? 0),
        });
      });
    });
    return out;
  }, [allPurchases, from, to, type, supKey, brand, cat, q, itemByCode]);

  const built = useMemo(() => {
    const title = PR_TITLES[repIdx] || PR_TITLES[0];
    let cols: { k: string; h: string; n?: boolean; money?: boolean }[] = [];
    let rows: Record<string, unknown>[] = [];

    const periodLabel = (d: string, mode: 'day' | 'month' | 'year') => {
      if (mode === 'day') return fmtDate(d, '/');
      if (mode === 'month') {
        const m = Number(d.slice(5, 7)) - 1;
        return `${MONTHS[m]?.slice(0, 3) || d.slice(5, 7)} ${d.slice(0, 4)}`;
      }
      return d.slice(0, 4);
    };

    if (repIdx === 0 || repIdx === 4 || repIdx === 9) {
      // 0: Purchase Register, 4: Date-wise, 9: Invoice-wise
      cols = [
        { k: 'date', h: 'Date' },
        { k: 'no', h: 'Pur#' },
        { k: 'type', h: 'Type' },
        { k: 'supplier', h: 'Supplier' },
        { k: 'inv', h: 'Invoice#' },
        { k: 'qty', h: 'Qty', n: true },
        { k: 'gross', h: 'Gross', n: true, money: true },
        { k: 'disc', h: 'Disc', n: true, money: true },
        { k: 'net', h: 'Net Amount', n: true, money: true },
      ];
      const map = new Map<string, { p: Purchase; qty: number; gross: number; disc: number; net: number }>();
      flatLines.forEach((r) => {
        const key = `${r.p.old ? 'o' : 'n'}-${r.no}-${r.supplierKey}`;
        const g = map.get(key) || { p: r.p, qty: 0, gross: 0, disc: 0, net: 0 };
        g.qty += r.s * r.qty;
        g.gross += r.s * r.gross;
        g.disc += r.s * r.discAmt;
        g.net += r.s * r.net;
        map.set(key, g);
      });
      rows = Array.from(map.values())
        .sort((a, b) => a.p.date.localeCompare(b.p.date) || a.p.no - b.p.no)
        .map((g) => ({
          date: fmtDate(g.p.date, '/'),
          no: g.p.no,
          type: g.p.isReturn ? 'Return' : 'Purchase',
          supplier: g.p.supplier,
          inv: g.p.invoiceNo || '',
          qty: round2(g.qty),
          gross: round2(g.gross),
          disc: round2(g.disc),
          net: round2(g.p.isReturn ? -g.p.net : g.p.net),
        }));
    } else if (repIdx === 1 || repIdx === 2 || repIdx === 3) {
      // 1: Daily, 2: Monthly, 3: Yearly
      const per = repIdx === 1 ? 'day' : repIdx === 2 ? 'month' : 'year';
      cols = [
        { k: 'period', h: per === 'day' ? 'Date' : per === 'month' ? 'Month' : 'Year' },
        { k: 'bills', h: 'Bills', n: true },
        { k: 'qty', h: 'Qty', n: true },
        { k: 'gross', h: 'Gross', n: true, money: true },
        { k: 'disc', h: 'Disc', n: true, money: true },
        { k: 'net', h: 'Net Purchase', n: true, money: true },
      ];
      const map = new Map<string, { pk: string; bills: Set<string>; qty: number; gross: number; disc: number; net: number }>();
      flatLines.forEach((r) => {
        const pk = per === 'day' ? r.date : per === 'month' ? r.date.slice(0, 7) : r.date.slice(0, 4);
        const g = map.get(pk) || { pk, bills: new Set(), qty: 0, gross: 0, disc: 0, net: 0 };
        g.bills.add(`${r.supplierKey}-${r.no}`);
        g.qty += r.s * r.qty;
        g.gross += r.s * r.gross;
        g.disc += r.s * r.discAmt;
        g.net += r.s * r.landed;
        map.set(pk, g);
      });
      rows = Array.from(map.values())
        .sort((a, b) => a.pk.localeCompare(b.pk))
        .map((g) => ({
          period: periodLabel(g.pk, per),
          bills: g.bills.size,
          qty: round2(g.qty),
          gross: round2(g.gross),
          disc: round2(g.disc),
          net: round2(g.net),
        }));
    } else if (repIdx === 5 || repIdx === 7 || repIdx === 8) {
      // 5: Supplier-wise, 7: Brand-wise, 8: Category-wise
      const keyFn =
        repIdx === 5
          ? (r: FlatPLine) => r.supplier || '(Unknown)'
          : repIdx === 7
            ? (r: FlatPLine) => r.brand || '(No Brand)'
            : (r: FlatPLine) => r.category || '(No Category)';
      cols = [
        { k: 'group', h: repIdx === 5 ? 'Supplier' : repIdx === 7 ? 'Brand / Company' : 'Category' },
        { k: 'bills', h: 'Bills', n: true },
        { k: 'qty', h: 'Qty', n: true },
        { k: 'bon', h: 'Bonus', n: true },
        { k: 'gross', h: 'Gross', n: true, money: true },
        { k: 'disc', h: 'Disc', n: true, money: true },
        { k: 'net', h: 'Net Amount', n: true, money: true },
      ];
      const map = new Map<string, { bills: Set<string>; qty: number; bon: number; gross: number; disc: number; net: number }>();
      flatLines.forEach((r) => {
        const k = keyFn(r);
        const g = map.get(k) || { bills: new Set(), qty: 0, bon: 0, gross: 0, disc: 0, net: 0 };
        g.bills.add(`${r.supplierKey}-${r.no}`);
        g.qty += r.s * r.qty;
        g.bon += r.s * r.bon;
        g.gross += r.s * r.gross;
        g.disc += r.s * r.discAmt;
        g.net += r.s * r.landed;
        map.set(k, g);
      });
      rows = Array.from(map.entries())
        .sort((a, b) => b[1].net - a[1].net)
        .map(([k, g]) => ({
          group: k,
          bills: g.bills.size,
          qty: round2(g.qty),
          bon: round2(g.bon),
          gross: round2(g.gross),
          disc: round2(g.disc),
          net: round2(g.net),
        }));
    } else if (repIdx === 6 || repIdx === 10 || repIdx === 11 || repIdx === 12) {
      // 6: Product-wise, 10: Item-wise Purchase Cost, 11: Average Purchase Price, 12: Last Purchase Price
      cols = [
        { k: 'code', h: 'Code' },
        { k: 'name', h: 'Item Name' },
        { k: 'brand', h: 'Brand' },
        { k: 'qty', h: 'Qty', n: true },
        { k: 'avgRate', h: 'Avg Cost', n: true, money: true },
        { k: 'lastRate', h: 'Last Rate', n: true, money: true },
        { k: 'net', h: 'Net Cost', n: true, money: true },
      ];
      const map = new Map<
        number,
        { code: number; name: string; brand: string; qty: number; bon: number; net: number; lastDate: string; lastRate: number }
      >();
      flatLines.forEach((r) => {
        const g = map.get(r.code) || {
          code: r.code,
          name: r.name,
          brand: r.brand,
          qty: 0,
          bon: 0,
          net: 0,
          lastDate: '',
          lastRate: 0,
        };
        g.qty += r.s * r.qty;
        g.bon += r.s * r.bon;
        g.net += r.s * r.landed;
        if (!r.isReturn && r.date >= g.lastDate) {
          g.lastDate = r.date;
          g.lastRate = r.rate;
        }
        map.set(r.code, g);
      });
      rows = Array.from(map.values())
        .sort((a, b) => b.net - a.net)
        .map((g) => ({
          code: g.code,
          name: g.name,
          brand: g.brand,
          qty: round2(g.qty),
          avgRate: g.qty + g.bon > 0 ? round2(g.net / (g.qty + g.bon)) : 0,
          lastRate: round2(g.lastRate),
          net: round2(g.net),
        }));
    } else if (repIdx === 13) {
      // 13: Supplier Price Comparison
      cols = [
        { k: 'code', h: 'Code' },
        { k: 'name', h: 'Item Name' },
        { k: 'supplier', h: 'Supplier' },
        { k: 'qty', h: 'Qty', n: true },
        { k: 'rate', h: 'Rate', n: true, money: true },
        { k: 'disc', h: 'Disc%', n: true, money: true },
        { k: 'effCost', h: 'Net/Unit', n: true, money: true },
      ];
      const map = new Map<string, { code: number; name: string; supplier: string; qty: number; net: number; rate: number; disc: number }>();
      flatLines
        .filter((r) => !r.isReturn)
        .forEach((r) => {
          const k = `${r.code}|${r.supplierKey}`;
          const g = map.get(k) || { code: r.code, name: r.name, supplier: r.supplier, qty: 0, net: 0, rate: r.rate, disc: r.discPct };
          g.qty += r.qty;
          g.net += r.net;
          g.rate = r.rate;
          g.disc = r.discPct;
          map.set(k, g);
        });
      rows = Array.from(map.values())
        .sort((a, b) => a.name.localeCompare(b.name) || a.net / (a.qty || 1) - b.net / (b.qty || 1))
        .map((g) => ({
          code: g.code,
          name: g.name,
          supplier: g.supplier,
          qty: round2(g.qty),
          rate: round2(g.rate),
          disc: round2(g.disc),
          effCost: g.qty > 0 ? round2(g.net / g.qty) : 0,
        }));
    } else if (repIdx === 14 || repIdx === 15 || repIdx === 16) {
      // 14: Purchase Tax, 15: Additional Charges (Freight), 16: Purchase Discount
      cols = [
        { k: 'date', h: 'Date' },
        { k: 'no', h: 'Pur#' },
        { k: 'supplier', h: 'Supplier' },
        { k: 'gross', h: 'Gross', n: true, money: true },
        { k: 'disc', h: 'Discount', n: true, money: true },
        { k: 'freight', h: 'Freight', n: true, money: true },
        { k: 'stax', h: 'Tax', n: true, money: true },
        { k: 'net', h: 'Net Bill', n: true, money: true },
      ];
      const map = new Map<string, Purchase>();
      flatLines.forEach((r) => map.set(`${r.p.old ? 'o' : 'n'}-${r.no}-${r.supplierKey}`, r.p));
      rows = Array.from(map.values())
        .filter((p) => {
          if (repIdx === 14) return (p.staxAmt || 0) !== 0;
          if (repIdx === 15) return (p.freight || 0) !== 0;
          return (p.lineDisc || 0) + (p.lessAmt || 0) !== 0;
        })
        .map((p) => ({
          date: fmtDate(p.date, '/'),
          no: p.no,
          supplier: p.supplier,
          gross: round2(p.gross || 0),
          disc: round2((p.lineDisc || 0) + (p.lessAmt || 0)),
          freight: round2(p.freight || 0),
          stax: round2(p.staxAmt || 0),
          net: round2(p.isReturn ? -p.net : p.net),
        }));
    } else {
      // 17: Purchase vs Sale Price, 18: Item-wise Profit Margin
      cols = [
        { k: 'code', h: 'Code' },
        { k: 'name', h: 'Item Name' },
        { k: 'qty', h: 'Pur Qty', n: true },
        { k: 'purCost', h: 'Avg Pur Cost', n: true, money: true },
        { k: 'salePrice', h: 'Sale Price', n: true, money: true },
        { k: 'margin', h: 'Margin/Unit', n: true, money: true },
        { k: 'marginPct', h: 'Margin%', n: true, money: true },
      ];
      const map = new Map<number, { code: number; name: string; qty: number; net: number; salePrice: number }>();
      flatLines
        .filter((r) => !r.isReturn)
        .forEach((r) => {
          const g = map.get(r.code) || { code: r.code, name: r.name, qty: 0, net: 0, salePrice: r.saleRate };
          g.qty += r.qty + r.bon;
          g.net += r.landed;
          map.set(r.code, g);
        });
      rows = Array.from(map.values())
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((g) => {
          const avgCost = g.qty > 0 ? round2(g.net / g.qty) : 0;
          const margin = round2(g.salePrice - avgCost);
          const marginPct = g.salePrice > 0 ? round2((margin / g.salePrice) * 100) : 0;
          return {
            code: g.code,
            name: g.name,
            qty: round2(g.qty),
            purCost: avgCost,
            salePrice: round2(g.salePrice),
            margin,
            marginPct,
          };
        });
    }

    return { title, cols, rows };
  }, [repIdx, flatLines]);

  const handlePrint = () => {
    const theadHtml =
      '<tr>' + built.cols.map((c) => `<th${c.n ? ' class="n"' : ''}>${esc(c.h)}</th>`).join('') + '</tr>';
    const tbodyHtml = built.rows
      .map(
        (r) =>
          '<tr>' +
          built.cols
            .map((c) => {
              const v = r[c.k];
              const s = c.money ? fmtM(v as number) : c.n ? fmtQty(Number(v || 0)) : String(v ?? '');
              return `<td${c.n ? ' class="n"' : ''}>${esc(s)}</td>`;
            })
            .join('') +
          '</tr>',
      )
      .join('');
    const html = buildReportHtml({
      title: built.title,
      heading: built.title,
      subline: `From ${fmtDate(from, '/')} to ${fmtDate(to, '/')} · Rows: ${built.rows.length} · Printed by ${curName()}`,
      theadHtml,
      tbodyHtml,
      landscape: built.cols.length > 7,
    });
    void printHTML(html, 'report', prn);
  };

  const handleCsv = () => {
    const out: unknown[][] = [
      [STORE.name],
      [built.title],
      [`From ${from} to ${to}`],
      [],
      built.cols.map((c) => c.h),
      ...built.rows.map((r) => built.cols.map((c) => r[c.k])),
    ];
    downloadCsv(`Purchase_Report_${repIdx + 1}_${todayISO()}.csv`, out);
  };

  return (
    <div className="ilist">
      <div className="il-bar">
        <label>
          Report{' '}
          <select value={repIdx} onChange={(e) => setRepIdx(Number(e.target.value))}>
            {PR_TITLES.map((tName, idx) => (
              <option key={idx} value={idx}>
                {idx + 1}. {tName}
              </option>
            ))}
          </select>
        </label>
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <select value={type} onChange={(e) => setType(e.target.value as 'all' | 'p' | 'r')}>
          <option value="all">Purchase &amp; Returns</option>
          <option value="p">Purchase Only</option>
          <option value="r">Returns Only</option>
        </select>
        <span className="sp" />
        <button type="button" className="wbtn sm" onClick={handlePrint}>
          Print
        </button>
        <button type="button" className="wbtn sm" onClick={handleCsv}>
          Export CSV
        </button>
      </div>

      <div className="il-bar r-f">
        <select value={supKey} onChange={(e) => setSupKey(e.target.value)}>
          <option value="">All Suppliers</option>
          {suppliers
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((s) => (
              <option key={s.key} value={s.key}>
                {s.name}
              </option>
            ))}
        </select>
        <select value={brand} onChange={(e) => setBrand(e.target.value)}>
          <option value="">All Brands</option>
          {lists.company.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        <select value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">All Categories</option>
          {lists.category.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          type="search"
          className="il-q"
          placeholder="Search code, item, supplier, invoice#"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      <div className="r-head">
        <b className="r-title">{built.title}</b>
        <span className="r-note">
          {fmtDate(from, '/')} – {fmtDate(to, '/')} · {built.rows.length} rows
        </span>
      </div>

      <div className="il-wrap">
        <table className="r-tbl">
          <thead>
            <tr>
              {built.cols.map((c) => (
                <th key={c.k} className={c.n ? 'n' : ''}>
                  {c.h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {built.rows.length === 0 ? (
              <tr className="empty">
                <td colSpan={built.cols.length}>No purchase records match filters.</td>
              </tr>
            ) : (
              built.rows.map((r, i) => (
                <tr key={i}>
                  {built.cols.map((c) => {
                    const v = r[c.k];
                    const s = c.money ? fmtM(v as number) : c.n ? fmtQty(Number(v || 0)) : String(v ?? '');
                    return (
                      <td key={c.k} className={c.n ? 'n' : ''}>
                        {s}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
