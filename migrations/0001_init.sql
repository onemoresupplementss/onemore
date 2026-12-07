-- oneMore database (Cloudflare D1 / SQLite). Replaces the Google Sheets.
-- Apply with: npx wrangler d1 migrations apply onemore --remote --config workers/jobs/wrangler.jsonc
-- Rules: migrations only ever add things, and are applied BEFORE pushing code that needs them.
-- Times are milliseconds since 1970 (UTC); money is rupees.

-- One row per variant (size / flavour), like the old Products tab.
CREATE TABLE products (
  id TEXT PRIMARY KEY,                       -- never changes, never reused (old orders refer to it)
  position INTEGER NOT NULL DEFAULT 0,       -- row order (variant order on the product page)
  group_slug TEXT NOT NULL DEFAULT '',       -- product page key; set once, never changed automatically
  active INTEGER NOT NULL DEFAULT 1,
  verified INTEGER NOT NULL DEFAULT 0,
  brand TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT '',
  flavour TEXT NOT NULL DEFAULT '',
  price REAL,                                -- NULL = no price yet
  price_ask INTEGER NOT NULL DEFAULT 0,      -- 1 = "Ask" (customers ask on WhatsApp)
  mrp REAL,
  out_of_stock INTEGER NOT NULL DEFAULT 0,
  image TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  net_qty REAL,
  unit TEXT NOT NULL DEFAULT '',
  ship_weight_g REAL,
  bestseller INTEGER NOT NULL DEFAULT 0,
  badge TEXT NOT NULL DEFAULT '',
  sort REAL,
  keywords TEXT NOT NULL DEFAULT '',
  -- Owner only (never sent to the website or to staff):
  landing_price REAL,
  supplier_name TEXT NOT NULL DEFAULT '',
  supplier_contact TEXT NOT NULL DEFAULT '',
  variant_source TEXT NOT NULL DEFAULT '',
  extra TEXT NOT NULL DEFAULT '{}',          -- any other sheet columns, kept as JSON
  version INTEGER NOT NULL DEFAULT 1,        -- bumped on every change (stops two people overwriting each other)
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX products_group ON products (group_slug, position);

-- Label / legal details, one row per product page (the old Product info tab).
CREATE TABLE product_info (
  group_slug TEXT PRIMARY KEY,
  generic_name TEXT NOT NULL DEFAULT '',
  veg_non_veg TEXT NOT NULL DEFAULT '',
  ingredients TEXT NOT NULL DEFAULT '',
  nutrition TEXT NOT NULL DEFAULT '',
  warnings TEXT NOT NULL DEFAULT '',
  manufacturer TEXT NOT NULL DEFAULT '',
  importer TEXT NOT NULL DEFAULT '',
  country_of_origin TEXT NOT NULL DEFAULT '',
  consumer_care TEXT NOT NULL DEFAULT '',
  label_images TEXT NOT NULL DEFAULT '',
  imported TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT ''
);

-- Delivery areas (the old Delivery tab). Blank fee / extra_kg = the Settings value.
CREATE TABLE delivery_areas (
  id INTEGER PRIMARY KEY,
  position INTEGER NOT NULL DEFAULT 0,
  area TEXT NOT NULL UNIQUE,
  pincodes TEXT NOT NULL DEFAULT '',
  fee REAL,
  extra_kg REAL,
  eta TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT ''
);

-- Shop settings (the old Settings tab): keys and defaults are SETTINGS in src/shared/catalog.js.
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT ''
);

-- Where customers pay (UpiId, UpiName). Separate so no settings screen or export can ever show it by mistake.
CREATE TABLE payment_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE suppliers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE orders (
  id TEXT PRIMARY KEY,                       -- ORD-1234
  seq INTEGER UNIQUE,                        -- 1234 (NULL for an odd hand-typed ID)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'New',        -- STATUSES in src/shared/order.js
  payment TEXT NOT NULL DEFAULT 'Pending',   -- PAYMENT_STATES
  method TEXT NOT NULL DEFAULT 'upi',        -- upi | cod | shop
  subtotal REAL NOT NULL DEFAULT 0,
  delivery_fee REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',            -- 10 digits (cleanPhone)
  fulfilment TEXT NOT NULL DEFAULT 'delivery', -- delivery | pickup
  area TEXT NOT NULL DEFAULT '',
  pincode TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  landmark TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  lines_json TEXT NOT NULL DEFAULT '[]',     -- [{id, brand, name, size, flavour, qty, price, lineTotal}]
  items_text TEXT NOT NULL DEFAULT '',
  call_first INTEGER NOT NULL DEFAULT 0,
  utr TEXT NOT NULL DEFAULT '',
  utr_flag TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'direct',
  coupon TEXT NOT NULL DEFAULT '',
  idem_key TEXT UNIQUE,                      -- the browser's order key (also the order page's secret)
  pay_upi_id TEXT NOT NULL DEFAULT '',       -- UPI ID shown to the customer when they ordered
  pay_upi_name TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',       -- '' = the website, else the dashboard user's email
  send_to_supplier INTEGER NOT NULL DEFAULT 0,
  supplier_id INTEGER,
  sent_to_supplier_at INTEGER,               -- first time it was sent (the supplier keeps seeing it, as CANCELLED if unticked)
  supplier_shipped_at INTEGER,
  supplier_note TEXT NOT NULL DEFAULT '',
  owner_note TEXT NOT NULL DEFAULT '',       -- the shop's own note, never shown to the supplier
  reminded_at INTEGER,                       -- unpaid-order reminder already sent
  extra TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX orders_phone ON orders (phone);
CREATE INDEX orders_state ON orders (status, payment, created_at);
CREATE INDEX orders_created ON orders (created_at);
CREATE INDEX orders_utr ON orders (utr) WHERE utr <> '';
CREATE INDEX orders_supplier ON orders (supplier_id, sent_to_supplier_at);
CREATE INDEX orders_updated ON orders (updated_at);

CREATE TABLE price_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  price REAL,
  mrp REAL,
  by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX price_log_product ON price_log (product_id, at);

-- Every change made in the dashboard: who, when, what (before/after as JSON).
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  user_email TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  entity TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_entity ON audit_log (entity, entity_id, at);
CREATE INDEX audit_at ON audit_log (at);

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  google_sub TEXT UNIQUE,                    -- Google's account ID, saved at first sign-in
  role TEXT NOT NULL DEFAULT 'staff',        -- owner | staff | supplier
  can_products INTEGER NOT NULL DEFAULT 0,
  can_orders INTEGER NOT NULL DEFAULT 0,
  supplier_id INTEGER,
  notify_orders INTEGER NOT NULL DEFAULT 0,  -- also email this person about new orders
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL DEFAULT 0,
  last_login_at INTEGER
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,               -- SHA-256 of the cookie value (the cookie itself is never stored)
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

-- Small facts the system keeps: mode (rehearsal = practice copy, live = the website uses this database),
-- numbering, change counters, last build / feed / cron.
CREATE TABLE meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT ''
);
INSERT INTO meta (key, value) VALUES
  ('mode', 'rehearsal'),
  ('order_seq_floor', '1000'),
  ('catalog_rev', '0'),
  ('orders_rev', '0'),
  ('last_build_rev', '0'),
  ('last_build_at', ''),
  ('feed_v', ''),
  ('feed_dirty', '0'),
  ('feed_at', ''),
  ('last_cron_at', ''),
  ('last_email_error', ''),
  ('imported_at', '');

-- Change counters: anything that changes the website bumps catalog_rev, any order change bumps orders_rev.
CREATE TRIGGER products_ai AFTER INSERT ON products BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER products_au AFTER UPDATE ON products BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER products_ad AFTER DELETE ON products BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER info_ai AFTER INSERT ON product_info BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER info_au AFTER UPDATE ON product_info BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER info_ad AFTER DELETE ON product_info BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER delivery_ai AFTER INSERT ON delivery_areas BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER delivery_au AFTER UPDATE ON delivery_areas BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER delivery_ad AFTER DELETE ON delivery_areas BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER settings_ai AFTER INSERT ON settings BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER settings_au AFTER UPDATE ON settings BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER settings_ad AFTER DELETE ON settings BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'catalog_rev'; END;
CREATE TRIGGER orders_ai AFTER INSERT ON orders BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'orders_rev'; END;
CREATE TRIGGER orders_au AFTER UPDATE ON orders BEGIN UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'orders_rev'; END;
