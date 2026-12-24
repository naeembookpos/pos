import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function loadDotEnv() {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadDotEnv();

const connStr = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
if (!connStr) {
  console.error('ERROR: DATABASE_URL is not configured in .env');
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString: connStr,
  ssl: { rejectUnauthorized: false },
  max: 10,
});

const PORT = Number(process.env.PORT || 4180);

function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    json(res, 204, {});
    return;
  }

  try {
    const url = new URL(req.url || '/', `http://localhost:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/api/health') {
      const { rows } = await pool.query('SELECT NOW() AS server_time, current_database() AS db');
      const { rows: cnts } = await pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM items) AS items,
          (SELECT COUNT(*)::int FROM bills) AS bills,
          (SELECT COUNT(*)::int FROM purchases) AS purchases,
          (SELECT COUNT(*)::int FROM customers) AS customers,
          (SELECT COUNT(*)::int FROM suppliers) AS suppliers
      `);
      json(res, 200, { ok: true, ...rows[0], counts: cnts[0] });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/sync/push') {
      const snap = await readBody(req);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        if (Array.isArray(snap.customers)) {
          for (const c of snap.customers) {
            await client.query(
              `INSERT INTO customers (cust_key, name, urdu_name, address, address2, person, town, cust_type, salesman, tel, mobile, email, ntn, cnic, credit_limit, credit_days, opening_balance, note, oriel_data, created_on, updated_on)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
               ON CONFLICT (cust_key) DO UPDATE SET
                 name=EXCLUDED.name, town=EXCLUDED.town, cust_type=EXCLUDED.cust_type, salesman=EXCLUDED.salesman,
                 tel=EXCLUDED.tel, opening_balance=EXCLUDED.opening_balance, updated_on=EXCLUDED.updated_on`,
              [
                c.key, c.name || '', c.urduName || '', c.address || '', String(c.address2 || ''),
                c.person || '', c.town || '', c.custType || '', c.salesman || '', c.tel || '',
                c.mobile || '', c.email || '', c.ntn || '', c.cnic || '',
                c.creditLimit === '' || c.creditLimit == null ? null : Number(c.creditLimit),
                c.creditDays === '' || c.creditDays == null ? null : Number(c.creditDays),
                Number(c.opening || 0), c.note || '', c.oriel ? JSON.stringify(c.oriel) : null,
                c.createdOn || null, c.updatedOn || null,
              ],
            );
          }
        }

        if (Array.isArray(snap.suppliers)) {
          for (const s of snap.suppliers) {
            await client.query(
              `INSERT INTO suppliers (supplier_key, name, name_urdu, address, address2, city, person, sales_rep, manager, banks, tel, mobile, email, opening_balance, note, oriel_id, created_on, updated_on)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
               ON CONFLICT (supplier_key) DO UPDATE SET
                 name=EXCLUDED.name, city=EXCLUDED.city, tel=EXCLUDED.tel, opening_balance=EXCLUDED.opening_balance, updated_on=EXCLUDED.updated_on`,
              [
                s.key, s.name || '', s.nameUrdu || s.urduName || '', s.address || '', s.address2 || '',
                s.city || '', s.person || '', s.salesRep || '', s.manager || '', s.banks || '',
                s.tel || '', s.mobile || '', s.email || '', Number(s.opening || 0), s.note || '',
                s.orielId || null, s.createdOn || null, s.updatedOn || null,
              ],
            );
          }
        }

        if (Array.isArray(snap.items)) {
          for (const it of snap.items) {
            await client.query(
              `INSERT INTO items (code, item_name, print_desc, company, item_group, category, item_type, packing, stock_level, shelf, note, rp, discount, tp, tp_disc, pp, cost, wp, wp_disc, carton_qty, sm_comm, company_rate, flags, sticker, created_on, updated_on, cost_updated_on)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
               ON CONFLICT (code) DO UPDATE SET
                 item_name=EXCLUDED.item_name, company=EXCLUDED.company, item_group=EXCLUDED.item_group,
                 rp=EXCLUDED.rp, tp=EXCLUDED.tp, pp=EXCLUDED.pp, cost=EXCLUDED.cost, updated_on=EXCLUDED.updated_on`,
              [
                Number(it.code), it.itemName || '', it.printDesc || '', it.company || '',
                it.group || '', it.category || '', it.type || '', it.packing || '',
                it.stockLevel === '' || it.stockLevel == null ? null : Number(it.stockLevel),
                it.shelf || '', it.note || '',
                it.rp === '' || it.rp == null ? null : Number(it.rp),
                it.discount === '' || it.discount == null ? null : Number(it.discount),
                it.tp === '' || it.tp == null ? null : Number(it.tp),
                it.tpDisc === '' || it.tpDisc == null ? null : Number(it.tpDisc),
                it.pp === '' || it.pp == null ? null : Number(it.pp),
                it.cost === '' || it.cost == null ? null : Number(it.cost),
                it.wp === '' || it.wp == null ? null : Number(it.wp),
                it.wpDisc === '' || it.wpDisc == null ? null : Number(it.wpDisc),
                it.cartonQty === '' || it.cartonQty == null ? 1 : Number(it.cartonQty),
                it.smComm === '' || it.smComm == null ? null : Number(it.smComm),
                it.companyRate === '' || it.companyRate == null ? null : Number(it.companyRate),
                JSON.stringify(it.flags || {}),
                JSON.stringify(it.sticker || {}),
                it.createdOn || null, it.updatedOn || null, it.costUpdatedOn || null,
              ],
            );
          }
        }

        if (Array.isArray(snap.bills)) {
          for (const b of snap.bills) {
            await client.query(
              `INSERT INTO bills (bill_no, day_no, sold_by, kind, is_return, return_of, bill_date, sale_type, cust_key, customer_name, ref_no, salesman, address, person, town, tel, booked_by, note, total_qty, gross, line_disc, less_pct, less_amt, net, prev_balance)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
               ON CONFLICT (bill_no) DO NOTHING`,
              [
                Number(b.no), b.dayNo || null, b.soldBy || '', b.kind || 'retail', !!b.isReturn,
                b.returnOf || null, b.date, b.saleType || '', b.custKey || null,
                b.customer || b.name || '', b.ref || '', b.salesman || '', b.address || '',
                b.person || '', b.town || '', b.tel || '', b.bookedBy || '', b.note || '',
                Number(b.totalQty || 0), Number(b.gross || 0), Number(b.lineDisc || 0),
                Number(b.lessPct || 0), Number(b.lessAmt || 0), Number(b.net || 0),
                b.prevBalance == null ? null : Number(b.prevBalance),
              ],
            );
            const { rows: existingLines } = await client.query(
              'SELECT COUNT(*)::int AS cnt FROM bill_lines WHERE bill_no = $1',
              [Number(b.no)],
            );
            if (existingLines[0].cnt === 0 && Array.isArray(b.lines)) {
              for (let idx = 0; idx < b.lines.length; idx++) {
                const l = b.lines[idx];
                await client.query(
                  `INSERT INTO bill_lines (bill_no, line_order, item_code, item_name, qty, rate, print_rate, disc, disc_amt, net, cost)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
                  [
                    Number(b.no), idx + 1, Number(l.code), l.name || '',
                    Number(l.qty || 0), Number(l.rate || 0),
                    l.printRate == null ? null : Number(l.printRate),
                    Number(l.disc || 0), Number(l.discAmt || 0), Number(l.net || 0),
                    Number(l.cost || 0),
                  ],
                );
              }
            }
          }
        }

        if (Array.isArray(snap.purchases)) {
          for (const p of snap.purchases) {
            await client.query(
              `INSERT INTO purchases (purchase_no, is_return, purchase_date, supplier_key, supplier_name, invoice_no, invoice_date, remarks, total_qty, total_bon, gross, line_disc, net_value, less_pct, less_amt, freight, stax_pct, stax_amt, adjust, net, prev_balance)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
               ON CONFLICT (purchase_no) DO NOTHING`,
              [
                Number(p.no), !!p.isReturn, p.date, p.supplierKey, p.supplier || '',
                p.invoiceNo || '', p.invoiceDate || null, p.remarks || '',
                Number(p.totalQty || 0), Number(p.totalBon || 0), Number(p.gross || 0),
                Number(p.lineDisc || 0), Number(p.netValue || 0), Number(p.lessPct || 0),
                Number(p.lessAmt || 0), Number(p.freight || 0), Number(p.staxPct || 0),
                Number(p.staxAmt || 0), Number(p.adjust || 0), Number(p.net || 0),
                p.prevBalance == null ? null : Number(p.prevBalance),
              ],
            );
            const { rows: existingLines } = await client.query(
              'SELECT COUNT(*)::int AS cnt FROM purchase_lines WHERE purchase_no = $1',
              [Number(p.no)],
            );
            if (existingLines[0].cnt === 0 && Array.isArray(p.lines)) {
              for (let idx = 0; idx < p.lines.length; idx++) {
                const l = p.lines[idx];
                await client.query(
                  `INSERT INTO purchase_lines (purchase_no, line_order, item_code, item_name, ctn, pack, qty, bon, rate, disc, disc_amt, net, nrv, cost_before, cost_after)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
                  [
                    Number(p.no), idx + 1, Number(l.code), l.name || '',
                    Number(l.ctn || 0), Number(l.pack || 1), Number(l.qty || 0),
                    Number(l.bon || 0), Number(l.rate || 0), Number(l.disc || 0),
                    Number(l.discAmt || 0), Number(l.net || 0),
                    l.nrv == null ? null : Number(l.nrv),
                    l.costBefore == null ? null : Number(l.costBefore),
                    l.costAfter == null ? null : Number(l.costAfter),
                  ],
                );
              }
            }
          }
        }

        if (snap.printer || snap.lists) {
          if (snap.printer) {
            await client.query(
              `INSERT INTO app_meta (meta_key, meta_value) VALUES ('printer', $1)
               ON CONFLICT (meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value`,
              [JSON.stringify(snap.printer)],
            );
          }
          if (snap.lists) {
            await client.query(
              `INSERT INTO app_meta (meta_key, meta_value) VALUES ('lists', $1)
               ON CONFLICT (meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value`,
              [JSON.stringify(snap.lists)],
            );
          }
        }

        await client.query('COMMIT');
        json(res, 200, { ok: true, syncedAt: new Date().toISOString() });
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
      return;
    }

    json(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    json(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, () => {
  console.log(`Neon POS API listening at http://localhost:${PORT}`);
});
