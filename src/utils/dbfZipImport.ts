import { FIRST_ITEM_CODE } from '../constants/storeConfig';
import type {
  Bill,
  BillLine,
  Customer,
  Item,
  ItemSlab,
  ListsData,
  Purchase,
  Supplier,
} from '../types/pos';
import { cleanText, custKey, round2, sameText, toNum, todayISO } from './format';

export interface DbfField {
  name: string;
  type: string;
  len: number;
  off: number;
}

export function dbfRead(
  buf: ArrayBuffer,
  want: Set<string> | null = null,
  encOf: Record<string, string> = {},
): { fields: DbfField[]; recs: Record<string, unknown>[] } {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  if (buf.byteLength < 65) throw new Error('the file is too small to be a DBF table');
  const count = dv.getUint32(4, true);
  const hdrLen = dv.getUint16(8, true);
  const recLen = dv.getUint16(10, true);
  const dec0 = new TextDecoder('windows-1252');
  const decs: Record<string, TextDecoder> = {};
  Object.keys(encOf).forEach((k) => {
    try {
      decs[k] = new TextDecoder(encOf[k]);
    } catch {
      /* fallback windows-1252 */
    }
  });

  const fields: DbfField[] = [];
  let off = 1;
  for (let p = 32; p + 32 <= hdrLen && u8[p] !== 0x0d; p += 32) {
    let nm = '';
    for (let i = 0; i < 11 && u8[p + i]; i++) nm += String.fromCharCode(u8[p + i]);
    fields.push({ name: nm.trim().toUpperCase(), type: String.fromCharCode(u8[p + 11]), len: u8[p + 16], off });
    off += u8[p + 16];
  }
  if (!fields.length || off > recLen || hdrLen > buf.byteLength) {
    throw new Error('this is not a DBF table');
  }
  const use = fields.filter((f) => !want || want.has(f.name));
  const recs: Record<string, unknown>[] = [];
  for (let r = 0; r < count; r++) {
    const base = hdrLen + r * recLen;
    if (base + recLen > buf.byteLength) break;
    if (u8[base] === 0x2a) continue;
    const o: Record<string, unknown> = {};
    for (const f of use) {
      const s = base + f.off;
      if (f.type === 'C') {
        o[f.name] = (decs[f.name] || dec0).decode(u8.subarray(s, s + f.len)).replace(/\0/g, '').trim();
      } else if (f.type === 'N' || f.type === 'F') {
        const t = dec0.decode(u8.subarray(s, s + f.len)).trim();
        const n = t === '' ? NaN : Number(t);
        o[f.name] = Number.isFinite(n) ? n : null;
      } else if (f.type === 'L') {
        const c = String.fromCharCode(u8[s]);
        o[f.name] = 'TtYy'.includes(c) ? true : 'FfNn'.includes(c) ? false : null;
      } else if (f.type === 'D') {
        const t = dec0.decode(u8.subarray(s, s + 8));
        o[f.name] = /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}` : '';
      } else if (f.type === 'I') {
        o[f.name] = dv.getInt32(s, true);
      } else if (f.type === 'B') {
        o[f.name] = dv.getFloat64(s, true);
      } else if (f.type === 'Y') {
        o[f.name] = Number(dv.getBigInt64(s, true)) / 10000;
      }
    }
    recs.push(o);
  }
  return { fields, recs };
}

export interface ZipEntry {
  name: string;
  method: number;
  csize: number;
  lho: number;
}

export function zipList(buf: ArrayBuffer): ZipEntry[] {
  const dv = new DataView(buf);
  let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      e = i;
      break;
    }
  }
  if (e < 0) throw new Error('this is not a zip file');
  const n = dv.getUint16(e + 10, true);
  const list: ZipEntry[] = [];
  let p = dv.getUint32(e + 16, true);
  for (let k = 0; k < n && p + 46 <= buf.byteLength && dv.getUint32(p, true) === 0x02014b50; k++) {
    const nl = dv.getUint16(p + 28, true);
    const xl = dv.getUint16(p + 30, true);
    const cl = dv.getUint16(p + 32, true);
    list.push({
      name: new TextDecoder().decode(new Uint8Array(buf, p + 46, nl)),
      method: dv.getUint16(p + 10, true),
      csize: dv.getUint32(p + 20, true),
      lho: dv.getUint32(p + 42, true),
    });
    p += 46 + nl + xl + cl;
  }
  return list;
}

export async function zipRead(buf: ArrayBuffer, ent: ZipEntry): Promise<ArrayBuffer> {
  const dv = new DataView(buf);
  const p = ent.lho;
  const data = new Uint8Array(
    buf,
    p + 30 + dv.getUint16(p + 26, true) + dv.getUint16(p + 28, true),
    ent.csize,
  );
  if (ent.method === 0) return data.slice().buffer;
  if (ent.method !== 8 || typeof DecompressionStream !== 'function') {
    throw new Error('this zip cannot be opened here; unzip it and pick .DBF directly');
  }
  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
}

export const dbfPick = (o: Record<string, unknown>, names: string): string => {
  for (const n of names.split(' ')) {
    const v = String(o[n] == null ? '' : o[n]).trim();
    if (v) return v;
  }
  return '';
};

const ORIEL_BC = ['BARCODE', ...Array.from({ length: 10 }, (_, i) => `BARCODE${i + 1}`)];

export const ORIEL_ITEM_WANT = new Set([
  'NAME', 'ITEMID', 'PACK', 'RP', 'TP', 'WP', 'PP', 'LASTPP', 'NRV', 'PRINTRATE', 'RDISC', 'PURDISC',
  'WQTY1', 'WQTY2', 'WQTY3', 'WDIS1', 'WDIS2', 'WDIS3', 'QTY2', 'QTY3', 'QTY4', 'WP2', 'WP3', 'WP4',
  'RQTY2', 'RQTY3', 'RQTY4', 'RP2', 'RP3', 'RP4', 'RDISC2', 'RDISC3', 'RDISC4', 'CRTNQTY', 'SMCOMMPER',
  'COMPANY', 'GROUP', 'GENERIC', 'TYPE', 'SHELFNO', 'MINLVL', 'BARNAME', 'RATEONBAR', 'TITLEONBAR', 'EXPDTONBAR', 'ITEMNOTE',
  'EXPENSIVE', 'UNCOUNTABL', 'ASKRATE', 'ASKSERIAL', 'DISCONT', 'ACTIVE', 'NORETURN', 'NOTFORPUR', 'NOTFORSALE', 'STOPSALE', 'CONTROLLED',
  'CBAL', 'LSR', 'LSDIS', 'LASTPURNO', 'LASTPURDT', 'NAME2', 'ALTNAME',
  ...ORIEL_BC,
]);

export function orielToItem(o: Record<string, unknown>, assignedCode: number): Item {
  const ns = (v: unknown) =>
    v == null || !Number.isFinite(Number(v)) || Number(v) === 0
      ? ''
      : String(Math.round(Number(v) * 10000) / 10000);
  const tx = (v: unknown) => (v == null ? '' : String(v).trim());
  const bcs: string[] = [];
  const seen = new Set<string>();
  ORIEL_BC.forEach((k) => {
    const b = tx(o[k]);
    if (b && !seen.has(b.toLowerCase())) {
      seen.add(b.toLowerCase());
      bcs.push(b);
    }
  });
  const pad3 = (a: ItemSlab[]): ItemSlab[] => {
    const c = a.slice();
    while (c.length < 3) c.push({});
    return c.slice(0, 3);
  };
  const rpS: ItemSlab[] = [2, 3, 4]
    .map((i) => ({ qty: ns(o[`RQTY${i}`]), rate: ns(o[`RP${i}`]), disc: ns(o[`RDISC${i}`]) }))
    .filter((s) => s.qty || s.rate || s.disc);
  const tpS: ItemSlab[] = [2, 3, 4]
    .map((i) => ({ qty: ns(o[`QTY${i}`]), rate: ns(o[`WP${i}`]) }))
    .filter((s) => s.qty || s.rate);
  let wpDisc = '';
  const tdS: ItemSlab[] = [];
  [1, 2, 3].forEach((i) => {
    const q = Number(o[`WQTY${i}`]) || 0;
    const d = ns(o[`WDIS${i}`]);
    if (!d) return;
    if (q <= 1 && !wpDisc) wpDisc = d;
    else tdS.push({ qty: String(Math.max(q, 1)), disc: d });
  });

  return {
    code: assignedCode,
    itemName: tx(o.NAME),
    printDesc: '',
    company: tx(o.COMPANY),
    group: tx(o.GROUP),
    category: tx(o.GENERIC),
    type: tx(o.TYPE),
    packing: tx(o.PACK),
    stockLevel: ns(o.MINLVL),
    shelf: tx(o.SHELFNO) || 'NA',
    rp: ns(o.RP),
    discount: ns(o.RDISC),
    tp: ns(o.TP),
    tpDisc: ns(o.PURDISC),
    pp: ns(o.PP),
    cost: ns(o.NRV),
    wp: ns(o.WP),
    wpDisc,
    cartonQty: String(Number(o.CRTNQTY) > 0 ? Number(o.CRTNQTY) : 1),
    smComm: ns(o.SMCOMMPER),
    companyRate: ns(o.PRINTRATE),
    barcodes: bcs,
    barcodeQtys: bcs.map(() => ''),
    sticker: {
      price: !!o.RATEONBAR,
      title: !!o.TITLEONBAR,
      expiry: !!o.EXPDTONBAR,
      name: tx(o.BARNAME),
    },
    note: tx(o.ITEMNOTE),
    flags: {
      expensive: !!o.EXPENSIVE,
      nonInventory: !!o.UNCOUNTABL,
      manualRate: !!o.ASKRATE,
      askSerial: !!o.ASKSERIAL,
      discontinue: !!(o.DISCONT || o.ACTIVE === false),
      notReturnable: !!o.NORETURN,
      notPurchaseable: !!o.NOTFORPUR,
      notSaleable: !!(o.NOTFORSALE || o.STOPSALE),
      controlled: !!o.CONTROLLED,
    },
    ...(rpS.length ? { rpSlabs: pad3(rpS) } : {}),
    ...(tpS.length ? { tpSlabs: pad3(tpS) } : {}),
    ...(tdS.length ? { tdSlabs: pad3(tdS) } : {}),
    createdOn: todayISO(),
  };
}

export function orielToCustomer(o: Record<string, unknown>, key: string): Customer {
  return {
    key,
    name: dbfPick(o, 'NAME CNAME CUSTNAME TITLE').replace(/\s+/g, ' '),
    urduName: dbfPick(o, 'URNAME'),
    person: dbfPick(o, 'PTOC CONTACT PERSON'),
    address: dbfPick(o, 'ADRS1 ADDRESS ADDRESS1 ADD1'),
    address2: dbfPick(o, 'ADRS2 ADDRESS2 ADD2'),
    town: dbfPick(o, 'TOWN CITY'),
    custType: dbfPick(o, 'CUSTTYPE TYPE CTYPE'),
    tel: dbfPick(o, 'PHONE TEL PHONE1'),
    mobile: dbfPick(o, 'MOBILE CELL SMSID'),
    email: dbfPick(o, 'EMAIL'),
    ntn: dbfPick(o, 'NTN'),
    cnic: dbfPick(o, 'CNIC'),
    creditLimit: toNum(dbfPick(o, 'CRLIMIT LIMIT')) || '',
    opening: toNum(dbfPick(o, 'CBAL BALANCE TBAL')) || 0,
    oriel: {
      id: dbfPick(o, 'CUSTID ID CID'),
      town: dbfPick(o, 'TOWN CITY'),
      type: dbfPick(o, 'CUSTTYPE TYPE'),
    },
    createdOn: todayISO(),
  };
}

function demoRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDemoDataset(existing: {
  items: Item[];
  bills: Bill[];
  purchases: Purchase[];
  customers: Customer[];
  suppliers: Supplier[];
  lists: ListsData;
}) {
  const rnd = demoRandom(20261214);
  const daysAgoISO = (d: number) => {
    const dt = new Date();
    dt.setDate(dt.getDate() - d);
    return dt.toISOString().slice(0, 10);
  };

  let nextCodeNum = existing.items.reduce((m, it) => Math.max(m, it.code), FIRST_ITEM_CODE - 1) + 1;
  const newItems: Item[] = [];
  const subj: [string, number, string][] = [
    ['URDU', 160, 'PUNJAB TEXT BOOK BOARD'],
    ['ENGLISH', 210, 'OXFORD'],
    ['MATHS', 190, 'PUNJAB TEXT BOOK BOARD'],
    ['SCIENCE', 230, 'GABA'],
    ['ISLAMIAT', 140, 'PUNJAB TEXT BOOK BOARD'],
    ['SOCIAL STUDIES', 200, 'PUNJAB TEXT BOOK BOARD'],
    ['COMPUTER', 260, 'OXFORD'],
    ['DRAWING', 120, 'GABA'],
    ['NAZRA QURAN PAK', 180, 'PUNJAB TEXT BOOK BOARD'],
    ['GENERAL KNOWLEDGE', 170, 'GABA'],
  ];
  for (let c = 1; c <= 5; c++) {
    subj.forEach(([n, base, co]) => {
      const rp = base + c * 20;
      const cost = round2(rp * 0.72);
      newItems.push({
        code: nextCodeNum++,
        itemName: `${n} BOOK CLASS ${c}`,
        company: co,
        group: 'BOOKS',
        category: 'TEXT BOOK',
        rp,
        tp: round2(rp * 0.85),
        pp: cost,
        cost,
        cartonQty: 10,
        createdOn: daysAgoISO(60),
      });
    });
  }
  const stat: [string, number, string][] = [
    ['BALL PEN BLUE', 20, 'DOLLAR'],
    ['BALL PEN BLACK', 20, 'DOLLAR'],
    ['PENCIL HB', 15, 'PIANO'],
    ['ERASER SMALL', 10, 'DEER'],
    ['SHARPENER METAL', 30, 'DEER'],
    ['GEOMETRY BOX', 250, 'DOLLAR'],
    ['MARKER BLACK', 70, 'PIANO'],
    ['GLUE STICK', 50, 'DOLLAR'],
    ['COPY 100 PAGES LONG', 110, 'NBD'],
    ['COPY 200 PAGES LONG', 210, 'SOHNI'],
  ];
  stat.forEach(([n, rp, co]) => {
    const cost = round2(rp * 0.7);
    newItems.push({
      code: nextCodeNum++,
      itemName: n,
      company: co,
      group: n.includes('COPY') ? 'COPIES' : 'STATIONERY',
      category: 'GENERAL',
      rp,
      tp: round2(rp * 0.85),
      pp: cost,
      cost,
      cartonQty: 12,
      createdOn: daysAgoISO(60),
    });
  });

  const demoCustomers: Customer[] = [
    ['AL-HAMD BOOK DEPOT', 'BAHAWALPUR', 'RETAILER', 'MUHAMMAD ASIF', 5000],
    ['MADNI STATIONERS', 'CHISHTIAN', 'RETAILER', 'IMRAN ALI', 0],
    ['GHAZALI SCHOOL SYSTEM', 'HAROONABAD', 'SCHOOL', 'KASHIF MEHMOOD', 0],
    ['FAROOQ BOOK CENTER', 'BAHAWALNAGAR', 'WHOLESALER', 'MUHAMMAD ASIF', 12000],
    ['HAMZA TRADERS', 'BUREWALA', 'WHOLESALER', 'IMRAN ALI', 8000],
  ].map(([name, town, custType, salesman, opening]) => ({
    key: custKey(String(name)),
    name: String(name),
    town: String(town),
    custType: String(custType),
    salesman: String(salesman),
    opening: Number(opening),
    createdOn: daysAgoISO(60),
  }));

  const demoSuppliers: Supplier[] = [
    ['AL-NOOR BOOK DISTRIBUTORS', 'LAHORE', 25000],
    ['SHAHEEN STATIONERS', 'KARACHI', 18000],
    ['PUNJAB PAPER HOUSE', 'GUJRANWALA', 10000],
  ].map(([name, city, opening]) => ({
    key: custKey(String(name)),
    name: String(name),
    city: String(city),
    opening: Number(opening),
    createdOn: daysAgoISO(60),
  }));

  let purNo = existing.purchases.reduce((m, p) => Math.max(m, p.no), 0) + 1;
  const newPurchases: Purchase[] = demoSuppliers.map((sup, idx) => {
    const pick = newItems.slice(idx * 15, idx * 15 + 10);
    const lines = pick.map((it) => {
      const qty = 100;
      const rate = Number(it.pp || 50);
      return {
        code: it.code,
        name: it.itemName,
        qty,
        bon: 0,
        rate,
        disc: 0,
        net: round2(qty * rate),
        nrv: rate,
      };
    });
    const net = round2(lines.reduce((s, l) => s + l.net, 0));
    return {
      no: purNo++,
      date: daysAgoISO(55 - idx * 3),
      supplier: sup.name,
      supplierKey: sup.key,
      lines,
      totalQty: round2(lines.reduce((s, l) => s + l.qty, 0)),
      net,
    };
  });

  let billNo = existing.bills.reduce((m, b) => Math.max(m, b.no), 10000) + 1;
  const newBills: Bill[] = [];
  for (let i = 0; i < 24; i++) {
    const cust = demoCustomers[i % demoCustomers.length];
    const isTrade = i % 2 === 0;
    const isReturn = i === 11 || i === 21;
    const bLines: BillLine[] = [];
    let tq = 0;
    let tNet = 0;
    for (let j = 0; j < 4; j++) {
      const it = newItems[Math.floor(rnd() * newItems.length)];
      const qty = Math.floor(rnd() * 8) + 2;
      const rate = Number(isTrade ? it.tp || it.rp : it.rp);
      const net = round2(qty * rate);
      bLines.push({
        code: it.code,
        name: it.itemName,
        qty,
        rate,
        printRate: Number(it.rp),
        disc: 0,
        net,
        cost: Number(it.cost || it.pp || 0),
      });
      tq += qty;
      tNet = round2(tNet + net);
    }
    const dt = daysAgoISO(Math.max(0, 45 - i * 2));
    newBills.push({
      no: billNo++,
      dayNo: i + 1,
      soldBy: 'admin',
      kind: isTrade ? 'trade' : 'retail',
      isReturn: isReturn || undefined,
      date: dt,
      createdAt: `${dt}T11:30:00.000Z`,
      lines: bLines,
      totalQty: tq,
      net: tNet,
      ...(isTrade
        ? { customer: cust.name, town: cust.town, bookedBy: cust.salesman }
        : { saleType: 'Credit Sale', custKey: cust.key, name: cust.name, salesman: cust.salesman }),
    });
  }

  const nextLists: ListsData = {
    ...existing.lists,
    company: Array.from(new Set([...existing.lists.company, 'PUNJAB TEXT BOOK BOARD', 'OXFORD', 'GABA', 'DOLLAR', 'PIANO', 'DEER', 'NBD', 'SOHNI'])),
    group: Array.from(new Set([...existing.lists.group, 'BOOKS', 'STATIONERY', 'COPIES'])),
    category: Array.from(new Set([...existing.lists.category, 'TEXT BOOK', 'GENERAL'])),
    salesman: Array.from(new Set([...existing.lists.salesman, 'MUHAMMAD ASIF', 'IMRAN ALI', 'KASHIF MEHMOOD'])),
    town: Array.from(new Set([...existing.lists.town, ...demoCustomers.map((c) => c.town || '')].filter(Boolean))),
    city: Array.from(new Set([...existing.lists.city, ...demoSuppliers.map((s) => s.city || '')].filter(Boolean))),
  };

  return { newItems, newBills, newPurchases, demoCustomers, demoSuppliers, nextLists };
}
