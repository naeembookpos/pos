import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { applySyncOps, pullFromNeon, pushFullSnapshot } from './syncHelpers.mjs';

// Return SQL DATE columns (OID 1082) verbatim as 'YYYY-MM-DD' to prevent UTC timezone shifts
pg.types.setTypeParser(1082, (v) => v);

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
  idleTimeoutMillis: 20000,
  connectionTimeoutMillis: 15000,
  keepAlive: true,
});

pool.on('error', (err) => {
  console.error('PG pool idle error (recovered automatically on next query):', err.message);
});

async function withPgRetry(fn) {
  try {
    return await fn();
  } catch (err) {
    const code = err && typeof err === 'object' ? String(err.code || '') : '';
    const msg = err instanceof Error ? err.message : String(err);
    const transient =
      code === 'ECONNRESET' ||
      code === 'ETIMEDOUT' ||
      code === 'EPIPE' ||
      code === '57P01' ||
      code === '57P03' ||
      /Connection terminated|closed unexpectedly|timeout/i.test(msg);
    if (!transient) throw err;
    return await fn();
  }
}

const PORT = Number(process.env.PORT || 4180);

const allowedOrigins = new Set(
  [process.env.FRONTEND_URL || '', ...(process.env.CORS_ORIGIN || '').split(',')]
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean),
);

function resolveCorsOrigin(req) {
  if (allowedOrigins.size === 0 || allowedOrigins.has('*')) return '*';
  const reqOrigin = String(req?.headers?.origin || '')
    .trim()
    .replace(/\/+$/, '');
  if (reqOrigin && allowedOrigins.has(reqOrigin)) return reqOrigin;
  // Allow localhost dev/preview alongside configured production frontend URL
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin)) return reqOrigin;
  return Array.from(allowedOrigins)[0];
}

function json(res, status, data, req) {
  const allowOrigin = resolveCorsOrigin(req);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...(allowOrigin !== '*' ? { Vary: 'Origin' } : {}),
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
    json(res, 204, {}, req);
    return;
  }

  try {
    const url = new URL(req.url || '/', `http://localhost:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/') {
      json(
        res,
        200,
        {
          ok: true,
          service: 'nbd-pos-api',
          frontend: process.env.FRONTEND_URL || null,
          endpoints: ['/api/health', '/api/auth/login', '/api/sync/pull', '/api/sync/ops', '/api/sync/push'],
        },
        req,
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/health') {
      const data = await withPgRetry(async () => {
        const { rows } = await pool.query('SELECT NOW() AS server_time, current_database() AS db');
        const { rows: cnts } = await pool.query(`
          SELECT
            (SELECT COUNT(*)::int FROM items) AS items,
            (SELECT COUNT(*)::int FROM bills) AS bills,
            (SELECT COUNT(*)::int FROM purchases) AS purchases,
            (SELECT COUNT(*)::int FROM customers) AS customers,
            (SELECT COUNT(*)::int FROM suppliers) AS suppliers
        `);
        return { ok: true, ...rows[0], counts: cnts[0] };
      });
      json(res, 200, data, req);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/auth/login') {
      const { username, passwordHash } = await readBody(req);
      const key = String(username || '').trim().toLowerCase();
      if (!key || !passwordHash) {
        json(res, 400, { ok: false, error: 'Missing credentials' }, req);
        return;
      }
      const { rows } = await withPgRetry(() =>
        pool.query(
          'SELECT user_key, username, password_hash, is_admin, perms FROM pos_users WHERE user_key = $1',
          [key],
        ),
      );
      if (rows.length === 0 || rows[0].password_hash !== passwordHash) {
        json(res, 401, { ok: false, error: 'Invalid credentials' }, req);
        return;
      }
      const u = rows[0];
      json(
        res,
        200,
        {
          ok: true,
          user: { name: u.username, key: u.user_key, admin: !!u.is_admin, perms: u.perms || {} },
        },
        req,
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/sync/pull') {
      const since = url.searchParams.get('since') || '';
      const result = await withPgRetry(async () => {
        const client = await pool.connect();
        try {
          return await pullFromNeon(client, since);
        } finally {
          client.release();
        }
      });
      json(res, 200, result, req);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/sync/ops') {
      const { ops } = await readBody(req);
      if (!Array.isArray(ops)) {
        json(res, 400, { ok: false, error: 'Invalid ops array' }, req);
        return;
      }
      await withPgRetry(async () => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await applySyncOps(client, ops);
          await client.query('COMMIT');
        } catch (e) {
          await client.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      });
      json(res, 200, { ok: true, applied: ops.length, syncedAt: new Date().toISOString() }, req);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/sync/push') {
      const snap = await readBody(req);
      await withPgRetry(async () => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await pushFullSnapshot(client, snap);
          await client.query('COMMIT');
        } catch (e) {
          await client.query('ROLLBACK').catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      });
      json(res, 200, { ok: true, syncedAt: new Date().toISOString() }, req);
      return;
    }

    json(res, 404, { error: 'Not found' }, req);
  } catch (err) {
    console.error(err);
    json(res, 500, { error: err instanceof Error ? err.message : String(err) }, req);
  }
});

server.listen(PORT, () => {
  console.log(`Neon POS API listening at http://localhost:${PORT}`);
});
