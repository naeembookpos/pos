/**
 * Shared PostgreSQL upsert/sync helpers for NBD POS (Neon Cloud SQL).
 * Used by both incremental `/api/sync/ops` (outbox queue) and `/api/sync/push` (full snapshot).
 */

export function toPgDate(v) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return null;
}

export function toNumOrNull(v) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function toNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

async function ensureCustomerStub(client, key, name) {
  const ck = String(key || '').trim();
  if (!ck) return null;
  await client.query(
    `INSERT INTO customers (cust_key, name, opening_balance)
     VALUES ($1, $2, 0)
     ON CONFLICT (cust_key) DO NOTHING`,
    [ck, String(name || ck)],
  );
  return ck;
}

async function ensureSupplierStub(client, key, name) {
  const sk = String(key || '').trim() || 'general supplier';
  await client.query(
    `INSERT INTO suppliers (supplier_key, name, opening_balance)
     VALUES ($1, $2, 0)
     ON CONFLICT (supplier_key) DO NOTHING`,
    [sk, String(name || sk)],
  );
  return sk;
}

async function ensureItemStub(client, rawCode, name) {
  const code = Number(rawCode);
  if (!Number.isInteger(code) || code <= 0) return null;
  await client.query(
    `INSERT INTO items (code, item_name)
     VALUES ($1, $2)
     ON CONFLICT (code) DO NOTHING`,
    [code, String(name || `Item #${code}`)],
  );
  return code;
}

export async function upsertCustomer(client, c) {
  if (!c || !c.key) return;
  await client.query(
    `INSERT INTO customers (
       cust_key, name, urdu_name, address, address2, person, town, cust_type,
       salesman, tel, mobile, email, ntn, cnic, credit_limit, credit_days,
       opening_balance, note, oriel_data, created_on, updated_on
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
     ON CONFLICT (cust_key) DO UPDATE SET
       name = EXCLUDED.name,
       urdu_name = EXCLUDED.urdu_name,
       address = EXCLUDED.address,
       address2 = EXCLUDED.address2,
       person = EXCLUDED.person,
       town = EXCLUDED.town,
       cust_type = EXCLUDED.cust_type,
       salesman = EXCLUDED.salesman,
       tel = EXCLUDED.tel,
       mobile = EXCLUDED.mobile,
       email = EXCLUDED.email,
       ntn = EXCLUDED.ntn,
       cnic = EXCLUDED.cnic,
       credit_limit = EXCLUDED.credit_limit,
       credit_days = EXCLUDED.credit_days,
       opening_balance = EXCLUDED.opening_balance,
       note = EXCLUDED.note,
       oriel_data = EXCLUDED.oriel_data,
       updated_on = EXCLUDED.updated_on`,
    [
      String(c.key),
      String(c.name || ''),
      String(c.urduName || ''),
      String(c.address || ''),
      String(c.address2 || ''),
      String(c.person || ''),
      String(c.town || ''),
      String(c.custType || ''),
      String(c.salesman || ''),
      String(c.tel || ''),
      String(c.mobile || ''),
      String(c.email || ''),
      String(c.ntn || ''),
      String(c.cnic || ''),
      toNumOrNull(c.creditLimit),
      toNumOrNull(c.creditDays),
      toNum(c.opening, 0),
      String(c.note || ''),
      c.oriel ? JSON.stringify(c.oriel) : null,
      toPgDate(c.createdOn),
      toPgDate(c.updatedOn),
    ],
  );
}

export async function upsertSupplier(client, s) {
  if (!s || !s.key) return;
  const sk = String(s.key);
  await client.query(
    `INSERT INTO suppliers (
       supplier_key, name, name_urdu, address, address2, city, person,
       sales_rep, manager, banks, tel, mobile, email, opening_balance,
       note, oriel_id, created_on, updated_on
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
     ON CONFLICT (supplier_key) DO UPDATE SET
       name = EXCLUDED.name,
       name_urdu = EXCLUDED.name_urdu,
       address = EXCLUDED.address,
       address2 = EXCLUDED.address2,
       city = EXCLUDED.city,
       person = EXCLUDED.person,
       sales_rep = EXCLUDED.sales_rep,
       manager = EXCLUDED.manager,
       banks = EXCLUDED.banks,
       tel = EXCLUDED.tel,
       mobile = EXCLUDED.mobile,
       email = EXCLUDED.email,
       opening_balance = EXCLUDED.opening_balance,
       note = EXCLUDED.note,
       oriel_id = EXCLUDED.oriel_id,
       updated_on = EXCLUDED.updated_on`,
    [
      sk,
      String(s.name || ''),
      String(s.nameUrdu || s.urduName || ''),
      String(s.address || ''),
      String(s.address2 || ''),
      String(s.city || ''),
      String(s.person || ''),
      String(s.salesRep || ''),
      String(s.manager || ''),
      String(s.banks || ''),
      String(s.tel || ''),
      String(s.mobile || ''),
      String(s.email || ''),
      toNum(s.opening, 0),
      String(s.note || ''),
      s.orielId ? String(s.orielId) : null,
      toPgDate(s.createdOn),
      toPgDate(s.updatedOn),
    ],
  );

  if (Array.isArray(s.history)) {
    await client.query('DELETE FROM supplier_history WHERE supplier_key = $1', [sk]);
    for (const h of s.history) {
      if (!Array.isArray(h)) continue;
      const docDate = toPgDate(h[0]) || '1970-01-01';
      await client.query(
        `INSERT INTO supplier_history (supplier_key, doc_date, trans_type, doc_no, narration, debit, credit, invoice_no, detail_lines)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          sk,
          docDate,
          String(h[1] || 'P').slice(0, 1) || 'P',
          Math.trunc(toNum(h[2], 0)),
          String(h[3] || ''),
          toNum(h[4], 0),
          toNum(h[5], 0),
          String(h[7] || ''),
          h[6] ? JSON.stringify(h[6]) : null,
        ],
      );
    }
  }
}

export async function upsertItem(client, it) {
  const code = Number(it?.code);
  if (!Number.isInteger(code) || code <= 0) return;
  let disc = toNumOrNull(it.discount);
  if (disc !== null && (disc < 0 || disc > 100)) disc = null;

  await client.query(
    `INSERT INTO items (
       code, item_name, print_desc, company, item_group, category, item_type,
       packing, stock_level, shelf, note, rp, discount, tp, tp_disc, pp, cost,
       wp, wp_disc, carton_qty, sm_comm, company_rate, flags, sticker,
       created_on, updated_on, cost_updated_on
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
     ON CONFLICT (code) DO UPDATE SET
       item_name = EXCLUDED.item_name,
       print_desc = EXCLUDED.print_desc,
       company = EXCLUDED.company,
       item_group = EXCLUDED.item_group,
       category = EXCLUDED.category,
       item_type = EXCLUDED.item_type,
       packing = EXCLUDED.packing,
       stock_level = EXCLUDED.stock_level,
       shelf = EXCLUDED.shelf,
       note = EXCLUDED.note,
       rp = EXCLUDED.rp,
       discount = EXCLUDED.discount,
       tp = EXCLUDED.tp,
       tp_disc = EXCLUDED.tp_disc,
       pp = EXCLUDED.pp,
       cost = EXCLUDED.cost,
       wp = EXCLUDED.wp,
       wp_disc = EXCLUDED.wp_disc,
       carton_qty = EXCLUDED.carton_qty,
       sm_comm = EXCLUDED.sm_comm,
       company_rate = EXCLUDED.company_rate,
       flags = EXCLUDED.flags,
       sticker = EXCLUDED.sticker,
       updated_on = EXCLUDED.updated_on,
       cost_updated_on = EXCLUDED.cost_updated_on`,
    [
      code,
      String(it.itemName || `Item #${code}`),
      String(it.printDesc || ''),
      String(it.company || ''),
      String(it.group || ''),
      String(it.category || ''),
      String(it.type || ''),
      String(it.packing || ''),
      toNumOrNull(it.stockLevel),
      String(it.shelf || ''),
      String(it.note || ''),
      toNumOrNull(it.rp),
      disc,
      toNumOrNull(it.tp),
      toNumOrNull(it.tpDisc),
      toNumOrNull(it.pp),
      toNumOrNull(it.cost),
      toNumOrNull(it.wp),
      toNumOrNull(it.wpDisc),
      toNumOrNull(it.cartonQty) ?? 1,
      toNumOrNull(it.smComm),
      toNumOrNull(it.companyRate),
      JSON.stringify(it.flags || {}),
      JSON.stringify(it.sticker || {}),
      toPgDate(it.createdOn),
      toPgDate(it.updatedOn),
      toPgDate(it.costUpdatedOn),
    ],
  );

  if (Array.isArray(it.barcodes)) {
    await client.query('DELETE FROM item_barcodes WHERE item_code = $1', [code]);
    const qtys = Array.isArray(it.barcodeQtys) ? it.barcodeQtys : [];
    const slots = [];
    const bcs = [];
    const bcQtys = [];
    const seenBc = new Set();
    for (let i = 0; i < Math.min(it.barcodes.length, 15); i++) {
      const bc = String(it.barcodes[i] || '').trim();
      if (!bc || seenBc.has(bc)) continue;
      seenBc.add(bc);
      const q = toNum(qtys[i], 1);
      slots.push(i + 1);
      bcs.push(bc);
      bcQtys.push(q > 0 ? q : 1);
    }
    if (slots.length) {
      await client.query(
        `INSERT INTO item_barcodes (item_code, slot, barcode, qty)
         SELECT $1, s, b, q FROM UNNEST($2::smallint[], $3::text[], $4::numeric[]) AS t(s, b, q)
         ON CONFLICT (barcode) DO UPDATE SET
           item_code = EXCLUDED.item_code,
           slot = EXCLUDED.slot,
           qty = EXCLUDED.qty`,
        [code, slots, bcs, bcQtys],
      );
    }
  }

  const hasSlabsInput =
    Array.isArray(it.rpSlabs) || Array.isArray(it.tpSlabs) || Array.isArray(it.tdSlabs);
  if (hasSlabsInput) {
    await client.query('DELETE FROM item_slabs WHERE item_code = $1', [code]);
    const slabGroups = [
      ['rp', it.rpSlabs],
      ['tp', it.tpSlabs],
      ['td', it.tdSlabs],
    ];
    const kinds = [];
    const tiers = [];
    const minQtys = [];
    const rates = [];
    const sDiscs = [];
    for (const [slabKind, arr] of slabGroups) {
      if (!Array.isArray(arr)) continue;
      for (let tier = 0; tier < Math.min(arr.length, 3); tier++) {
        const sl = arr[tier];
        if (!sl) continue;
        const minQty = toNumOrNull(sl.qty);
        const rate = toNumOrNull(sl.rate);
        const sDisc = toNumOrNull(sl.disc);
        if (minQty === null && rate === null && sDisc === null) continue;
        kinds.push(slabKind);
        tiers.push(tier + 1);
        minQtys.push(minQty !== null && minQty >= 0 ? minQty : null);
        rates.push(rate);
        sDiscs.push(sDisc);
      }
    }
    if (kinds.length) {
      await client.query(
        `INSERT INTO item_slabs (item_code, slab_kind, tier, min_qty, rate, disc)
         SELECT $1, k, t, mq, r, d FROM UNNEST($2::text[], $3::smallint[], $4::numeric[], $5::numeric[], $6::numeric[]) AS t(k, t, mq, r, d)
         ON CONFLICT (item_code, slab_kind, tier) DO UPDATE SET
           min_qty = EXCLUDED.min_qty, rate = EXCLUDED.rate, disc = EXCLUDED.disc`,
        [code, kinds, tiers, minQtys, rates, sDiscs],
      );
    }
  }
}

export async function upsertBill(client, b, skipStubs = false) {
  const billNo = Number(b?.no);
  if (!Number.isInteger(billNo)) return;

  const rawCk = String(b.custKey || '').trim();
  const custKey = skipStubs
    ? rawCk || null
    : await ensureCustomerStub(client, rawCk, b.customer || b.name || '');

  let returnOf = toNumOrNull(b.returnOf);
  if (returnOf !== null) {
    const { rows } = await client.query('SELECT 1 FROM bills WHERE bill_no = $1', [returnOf]);
    if (rows.length === 0) returnOf = null;
  }

  const kind = b.kind === 'trade' ? 'trade' : 'retail';
  const billDate = toPgDate(b.date) || '1970-01-01';

  await client.query(
    `INSERT INTO bills (
       bill_no, day_no, sold_by, kind, is_return, return_of, bill_date, sale_type,
       cust_key, customer_name, ref_no, salesman, address, person, town, tel,
       booked_by, note, total_qty, gross, line_disc, less_pct, less_amt, net, prev_balance
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
     ON CONFLICT (bill_no) DO UPDATE SET
       day_no = EXCLUDED.day_no,
       sold_by = EXCLUDED.sold_by,
       kind = EXCLUDED.kind,
       is_return = EXCLUDED.is_return,
       return_of = EXCLUDED.return_of,
       bill_date = EXCLUDED.bill_date,
       sale_type = EXCLUDED.sale_type,
       cust_key = EXCLUDED.cust_key,
       customer_name = EXCLUDED.customer_name,
       ref_no = EXCLUDED.ref_no,
       salesman = EXCLUDED.salesman,
       address = EXCLUDED.address,
       person = EXCLUDED.person,
       town = EXCLUDED.town,
       tel = EXCLUDED.tel,
       booked_by = EXCLUDED.booked_by,
       note = EXCLUDED.note,
       total_qty = EXCLUDED.total_qty,
       gross = EXCLUDED.gross,
       line_disc = EXCLUDED.line_disc,
       less_pct = EXCLUDED.less_pct,
       less_amt = EXCLUDED.less_amt,
       net = EXCLUDED.net,
       prev_balance = EXCLUDED.prev_balance`,
    [
      billNo,
      toNumOrNull(b.dayNo),
      String(b.soldBy || ''),
      kind,
      !!b.isReturn,
      returnOf,
      billDate,
      String(b.saleType || ''),
      custKey,
      String(b.customer || b.name || ''),
      String(b.ref || ''),
      String(b.salesman || ''),
      String(b.address || ''),
      String(b.person || ''),
      String(b.town || ''),
      String(b.tel || ''),
      String(b.bookedBy || ''),
      String(b.note || ''),
      toNum(b.totalQty, 0),
      toNum(b.gross, 0),
      toNum(b.lineDisc, 0),
      toNum(b.lessPct, 0),
      toNum(b.lessAmt, 0),
      toNum(b.net, 0),
      toNumOrNull(b.prevBalance),
    ],
  );

  await client.query('DELETE FROM bill_lines WHERE bill_no = $1', [billNo]);
  if (Array.isArray(b.lines) && b.lines.length > 0) {
    const lineOrders = [];
    const itemCodes = [];
    const itemNames = [];
    const qtys = [];
    const rates = [];
    const printRates = [];
    const discs = [];
    const discAmts = [];
    const nets = [];
    const costs = [];
    for (let idx = 0; idx < b.lines.length; idx++) {
      const l = b.lines[idx];
      const itemCode = skipStubs
        ? Number.isInteger(Number(l?.code)) && Number(l?.code) > 0
          ? Number(l.code)
          : null
        : await ensureItemStub(client, l?.code, l?.name);
      if (itemCode === null) continue;
      lineOrders.push(idx + 1);
      itemCodes.push(itemCode);
      itemNames.push(String(l.name || ''));
      qtys.push(toNum(l.qty, 0));
      rates.push(toNum(l.rate, 0));
      printRates.push(toNumOrNull(l.printRate));
      discs.push(toNum(l.disc, 0));
      discAmts.push(toNum(l.discAmt, 0));
      nets.push(toNum(l.net, 0));
      costs.push(toNum(l.cost, 0));
    }
    if (itemCodes.length) {
      await client.query(
        `INSERT INTO bill_lines (
           bill_no, line_order, item_code, item_name, qty, rate, print_rate,
           disc, disc_amt, net, cost
         )
         SELECT $1, lo, ic, nm, q, r, pr, d, da, n, c
         FROM UNNEST(
           $2::int[], $3::int[], $4::text[], $5::numeric[], $6::numeric[],
           $7::numeric[], $8::numeric[], $9::numeric[], $10::numeric[], $11::numeric[]
         ) AS t(lo, ic, nm, q, r, pr, d, da, n, c)`,
        [billNo, lineOrders, itemCodes, itemNames, qtys, rates, printRates, discs, discAmts, nets, costs],
      );
    }
  }
}

export async function upsertPurchase(client, p, skipStubs = false) {
  const purchaseNo = Number(p?.no);
  if (!Number.isInteger(purchaseNo)) return;

  const supKey = skipStubs
    ? String(p.supplierKey || '').trim() || 'general supplier'
    : await ensureSupplierStub(client, p.supplierKey, p.supplier);
  const pDate = toPgDate(p.date) || '1970-01-01';

  await client.query(
    `INSERT INTO purchases (
       purchase_no, is_return, purchase_date, supplier_key, supplier_name,
       invoice_no, invoice_date, remarks, total_qty, total_bon, gross, line_disc,
       net_value, less_pct, less_amt, freight, stax_pct, stax_amt, adjust, net, prev_balance
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
     ON CONFLICT (purchase_no) DO UPDATE SET
       is_return = EXCLUDED.is_return,
       purchase_date = EXCLUDED.purchase_date,
       supplier_key = EXCLUDED.supplier_key,
       supplier_name = EXCLUDED.supplier_name,
       invoice_no = EXCLUDED.invoice_no,
       invoice_date = EXCLUDED.invoice_date,
       remarks = EXCLUDED.remarks,
       total_qty = EXCLUDED.total_qty,
       total_bon = EXCLUDED.total_bon,
       gross = EXCLUDED.gross,
       line_disc = EXCLUDED.line_disc,
       net_value = EXCLUDED.net_value,
       less_pct = EXCLUDED.less_pct,
       less_amt = EXCLUDED.less_amt,
       freight = EXCLUDED.freight,
       stax_pct = EXCLUDED.stax_pct,
       stax_amt = EXCLUDED.stax_amt,
       adjust = EXCLUDED.adjust,
       net = EXCLUDED.net,
       prev_balance = EXCLUDED.prev_balance`,
    [
      purchaseNo,
      !!p.isReturn,
      pDate,
      supKey,
      String(p.supplier || ''),
      String(p.invoiceNo || ''),
      toPgDate(p.invoiceDate),
      String(p.remarks || ''),
      toNum(p.totalQty, 0),
      toNum(p.totalBon, 0),
      toNum(p.gross, 0),
      toNum(p.lineDisc, 0),
      toNum(p.netValue, 0),
      toNum(p.lessPct, 0),
      toNum(p.lessAmt, 0),
      toNum(p.freight, 0),
      toNum(p.staxPct, 0),
      toNum(p.staxAmt, 0),
      toNum(p.adjust, 0),
      toNum(p.net, 0),
      toNumOrNull(p.prevBalance),
    ],
  );

  await client.query('DELETE FROM purchase_lines WHERE purchase_no = $1', [purchaseNo]);
  if (Array.isArray(p.lines) && p.lines.length > 0) {
    const lineOrders = [];
    const itemCodes = [];
    const itemNames = [];
    const ctns = [];
    const packs = [];
    const qtys = [];
    const bons = [];
    const rates = [];
    const discs = [];
    const discAmts = [];
    const nets = [];
    const nrvs = [];
    const costBefores = [];
    const costAfters = [];
    for (let idx = 0; idx < p.lines.length; idx++) {
      const l = p.lines[idx];
      const itemCode = skipStubs
        ? Number.isInteger(Number(l?.code)) && Number(l?.code) > 0
          ? Number(l.code)
          : null
        : await ensureItemStub(client, l?.code, l?.name);
      if (itemCode === null) continue;
      lineOrders.push(idx + 1);
      itemCodes.push(itemCode);
      itemNames.push(String(l.name || ''));
      ctns.push(toNum(l.ctn, 0));
      packs.push(toNum(l.pack, 1));
      qtys.push(toNum(l.qty, 0));
      bons.push(toNum(l.bon, 0));
      rates.push(toNum(l.rate, 0));
      discs.push(toNum(l.disc, 0));
      discAmts.push(toNum(l.discAmt, 0));
      nets.push(toNum(l.net, 0));
      nrvs.push(toNumOrNull(l.nrv));
      costBefores.push(toNumOrNull(l.costBefore));
      costAfters.push(toNumOrNull(l.costAfter));
    }
    if (itemCodes.length) {
      await client.query(
        `INSERT INTO purchase_lines (
           purchase_no, line_order, item_code, item_name, ctn, pack, qty, bon,
           rate, disc, disc_amt, net, nrv, cost_before, cost_after
         )
         SELECT $1, lo, ic, nm, ctn, pk, q, b, r, d, da, n, nrv, cb, ca
         FROM UNNEST(
           $2::int[], $3::int[], $4::text[], $5::numeric[], $6::numeric[],
           $7::numeric[], $8::numeric[], $9::numeric[], $10::numeric[], $11::numeric[],
           $12::numeric[], $13::numeric[], $14::numeric[], $15::numeric[]
         ) AS t(lo, ic, nm, ctn, pk, q, b, r, d, da, n, nrv, cb, ca)`,
        [
          purchaseNo,
          lineOrders,
          itemCodes,
          itemNames,
          ctns,
          packs,
          qtys,
          bons,
          rates,
          discs,
          discAmts,
          nets,
          nrvs,
          costBefores,
          costAfters,
        ],
      );
    }
  }
}

export async function upsertSupplierVoucher(client, v, defaultKind = 'payment') {
  const vNo = Number(v?.no);
  if (!Number.isInteger(vNo)) return;
  const kind = ['payment', 'debit', 'credit'].includes(v.kind) ? v.kind : defaultKind;
  const vDate = toPgDate(v.date) || '1970-01-01';

  const { rows } = await client.query(
    `INSERT INTO supplier_vouchers (voucher_no, kind, mode, voucher_date, ref_no, remarks, total, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (kind, voucher_no) DO UPDATE SET
       mode = EXCLUDED.mode,
       voucher_date = EXCLUDED.voucher_date,
       ref_no = EXCLUDED.ref_no,
       remarks = EXCLUDED.remarks,
       total = EXCLUDED.total,
       created_by = EXCLUDED.created_by
     RETURNING id`,
    [
      vNo,
      kind,
      String(v.mode || 'Cash'),
      vDate,
      String(v.ref || ''),
      String(v.remarks || ''),
      toNum(v.total, 0),
      String(v.by || ''),
    ],
  );
  const voucherId = rows[0].id;
  await client.query('DELETE FROM supplier_voucher_lines WHERE voucher_id = $1', [voucherId]);
  if (Array.isArray(v.lines)) {
    for (let idx = 0; idx < v.lines.length; idx++) {
      const l = v.lines[idx];
      const supKey = await ensureSupplierStub(client, l?.supplierKey, l?.supplier);
      await client.query(
        `INSERT INTO supplier_voucher_lines (voucher_id, line_order, supplier_key, supplier, city, description, amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          voucherId,
          idx + 1,
          supKey,
          String(l?.supplier || supKey),
          String(l?.city || ''),
          String(l?.desc || ''),
          Math.max(0, toNum(l?.amount, 0)),
        ],
      );
    }
  }
}

async function syncCustReceiptsGroup(client, list, kinds) {
  if (!Array.isArray(list)) return;
  for (const r of list) {
    const rNo = Number(r?.no);
    if (!Number.isInteger(rNo)) continue;
    const kind = kinds.includes(r.kind) ? r.kind : kinds[0];
    const rDate = toPgDate(r.date) || '1970-01-01';
    const { rows } = await client.query(
      `INSERT INTO customer_receipts (receipt_no, kind, receipt_date, ref_no, remarks, salesman, total, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (kind, receipt_no) DO UPDATE SET
         receipt_date = EXCLUDED.receipt_date,
         ref_no = EXCLUDED.ref_no,
         remarks = EXCLUDED.remarks,
         salesman = EXCLUDED.salesman,
         total = EXCLUDED.total,
         created_by = EXCLUDED.created_by
       RETURNING id`,
      [
        rNo,
        kind,
        rDate,
        String(r.ref || ''),
        String(r.remarks || ''),
        String(r.salesman || ''),
        toNum(r.total, 0),
        String(r.by || ''),
      ],
    );
    const recId = rows[0].id;
    await client.query('DELETE FROM customer_receipt_lines WHERE receipt_id = $1', [recId]);
    if (Array.isArray(r.lines)) {
      for (let idx = 0; idx < r.lines.length; idx++) {
        const l = r.lines[idx];
        const custKey = await ensureCustomerStub(client, l?.key || l?.name?.toLowerCase(), l?.name);
        if (!custKey) continue;
        await client.query(
          `INSERT INTO customer_receipt_lines (receipt_id, line_order, cust_key, cust_name, town, description, amount)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            recId,
            idx + 1,
            custKey,
            String(l?.name || custKey),
            String(l?.town || ''),
            String(l?.desc || ''),
            Math.max(0, toNum(l?.amount, 0)),
          ],
        );
      }
    }
  }
}

export async function syncMetaEntry(client, metaKey, val) {
  if (!metaKey) return;
  const k = String(metaKey);
  await client.query(
    `INSERT INTO app_meta (meta_key, meta_value)
     VALUES ($1, $2)
     ON CONFLICT (meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value`,
    [k, JSON.stringify(val ?? null)],
  );

  if (k === 'auth' && val && typeof val === 'object') {
    const uname = String(val.user || 'admin').trim() || 'admin';
    await client.query(
      `INSERT INTO pos_users (user_key, username, password_hash, is_admin, perms, changed_on)
       VALUES ($1, $2, $3, TRUE, '{}'::jsonb, $4)
       ON CONFLICT (user_key) DO UPDATE SET
         username = EXCLUDED.username,
         password_hash = EXCLUDED.password_hash,
         is_admin = TRUE,
         changed_on = EXCLUDED.changed_on`,
      [uname.toLowerCase(), uname, String(val.hash || ''), toPgDate(val.changedOn)],
    );
  } else if (k === 'users' && Array.isArray(val)) {
    const keys = [];
    for (const u of val) {
      if (!u || !u.key || u.key === 'admin') continue;
      keys.push(String(u.key));
      await client.query(
        `INSERT INTO pos_users (user_key, username, password_hash, is_admin, perms, created_on, changed_on)
         VALUES ($1, $2, $3, FALSE, $4, $5, $6)
         ON CONFLICT (user_key) DO UPDATE SET
           username = EXCLUDED.username,
           password_hash = EXCLUDED.password_hash,
           is_admin = FALSE,
           perms = EXCLUDED.perms,
           changed_on = EXCLUDED.changed_on`,
        [
          String(u.key),
          String(u.user || u.key),
          String(u.hash || ''),
          JSON.stringify(u.perms || {}),
          toPgDate(u.createdOn),
          toPgDate(u.changedOn),
        ],
      );
    }
    if (keys.length) {
      await client.query('DELETE FROM pos_users WHERE is_admin = FALSE AND user_key <> ALL($1::text[])', [keys]);
    } else {
      await client.query('DELETE FROM pos_users WHERE is_admin = FALSE');
    }
  } else if (k === 'lists' && val && typeof val === 'object') {
    const listKinds = ['company', 'group', 'category', 'type', 'city', 'town', 'custType'];
    const mKinds = [];
    const mVals = [];
    const seenList = new Set();
    for (const kind of listKinds) {
      const arr = val[kind];
      if (!Array.isArray(arr)) continue;
      for (const item of arr) {
        const clean = String(item || '').trim();
        if (!clean) continue;
        const uniq = `${kind}\0${clean}`;
        if (seenList.has(uniq)) continue;
        seenList.add(uniq);
        mKinds.push(kind);
        mVals.push(clean);
      }
    }
    if (mKinds.length) {
      await client.query(
        `INSERT INTO master_lists (list_kind, value)
         SELECT k, v FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
         ON CONFLICT DO NOTHING`,
        [mKinds, mVals],
      );
    }
    const smNames = Array.isArray(val.salesman) ? val.salesman : [];
    const smInfoMap = new Map(
      (Array.isArray(val.smInfo) ? val.smInfo : []).map((s) => [String(s?.name || '').toLowerCase(), s]),
    );
    const sNames = [];
    const sTels = [];
    const sCnics = [];
    const sAddrs = [];
    const seenSm = new Set();
    for (const nm of smNames) {
      const name = String(nm || '').trim();
      if (!name || seenSm.has(name)) continue;
      seenSm.add(name);
      const info = smInfoMap.get(name.toLowerCase()) || {};
      sNames.push(name);
      sTels.push(String(info.tel || ''));
      sCnics.push(String(info.cnic || ''));
      sAddrs.push(String(info.address || ''));
    }
    if (sNames.length) {
      await client.query(
        `INSERT INTO salesmen (name, tel, cnic, address, active)
         SELECT n, t, c, a, TRUE FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[]) AS t(n, t, c, a)
         ON CONFLICT (name) DO UPDATE SET tel = EXCLUDED.tel, cnic = EXCLUDED.cnic, address = EXCLUDED.address`,
        [sNames, sTels, sCnics, sAddrs],
      );
    }
  } else if (k === 'billpay' && Array.isArray(val)) {
    for (const bp of val) {
      const billNo = Number(bp?.no);
      if (!Number.isInteger(billNo)) continue;
      const { rows } = await client.query('SELECT 1 FROM bills WHERE bill_no = $1', [billNo]);
      if (rows.length === 0) continue;
      await client.query(
        `INSERT INTO bill_payments (bill_no, amount, cash, change_amt, pay_date, cashier)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (bill_no) DO UPDATE SET
           amount = EXCLUDED.amount, cash = EXCLUDED.cash, change_amt = EXCLUDED.change_amt,
           pay_date = EXCLUDED.pay_date, cashier = EXCLUDED.cashier`,
        [
          billNo,
          toNum(bp.amount, 0),
          toNum(bp.cash, 0),
          toNum(bp.change, 0),
          toPgDate(bp.date) || '1970-01-01',
          String(bp.cashier || ''),
        ],
      );
    }
  } else if (k === 'custreceipts') {
    await syncCustReceiptsGroup(client, val, ['receipt']);
  } else if (k === 'custnotes') {
    await syncCustReceiptsGroup(client, val, ['debit', 'credit']);
  } else if (k === 'kits' && Array.isArray(val)) {
    for (const kit of val) {
      if (!kit || !kit.id) continue;
      await client.query(
        `INSERT INTO kits (id, school, cls, updated_on)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT (id) DO UPDATE SET school = EXCLUDED.school, cls = EXCLUDED.cls, updated_on = EXCLUDED.updated_on`,
        [String(kit.id), String(kit.school || ''), String(kit.cls || ''), toPgDate(kit.updatedOn)],
      );
      await client.query('DELETE FROM kit_lines WHERE kit_id = $1', [String(kit.id)]);
      if (Array.isArray(kit.lines)) {
        for (let idx = 0; idx < kit.lines.length; idx++) {
          const ln = kit.lines[idx];
          const itemCode = await ensureItemStub(client, ln?.code);
          const qty = toNum(ln?.qty, 0);
          if (itemCode === null || qty <= 0) continue;
          await client.query(
            'INSERT INTO kit_lines (kit_id, line_order, item_code, qty) VALUES ($1,$2,$3,$4)',
            [String(kit.id), idx + 1, itemCode, qty],
          );
        }
      }
    }
  } else if (k === 'syllabi' && Array.isArray(val)) {
    for (const s of val) {
      if (!s || !s.id) continue;
      await client.query(
        `INSERT INTO syllabi (id, syl_year, school, syl_type, cell, contact, subjects, classes, updated_on)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET
           syl_year = EXCLUDED.syl_year, school = EXCLUDED.school, syl_type = EXCLUDED.syl_type,
           cell = EXCLUDED.cell, contact = EXCLUDED.contact, subjects = EXCLUDED.subjects,
           classes = EXCLUDED.classes, updated_on = EXCLUDED.updated_on`,
        [
          String(s.id),
          String(s.year || ''),
          String(s.school || ''),
          String(s.type || ''),
          String(s.cell || ''),
          String(s.contact || ''),
          JSON.stringify(s.subjects || []),
          JSON.stringify(s.classes || []),
          toPgDate(s.updatedOn),
        ],
      );
    }
  } else if (k === 'orderbook' && Array.isArray(val)) {
    for (const o of val) {
      if (!o || !o.id) continue;
      const supKey = o.supplierKey
        ? await ensureSupplierStub(client, o.supplierKey, o.supplierName)
        : null;
      await client.query(
        `INSERT INTO order_book (id, order_no, order_date, created_by, supplier_key, supplier_name, remarks, sent_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET
           order_no = EXCLUDED.order_no, order_date = EXCLUDED.order_date, created_by = EXCLUDED.created_by,
           supplier_key = EXCLUDED.supplier_key, supplier_name = EXCLUDED.supplier_name,
           remarks = EXCLUDED.remarks, sent_at = EXCLUDED.sent_at`,
        [
          String(o.id),
          Math.trunc(toNum(o.no, 0)),
          toPgDate(o.date) || '1970-01-01',
          String(o.user || ''),
          supKey,
          String(o.supplierName || ''),
          String(o.remarks || ''),
          o.sentAt || null,
        ],
      );
      await client.query('DELETE FROM order_book_lines WHERE order_id = $1', [String(o.id)]);
      if (Array.isArray(o.lines)) {
        for (let idx = 0; idx < o.lines.length; idx++) {
          const l = o.lines[idx];
          const itemCode = await ensureItemStub(client, l?.code, l?.name);
          if (itemCode === null) continue;
          await client.query(
            `INSERT INTO order_book_lines (order_id, line_order, item_code, item_name, ctn, loose, qty)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [
              String(o.id),
              idx + 1,
              itemCode,
              String(l?.name || ''),
              toNum(l?.ctn, 0),
              toNum(l?.loose, 0),
              toNum(l?.qty, 0),
            ],
          );
        }
      }
    }
  } else if (k === 'stockadj' && Array.isArray(val)) {
    for (const a of val) {
      if (!a || !a.id) continue;
      const adjType = ['in', 'out', 'audit'].includes(a.type) ? a.type : 'in';
      await client.query(
        `INSERT INTO stock_adjustments (id, adj_no, adj_type, adj_date, created_by, reason, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET
           adj_no = EXCLUDED.adj_no, adj_type = EXCLUDED.adj_type, adj_date = EXCLUDED.adj_date,
           created_by = EXCLUDED.created_by, reason = EXCLUDED.reason, remarks = EXCLUDED.remarks`,
        [
          String(a.id),
          Math.trunc(toNum(a.no, 0)),
          adjType,
          toPgDate(a.date) || '1970-01-01',
          String(a.user || ''),
          String(a.reason || ''),
          String(a.remarks || ''),
        ],
      );
      await client.query('DELETE FROM stock_adjustment_lines WHERE adj_id = $1', [String(a.id)]);
      if (Array.isArray(a.lines)) {
        for (let idx = 0; idx < a.lines.length; idx++) {
          const l = a.lines[idx];
          const itemCode = await ensureItemStub(client, l?.code, l?.name);
          if (itemCode === null) continue;
          await client.query(
            `INSERT INTO stock_adjustment_lines (adj_id, line_order, item_code, item_name, qty, system_qty, counted_qty, diff_qty, cost)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              String(a.id),
              idx + 1,
              itemCode,
              String(l?.name || ''),
              toNumOrNull(l?.qty),
              toNumOrNull(l?.system),
              toNumOrNull(l?.counted),
              toNumOrNull(l?.diff),
              toNumOrNull(l?.cost),
            ],
          );
        }
      }
    }
  } else if (k === 'whstock' && Array.isArray(val)) {
    for (const w of val) {
      if (!w || !w.id) continue;
      const whType = w.type === 'out' ? 'out' : 'in';
      await client.query(
        `INSERT INTO warehouse_stock (id, wh_no, wh_type, wh_date, created_by, party, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET
           wh_no = EXCLUDED.wh_no, wh_type = EXCLUDED.wh_type, wh_date = EXCLUDED.wh_date,
           created_by = EXCLUDED.created_by, party = EXCLUDED.party, remarks = EXCLUDED.remarks`,
        [
          String(w.id),
          Math.trunc(toNum(w.no, 0)),
          whType,
          toPgDate(w.date) || '1970-01-01',
          String(w.user || ''),
          String(w.party || ''),
          String(w.remarks || ''),
        ],
      );
      await client.query('DELETE FROM warehouse_stock_lines WHERE wh_id = $1', [String(w.id)]);
      if (Array.isArray(w.lines)) {
        for (let idx = 0; idx < w.lines.length; idx++) {
          const l = w.lines[idx];
          const itemCode = await ensureItemStub(client, l?.code, l?.name);
          if (itemCode === null) continue;
          await client.query(
            `INSERT INTO warehouse_stock_lines (wh_id, line_order, item_code, item_name, qty)
             VALUES ($1,$2,$3,$4,$5)`,
            [String(w.id), idx + 1, itemCode, String(l?.name || ''), toNum(l?.qty, 0)],
          );
        }
      }
    }
  } else if (k === 'cashrec' && Array.isArray(val)) {
    for (const c of val) {
      if (!c || c.id == null) continue;
      const idNum = Math.trunc(toNum(c.id, Date.now()));
      await client.query(
        `INSERT INTO cash_rec_entries (id, emp, route, entry_date, party, notes, total, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET
           emp = EXCLUDED.emp, route = EXCLUDED.route, entry_date = EXCLUDED.entry_date,
           party = EXCLUDED.party, notes = EXCLUDED.notes, total = EXCLUDED.total, remarks = EXCLUDED.remarks`,
        [
          idNum,
          String(c.emp || ''),
          String(c.route || ''),
          toPgDate(c.date) || '1970-01-01',
          String(c.party || ''),
          JSON.stringify(c.notes || {}),
          toNum(c.total, 0),
          String(c.remarks || ''),
        ],
      );
    }
  } else if (k === 'rectargets' && val && typeof val === 'object') {
    for (const [monthKey, map] of Object.entries(val)) {
      if (!map || typeof map !== 'object') continue;
      for (const [salesman, amt] of Object.entries(map)) {
        await client.query(
          `INSERT INTO recovery_targets (target_month, salesman, target_amount)
           VALUES ($1,$2,$3)
           ON CONFLICT (target_month, salesman) DO UPDATE SET target_amount = EXCLUDED.target_amount`,
          [String(monthKey), String(salesman), toNum(amt, 0)],
        );
      }
    }
  } else if (k === 'ledger' && val && typeof val === 'object') {
    const accList = Array.isArray(val.acc) ? val.acc : [];
    const accIds = new Set();
    for (const a of accList) {
      if (!a || !a.id) continue;
      const aid = String(a.id);
      accIds.add(aid);
      await client.query(
        'INSERT INTO ledger_accounts (id, name, open_bal) VALUES ($1,$2,$3) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, open_bal = EXCLUDED.open_bal',
        [aid, String(a.name || aid), toNum(a.open, 0)],
      );
    }
    const pushLedgerEntry = async (id, kind, d, acc, cat, party, amt, note, meta) => {
      const accountId = acc && accIds.has(String(acc)) ? String(acc) : null;
      await client.query(
        `INSERT INTO ledger_entries (id, entry_kind, entry_date, account_id, category, party_or_emp, amount, note, meta)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET
           entry_kind = EXCLUDED.entry_kind, entry_date = EXCLUDED.entry_date,
           account_id = EXCLUDED.account_id, category = EXCLUDED.category,
           party_or_emp = EXCLUDED.party_or_emp, amount = EXCLUDED.amount,
           note = EXCLUDED.note, meta = EXCLUDED.meta`,
        [String(id), kind, toPgDate(d) || '1970-01-01', accountId, String(cat || ''), String(party || ''), toNum(amt, 0), String(note || ''), JSON.stringify(meta || {})],
      );
    };
    if (Array.isArray(val.atx)) {
      for (const x of val.atx) {
        if (!x?.ref) continue;
        await pushLedgerEntry(`atx:${x.ref}`, 'atx', x.d, x.acc, '', '', x.amt, x.note, x);
      }
    }
    if (Array.isArray(val.sl)) {
      for (const x of val.sl) {
        if (!x?.id) continue;
        await pushLedgerEntry(`sale:${x.id}`, 'sale', x.d, x.acc, '', x.n, x.amt, '', x);
      }
    }
    if (Array.isArray(val.exp)) {
      for (const x of val.exp) {
        if (!x?.id) continue;
        await pushLedgerEntry(`exp:${x.id}`, 'exp', x.d, x.acc, x.cat, '', x.amt, x.note, x);
      }
    }
    if (Array.isArray(val.sal)) {
      for (const x of val.sal) {
        if (!x?.id) continue;
        await pushLedgerEntry(`sal:${x.id}`, 'sal', x.d, x.acc, x.t, x.w, x.amt, x.note, x);
      }
    }
  }
}

async function safeDelete(client, sql, params) {
  await client.query('SAVEPOINT sp_del');
  try {
    await client.query(sql, params);
    await client.query('RELEASE SAVEPOINT sp_del');
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_del');
    await client.query('RELEASE SAVEPOINT sp_del');
    if (err && err.code !== '23503') throw err;
  }
}

async function recordTombstone(client, storeName, recordKey) {
  await client.query('INSERT INTO sync_deletes (store_name, record_key) VALUES ($1, $2)', [
    String(storeName),
    String(recordKey),
  ]);
}

async function clearStoreData(client, store) {
  if (store === 'bills') {
    await client.query('DELETE FROM bill_payments');
    await client.query('DELETE FROM bill_lines');
    await client.query('DELETE FROM bills');
    await recordTombstone(client, 'bills.__clear__', '*');
  } else if (store === 'purchases') {
    await client.query('DELETE FROM purchase_lines');
    await client.query('DELETE FROM purchases');
    await recordTombstone(client, 'purchases.__clear__', '*');
  } else if (store === 'payments') {
    await client.query("DELETE FROM supplier_vouchers WHERE kind = 'payment'");
    await recordTombstone(client, 'payments.__clear__', '*');
  } else if (store === 'notes') {
    await client.query("DELETE FROM supplier_vouchers WHERE kind IN ('debit', 'credit')");
    await recordTombstone(client, 'notes.__clear__', '*');
  } else if (store === 'items') {
    await safeDelete(client, 'DELETE FROM items', []);
    await recordTombstone(client, 'items.__clear__', '*');
  } else if (store === 'customers') {
    await safeDelete(client, "DELETE FROM customers WHERE cust_key <> 'cash customer'", []);
    await recordTombstone(client, 'customers.__clear__', '*');
  } else if (store === 'suppliers') {
    await safeDelete(client, "DELETE FROM suppliers WHERE supplier_key <> 'general supplier'", []);
    await recordTombstone(client, 'suppliers.__clear__', '*');
  } else if (store === 'meta') {
    await client.query('DELETE FROM kits');
    await client.query('DELETE FROM syllabi');
    await client.query('DELETE FROM order_book');
    await client.query('DELETE FROM stock_adjustments');
    await client.query('DELETE FROM warehouse_stock');
    await client.query('DELETE FROM cash_rec_entries');
    await client.query('DELETE FROM recovery_targets');
    await client.query('DELETE FROM ledger_entries');
    await client.query('DELETE FROM ledger_accounts');
    await client.query('DELETE FROM customer_receipts');
    await client.query("DELETE FROM app_meta WHERE meta_key NOT IN ('auth', 'printer')");
    await recordTombstone(client, 'meta.__clear__', '*');
  }
}

async function preEnsureBatchStubs(client, ops) {
  const custMap = new Map();
  const supMap = new Map();
  const itemMap = new Map();

  for (const op of ops) {
    if (!op || op.op === 'delete' || op.op === 'clear') continue;
    const v = op.value;
    if (op.store === 'bills' && v) {
      const ck = String(v.custKey || '').trim();
      if (ck && !custMap.has(ck)) custMap.set(ck, String(v.customer || v.name || ck));
      if (Array.isArray(v.lines)) {
        for (const l of v.lines) {
          const code = Number(l?.code);
          if (Number.isInteger(code) && code > 0 && !itemMap.has(code)) {
            itemMap.set(code, String(l?.name || `Item #${code}`));
          }
        }
      }
    } else if (op.store === 'purchases' && v) {
      const sk = String(v.supplierKey || '').trim() || 'general supplier';
      if (!supMap.has(sk)) supMap.set(sk, String(v.supplier || sk));
      if (Array.isArray(v.lines)) {
        for (const l of v.lines) {
          const code = Number(l?.code);
          if (Number.isInteger(code) && code > 0 && !itemMap.has(code)) {
            itemMap.set(code, String(l?.name || `Item #${code}`));
          }
        }
      }
    } else if ((op.store === 'payments' || op.store === 'notes') && Array.isArray(v?.lines)) {
      for (const l of v.lines) {
        const sk = String(l?.supplierKey || '').trim() || 'general supplier';
        if (!supMap.has(sk)) supMap.set(sk, String(l?.supplier || sk));
      }
    }
  }

  if (custMap.size > 0) {
    await client.query(
      `INSERT INTO customers (cust_key, name, opening_balance)
       SELECT k, n, 0 FROM UNNEST($1::text[], $2::text[]) AS t(k, n)
       ON CONFLICT (cust_key) DO NOTHING`,
      [Array.from(custMap.keys()), Array.from(custMap.values())],
    );
  }
  if (supMap.size > 0) {
    await client.query(
      `INSERT INTO suppliers (supplier_key, name, opening_balance)
       SELECT k, n, 0 FROM UNNEST($1::text[], $2::text[]) AS t(k, n)
       ON CONFLICT (supplier_key) DO NOTHING`,
      [Array.from(supMap.keys()), Array.from(supMap.values())],
    );
  }
  if (itemMap.size > 0) {
    await client.query(
      `INSERT INTO items (code, item_name)
       SELECT c, n FROM UNNEST($1::int[], $2::text[]) AS t(c, n)
       ON CONFLICT (code) DO NOTHING`,
      [Array.from(itemMap.keys()), Array.from(itemMap.values())],
    );
  }
}

export async function applySyncOps(client, ops) {
  if (!Array.isArray(ops) || ops.length === 0) return;

  const clears = [];
  const masters = [];
  const regularBills = [];
  const returnBills = [];
  const txDocs = [];
  const metas = [];
  const deletes = [];

  for (const op of ops) {
    if (!op || !op.store || !op.op) continue;
    if (op.op === 'clear') {
      clears.push(op);
      continue;
    }
    if (op.op === 'delete') {
      deletes.push(op);
      continue;
    }
    if (op.store === 'suppliers' || op.store === 'customers' || op.store === 'items') {
      masters.push(op);
    } else if (op.store === 'bills') {
      if (op.value?.isReturn) returnBills.push(op);
      else regularBills.push(op);
    } else if (op.store === 'purchases' || op.store === 'payments' || op.store === 'notes') {
      txDocs.push(op);
    } else if (op.store === 'meta') {
      metas.push(op);
    }
  }

  // Order master puts: suppliers -> customers -> items
  const masterRank = { suppliers: 1, customers: 2, items: 3 };
  masters.sort((a, b) => (masterRank[a.store] || 9) - (masterRank[b.store] || 9));

  // Order meta puts: lists/auth/users before dependent tables like billpay
  const metaRank = { lists: 1, auth: 2, users: 3 };
  metas.sort((a, b) => (metaRank[String(a.key)] || 9) - (metaRank[String(b.key)] || 9));

  for (const op of clears) await clearStoreData(client, op.store);

  for (const op of masters) {
    if (op.store === 'suppliers') await upsertSupplier(client, op.value);
    else if (op.store === 'customers') await upsertCustomer(client, op.value);
    else if (op.store === 'items') await upsertItem(client, op.value);
  }

  // Batch-ensure any referenced customers/suppliers/items in 3 queries instead of per-row loops
  await preEnsureBatchStubs(client, [...regularBills, ...returnBills, ...txDocs]);

  for (const op of regularBills) await upsertBill(client, op.value, true);
  for (const op of returnBills) await upsertBill(client, op.value, true);

  for (const op of txDocs) {
    if (op.store === 'purchases') await upsertPurchase(client, op.value, true);
    else if (op.store === 'payments') await upsertSupplierVoucher(client, op.value, 'payment');
    else if (op.store === 'notes') await upsertSupplierVoucher(client, op.value, 'debit');
  }

  for (const op of metas) {
    await syncMetaEntry(client, op.key, op.value);
  }

  for (const op of deletes) {
    if (op.key == null) continue;
    if (op.store === 'bills') {
      await safeDelete(client, 'DELETE FROM bills WHERE bill_no = $1', [Number(op.key)]);
      await recordTombstone(client, 'bills', op.key);
    } else if (op.store === 'purchases') {
      await safeDelete(client, 'DELETE FROM purchases WHERE purchase_no = $1', [Number(op.key)]);
      await recordTombstone(client, 'purchases', op.key);
    } else if (op.store === 'payments') {
      await safeDelete(client, "DELETE FROM supplier_vouchers WHERE kind = 'payment' AND voucher_no = $1", [Number(op.key)]);
      await recordTombstone(client, 'payments', op.key);
    } else if (op.store === 'notes') {
      const nKey = String(op.key);
      const numMatch = nKey.match(/^(DN|CN|debit|credit)-(\d+)$/i);
      if (numMatch) {
        const tag = numMatch[1].toUpperCase();
        const k = tag === 'DN' || tag === 'DEBIT' ? 'debit' : 'credit';
        await safeDelete(
          client,
          'DELETE FROM supplier_vouchers WHERE kind = $1 AND voucher_no = $2',
          [k, Number(numMatch[2])],
        );
      } else if (/^\d+$/.test(nKey)) {
        await safeDelete(client, "DELETE FROM supplier_vouchers WHERE kind IN ('debit','credit') AND voucher_no = $1", [Number(nKey)]);
      }
      await recordTombstone(client, 'notes', op.key);
    } else if (op.store === 'items') {
      await safeDelete(client, 'DELETE FROM items WHERE code = $1', [Number(op.key)]);
      await recordTombstone(client, 'items', op.key);
    } else if (op.store === 'customers') {
      await safeDelete(client, 'DELETE FROM customers WHERE cust_key = $1', [String(op.key)]);
      await recordTombstone(client, 'customers', op.key);
    } else if (op.store === 'suppliers') {
      await safeDelete(client, 'DELETE FROM suppliers WHERE supplier_key = $1', [String(op.key)]);
      await recordTombstone(client, 'suppliers', op.key);
    } else if (op.store === 'meta') {
      await client.query('DELETE FROM app_meta WHERE meta_key = $1', [String(op.key)]);
      await recordTombstone(client, 'meta', op.key);
    }
  }
}

export async function pushFullSnapshot(client, snap) {
  if (!snap || typeof snap !== 'object') return;
  if (Array.isArray(snap.customers)) {
    for (const c of snap.customers) await upsertCustomer(client, c);
  }
  if (Array.isArray(snap.suppliers)) {
    for (const s of snap.suppliers) await upsertSupplier(client, s);
  }
  if (Array.isArray(snap.items)) {
    for (const it of snap.items) await upsertItem(client, it);
  }
  if (Array.isArray(snap.bills)) {
    const reg = snap.bills.filter((b) => !b?.isReturn);
    const ret = snap.bills.filter((b) => !!b?.isReturn);
    for (const b of reg) await upsertBill(client, b);
    for (const b of ret) await upsertBill(client, b);
  }
  if (Array.isArray(snap.purchases)) {
    for (const p of snap.purchases) await upsertPurchase(client, p);
  }
  if (Array.isArray(snap.payments)) {
    for (const v of snap.payments) await upsertSupplierVoucher(client, v, 'payment');
  }
  if (Array.isArray(snap.notes)) {
    for (const v of snap.notes) await upsertSupplierVoucher(client, v, 'debit');
  }

  const metaMappings = [
    ['lists', snap.lists],
    ['auth', snap.auth],
    ['users', snap.users],
    ['printer', snap.prn ?? snap.printer],
    ['billpay', snap.billPays ?? snap.billpay],
    ['custreceipts', snap.receipts ?? snap.custreceipts],
    ['custnotes', snap.custNotes ?? snap.custnotes],
    ['kits', snap.kits],
    ['syllabi', snap.syllabi],
    ['orderbook', snap.orderBook ?? snap.orderbook],
    ['stockadj', snap.stockAdj ?? snap.stockadj],
    ['whstock', snap.whStock ?? snap.whstock],
    ['billalias', snap.billAlias ?? snap.billalias],
    ['cashrec', snap.cashRec ?? snap.cashrec],
    ['ledger', snap.ledger],
    ['rectargets', snap.recTargets ?? snap.rectargets],
    ['cashreclists', snap.cashRecLists ?? snap.cashreclists],
  ];
  for (const [k, v] of metaMappings) {
    if (v !== undefined && v !== null) {
      await syncMetaEntry(client, k, v);
    }
  }
}

export async function pullFromNeon(client, sinceRaw) {
  const since =
    sinceRaw && !Number.isNaN(Date.parse(String(sinceRaw)))
      ? new Date(String(sinceRaw)).toISOString()
      : null;
  const full = !since;

  const { rows: timeRows } = await client.query('SELECT NOW()::text AS server_time');
  const serverTime = timeRows[0]?.server_time || new Date().toISOString();

  const sinceFilter = since ? 'updated_at >= ($1::timestamptz - interval \'2 seconds\')' : 'TRUE';
  const sinceParams = since ? [since] : [];

  const { rows: custRows } = await client.query(
    `SELECT * FROM customers WHERE ${sinceFilter} ORDER BY name`,
    sinceParams,
  );
  const customers = custRows.map((r) => ({
    key: r.cust_key,
    name: r.name,
    urduName: r.urdu_name || undefined,
    address: r.address || undefined,
    address2: r.address2 || undefined,
    person: r.person || undefined,
    town: r.town || undefined,
    custType: r.cust_type || undefined,
    salesman: r.salesman || undefined,
    tel: r.tel || undefined,
    mobile: r.mobile || undefined,
    email: r.email || undefined,
    ntn: r.ntn || undefined,
    cnic: r.cnic || undefined,
    creditLimit: r.credit_limit == null ? undefined : Number(r.credit_limit),
    creditDays: r.credit_days == null ? undefined : Number(r.credit_days),
    opening: Number(r.opening_balance || 0),
    note: r.note || undefined,
    oriel: r.oriel_data || undefined,
    createdOn: r.created_on || undefined,
    updatedOn: r.updated_on || undefined,
  }));

  const { rows: supRows } = await client.query(
    `SELECT * FROM suppliers WHERE ${sinceFilter} ORDER BY name`,
    sinceParams,
  );
  const supKeys = supRows.map((s) => s.supplier_key);
  const histBySup = new Map();
  if (supKeys.length) {
    const { rows: histRows } = await client.query(
      'SELECT * FROM supplier_history WHERE supplier_key = ANY($1::text[]) ORDER BY id',
      [supKeys],
    );
    for (const h of histRows) {
      if (!histBySup.has(h.supplier_key)) histBySup.set(h.supplier_key, []);
      const entry = [
        h.doc_date,
        h.trans_type,
        Number(h.doc_no),
        h.narration,
        Number(h.debit || 0),
        Number(h.credit || 0),
        h.detail_lines || undefined,
        h.invoice_no || undefined,
      ];
      histBySup.get(h.supplier_key).push(entry);
    }
  }
  const suppliers = supRows.map((r) => ({
    key: r.supplier_key,
    name: r.name,
    nameUrdu: r.name_urdu || undefined,
    address: r.address || undefined,
    address2: r.address2 || undefined,
    city: r.city || undefined,
    person: r.person || undefined,
    salesRep: r.sales_rep || undefined,
    manager: r.manager || undefined,
    banks: r.banks || undefined,
    tel: r.tel || undefined,
    mobile: r.mobile || undefined,
    email: r.email || undefined,
    opening: Number(r.opening_balance || 0),
    note: r.note || undefined,
    orielId: r.oriel_id || undefined,
    createdOn: r.created_on || undefined,
    updatedOn: r.updated_on || undefined,
    history: histBySup.get(r.supplier_key),
  }));

  const { rows: itemRows } = await client.query(
    `SELECT * FROM items WHERE ${sinceFilter} ORDER BY code`,
    sinceParams,
  );
  const itemCodes = itemRows.map((i) => Number(i.code));
  const barcodesByItem = new Map();
  const slabsByItem = new Map();
  if (itemCodes.length) {
    const { rows: bcRows } = await client.query(
      'SELECT item_code, slot, barcode, qty FROM item_barcodes WHERE item_code = ANY($1::int[]) ORDER BY slot',
      [itemCodes],
    );
    for (const bc of bcRows) {
      if (!barcodesByItem.has(bc.item_code)) barcodesByItem.set(bc.item_code, { b: [], q: [] });
      const grp = barcodesByItem.get(bc.item_code);
      grp.b[bc.slot - 1] = bc.barcode;
      grp.q[bc.slot - 1] = Number(bc.qty || 1);
    }
    const { rows: slRows } = await client.query(
      'SELECT item_code, slab_kind, tier, min_qty, rate, disc FROM item_slabs WHERE item_code = ANY($1::int[]) ORDER BY tier',
      [itemCodes],
    );
    for (const sl of slRows) {
      if (!slabsByItem.has(sl.item_code)) slabsByItem.set(sl.item_code, { rp: [], tp: [], td: [] });
      const grp = slabsByItem.get(sl.item_code);
      grp[sl.slab_kind][sl.tier - 1] = {
        qty: sl.min_qty == null ? '' : Number(sl.min_qty),
        rate: sl.rate == null ? '' : Number(sl.rate),
        disc: sl.disc == null ? '' : Number(sl.disc),
      };
    }
  }
  const items = itemRows.map((r) => {
    const bc = barcodesByItem.get(Number(r.code));
    const sl = slabsByItem.get(Number(r.code));
    return {
      code: Number(r.code),
      itemName: r.item_name,
      printDesc: r.print_desc || undefined,
      company: r.company || undefined,
      group: r.item_group || undefined,
      category: r.category || undefined,
      type: r.item_type || undefined,
      packing: r.packing || undefined,
      stockLevel: r.stock_level == null ? undefined : Number(r.stock_level),
      shelf: r.shelf || undefined,
      note: r.note || undefined,
      rp: r.rp == null ? undefined : Number(r.rp),
      discount: r.discount == null ? undefined : Number(r.discount),
      tp: r.tp == null ? undefined : Number(r.tp),
      tpDisc: r.tp_disc == null ? undefined : Number(r.tp_disc),
      pp: r.pp == null ? undefined : Number(r.pp),
      cost: r.cost == null ? undefined : Number(r.cost),
      wp: r.wp == null ? undefined : Number(r.wp),
      wpDisc: r.wp_disc == null ? undefined : Number(r.wp_disc),
      cartonQty: r.carton_qty == null ? 1 : Number(r.carton_qty),
      smComm: r.sm_comm == null ? undefined : Number(r.sm_comm),
      companyRate: r.company_rate == null ? undefined : Number(r.company_rate),
      flags: r.flags || undefined,
      sticker: r.sticker || undefined,
      barcodes: bc ? bc.b.filter((x) => x != null) : undefined,
      barcodeQtys: bc ? bc.q.filter((x) => x != null) : undefined,
      rpSlabs: sl?.rp?.length ? sl.rp : undefined,
      tpSlabs: sl?.tp?.length ? sl.tp : undefined,
      tdSlabs: sl?.td?.length ? sl.td : undefined,
      createdOn: r.created_on || undefined,
      updatedOn: r.updated_on || undefined,
      costUpdatedOn: r.cost_updated_on || undefined,
    };
  });

  const { rows: billRows } = await client.query(
    `SELECT * FROM bills WHERE ${sinceFilter} ORDER BY bill_no`,
    sinceParams,
  );
  const billNos = billRows.map((b) => Number(b.bill_no));
  const billLinesMap = new Map();
  if (billNos.length) {
    const { rows: blRows } = await client.query(
      'SELECT * FROM bill_lines WHERE bill_no = ANY($1::int[]) ORDER BY line_order',
      [billNos],
    );
    for (const l of blRows) {
      if (!billLinesMap.has(l.bill_no)) billLinesMap.set(l.bill_no, []);
      billLinesMap.get(l.bill_no).push({
        code: Number(l.item_code),
        name: l.item_name,
        qty: Number(l.qty),
        rate: Number(l.rate),
        printRate: l.print_rate == null ? undefined : Number(l.print_rate),
        disc: Number(l.disc || 0),
        discAmt: Number(l.disc_amt || 0),
        net: Number(l.net || 0),
        cost: Number(l.cost || 0),
      });
    }
  }
  const bills = billRows.map((r) => {
    const base = {
      no: Number(r.bill_no),
      dayNo: r.day_no || undefined,
      soldBy: r.sold_by || undefined,
      kind: r.kind,
      isReturn: r.is_return || undefined,
      returnOf: r.return_of || undefined,
      date: r.bill_date,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      lines: billLinesMap.get(r.bill_no) || [],
      totalQty: Number(r.total_qty || 0),
      gross: Number(r.gross || 0),
      lineDisc: Number(r.line_disc || 0),
      lessPct: Number(r.less_pct || 0),
      lessAmt: Number(r.less_amt || 0),
      net: Number(r.net || 0),
      prevBalance: r.prev_balance == null ? undefined : Number(r.prev_balance),
    };
    if (r.kind === 'trade') {
      Object.assign(base, {
        customer: r.customer_name || '',
        address: r.address || '',
        person: r.person || '',
        town: r.town || '',
        tel: r.tel || '',
        bookedBy: r.booked_by || '',
        note: r.note || '',
      });
    } else {
      Object.assign(base, {
        saleType: r.sale_type || '',
        custKey: r.cust_key || '',
        name: r.customer_name || 'Cash Customer',
        ref: r.ref_no || '',
        salesman: r.salesman || '',
      });
    }
    return base;
  });

  const { rows: purRows } = await client.query(
    `SELECT * FROM purchases WHERE ${sinceFilter} ORDER BY purchase_no`,
    sinceParams,
  );
  const purNos = purRows.map((p) => Number(p.purchase_no));
  const purLinesMap = new Map();
  if (purNos.length) {
    const { rows: plRows } = await client.query(
      'SELECT * FROM purchase_lines WHERE purchase_no = ANY($1::int[]) ORDER BY line_order',
      [purNos],
    );
    for (const l of plRows) {
      if (!purLinesMap.has(l.purchase_no)) purLinesMap.set(l.purchase_no, []);
      purLinesMap.get(l.purchase_no).push({
        code: Number(l.item_code),
        name: l.item_name,
        ctn: Number(l.ctn || 0),
        pack: Number(l.pack || 1),
        qty: Number(l.qty || 0),
        bon: Number(l.bon || 0),
        rate: Number(l.rate || 0),
        disc: Number(l.disc || 0),
        discAmt: Number(l.disc_amt || 0),
        net: Number(l.net || 0),
        nrv: l.nrv == null ? undefined : Number(l.nrv),
        costBefore: l.cost_before == null ? undefined : Number(l.cost_before),
        costAfter: l.cost_after == null ? undefined : Number(l.cost_after),
      });
    }
  }
  const purchases = purRows.map((r) => ({
    no: Number(r.purchase_no),
    isReturn: r.is_return || undefined,
    date: r.purchase_date,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
    supplier: r.supplier_name,
    supplierKey: r.supplier_key,
    invoiceNo: r.invoice_no || undefined,
    invoiceDate: r.invoice_date || undefined,
    remarks: r.remarks || undefined,
    lines: purLinesMap.get(r.purchase_no) || [],
    totalQty: Number(r.total_qty || 0),
    totalBon: Number(r.total_bon || 0),
    gross: Number(r.gross || 0),
    lineDisc: Number(r.line_disc || 0),
    netValue: Number(r.net_value || 0),
    lessPct: Number(r.less_pct || 0),
    lessAmt: Number(r.less_amt || 0),
    freight: Number(r.freight || 0),
    staxPct: Number(r.stax_pct || 0),
    staxAmt: Number(r.stax_amt || 0),
    adjust: Number(r.adjust || 0),
    net: Number(r.net || 0),
    prevBalance: r.prev_balance == null ? undefined : Number(r.prev_balance),
  }));

  const { rows: svRows } = await client.query(
    `SELECT * FROM supplier_vouchers WHERE ${sinceFilter} ORDER BY voucher_no`,
    sinceParams,
  );
  const svIds = svRows.map((v) => v.id);
  const svLinesMap = new Map();
  if (svIds.length) {
    const { rows: svlRows } = await client.query(
      'SELECT * FROM supplier_voucher_lines WHERE voucher_id = ANY($1::bigint[]) ORDER BY line_order',
      [svIds],
    );
    for (const l of svlRows) {
      if (!svLinesMap.has(l.voucher_id)) svLinesMap.set(l.voucher_id, []);
      svLinesMap.get(l.voucher_id).push({
        supplierKey: l.supplier_key,
        supplier: l.supplier,
        city: l.city || '',
        desc: l.description || '',
        amount: Number(l.amount || 0),
      });
    }
  }
  const payments = [];
  const notes = [];
  for (const r of svRows) {
    const noteId =
      r.kind === 'debit'
        ? `DN-${r.voucher_no}`
        : r.kind === 'credit'
          ? `CN-${r.voucher_no}`
          : undefined;
    const entry = {
      id: noteId,
      no: Number(r.voucher_no),
      kind: r.kind,
      mode: r.mode || 'Cash',
      date: r.voucher_date,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
      ref: r.ref_no || '',
      remarks: r.remarks || '',
      lines: svLinesMap.get(r.id) || [],
      total: Number(r.total || 0),
      by: r.created_by || '',
    };
    if (r.kind === 'payment') payments.push(entry);
    else notes.push(entry);
  }

  // Incremental normalized collections
  const { rows: bpRows } = await client.query(
    `SELECT * FROM bill_payments WHERE ${sinceFilter} ORDER BY bill_no`,
    sinceParams,
  );
  const billPays = bpRows.map((r) => ({
    no: Number(r.bill_no),
    amount: Number(r.amount || 0),
    cash: Number(r.cash || 0),
    change: Number(r.change_amt || 0),
    date: r.pay_date,
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    cashier: r.cashier || '',
  }));

  const { rows: crRows } = await client.query(
    `SELECT * FROM customer_receipts WHERE ${sinceFilter} ORDER BY receipt_no`,
    sinceParams,
  );
  const crIds = crRows.map((c) => c.id);
  const crLinesMap = new Map();
  if (crIds.length) {
    const { rows: crlRows } = await client.query(
      'SELECT * FROM customer_receipt_lines WHERE receipt_id = ANY($1::bigint[]) ORDER BY line_order',
      [crIds],
    );
    for (const l of crlRows) {
      if (!crLinesMap.has(l.receipt_id)) crLinesMap.set(l.receipt_id, []);
      crLinesMap.get(l.receipt_id).push({
        key: l.cust_key,
        name: l.cust_name,
        town: l.town || '',
        desc: l.description || '',
        amount: Number(l.amount || 0),
      });
    }
  }
  const receipts = [];
  const custNotes = [];
  for (const r of crRows) {
    const cnId =
      r.kind === 'debit'
        ? `DN-${r.receipt_no}`
        : r.kind === 'credit'
          ? `CN-${r.receipt_no}`
          : undefined;
    const entry = {
      id: cnId,
      no: Number(r.receipt_no),
      kind: r.kind,
      date: r.receipt_date,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
      ref: r.ref_no || '',
      remarks: r.remarks || '',
      salesman: r.salesman || '',
      lines: crLinesMap.get(r.id) || [],
      total: Number(r.total || 0),
      by: r.created_by || '',
    };
    if (r.kind === 'receipt') receipts.push(entry);
    else custNotes.push(entry);
  }

  const { rows: kitRows } = await client.query(`SELECT * FROM kits WHERE ${sinceFilter}`, sinceParams);
  const kits = [];
  if (kitRows.length) {
    const { rows: klRows } = await client.query(
      'SELECT * FROM kit_lines WHERE kit_id = ANY($1::text[]) ORDER BY line_order',
      [kitRows.map((x) => x.id)],
    );
    const klMap = new Map();
    for (const l of klRows) {
      if (!klMap.has(l.kit_id)) klMap.set(l.kit_id, []);
      klMap.get(l.kit_id).push({ code: Number(l.item_code), qty: Number(l.qty) });
    }
    for (const r of kitRows) {
      kits.push({
        id: r.id,
        school: r.school,
        cls: r.cls,
        lines: klMap.get(r.id) || [],
        updatedOn: r.updated_on || undefined,
      });
    }
  }

  const { rows: sylRows } = await client.query(`SELECT * FROM syllabi WHERE ${sinceFilter}`, sinceParams);
  const syllabi = sylRows.map((r) => ({
    id: r.id,
    year: r.syl_year,
    school: r.school,
    type: r.syl_type || '',
    cell: r.cell || '',
    contact: r.contact || '',
    subjects: r.subjects || [],
    classes: r.classes || [],
    updatedOn: r.updated_on || undefined,
  }));

  const { rows: obRows } = await client.query(`SELECT * FROM order_book WHERE ${sinceFilter}`, sinceParams);
  const orderBook = [];
  if (obRows.length) {
    const { rows: oblRows } = await client.query(
      'SELECT * FROM order_book_lines WHERE order_id = ANY($1::text[]) ORDER BY line_order',
      [obRows.map((x) => x.id)],
    );
    const oblMap = new Map();
    for (const l of oblRows) {
      if (!oblMap.has(l.order_id)) oblMap.set(l.order_id, []);
      oblMap.get(l.order_id).push({
        code: Number(l.item_code),
        name: l.item_name,
        ctn: Number(l.ctn || 0),
        loose: Number(l.loose || 0),
        qty: Number(l.qty || 0),
      });
    }
    for (const r of obRows) {
      orderBook.push({
        id: r.id,
        no: Number(r.order_no),
        date: r.order_date,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        user: r.created_by || '',
        supplierKey: r.supplier_key || '',
        supplierName: r.supplier_name || '',
        remarks: r.remarks || '',
        sentAt: r.sent_at ? new Date(r.sent_at).toISOString() : undefined,
        lines: oblMap.get(r.id) || [],
      });
    }
  }

  const { rows: saRows } = await client.query(
    `SELECT * FROM stock_adjustments WHERE ${sinceFilter}`,
    sinceParams,
  );
  const stockAdj = [];
  if (saRows.length) {
    const { rows: salRows } = await client.query(
      'SELECT * FROM stock_adjustment_lines WHERE adj_id = ANY($1::text[]) ORDER BY line_order',
      [saRows.map((x) => x.id)],
    );
    const salMap = new Map();
    for (const l of salRows) {
      if (!salMap.has(l.adj_id)) salMap.set(l.adj_id, []);
      salMap.get(l.adj_id).push({
        code: Number(l.item_code),
        name: l.item_name,
        qty: l.qty == null ? undefined : Number(l.qty),
        system: l.system_qty == null ? undefined : Number(l.system_qty),
        counted: l.counted_qty == null ? undefined : Number(l.counted_qty),
        diff: l.diff_qty == null ? undefined : Number(l.diff_qty),
        cost: l.cost == null ? undefined : Number(l.cost),
      });
    }
    for (const r of saRows) {
      stockAdj.push({
        id: r.id,
        no: Number(r.adj_no),
        type: r.adj_type,
        date: r.adj_date,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        user: r.created_by || '',
        reason: r.reason || '',
        remarks: r.remarks || '',
        lines: salMap.get(r.id) || [],
      });
    }
  }

  const { rows: whRows } = await client.query(
    `SELECT * FROM warehouse_stock WHERE ${sinceFilter}`,
    sinceParams,
  );
  const whStock = [];
  if (whRows.length) {
    const { rows: whlRows } = await client.query(
      'SELECT * FROM warehouse_stock_lines WHERE wh_id = ANY($1::text[]) ORDER BY line_order',
      [whRows.map((x) => x.id)],
    );
    const whlMap = new Map();
    for (const l of whlRows) {
      if (!whlMap.has(l.wh_id)) whlMap.set(l.wh_id, []);
      whlMap.get(l.wh_id).push({
        code: Number(l.item_code),
        name: l.item_name,
        qty: Number(l.qty || 0),
      });
    }
    for (const r of whRows) {
      whStock.push({
        id: r.id,
        no: Number(r.wh_no),
        type: r.wh_type,
        date: r.wh_date,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        user: r.created_by || '',
        party: r.party || '',
        remarks: r.remarks || '',
        lines: whlMap.get(r.id) || [],
      });
    }
  }

  const { rows: crWorkerRows } = await client.query(
    `SELECT * FROM cash_rec_entries WHERE ${sinceFilter}`,
    sinceParams,
  );
  const cashRec = crWorkerRows.map((r) => ({
    id: Number(r.id),
    emp: r.emp || '',
    route: r.route || '',
    date: r.entry_date,
    party: r.party || '',
    notes: r.notes || {},
    total: Number(r.total || 0),
    remarks: r.remarks || '',
    createdAt: r.created_at ? new Date(r.created_at).toISOString() : undefined,
  }));

  const { rows: rtRows } = await client.query(
    `SELECT * FROM recovery_targets WHERE ${sinceFilter}`,
    sinceParams,
  );
  const recTargets = {};
  for (const r of rtRows) {
    if (!recTargets[r.target_month]) recTargets[r.target_month] = {};
    recTargets[r.target_month][r.salesman] = Number(r.target_amount || 0);
  }

  // App metadata & union lists changed since `since`
  const { rows: metaRows } = await client.query(
    `SELECT meta_key, meta_value FROM app_meta WHERE ${sinceFilter}`,
    sinceParams,
  );
  const metaMap = new Map(metaRows.map((m) => [m.meta_key, m.meta_value]));

  let lists = undefined;
  if (full || metaMap.has('lists')) {
    const { rows: mlRows } = await client.query('SELECT list_kind, value FROM master_lists ORDER BY value');
    const { rows: smRows } = await client.query('SELECT name, tel, cnic, address FROM salesmen WHERE active = TRUE ORDER BY name');
    const outLists = {
      company: [],
      group: [],
      category: [],
      type: [],
      salesman: smRows.map((s) => s.name),
      city: [],
      town: [],
      custType: [],
      smInfo: smRows.map((s) => ({
        name: s.name,
        tel: s.tel || '',
        cnic: s.cnic || '',
        address: s.address || '',
      })),
    };
    for (const r of mlRows) {
      if (Array.isArray(outLists[r.list_kind])) outLists[r.list_kind].push(r.value);
    }
    lists = outLists;
  }

  let users = undefined;
  let auth = undefined;
  const { rows: puChanged } =
    full || metaMap.has('auth') || metaMap.has('users')
      ? { rows: [1] }
      : await client.query(`SELECT 1 FROM pos_users WHERE ${sinceFilter} LIMIT 1`, sinceParams);
  if (puChanged.length > 0) {
    const { rows: userRows } = await client.query('SELECT * FROM pos_users ORDER BY user_key');
    const nonAdmin = [];
    for (const u of userRows) {
      if (u.is_admin) {
        auth = { user: u.username, hash: u.password_hash, changedOn: u.changed_on || undefined };
      } else {
        nonAdmin.push({
          key: u.user_key,
          user: u.username,
          hash: u.password_hash,
          perms: u.perms || {},
          createdOn: u.created_on || undefined,
          changedOn: u.changed_on || undefined,
        });
      }
    }
    users = nonAdmin;
  }

  const { rows: laRows } = await client.query(
    `SELECT * FROM ledger_accounts WHERE ${sinceFilter}`,
    sinceParams,
  );
  const { rows: leRows } = await client.query(
    `SELECT * FROM ledger_entries WHERE ${sinceFilter} ORDER BY entry_date, id`,
    sinceParams,
  );
  let ledger = metaMap.get('ledger') && typeof metaMap.get('ledger') === 'object' ? { ...metaMap.get('ledger') } : undefined;
  if (laRows.length > 0 || leRows.length > 0) {
    ledger = ledger || {};
    ledger.acc = laRows.map((a) => ({ id: a.id, name: a.name, open: Number(a.open_bal || 0) }));
    ledger.atx = [];
    ledger.sl = [];
    ledger.exp = [];
    ledger.sal = [];
    for (const r of leRows) {
      const m = r.meta && typeof r.meta === 'object' ? r.meta : null;
      if (r.entry_kind === 'atx') {
        ledger.atx.push(m || { ref: r.id.replace(/^atx:/, ''), d: r.entry_date, acc: r.account_id || '', amt: Number(r.amount || 0), note: r.note || '' });
      } else if (r.entry_kind === 'sale') {
        ledger.sl.push(m || { id: r.id.replace(/^sale:/, ''), d: r.entry_date, t: 0, n: r.party_or_emp || '', amt: Number(r.amount || 0), acc: r.account_id || '' });
      } else if (r.entry_kind === 'exp') {
        ledger.exp.push(m || { id: r.id.replace(/^exp:/, ''), d: r.entry_date, cat: r.category || '', amt: Number(r.amount || 0), acc: r.account_id || '', note: r.note || '' });
      } else if (r.entry_kind === 'sal') {
        ledger.sal.push(m || { id: r.id.replace(/^sal:/, ''), d: r.entry_date, w: r.party_or_emp || '', t: r.category || '', amt: Number(r.amount || 0), acc: r.account_id || '', note: r.note || '' });
      }
    }
  }

  // Tombstones since `since`
  let deletes = [];
  if (since) {
    const { rows: delRows } = await client.query(
      'SELECT store_name, record_key FROM sync_deletes WHERE deleted_at >= ($1::timestamptz - interval \'2 seconds\') ORDER BY id',
      [since],
    );
    deletes = delRows.map((d) => ({ store: d.store_name, key: d.record_key }));
  }

  return {
    ok: true,
    full,
    serverTime,
    customers,
    suppliers,
    items,
    bills,
    purchases,
    payments,
    notes,
    billPays,
    receipts,
    custNotes,
    kits,
    syllabi,
    orderBook,
    stockAdj,
    whStock,
    cashRec,
    recTargets,
    lists,
    auth,
    users,
    prn: metaMap.get('printer'),
    cashRecLists: metaMap.get('cashreclists'),
    billAlias: metaMap.get('billalias'),
    ledger,
    deletes,
  };
}
