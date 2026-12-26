import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

// Load .env manually if process.env lacks DATABASE_URL_UNPOOLED (supports running directly via node)
function loadDotEnv() {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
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

const connStr = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!connStr) {
  console.error('ERROR: DATABASE_URL_UNPOOLED or DATABASE_URL is not set.');
  process.exit(1);
}

const schemaPath = path.join(__dirname, 'schema.sql');
const schemaSql = fs.readFileSync(schemaPath, 'utf8');

const client = new pg.Client({
  connectionString: connStr,
  ssl: { rejectUnauthorized: false },
});

try {
  await client.connect();
  console.log('Connected to Neon PostgreSQL Cloud.');

  await client.query('BEGIN');
  await client.query(schemaSql);
  await client.query('COMMIT');
  console.log('Schema applied cleanly inside transaction.');

  // Seed essential baseline system records (idempotent)
  await client.query(
    `INSERT INTO suppliers (supplier_key, name, tel, opening_balance)
     VALUES ('general supplier', 'General Supplier', '03336362507', 0)
     ON CONFLICT (supplier_key) DO NOTHING`,
  );
  await client.query(
    `INSERT INTO customers (cust_key, name, opening_balance)
     VALUES ('cash customer', 'Cash Customer', 0)
     ON CONFLICT (cust_key) DO NOTHING`,
  );

  // Seed admin user (admin / adminhsp123) into pos_users and app_meta
  const adminHash = crypto.createHash('sha256').update('nbd-pos:adminhsp123').digest('hex');
  await client.query(
    `INSERT INTO pos_users (user_key, username, password_hash, is_admin, perms, created_on)
     VALUES ('admin', 'admin', $1, TRUE, '{}'::jsonb, CURRENT_DATE)
     ON CONFLICT (user_key) DO UPDATE SET
       password_hash = EXCLUDED.password_hash,
       is_admin = TRUE`,
    [adminHash],
  );
  await client.query(
    `INSERT INTO app_meta (meta_key, meta_value)
     VALUES ('auth', $1)
     ON CONFLICT (meta_key) DO UPDATE SET meta_value = EXCLUDED.meta_value`,
    [JSON.stringify({ user: 'admin', hash: adminHash })],
  );
  console.log('Seeded admin login in pos_users & app_meta (username: admin).');

  // Verify created tables and views
  const { rows: tables } = await client.query(`
    SELECT table_name, table_type
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_type, table_name
  `);
  const { rows: indexes } = await client.query(`
    SELECT COUNT(*)::int AS cnt
    FROM pg_indexes
    WHERE schemaname = 'public'
  `);
  const { rows: fks } = await client.query(`
    SELECT COUNT(*)::int AS cnt
    FROM information_schema.table_constraints
    WHERE constraint_schema = 'public' AND constraint_type = 'FOREIGN KEY'
  `);

  console.log(`\nVerified ${tables.length} tables & views in Neon public schema:`);
  tables.forEach((t) => {
    console.log(`  - ${t.table_name} (${t.table_type})`);
  });
  console.log(`\nForeign keys: ${fks[0].cnt} | Indexes: ${indexes[0].cnt}`);
} catch (err) {
  try {
    await client.query('ROLLBACK');
  } catch {
    /* ignore */
  }
  console.error('Migration failed:', err);
  process.exit(1);
} finally {
  await client.end();
}
