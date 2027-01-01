PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS store_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  store_name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'DH',
  locale TEXT NOT NULL DEFAULT 'fr',
  max_shifts_per_day INTEGER NOT NULL DEFAULT 2,
  blind_closing INTEGER NOT NULL DEFAULT 1,
  max_cash_diff_cents INTEGER NOT NULL DEFAULT 1000,
  max_cashier_discount_pct INTEGER NOT NULL DEFAULT 0,
  direct_checkout INTEGER NOT NULL DEFAULT 0,
  cashier_can_add_charges INTEGER NOT NULL DEFAULT 0,
  receipt_footer TEXT,
  telegram_bot_token TEXT,
  telegram_chat_id TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS receipt_counter (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_number INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO receipt_counter (id, last_number) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'cashier')),
  password_hash TEXT,
  pin_hash TEXT NOT NULL,
  permissions_json TEXT NOT NULL DEFAULT '{}',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  color TEXT DEFAULT '#2563EB',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER REFERENCES categories(id),
  name TEXT NOT NULL,
  sku TEXT,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  image_path TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  notes TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  deleted_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_date TEXT NOT NULL,
  shift_number INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'closed')) DEFAULT 'open',
  opened_by INTEGER NOT NULL REFERENCES users(id),
  opened_at TEXT NOT NULL DEFAULT (datetime('now')),
  opening_cash_cents INTEGER NOT NULL CHECK (opening_cash_cents >= 0),
  closed_by INTEGER REFERENCES users(id),
  closed_at TEXT,
  approved_by INTEGER REFERENCES users(id),
  expected_cash_cents INTEGER,
  counted_cash_cents INTEGER,
  difference_cents INTEGER,
  closing_note TEXT,
  close_type TEXT NOT NULL CHECK (close_type IN ('passation', 'cloture')) DEFAULT 'cloture',
  prev_hash TEXT,
  record_hash TEXT
);

CREATE TABLE IF NOT EXISTS charge_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS charges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id INTEGER REFERENCES shifts(id),
  charge_type_id INTEGER NOT NULL REFERENCES charge_types(id),
  charge_name_snapshot TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  note TEXT,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cash_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shift_id INTEGER NOT NULL REFERENCES shifts(id),
  type TEXT NOT NULL CHECK (type IN ('cash_in', 'cash_out')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  approved_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_number INTEGER NOT NULL UNIQUE,
  order_type TEXT NOT NULL CHECK (order_type IN ('sale', 'refund')) DEFAULT 'sale',
  parent_order_id INTEGER REFERENCES orders(id),
  shift_id INTEGER NOT NULL REFERENCES shifts(id),
  cashier_id INTEGER NOT NULL REFERENCES users(id),
  customer_id INTEGER REFERENCES customers(id),
  approved_by INTEGER REFERENCES users(id),
  subtotal_cents INTEGER NOT NULL,
  discount_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL,
  cash_paid_cents INTEGER NOT NULL DEFAULT 0,
  card_paid_cents INTEGER NOT NULL DEFAULT 0,
  change_cents INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'card', 'mixed')),
  reprint_count INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  prev_hash TEXT NOT NULL,
  record_hash TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER REFERENCES products(id),
  product_name_snapshot TEXT NOT NULL,
  unit_price_cents INTEGER NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  line_total_cents INTEGER NOT NULL,
  note TEXT
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  approved_by INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id INTEGER,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Immutability Guards (Append-Only Enforcement)
CREATE TRIGGER IF NOT EXISTS trg_orders_no_delete
BEFORE DELETE ON orders
BEGIN
  SELECT RAISE(ABORT, 'Orders are immutable and cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS trg_orders_no_update_financials
BEFORE UPDATE OF receipt_number, order_type, total_cents, created_at, prev_hash, record_hash ON orders
BEGIN
  SELECT RAISE(ABORT, 'Order financial fields are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_order_items_no_modify
BEFORE UPDATE ON order_items
BEGIN
  SELECT RAISE(ABORT, 'Order items are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_order_items_no_delete
BEFORE DELETE ON order_items
BEGIN
  SELECT RAISE(ABORT, 'Order items are immutable');
END;

CREATE TRIGGER IF NOT EXISTS trg_shifts_no_delete
BEFORE DELETE ON shifts
BEGIN
  SELECT RAISE(ABORT, 'Shifts are immutable and cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS trg_shifts_lock_closed
BEFORE UPDATE ON shifts
WHEN OLD.status = 'closed'
BEGIN
  SELECT RAISE(ABORT, 'Closed shifts are locked and cannot be modified');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete
BEFORE DELETE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'Audit logs cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
BEFORE UPDATE ON audit_logs
BEGIN
  SELECT RAISE(ABORT, 'Audit logs cannot be modified');
END;

CREATE TRIGGER IF NOT EXISTS trg_charges_no_delete
BEFORE DELETE ON charges
BEGIN
  SELECT RAISE(ABORT, 'Charges are immutable and cannot be deleted');
END;

CREATE TRIGGER IF NOT EXISTS trg_charges_no_update
BEFORE UPDATE ON charges
BEGIN
  SELECT RAISE(ABORT, 'Charges are immutable and cannot be modified');
END;

CREATE INDEX IF NOT EXISTS idx_orders_shift ON orders(shift_id);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_shifts_date ON shifts(business_date);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
