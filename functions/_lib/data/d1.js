// Order store on Cloudflare D1 (binding DB). Same createStore(env) shape and the same answers as
// ./apps-script.js, so /api/order and /api/utr work unchanged. The rules come straight from
// src/shared/*.js (nothing is copied any more). docs/data-model.md describes the tables.
import { normalizeCatalog, normalizeSettings, todayIST, variantsById } from '../../../src/shared/catalog.js';
import {
  IDEM_PATTERN,
  METHOD_LABELS,
  SOURCES,
  UPI_ID_PATTERN,
  UTR_PATTERN,
  isCallFirst,
  itemsText,
  mergeCartItems,
  priceCart,
  validateCustomer,
  zonePincodeProblem,
} from '../../../src/shared/order.js';
import { getMeta, isLive, loadCatalogRaw, now, setMeta } from '../db.js';
import { orderAlertRecipients, newOrderEmail, sendEmail } from '../emails.js';
import { adminOrder, customerOrder } from '../orders.js';
import { safeEqual } from '../http.js';

const fail = (error, message, details) => ({ ok: false, error, message, ...(details === undefined ? {} : { details }) });
const down = (err) => {
  console.error('D1 error', err);
  return fail('upstream_down', 'Could not reach the order database.');
};

const INSERT_ORDER = `
INSERT INTO orders (id, seq, created_at, updated_at, status, payment, method, subtotal, delivery_fee, total,
  name, phone, fulfilment, area, pincode, address, landmark, notes, lines_json, items_text, call_first,
  source, coupon, idem_key, pay_upi_id, pay_upi_name, created_by)
SELECT 'ORD-' || n.seq, n.seq, ?1, ?1, 'New', 'Pending', ?2, ?3, ?4, ?5,
  ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
  ?17, ?18, ?19, ?20, ?21, ?22
FROM (SELECT max(COALESCE((SELECT MAX(seq) FROM orders), 0),
                 COALESCE((SELECT CAST(value AS INTEGER) FROM meta WHERE key = 'order_seq_floor'), 1000)) + 1 AS seq) AS n
WHERE (SELECT COUNT(*) FROM orders WHERE phone = ?7 AND status = 'New' AND payment = 'Pending') < ?23
ON CONFLICT(idem_key) DO NOTHING
RETURNING *`;
// One statement does the numbering, the unpaid-orders limit and the duplicate check, so two orders
// arriving together can never get the same number (D1 runs one statement at a time).

/** Where customers pay right now: { upiId, upiName } (blank when not set or not a valid UPI ID). */
export async function paymentDetails(db) {
  const { results } = await db.prepare('SELECT key, value FROM payment_settings').all();
  const m = Object.fromEntries(results.map((r) => [r.key, r.value]));
  const upiId = String(m.UpiId || '').replace(/\s+/g, '');
  const valid = UPI_ID_PATTERN.test(upiId);
  return { upiId: valid ? upiId : '', upiName: valid ? String(m.UpiName || '').slice(0, 80) : '', rawId: upiId, rawName: String(m.UpiName || '') };
}

export function createStore(env) {
  const db = env.DB;
  if (!db) {
    const nc = async () => fail('not_configured', 'The database (DB binding) is not connected.');
    return { getCatalog: nc, createOrder: nc, attachPaymentRef: nc, notifyOrder: nc };
  }

  return {
    async getCatalog() {
      try {
        const raw = await loadCatalogRaw(db, { owner: false, privateSettings: false });
        return { ok: true, ...raw, generatedAt: new Date().toISOString() };
      } catch (err) {
        return down(err);
      }
    },

    /**
     * input: { idemKey, items:[{id, qty}], customer, payment, coupon, source }
     * opts (dashboard only): { createdBy, allowClosed, skipOpenLimit }
     */
    async createOrder(input, opts = {}) {
      const idemKey = String(input.idemKey || '').trim();
      if (!IDEM_PATTERN.test(idemKey)) return fail('bad_request', 'Please reload the page and try again.', { idemKey: 'missing or invalid' });
      const merged = mergeCartItems(input.items);
      if (merged.error === 'empty') return fail('bad_request', 'Your cart is empty.', { items: 'no items' });
      if (merged.error === 'bad_id') return fail('bad_request', 'Something in your cart is not valid.', { items: 'missing item id' });
      if (merged.error) return fail('bad_request', 'Quantities must be whole numbers.', { items: `bad quantity for ${merged.id}` });
      const payment = String(input.payment || '');
      if (!METHOD_LABELS[payment]) return fail('bad_request', 'Choose how you will pay.', { payment: 'must be upi, cod or shop' });
      const source = SOURCES.includes(String(input.source)) ? String(input.source) : opts.createdBy ? 'shop' : 'direct';
      const coupon = String(input.coupon || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20);

      try {
        // 1. The same order sent again (retry, double tap): answer exactly as the first time.
        const existing = await db.prepare('SELECT * FROM orders WHERE idem_key = ?1').bind(idemKey).first();
        if (existing) return { ok: true, order: customerOrder(existing) };

        // Only the ordered products are read: fewer rows, and well inside the free plan's CPU limit.
        const raw = await loadCatalogRaw(db, { ids: merged.items.map((it) => it.id), info: false });
        const catalog = normalizeCatalog(raw, { today: todayIST(), requirePrice: true });
        const s = catalog.settings;

        // 2. Open for orders?
        if (!opts.allowClosed && s.AcceptingOrders !== 'Open') return fail('closed', s.ClosedMessage);

        // Customer details: the checkout's rules plus the district's pincode list.
        const { value: c, errors } = validateCustomer(input.customer || {}, s);
        const zone = errors.pincode ? '' : zonePincodeProblem(c, catalog.delivery);
        if (zone) errors.pincode = zone;
        const keys = Object.keys(errors);
        if (keys.length) return fail('bad_request', errors[keys[0]], errors);

        // 3, 5, 6. Items, quantities, out of stock, prices, delivery fee, payment method.
        const priced = priceCart({ items: merged.items, variants: variantsById(catalog), customer: c, payment, settings: s, delivery: catalog.delivery });
        if (!priced.ok) return priced;

        // 4. Unpaid orders for this phone, and whether it ever had a delivered order.
        const hist = await db
          .prepare("SELECT COALESCE(SUM(status = 'New' AND payment = 'Pending'), 0) AS open, COALESCE(MAX(status = 'Delivered'), 0) AS delivered FROM orders WHERE phone = ?1")
          .bind(c.phone)
          .first();
        const limit = opts.skipOpenLimit ? 1e9 : s.MaxOpenOrdersPerPhone;
        if (hist.open >= limit) return tooManyOpen(hist.open);
        const callFirst = isCallFirst({ payment, total: priced.total, settings: s, hasDelivered: !!hist.delivered });

        // The UPI ID shown to this customer is saved with the order.
        const pay = payment === 'upi' ? await paymentDetails(db) : { upiId: '', upiName: '' };

        // 7. Number and save it.
        const t = now();
        const insert = db.prepare(INSERT_ORDER).bind(
          t, payment, priced.subtotal, priced.deliveryFee, priced.total,
          c.name, c.phone, c.fulfilment, c.area, c.pincode, c.address, c.landmark, c.notes,
          JSON.stringify(priced.lines), itemsText(priced.lines, { callFirst, settings: s }), callFirst ? 1 : 0,
          source, coupon, idemKey, pay.upiId, pay.upiName, opts.createdBy || '',
          limit,
        );
        const lookup = db.prepare('SELECT * FROM orders WHERE idem_key = ?1').bind(idemKey);
        let results;
        try {
          results = await db.batch([insert, lookup]);
        } catch {
          results = await db.batch([insert, lookup]); // safe to repeat: the same idemKey is never saved twice
        }
        const row = results[0].results[0] || results[1].results[0];
        if (!row) {
          const again = await db.prepare("SELECT COUNT(*) AS n FROM orders WHERE phone = ?1 AND status = 'New' AND payment = 'Pending'").bind(c.phone).first();
          return tooManyOpen(again.n);
        }
        return { ok: true, order: customerOrder(row) };
      } catch (err) {
        return down(err);
      }
    },

    async attachPaymentRef({ orderId, token, utr }) {
      const id = String(orderId || '').trim();
      const ref = String(utr ?? '').replace(/\s+/g, '');
      if (!id || !token) return fail('not_found', 'Order not found.');
      try {
        const row = await db.prepare('SELECT id, idem_key, utr_flag FROM orders WHERE id = ?1').bind(id).first();
        if (!row || !safeEqual(token, row.idem_key)) return fail('not_found', 'Order not found.');
        if (!UTR_PATTERN.test(ref)) return fail('bad_request', 'The UTR is the 12-digit number in your UPI app’s payment details.', { utr: '12 digits' });
        const { results } = await db.prepare('SELECT id FROM orders WHERE utr = ?1 AND id <> ?2 ORDER BY created_at').bind(ref, id).all();
        // "also on ORD-…" warns the owner that the same payment was claimed for two orders.
        const flag = String(row.utr_flag || '')
          .split('\n')
          .filter((l) => l && !l.startsWith('also on '));
        if (results.length) flag.unshift(`also on ${results.map((r) => r.id).join(', ')}`);
        await db.prepare('UPDATE orders SET utr = ?1, utr_flag = ?2, updated_at = ?3, version = version + 1 WHERE id = ?4').bind(ref, flag.join('\n'), now(), id).run();
        return { ok: true };
      } catch (err) {
        return down(err);
      }
    },

    /** Emails the owner (AlertEmail + users who asked for order emails). Never fails the order. */
    async notifyOrder(orderId) {
      try {
        const meta = await getMeta(db);
        if (!isLive(env, meta)) return { ok: true, skipped: true, message: 'Practice copy: no emails are sent.' };
        const row = await db.prepare('SELECT * FROM orders WHERE id = ?1').bind(String(orderId)).first();
        if (!row) return fail('not_found', 'Order not found.');
        const { results } = await db.prepare('SELECT key, value FROM settings').all();
        const settings = normalizeSettings(Object.fromEntries(results.map((r) => [r.key, r.value])));
        const to = await orderAlertRecipients(db, settings);
        if (!to.length) return { ok: true, skipped: true, message: 'AlertEmail is blank in Settings.' };
        const mail = newOrderEmail(adminOrder(row), { siteUrl: env.SITE_URL });
        const sent = await sendEmail(env, { to, ...mail });
        if (!sent.ok) {
          await setMeta(db, 'last_email_error', `${new Date().toISOString()} ${sent.message}`).run();
          return { ok: true, sent: false, message: sent.message };
        }
        return { ok: true };
      } catch (err) {
        return down(err);
      }
    },
  };
}

function tooManyOpen(open) {
  return fail('too_many_open', `You already have ${open} unpaid orders with us. Please pay for them or message us on WhatsApp before ordering again.`);
}
