-- =============================================================================
-- New Naeem Book Depot & General Store - POS
-- Normalized PostgreSQL Schema for Neon DB Cloud
-- =============================================================================

-- Helper trigger function for updated_at timestamps
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- -----------------------------------------------------------------------------
-- 1. Master Reference Lists & Salesmen
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS master_lists (
  list_kind   TEXT NOT NULL CHECK (list_kind IN ('company', 'group', 'category', 'type', 'city', 'town', 'custType')),
  value       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (list_kind, value)
);

CREATE TABLE IF NOT EXISTS salesmen (
  name        TEXT PRIMARY KEY,
  tel         TEXT NOT NULL DEFAULT '',
  cnic        TEXT NOT NULL DEFAULT '',
  address     TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_salesmen_updated ON salesmen;
CREATE TRIGGER trg_salesmen_updated
  BEFORE UPDATE ON salesmen
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Users, Authentication & Application Settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pos_users (
  user_key      TEXT PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_admin      BOOLEAN NOT NULL DEFAULT FALSE,
  perms         JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_on    DATE,
  changed_on    DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_pos_users_updated ON pos_users;
CREATE TRIGGER trg_pos_users_updated
  BEFORE UPDATE ON pos_users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS app_meta (
  meta_key    TEXT PRIMARY KEY,
  meta_value  JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_app_meta_updated ON app_meta;
CREATE TRIGGER trg_app_meta_updated
  BEFORE UPDATE ON app_meta
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Inventory Catalog, Multi-Barcodes (1..15) & Quantity Slabs
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS items (
  code              INTEGER PRIMARY KEY CHECK (code > 0),
  item_name         TEXT NOT NULL,
  print_desc        TEXT NOT NULL DEFAULT '',
  company           TEXT NOT NULL DEFAULT '',
  item_group        TEXT NOT NULL DEFAULT '',
  category          TEXT NOT NULL DEFAULT '',
  item_type         TEXT NOT NULL DEFAULT '',
  packing           TEXT NOT NULL DEFAULT '',
  stock_level       NUMERIC(12, 2),
  shelf             TEXT NOT NULL DEFAULT '',
  note              TEXT NOT NULL DEFAULT '',
  rp                NUMERIC(12, 2),
  discount          NUMERIC(7, 2) CHECK (discount IS NULL OR (discount >= 0 AND discount <= 100)),
  tp                NUMERIC(12, 2),
  tp_disc           NUMERIC(7, 2),
  pp                NUMERIC(12, 2),
  cost              NUMERIC(12, 4),
  wp                NUMERIC(12, 2),
  wp_disc           NUMERIC(7, 2),
  carton_qty        NUMERIC(10, 2) DEFAULT 1,
  sm_comm           NUMERIC(7, 2),
  company_rate      NUMERIC(12, 2),
  flags             JSONB NOT NULL DEFAULT '{}'::jsonb,
  sticker           JSONB NOT NULL DEFAULT '{}'::jsonb,
  oriel_data        JSONB,
  is_demo           BOOLEAN NOT NULL DEFAULT FALSE,
  created_on        DATE,
  updated_on        DATE,
  cost_updated_on   DATE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_items_name ON items (item_name);
CREATE INDEX IF NOT EXISTS idx_items_company ON items (company);
CREATE INDEX IF NOT EXISTS idx_items_group ON items (item_group);
CREATE INDEX IF NOT EXISTS idx_items_category ON items (category);

DROP TRIGGER IF EXISTS trg_items_updated ON items;
CREATE TRIGGER trg_items_updated
  BEFORE UPDATE ON items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS item_barcodes (
  id          BIGSERIAL PRIMARY KEY,
  item_code   INTEGER NOT NULL REFERENCES items(code) ON DELETE CASCADE ON UPDATE CASCADE,
  slot        SMALLINT NOT NULL CHECK (slot BETWEEN 1 AND 15),
  barcode     TEXT NOT NULL,
  qty         NUMERIC(10, 2) NOT NULL DEFAULT 1 CHECK (qty > 0),
  UNIQUE (item_code, slot),
  UNIQUE (barcode)
);

CREATE INDEX IF NOT EXISTS idx_item_barcodes_code ON item_barcodes (item_code);

CREATE TABLE IF NOT EXISTS item_slabs (
  id          BIGSERIAL PRIMARY KEY,
  item_code   INTEGER NOT NULL REFERENCES items(code) ON DELETE CASCADE ON UPDATE CASCADE,
  slab_kind   TEXT NOT NULL CHECK (slab_kind IN ('rp', 'tp', 'td')),
  tier        SMALLINT NOT NULL CHECK (tier BETWEEN 1 AND 3),
  min_qty     NUMERIC(10, 2) CHECK (min_qty IS NULL OR min_qty >= 0),
  rate        NUMERIC(12, 2),
  disc        NUMERIC(7, 2),
  UNIQUE (item_code, slab_kind, tier)
);

-- -----------------------------------------------------------------------------
-- 4. Customers & Suppliers (with Imported Legacy History)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS customers (
  cust_key          TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  urdu_name         TEXT NOT NULL DEFAULT '',
  address           TEXT NOT NULL DEFAULT '',
  address2          TEXT NOT NULL DEFAULT '',
  person            TEXT NOT NULL DEFAULT '',
  town              TEXT NOT NULL DEFAULT '',
  cust_type         TEXT NOT NULL DEFAULT '',
  salesman          TEXT NOT NULL DEFAULT '',
  tel               TEXT NOT NULL DEFAULT '',
  mobile            TEXT NOT NULL DEFAULT '',
  email             TEXT NOT NULL DEFAULT '',
  ntn               TEXT NOT NULL DEFAULT '',
  cnic              TEXT NOT NULL DEFAULT '',
  credit_limit      NUMERIC(14, 2),
  credit_days       INTEGER,
  opening_balance   NUMERIC(14, 2) NOT NULL DEFAULT 0,
  note              TEXT NOT NULL DEFAULT '',
  photo             TEXT,
  oriel_data        JSONB,
  created_on        DATE,
  updated_on        DATE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (name);
CREATE INDEX IF NOT EXISTS idx_customers_town ON customers (town);
CREATE INDEX IF NOT EXISTS idx_customers_salesman ON customers (salesman);

DROP TRIGGER IF EXISTS trg_customers_updated ON customers;
CREATE TRIGGER trg_customers_updated
  BEFORE UPDATE ON customers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS suppliers (
  supplier_key      TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  name_urdu         TEXT NOT NULL DEFAULT '',
  address           TEXT NOT NULL DEFAULT '',
  address2          TEXT NOT NULL DEFAULT '',
  city              TEXT NOT NULL DEFAULT '',
  person            TEXT NOT NULL DEFAULT '',
  sales_rep         TEXT NOT NULL DEFAULT '',
  manager           TEXT NOT NULL DEFAULT '',
  banks             TEXT NOT NULL DEFAULT '',
  tel               TEXT NOT NULL DEFAULT '',
  mobile            TEXT NOT NULL DEFAULT '',
  email             TEXT NOT NULL DEFAULT '',
  opening_balance   NUMERIC(14, 2) NOT NULL DEFAULT 0,
  note              TEXT NOT NULL DEFAULT '',
  oriel_id          TEXT,
  oriel_data        JSONB,
  created_on        DATE,
  updated_on        DATE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers (name);
CREATE INDEX IF NOT EXISTS idx_suppliers_city ON suppliers (city);

DROP TRIGGER IF EXISTS trg_suppliers_updated ON suppliers;
CREATE TRIGGER trg_suppliers_updated
  BEFORE UPDATE ON suppliers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS supplier_history (
  id            BIGSERIAL PRIMARY KEY,
  supplier_key  TEXT NOT NULL REFERENCES suppliers(supplier_key) ON DELETE CASCADE ON UPDATE CASCADE,
  doc_date      DATE NOT NULL,
  trans_type    CHAR(1) NOT NULL,
  doc_no        INTEGER NOT NULL,
  narration     TEXT NOT NULL DEFAULT '',
  debit         NUMERIC(14, 2) NOT NULL DEFAULT 0,
  credit        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  invoice_no    TEXT NOT NULL DEFAULT '',
  detail_lines  JSONB
);

CREATE INDEX IF NOT EXISTS idx_sup_hist_key_date ON supplier_history (supplier_key, doc_date);

-- -----------------------------------------------------------------------------
-- 5. Sales Bills & Line Items (Retail Sale, Trade Invoice, Returns)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bills (
  bill_no       INTEGER PRIMARY KEY,
  day_no        INTEGER,
  sold_by       TEXT NOT NULL DEFAULT '',
  kind          TEXT NOT NULL CHECK (kind IN ('retail', 'trade')),
  is_return     BOOLEAN NOT NULL DEFAULT FALSE,
  return_of     INTEGER REFERENCES bills(bill_no) ON DELETE SET NULL,
  bill_date     DATE NOT NULL,
  sale_type     TEXT NOT NULL DEFAULT '',
  cust_key      TEXT REFERENCES customers(cust_key) ON UPDATE CASCADE ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  ref_no        TEXT NOT NULL DEFAULT '',
  salesman      TEXT NOT NULL DEFAULT '',
  address       TEXT NOT NULL DEFAULT '',
  person        TEXT NOT NULL DEFAULT '',
  town          TEXT NOT NULL DEFAULT '',
  tel           TEXT NOT NULL DEFAULT '',
  booked_by     TEXT NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT '',
  total_qty     NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gross         NUMERIC(14, 2) NOT NULL DEFAULT 0,
  line_disc     NUMERIC(14, 2) NOT NULL DEFAULT 0,
  less_pct      NUMERIC(7, 2) NOT NULL DEFAULT 0,
  less_amt      NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net           NUMERIC(14, 2) NOT NULL DEFAULT 0,
  prev_balance  NUMERIC(14, 2),
  is_demo       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bills_date ON bills (bill_date);
CREATE INDEX IF NOT EXISTS idx_bills_cust ON bills (cust_key, bill_date);
CREATE INDEX IF NOT EXISTS idx_bills_kind ON bills (kind, is_return, bill_date);

CREATE TABLE IF NOT EXISTS bill_lines (
  id          BIGSERIAL PRIMARY KEY,
  bill_no     INTEGER NOT NULL REFERENCES bills(bill_no) ON DELETE CASCADE ON UPDATE CASCADE,
  line_order  INTEGER NOT NULL,
  item_code   INTEGER NOT NULL REFERENCES items(code) ON UPDATE CASCADE,
  item_name   TEXT NOT NULL,
  qty         NUMERIC(12, 2) NOT NULL,
  rate        NUMERIC(12, 4) NOT NULL,
  print_rate  NUMERIC(12, 2),
  disc        NUMERIC(7, 2) NOT NULL DEFAULT 0,
  disc_amt    NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net         NUMERIC(14, 2) NOT NULL,
  cost        NUMERIC(12, 4) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_bill_lines_bill ON bill_lines (bill_no);
CREATE INDEX IF NOT EXISTS idx_bill_lines_item ON bill_lines (item_code);

CREATE TABLE IF NOT EXISTS bill_payments (
  bill_no     INTEGER PRIMARY KEY REFERENCES bills(bill_no) ON DELETE CASCADE ON UPDATE CASCADE,
  amount      NUMERIC(14, 2) NOT NULL,
  cash        NUMERIC(14, 2) NOT NULL,
  change_amt  NUMERIC(14, 2) NOT NULL DEFAULT 0,
  pay_date    DATE NOT NULL,
  cashier     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bill_payments_date ON bill_payments (pay_date);

-- -----------------------------------------------------------------------------
-- 6. Purchases & Purchase Returns
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchases (
  purchase_no   INTEGER PRIMARY KEY,
  is_return     BOOLEAN NOT NULL DEFAULT FALSE,
  purchase_date DATE NOT NULL,
  supplier_key  TEXT NOT NULL REFERENCES suppliers(supplier_key) ON UPDATE CASCADE,
  supplier_name TEXT NOT NULL,
  invoice_no    TEXT NOT NULL DEFAULT '',
  invoice_date  DATE,
  remarks       TEXT NOT NULL DEFAULT '',
  total_qty     NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_bon     NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gross         NUMERIC(14, 2) NOT NULL DEFAULT 0,
  line_disc     NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net_value     NUMERIC(14, 2) NOT NULL DEFAULT 0,
  less_pct      NUMERIC(7, 2) NOT NULL DEFAULT 0,
  less_amt      NUMERIC(14, 2) NOT NULL DEFAULT 0,
  freight       NUMERIC(14, 2) NOT NULL DEFAULT 0,
  stax_pct      NUMERIC(7, 2) NOT NULL DEFAULT 0,
  stax_amt      NUMERIC(14, 2) NOT NULL DEFAULT 0,
  adjust        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net           NUMERIC(14, 2) NOT NULL DEFAULT 0,
  prev_balance  NUMERIC(14, 2),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases (purchase_date);
CREATE INDEX IF NOT EXISTS idx_purchases_sup ON purchases (supplier_key, purchase_date);

CREATE TABLE IF NOT EXISTS purchase_lines (
  id          BIGSERIAL PRIMARY KEY,
  purchase_no INTEGER NOT NULL REFERENCES purchases(purchase_no) ON DELETE CASCADE ON UPDATE CASCADE,
  line_order  INTEGER NOT NULL,
  item_code   INTEGER NOT NULL REFERENCES items(code) ON UPDATE CASCADE,
  item_name   TEXT NOT NULL,
  ctn         NUMERIC(10, 2) NOT NULL DEFAULT 0,
  pack        NUMERIC(10, 2) NOT NULL DEFAULT 1,
  qty         NUMERIC(12, 2) NOT NULL,
  bon         NUMERIC(12, 2) NOT NULL DEFAULT 0,
  rate        NUMERIC(12, 4) NOT NULL,
  disc        NUMERIC(7, 2) NOT NULL DEFAULT 0,
  disc_amt    NUMERIC(14, 2) NOT NULL DEFAULT 0,
  net         NUMERIC(14, 2) NOT NULL,
  nrv         NUMERIC(12, 4),
  cost_before NUMERIC(12, 4),
  cost_after  NUMERIC(12, 4)
);

CREATE INDEX IF NOT EXISTS idx_purchase_lines_pur ON purchase_lines (purchase_no);
CREATE INDEX IF NOT EXISTS idx_purchase_lines_item ON purchase_lines (item_code);

-- -----------------------------------------------------------------------------
-- 7. Supplier Vouchers (Payment / Debit Note / Credit Note) & Customer Receipts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS supplier_vouchers (
  id           BIGSERIAL PRIMARY KEY,
  voucher_no   INTEGER NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('payment', 'debit', 'credit')),
  mode         TEXT NOT NULL DEFAULT 'Cash',
  voucher_date DATE NOT NULL,
  ref_no       TEXT NOT NULL DEFAULT '',
  remarks      TEXT NOT NULL DEFAULT '',
  total        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  created_by   TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (kind, voucher_no)
);

CREATE INDEX IF NOT EXISTS idx_sup_vouchers_date ON supplier_vouchers (voucher_date);

CREATE TABLE IF NOT EXISTS supplier_voucher_lines (
  id           BIGSERIAL PRIMARY KEY,
  voucher_id   BIGINT NOT NULL REFERENCES supplier_vouchers(id) ON DELETE CASCADE,
  line_order   INTEGER NOT NULL,
  supplier_key TEXT NOT NULL REFERENCES suppliers(supplier_key) ON UPDATE CASCADE,
  supplier     TEXT NOT NULL,
  city         TEXT NOT NULL DEFAULT '',
  description  TEXT NOT NULL DEFAULT '',
  amount       NUMERIC(14, 2) NOT NULL CHECK (amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_sup_vlines_sup ON supplier_voucher_lines (supplier_key);

CREATE TABLE IF NOT EXISTS customer_receipts (
  id           BIGSERIAL PRIMARY KEY,
  receipt_no   INTEGER NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('receipt', 'debit', 'credit')),
  receipt_date DATE NOT NULL,
  ref_no       TEXT NOT NULL DEFAULT '',
  remarks      TEXT NOT NULL DEFAULT '',
  salesman     TEXT NOT NULL DEFAULT '',
  total        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  created_by   TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (kind, receipt_no)
);

CREATE INDEX IF NOT EXISTS idx_cust_rec_date ON customer_receipts (receipt_date);

CREATE TABLE IF NOT EXISTS customer_receipt_lines (
  id           BIGSERIAL PRIMARY KEY,
  receipt_id   BIGINT NOT NULL REFERENCES customer_receipts(id) ON DELETE CASCADE,
  line_order   INTEGER NOT NULL,
  cust_key     TEXT NOT NULL REFERENCES customers(cust_key) ON UPDATE CASCADE,
  cust_name    TEXT NOT NULL,
  town         TEXT NOT NULL DEFAULT '',
  description  TEXT NOT NULL DEFAULT '',
  amount       NUMERIC(14, 2) NOT NULL CHECK (amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_cust_rlines_cust ON customer_receipt_lines (cust_key);

-- -----------------------------------------------------------------------------
-- 8. Kit Sets, School Syllabi & Order Book
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS kits (
  id          TEXT PRIMARY KEY,
  school      TEXT NOT NULL,
  cls         TEXT NOT NULL,
  updated_on  DATE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS kit_lines (
  id          BIGSERIAL PRIMARY KEY,
  kit_id      TEXT NOT NULL REFERENCES kits(id) ON DELETE CASCADE,
  line_order  INTEGER NOT NULL,
  item_code   INTEGER NOT NULL REFERENCES items(code) ON UPDATE CASCADE,
  qty         NUMERIC(10, 2) NOT NULL CHECK (qty > 0)
);

CREATE TABLE IF NOT EXISTS syllabi (
  id          TEXT PRIMARY KEY,
  syl_year    TEXT NOT NULL,
  school      TEXT NOT NULL,
  syl_type    TEXT NOT NULL DEFAULT '',
  cell        TEXT NOT NULL DEFAULT '',
  contact     TEXT NOT NULL DEFAULT '',
  subjects    JSONB NOT NULL DEFAULT '[]'::jsonb,
  classes     JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_on  DATE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_book (
  id            TEXT PRIMARY KEY,
  order_no      INTEGER NOT NULL UNIQUE,
  order_date    DATE NOT NULL,
  created_by    TEXT NOT NULL DEFAULT '',
  supplier_key  TEXT REFERENCES suppliers(supplier_key) ON UPDATE CASCADE ON DELETE SET NULL,
  supplier_name TEXT NOT NULL DEFAULT '',
  remarks       TEXT NOT NULL DEFAULT '',
  sent_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_book_lines (
  id          BIGSERIAL PRIMARY KEY,
  order_id    TEXT NOT NULL REFERENCES order_book(id) ON DELETE CASCADE,
  line_order  INTEGER NOT NULL,
  item_code   INTEGER NOT NULL REFERENCES items(code) ON UPDATE CASCADE,
  item_name   TEXT NOT NULL,
  ctn         NUMERIC(10, 2) NOT NULL DEFAULT 0,
  loose       NUMERIC(10, 2) NOT NULL DEFAULT 0,
  qty         NUMERIC(12, 2) NOT NULL
);

-- -----------------------------------------------------------------------------
-- 9. Stock Adjustments & Warehouse (Godown) Transfers
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_adjustments (
  id          TEXT PRIMARY KEY,
  adj_no      INTEGER NOT NULL,
  adj_type    TEXT NOT NULL CHECK (adj_type IN ('in', 'out', 'audit')),
  adj_date    DATE NOT NULL,
  created_by  TEXT NOT NULL DEFAULT '',
  reason      TEXT NOT NULL DEFAULT '',
  remarks     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (adj_type, adj_no)
);

CREATE INDEX IF NOT EXISTS idx_stock_adj_date ON stock_adjustments (adj_date);

CREATE TABLE IF NOT EXISTS stock_adjustment_lines (
  id          BIGSERIAL PRIMARY KEY,
  adj_id      TEXT NOT NULL REFERENCES stock_adjustments(id) ON DELETE CASCADE,
  line_order  INTEGER NOT NULL,
  item_code   INTEGER NOT NULL REFERENCES items(code) ON UPDATE CASCADE,
  item_name   TEXT NOT NULL,
  qty         NUMERIC(12, 2),
  system_qty  NUMERIC(12, 2),
  counted_qty NUMERIC(12, 2),
  diff_qty    NUMERIC(12, 2),
  cost        NUMERIC(12, 4)
);

CREATE TABLE IF NOT EXISTS warehouse_stock (
  id          TEXT PRIMARY KEY,
  wh_no       INTEGER NOT NULL,
  wh_type     TEXT NOT NULL CHECK (wh_type IN ('in', 'out')),
  wh_date     DATE NOT NULL,
  created_by  TEXT NOT NULL DEFAULT '',
  party       TEXT NOT NULL DEFAULT '',
  remarks     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (wh_type, wh_no)
);

CREATE INDEX IF NOT EXISTS idx_wh_stock_date ON warehouse_stock (wh_date);

CREATE TABLE IF NOT EXISTS warehouse_stock_lines (
  id          BIGSERIAL PRIMARY KEY,
  wh_id       TEXT NOT NULL REFERENCES warehouse_stock(id) ON DELETE CASCADE,
  line_order  INTEGER NOT NULL,
  item_code   INTEGER NOT NULL REFERENCES items(code) ON UPDATE CASCADE,
  item_name   TEXT NOT NULL,
  qty         NUMERIC(12, 2) NOT NULL
);

-- -----------------------------------------------------------------------------
-- 10. Cash Rec Worker, Recovery Targets & Accounts For All Ledger
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cash_rec_entries (
  id          BIGINT PRIMARY KEY,
  emp         TEXT NOT NULL DEFAULT '',
  route       TEXT NOT NULL DEFAULT '',
  entry_date  DATE NOT NULL,
  party       TEXT NOT NULL DEFAULT '',
  notes       JSONB NOT NULL DEFAULT '{}'::jsonb,
  total       NUMERIC(14, 2) NOT NULL DEFAULT 0,
  remarks     TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cash_rec_date ON cash_rec_entries (entry_date);

CREATE TABLE IF NOT EXISTS recovery_targets (
  target_month  TEXT NOT NULL,
  salesman      TEXT NOT NULL,
  target_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  PRIMARY KEY (target_month, salesman)
);

CREATE TABLE IF NOT EXISTS ledger_accounts (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  open_bal    NUMERIC(14, 2) NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id          TEXT PRIMARY KEY,
  entry_kind  TEXT NOT NULL CHECK (entry_kind IN ('atx', 'sale', 'exp', 'sal', 'kh', 'sv')),
  entry_date  DATE NOT NULL,
  account_id  TEXT REFERENCES ledger_accounts(id) ON DELETE SET NULL,
  category    TEXT NOT NULL DEFAULT '',
  party_or_emp TEXT NOT NULL DEFAULT '',
  amount      NUMERIC(14, 2) NOT NULL DEFAULT 0,
  note        TEXT NOT NULL DEFAULT '',
  meta        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_date ON ledger_entries (entry_kind, entry_date);

-- -----------------------------------------------------------------------------
-- 10b. Multi-Device Incremental Sync Timestamps & Deletion Tombstones
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sync_deletes (
  id          BIGSERIAL PRIMARY KEY,
  store_name  TEXT NOT NULL,
  record_key  TEXT NOT NULL,
  deleted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sync_deletes_at ON sync_deletes (deleted_at);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'bills', 'bill_payments', 'purchases', 'supplier_vouchers', 'customer_receipts',
    'kits', 'syllabi', 'order_book', 'stock_adjustments', 'warehouse_stock',
    'cash_rec_entries', 'recovery_targets', 'ledger_accounts', 'ledger_entries'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated ON %I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%I_updated BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
  END LOOP;
END $$;

-- -----------------------------------------------------------------------------
-- 11. Analytical SQL Views (Live Stock, Customer Balance, Supplier Balance)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_item_stock AS
SELECT
  i.code,
  i.item_name,
  i.company,
  i.item_group,
  COALESCE((
    SELECT SUM(CASE WHEN p.is_return THEN -(pl.qty + pl.bon) ELSE (pl.qty + pl.bon) END)
    FROM purchase_lines pl
    JOIN purchases p ON p.purchase_no = pl.purchase_no
    WHERE pl.item_code = i.code
  ), 0)
  - COALESCE((
    SELECT SUM(CASE WHEN b.is_return THEN -bl.qty ELSE bl.qty END)
    FROM bill_lines bl
    JOIN bills b ON b.bill_no = bl.bill_no
    WHERE bl.item_code = i.code
  ), 0)
  + COALESCE((
    SELECT SUM(
      CASE
        WHEN sa.adj_type = 'in' THEN COALESCE(sal.qty, 0)
        WHEN sa.adj_type = 'out' THEN -COALESCE(sal.qty, 0)
        ELSE COALESCE(sal.diff_qty, 0)
      END
    )
    FROM stock_adjustment_lines sal
    JOIN stock_adjustments sa ON sa.id = sal.adj_id
    WHERE sal.item_code = i.code
  ), 0) AS current_stock
FROM items i;

CREATE OR REPLACE VIEW v_customer_balances AS
SELECT
  c.cust_key,
  c.name,
  c.town,
  c.opening_balance
  + COALESCE((
    SELECT SUM(CASE WHEN b.is_return THEN -b.net ELSE b.net END)
    FROM bills b
    WHERE b.cust_key = c.cust_key
      AND (b.kind = 'trade' OR b.sale_type = 'Credit Sale')
  ), 0)
  - COALESCE((
    SELECT SUM(bp.amount)
    FROM bill_payments bp
    JOIN bills b ON b.bill_no = bp.bill_no
    WHERE b.cust_key = c.cust_key AND NOT b.is_return
  ), 0)
  + COALESCE((
    SELECT SUM(
      CASE
        WHEN cr.kind = 'debit' THEN crl.amount
        ELSE -crl.amount
      END
    )
    FROM customer_receipt_lines crl
    JOIN customer_receipts cr ON cr.id = crl.receipt_id
    WHERE crl.cust_key = c.cust_key
  ), 0) AS balance
FROM customers c;

CREATE OR REPLACE VIEW v_supplier_balances AS
SELECT
  s.supplier_key,
  s.name,
  s.city,
  s.opening_balance
  + COALESCE((SELECT SUM(sh.debit - sh.credit) FROM supplier_history sh WHERE sh.supplier_key = s.supplier_key), 0)
  + COALESCE((SELECT SUM(CASE WHEN p.is_return THEN p.net ELSE -p.net END) FROM purchases p WHERE p.supplier_key = s.supplier_key), 0)
  + COALESCE((
    SELECT SUM(CASE WHEN sv.kind = 'credit' THEN -svl.amount ELSE svl.amount END)
    FROM supplier_voucher_lines svl
    JOIN supplier_vouchers sv ON sv.id = svl.voucher_id
    WHERE svl.supplier_key = s.supplier_key
  ), 0) AS balance
FROM suppliers s;
