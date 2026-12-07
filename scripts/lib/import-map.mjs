// Turns what the Google Sheets hold (the Apps Script `catalog` + `exportAll` answers, or data/seed/)
// into database rows and SQL. Used by scripts/import-sheets.mjs and by the tests.
import { normKey, parseBool, parseMoney, text } from '../../src/shared/catalog.js';
import { CALL_FIRST_MARK, PAYMENT_STATES, SOURCES, STATUSES, cleanPhone } from '../../src/shared/order.js';
import { sheetRowToDelivery, sheetRowToInfo, sheetRowToProduct } from '../../functions/_lib/db.js';

/* ---------- SQL text ---------- */

export function sqlValue(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

export function insertSql(table, row, { conflict = '' } = {}) {
  const cols = Object.keys(row);
  return `INSERT ${conflict ? `OR ${conflict} ` : ''}INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => sqlValue(row[c])).join(', ')});`;
}

/* ---------- Catalogue ---------- */

const SKIP_SETTINGS = new Set(['publishnow', 'sitestatus']);

/** raw = { products, info, settings, delivery } as sheet-style rows. Returns table rows. */
export function catalogRows(raw, at = Date.now()) {
  const products = [];
  const seen = new Set();
  const warnings = [];
  (raw.products || []).forEach((r, i) => {
    const p = sheetRowToProduct(r, i + 1);
    if (!p.id && !p.brand && !p.name) return; // blank row
    if (!p.id) return warnings.push(`Products row ${i + 2}: no ID - not imported`);
    if (seen.has(p.id)) return warnings.push(`Products row ${i + 2}: duplicate ID ${p.id} - not imported`);
    seen.add(p.id);
    products.push({ ...p, created_at: at, updated_at: at, updated_by: 'import' });
  });
  const info = [];
  const groups = new Set();
  for (const r of raw.info || []) {
    const row = sheetRowToInfo(r);
    if (!row.group_slug || groups.has(row.group_slug)) continue;
    groups.add(row.group_slug);
    info.push({ ...row, updated_at: at, updated_by: 'import' });
  }
  const delivery = [];
  const areas = new Set();
  (raw.delivery || []).forEach((r, i) => {
    const d = sheetRowToDelivery(r, i + 1);
    if (!d.area || areas.has(d.area)) return;
    areas.add(d.area);
    delivery.push({ ...d, updated_at: at, updated_by: 'import' });
  });
  const settings = Object.entries(raw.settings || {})
    .filter(([k]) => k && !SKIP_SETTINGS.has(normKey(k)))
    .map(([key, value]) => ({ key, value: settingText(value), updated_at: at, updated_by: 'import' }));
  return { products, info, delivery, settings, warnings };
}

function settingText(v) {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return text(v);
}

/* ---------- Orders (the Orders tab, from exportAll) ---------- */

const unguard = (v) => {
  const s = text(v);
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
};
const pick = (list, v, fallback) => list.find((x) => normKey(x) === normKey(v)) || (text(v) ? text(v) : fallback);
const field = (row, ...names) => {
  for (const n of names) for (const k of Object.keys(row)) if (normKey(k) === normKey(n)) return row[k];
  return '';
};
const KNOWN_ORDER_COLUMNS = new Set(
  ['Order ID', 'Created', 'Status', 'Payment', 'Method', 'Total', 'Name', 'Phone', 'Fulfilment', 'Area', 'Pincode', 'Address', 'Landmark', 'Items', 'Subtotal', 'Delivery fee', 'Notes', 'UTR', 'UTR flag', 'Source', 'Updated', 'ItemsJSON', 'IdemKey', 'Send to supplier', 'Supplier shipped', 'Supplier note', 'Coupon', '_note', '_row'].map(normKey),
);

function methodKey(label) {
  const k = normKey(label);
  if (/deliver|cod|cash/.test(k)) return 'cod';
  if (/shop/.test(k)) return 'shop';
  return 'upi';
}

function time(v) {
  if (typeof v === 'number') return v;
  const t = Date.parse(text(v));
  return Number.isFinite(t) ? t : null;
}

/**
 * One Orders-tab row -> an orders table row.
 * opts: { at (import time), sentToSupplier: Set of order IDs on the supplier sheet, supplierId }
 */
export function orderRow(r, { at = Date.now(), sentToSupplier = new Set(), supplierId = 1 } = {}) {
  const id = unguard(field(r, 'Order ID'));
  if (!id) return null;
  const m = /^ORD-(\d+)$/.exec(id);
  const created = time(field(r, 'Created')) ?? time(field(r, 'Updated')) ?? at;
  const updated = time(field(r, 'Updated')) ?? created;
  const itemsTxt = unguard(field(r, 'Items'));
  let lines = [];
  try {
    const parsed = JSON.parse(unguard(field(r, 'ItemsJSON')) || '[]');
    if (Array.isArray(parsed)) lines = parsed;
  } catch {
    lines = [];
  }
  const status = pick(STATUSES, field(r, 'Status'), 'New');
  const payment = pick(PAYMENT_STATES, field(r, 'Payment'), 'Pending');
  const ticked = parseBool(field(r, 'Send to supplier'));
  const wasSent = ticked || sentToSupplier.has(id);
  const shipped = text(field(r, 'Supplier shipped'));
  const extra = {};
  for (const [k, v] of Object.entries(r)) if (!KNOWN_ORDER_COLUMNS.has(normKey(k)) && text(v) !== '') extra[k] = v;
  const methodLabel = text(field(r, 'Method'));
  if (methodLabel && !['upi', 'payondelivery', 'payatshop'].includes(normKey(methodLabel))) extra['Method (sheet)'] = methodLabel;
  const source = text(field(r, 'Source'));
  return {
    id,
    seq: m ? Number(m[1]) : null,
    created_at: created,
    updated_at: updated,
    status,
    payment,
    method: methodKey(methodLabel),
    subtotal: parseMoney(field(r, 'Subtotal')) ?? 0,
    delivery_fee: parseMoney(field(r, 'Delivery fee')) ?? 0,
    total: parseMoney(field(r, 'Total')) ?? 0,
    name: unguard(field(r, 'Name')),
    phone: cleanPhone(unguard(field(r, 'Phone'))),
    fulfilment: /pickup/i.test(text(field(r, 'Fulfilment'))) ? 'pickup' : 'delivery',
    area: unguard(field(r, 'Area')),
    pincode: unguard(field(r, 'Pincode')).replace(/\D/g, ''),
    address: unguard(field(r, 'Address')),
    landmark: unguard(field(r, 'Landmark')),
    notes: unguard(field(r, 'Notes')),
    lines_json: JSON.stringify(lines),
    items_text: itemsTxt,
    call_first: itemsTxt.includes(CALL_FIRST_MARK) ? 1 : 0,
    utr: unguard(field(r, 'UTR')).replace(/\s+/g, ''),
    utr_flag: unguard(field(r, 'UTR flag')),
    source: SOURCES.includes(source) ? source : 'direct',
    // Trainer / gym partner code (Partners.gs in the sheet), same cleaning as the checkout.
    coupon: unguard(field(r, 'Coupon')).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20),
    idem_key: unguard(field(r, 'IdemKey')) || null,
    created_by: unguard(field(r, 'IdemKey')) ? '' : 'sheet',
    send_to_supplier: ticked ? 1 : 0,
    supplier_id: wasSent ? supplierId : null,
    sent_to_supplier_at: wasSent ? updated : null,
    supplier_shipped_at: /shipped/i.test(shipped) ? updated : null,
    supplier_note: unguard(field(r, 'Supplier note')),
    // Old orders must never trigger the unpaid-order reminder again after the move.
    reminded_at: status === 'New' && payment === 'Pending' ? at : /reminded/i.test(text(r._note)) ? at : null,
    extra: JSON.stringify(extra),
  };
}

/**
 * All SQL for an import. The data tables are emptied first (users, sessions and the audit log are kept),
 * so running it twice gives the same result.
 * exp = exportAll answer: { orders, payment: {UpiId, UpiName}, priceLog, orderSeq, supplierOrderIds }
 */
export function importSql({ catalog, exp = null, mode = 'rehearsal', at = Date.now() }) {
  const c = catalogRows(catalog, at);
  const sql = [];
  const warnings = [...c.warnings];
  sql.push('DELETE FROM products;', 'DELETE FROM product_info;', 'DELETE FROM delivery_areas;', 'DELETE FROM settings;');
  c.products.forEach((r) => sql.push(insertSql('products', r)));
  c.info.forEach((r) => sql.push(insertSql('product_info', r)));
  c.delivery.forEach((r) => sql.push(insertSql('delivery_areas', r)));
  c.settings.forEach((r) => sql.push(insertSql('settings', r)));
  let orders = [];
  if (exp) {
    sql.push('DELETE FROM orders;', 'DELETE FROM price_log;', 'DELETE FROM payment_settings;');
    sql.push("INSERT OR IGNORE INTO suppliers (id, name, created_at) VALUES (1, 'Supplier', " + at + ');');
    const sent = new Set(exp.supplierOrderIds || []);
    const ids = new Set();
    for (const r of exp.orders || []) {
      const o = orderRow(r, { at, sentToSupplier: sent });
      if (!o) continue;
      if (ids.has(o.id)) {
        warnings.push(`Orders: ${o.id} appears twice - the later row was not imported`);
        continue;
      }
      if (o.idem_key && orders.some((x) => x.idem_key === o.idem_key)) o.idem_key = null;
      ids.add(o.id);
      orders.push(o);
      sql.push(insertSql('orders', o));
    }
    for (const p of exp.priceLog || []) {
      const t = time(p.Date ?? p.date);
      const pid = text(p.ID ?? p.id);
      if (t && pid) sql.push(insertSql('price_log', { at: t, product_id: pid, price: parseMoney(p.Price ?? p.price), mrp: parseMoney(p.MRP ?? p.mrp), by: 'sheet' }));
    }
    const pay = exp.payment || {};
    sql.push(insertSql('payment_settings', { key: 'UpiId', value: text(pay.UpiId), updated_at: at, updated_by: 'import' }));
    sql.push(insertSql('payment_settings', { key: 'UpiName', value: text(pay.UpiName), updated_at: at, updated_by: 'import' }));
    const maxSeq = Math.max(1000, Number(exp.orderSeq) || 0, ...orders.map((o) => o.seq || 0));
    sql.push(`UPDATE meta SET value = '${maxSeq}' WHERE key = 'order_seq_floor';`);
  }
  // The website was built from the same sheet, so nothing is "waiting to be published" after an import.
  sql.push("UPDATE meta SET value = (SELECT value FROM meta WHERE key = 'catalog_rev') WHERE key = 'last_build_rev';");
  sql.push(`UPDATE meta SET value = ${sqlValue(mode)} WHERE key = 'mode';`);
  sql.push(`UPDATE meta SET value = '${new Date(at).toISOString()}' WHERE key = 'imported_at';`);
  return { sql, warnings, counts: { products: c.products.length, info: c.info.length, delivery: c.delivery.length, settings: c.settings.length, orders: orders.length }, orders };
}
