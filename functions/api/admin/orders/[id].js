// GET   /api/admin/orders/:id - the order with its change history
// PATCH /api/admin/orders/:id { version, changes } - status, customer details, note, send to supplier;
//       payment status and items only for the owner.
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { PAYMENT_STATES, PHONE_PATTERN, STATUSES, cleanPhone, itemsText, round2, trimTo } from '../../../../src/shared/order.js';
import { normalizeSettings } from '../../../../src/shared/catalog.js';
import { adminOrder, parseLines } from '../../../_lib/orders.js';
import { audit, now } from '../../../_lib/db.js';
import { diff } from '../../../_lib/admin/catalog.js';

export const onRequestGet = route('orders', async ({ env, params }, user) => {
  const db = env.DB;
  const id = String(params.id);
  const [o, history, suppliers] = await db.batch([
    db.prepare('SELECT * FROM orders WHERE id = ?1').bind(id),
    db.prepare("SELECT at, user_email, action, detail FROM audit_log WHERE entity = 'order' AND entity_id = ?1 ORDER BY at DESC LIMIT 50").bind(id),
    db.prepare('SELECT id, name, active FROM suppliers ORDER BY name'),
  ]);
  const row = o.results[0];
  if (!row) return fail('not_found', 'Order not found.', 404);
  const order = adminOrder(row);
  if (user.role !== 'owner') delete order.payUpiId;
  // Other orders from the same phone (repeat customer? unpaid ones?)
  const { results: others } = await db
    .prepare('SELECT id, created_at, status, payment, total FROM orders WHERE phone = ?1 AND id <> ?2 ORDER BY created_at DESC LIMIT 10')
    .bind(row.phone, id)
    .all();
  return json({ ok: true, order, history: history.results, suppliers: suppliers.results, others });
});

const CUSTOMER_LIMITS = { name: 60, area: 80, address: 240, landmark: 120, notes: 300 };

export const onRequestPatch = route('orders', async (ctx, user) => {
  const { env, params } = ctx;
  const db = env.DB;
  const owner = user.role === 'owner';
  const { body: b, response } = await body(ctx, 32 * 1024);
  if (response) return response;
  const row = await db.prepare('SELECT * FROM orders WHERE id = ?1').bind(String(params.id)).first();
  if (!row) return fail('not_found', 'Order not found.', 404);
  if (Number(b.version) !== row.version) return fail('conflict', 'This order was changed a moment ago (maybe by the supplier or a colleague). Reload and try again.', 409);
  const c = b.changes || {};
  const v = {};
  const t = now();

  if (c.status !== undefined) {
    if (!STATUSES.includes(c.status)) return fail('bad_request', 'Unknown status.');
    v.status = c.status;
  }
  if (c.payment !== undefined) {
    if (!owner) return fail('forbidden', 'Only the owner can change the payment status.', 403);
    if (!PAYMENT_STATES.includes(c.payment)) return fail('bad_request', 'Unknown payment status.');
    v.payment = c.payment;
  }
  for (const k of Object.keys(CUSTOMER_LIMITS)) if (c[k] !== undefined) v[k] = trimTo(c[k], CUSTOMER_LIMITS[k]);
  if ('name' in v && v.name.length < 2) return fail('bad_request', 'Enter the customer’s name.');
  if (c.phone !== undefined) {
    v.phone = cleanPhone(c.phone);
    if (!PHONE_PATTERN.test(v.phone)) return fail('bad_request', 'Enter a 10-digit mobile number.');
  }
  if (c.pincode !== undefined) {
    v.pincode = String(c.pincode || '').replace(/\D/g, '');
    if (v.pincode && !/^\d{6}$/.test(v.pincode)) return fail('bad_request', 'A pincode has 6 digits.');
  }
  if (c.ownerNote !== undefined) v.owner_note = trimTo(c.ownerNote, 1000);

  // Send to supplier: the supplier then sees delivery details only (no prices or payment).
  if (c.sendToSupplier !== undefined) {
    v.send_to_supplier = c.sendToSupplier ? 1 : 0;
    if (v.send_to_supplier) {
      let sid = c.supplierId ?? row.supplier_id;
      if (!sid) {
        const { results } = await db.prepare('SELECT id FROM suppliers WHERE active = 1').all();
        if (results.length === 1) sid = results[0].id;
      }
      if (!sid) return fail('bad_request', 'Choose a supplier first (Users page → Suppliers).');
      const s = await db.prepare('SELECT id FROM suppliers WHERE id = ?1 AND active = 1').bind(Number(sid)).first();
      if (!s) return fail('bad_request', 'That supplier is switched off.');
      if (row.sent_to_supplier_at && row.supplier_id && row.supplier_id !== s.id) {
        return fail('bad_request', 'This order was already sent to another supplier. Untick it there first (they will see CANCELLED), and add a new order for the other supplier.');
      }
      v.supplier_id = s.id;
      if (!row.sent_to_supplier_at) v.sent_to_supplier_at = t;
    }
  }

  // Items, prices and delivery fee: owner only. Totals are worked out again.
  if (c.lines !== undefined || c.deliveryFee !== undefined) {
    if (!owner) return fail('forbidden', 'Only the owner can change items and prices.', 403);
    let lines = parseLines(row);
    if (c.lines !== undefined) {
      if (!Array.isArray(c.lines) || !c.lines.length || c.lines.length > 50) return fail('bad_request', 'An order needs at least one item.');
      lines = [];
      for (const l of c.lines) {
        const qty = Number(l.qty);
        const price = Number(l.price);
        if (!Number.isInteger(qty) || qty < 1 || qty > 999 || !Number.isFinite(price) || price < 0) return fail('bad_request', 'Each item needs a whole quantity and a price.');
        lines.push({ id: String(l.id || '').slice(0, 64), brand: trimTo(l.brand, 80), name: trimTo(l.name, 120), size: trimTo(l.size, 60), flavour: trimTo(l.flavour, 60), qty, price, lineTotal: round2(qty * price) });
      }
    }
    const subtotal = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
    let fee = row.delivery_fee;
    if (c.deliveryFee !== undefined) {
      fee = Number(c.deliveryFee);
      if (!Number.isFinite(fee) || fee < 0) return fail('bad_request', 'Enter the delivery fee.');
    }
    const { results } = await db.prepare('SELECT key, value FROM settings').all();
    const settings = normalizeSettings(Object.fromEntries(results.map((r) => [r.key, r.value])));
    v.lines_json = JSON.stringify(lines);
    v.items_text = itemsText(lines, { callFirst: !!row.call_first, settings });
    v.subtotal = subtotal;
    v.delivery_fee = round2(fee);
    v.total = round2(subtotal + fee);
  }

  const changed = diff(row, v);
  if (!Object.keys(changed).length) return json({ ok: true, order: adminOrder(row) });
  const cols = Object.keys(v);
  const n = cols.length;
  const [res] = await db.batch([
    db.prepare(`UPDATE orders SET ${cols.map((k, i) => `${k} = ?${i + 1}`).join(', ')}, updated_at = ?${n + 1}, version = version + 1 WHERE id = ?${n + 2} AND version = ?${n + 3} RETURNING *`).bind(...cols.map((k) => v[k]), t, row.id, row.version),
    audit(db, { user: user.email, action: 'order_changed', entity: 'order', entityId: row.id, detail: changed }),
  ]);
  if (!res.results[0]) return fail('conflict', 'This order was changed a moment ago. Reload and try again.', 409);
  return json({ ok: true, order: adminOrder(res.results[0]) });
});
