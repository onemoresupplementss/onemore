// The database order store (functions/_lib/data/d1.js) against a real SQLite database with the real
// migrations. Covers everything the Apps Script createOrder / attachUtr / notify used to do.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestDb } from './helpers/d1.js';
import { importSql } from '../scripts/lib/import-map.mjs';
import { createStore } from '../functions/_lib/data/d1.js';
import { buildFeed, normalizeCatalog } from '../src/shared/catalog.js';

const seed = (f) => JSON.parse(readFileSync(new URL(`../data/seed/${f}.json`, import.meta.url)));
const catalogRaw = () => ({ products: seed('products'), info: seed('info'), settings: { ...seed('settings'), RequireVerified: 'No' }, delivery: seed('delivery') });

let db;
let env;
let sent;
let store;
let n = 0;
const key = () => `test-idem-key-${String(++n).padStart(8, '0')}`;

beforeEach(async () => {
  db = createTestDb();
  const { sql } = importSql({ catalog: catalogRaw(), exp: { orders: [], payment: { UpiId: 'onemore@okicici', UpiName: 'ONEMORE' }, orderSeq: 1000 }, mode: 'live' });
  db.sqlite.exec(sql.join('\n'));
  // Give the first few products real prices (the seed has some placeholders).
  db.sqlite.exec("UPDATE products SET price = 1000, mrp = 1200, price_ask = 0, active = 1, out_of_stock = 0 WHERE id IN (SELECT id FROM products ORDER BY position LIMIT 3)");
  sent = [];
  env = { DB: db, DATA_STORE: 'd1', SITE_URL: 'https://shop.test', JOBS: { send: async (m) => (sent.push(m), { ok: true }) } };
  store = createStore(env);
});

const ids = () => db.sqlite.prepare('SELECT id FROM products ORDER BY position LIMIT 3').all().map((r) => r.id);
const customer = { name: 'Ravi', phone: '9876543210', fulfilment: 'delivery', area: 'Tiruvarur', pincode: '614713', address: '12 North Street', landmark: 'Temple' };
const order = (o = {}) => ({ idemKey: key(), items: [{ id: ids()[0], qty: 1 }], customer, payment: 'upi', source: 'ig', ...o });

test('d1: places an order with server prices, numbering from ORD-1001, UPI from the Payment settings', async () => {
  const out = await store.createOrder(order({ items: [{ id: ids()[0], qty: 2 }, { id: ids()[0], qty: 1 }] }));
  assert.equal(out.ok, true, JSON.stringify(out));
  const o = out.order;
  assert.equal(o.id, 'ORD-1001');
  assert.equal(o.status, 'New');
  assert.equal(o.payment, 'Pending');
  assert.equal(o.lines.length, 1, 'same ID twice is one line');
  assert.equal(o.lines[0].qty, 3);
  assert.equal(o.subtotal, 3000);
  assert.ok(o.deliveryFee > 0);
  assert.equal(o.total, o.subtotal + o.deliveryFee);
  assert.deepEqual(o.pay, { upiId: 'onemore@okicici', upiName: 'ONEMORE' });
  const two = await store.createOrder(order({ customer: { ...customer, phone: '9876500000' } }));
  assert.equal(two.order.id, 'ORD-1002');
  const row = db.sqlite.prepare('SELECT * FROM orders WHERE id = ?').get('ORD-1001');
  assert.equal(row.source, 'ig');
  assert.match(row.items_text, /^3 × /);
});

test('d1: the same idemKey returns the same order, never a second one', async () => {
  const o = order();
  const a = await store.createOrder(o);
  db.sqlite.exec("UPDATE orders SET status = 'Packed', payment = 'Paid'");
  const b = await store.createOrder(o);
  assert.deepEqual(b, a);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
});

test('d1: closed, unavailable, sold out, too many, bad pincode', async () => {
  db.sqlite.exec("UPDATE settings SET value = 'Closed' WHERE key = 'AcceptingOrders'");
  assert.equal((await store.createOrder(order())).error, 'closed');
  db.sqlite.exec("UPDATE settings SET value = 'Open' WHERE key = 'AcceptingOrders'");

  assert.deepEqual((await store.createOrder(order({ items: [{ id: 'NOPE', qty: 1 }] }))).details, ['NOPE']);
  db.sqlite.prepare('UPDATE products SET price_ask = 1, price = NULL WHERE id = ?').run(ids()[1]);
  assert.equal((await store.createOrder(order({ items: [{ id: ids()[1], qty: 1 }] }))).error, 'unavailable');
  db.sqlite.prepare('UPDATE products SET out_of_stock = 1 WHERE id = ?').run(ids()[2]);
  assert.equal((await store.createOrder(order({ items: [{ id: ids()[2], qty: 1 }] }))).error, 'sold_out');
  assert.equal((await store.createOrder(order({ items: [{ id: ids()[0], qty: 11 }] }))).error, 'bad_request');

  db.sqlite.exec("UPDATE delivery_areas SET pincodes = '614713, 614715' WHERE area = 'Tiruvarur'");
  const pin = await store.createOrder(order({ customer: { ...customer, pincode: '600001' } }));
  assert.equal(pin.error, 'bad_request');
  assert.match(pin.details.pincode, /do not deliver/);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
});

test('d1: at most MaxOpenOrdersPerPhone unpaid orders per phone', async () => {
  for (let i = 0; i < 3; i++) assert.equal((await store.createOrder(order())).ok, true);
  const out = await store.createOrder(order());
  assert.equal(out.error, 'too_many_open');
  assert.match(out.message, /3 unpaid orders/);
  db.sqlite.exec("UPDATE orders SET payment = 'Paid' WHERE id = 'ORD-1001'");
  assert.equal((await store.createOrder(order())).order.id, 'ORD-1004');
});

test('d1: pay on delivery rules and CALL FIRST for a first big COD order', async () => {
  db.sqlite.exec("UPDATE settings SET value = '1500' WHERE key = 'CallFirstCODAbove'");
  const big = await store.createOrder(order({ payment: 'cod', items: [{ id: ids()[0], qty: 2 }] }));
  assert.equal(big.order.callFirst, true);
  assert.equal(big.order.pay, undefined);
  assert.match(db.sqlite.prepare('SELECT items_text FROM orders').get().items_text, /CALL FIRST/);
  db.sqlite.exec("UPDATE orders SET status = 'Delivered', payment = 'Paid'");
  const again = await store.createOrder(order({ payment: 'cod', items: [{ id: ids()[0], qty: 2 }] }));
  assert.equal(again.order.callFirst, false, 'a customer with a delivered order is trusted');
  assert.equal((await store.createOrder(order({ payment: 'shop' }))).error, 'bad_request');
  const pickup = await store.createOrder(order({ payment: 'shop', customer: { ...customer, fulfilment: 'pickup' } }));
  assert.equal(pickup.order.deliveryFee, 0);
  assert.equal(pickup.order.customer.address, '');
});

test('d1: numbering continues after imported orders and the old ORDER_SEQ', async () => {
  db = createTestDb();
  const imported = [{ 'Order ID': 'ORD-1041', Created: '2026-11-01T10:00:00Z', Status: 'Delivered', Payment: 'Paid', Method: 'UPI', Total: 1500, Name: 'A', Phone: '9876543210', Fulfilment: 'Delivery', ItemsJSON: '[]', IdemKey: 'old-key-0000000000001', Coupon: 'srgym01' }];
  const { sql } = importSql({ catalog: catalogRaw(), exp: { orders: imported, payment: {}, orderSeq: 1039 }, mode: 'live' });
  db.sqlite.exec(sql.join('\n'));
  // The sheet's Coupon column (trainer / gym partner code) becomes the order's coupon, not an extra.
  assert.deepEqual({ ...db.sqlite.prepare("SELECT coupon, extra FROM orders WHERE id = 'ORD-1041'").get() }, { coupon: 'SRGYM01', extra: '{}' });
  db.sqlite.exec('UPDATE products SET price = 1000, mrp = 1200, price_ask = 0, active = 1');
  store = createStore({ ...env, DB: db });
  assert.equal((await store.createOrder(order())).order.id, 'ORD-1042');
  db.sqlite.exec("UPDATE meta SET value = '2000' WHERE key = 'order_seq_floor'");
  assert.equal((await store.createOrder(order({ customer: { ...customer, phone: '9000000001' } }))).order.id, 'ORD-2001');
});

test('d1: UTR is saved with the order secret only, and a UTR used twice is flagged', async () => {
  const a = order();
  const b = order({ customer: { ...customer, phone: '9000000002' } });
  const oa = (await store.createOrder(a)).order;
  const ob = (await store.createOrder(b)).order;
  assert.equal((await store.attachPaymentRef({ orderId: oa.id, token: 'wrong-token-000000000', utr: '123456789012' })).error, 'not_found');
  assert.equal((await store.attachPaymentRef({ orderId: oa.id, token: a.idemKey, utr: '1234' })).error, 'bad_request');
  assert.equal((await store.attachPaymentRef({ orderId: oa.id, token: a.idemKey, utr: '1234 5678 9012' })).ok, true);
  assert.equal((await store.attachPaymentRef({ orderId: ob.id, token: b.idemKey, utr: '123456789012' })).ok, true);
  const flag = db.sqlite.prepare('SELECT utr, utr_flag FROM orders WHERE id = ?').get(ob.id);
  assert.equal(flag.utr, '123456789012');
  assert.equal(flag.utr_flag, `also on ${oa.id}`);
});

test('d1: new-order email goes to AlertEmail and opted-in users, only when live', async () => {
  db.sqlite.exec("UPDATE settings SET value = 'owner@shop.test' WHERE key = 'AlertEmail'");
  db.sqlite.exec("INSERT INTO users (email, role, notify_orders) VALUES ('staff@shop.test', 'staff', 1)");
  const o = (await store.createOrder(order())).order;
  assert.deepEqual(await store.notifyOrder(o.id), { ok: true });
  assert.deepEqual(sent[0].to, ['owner@shop.test', 'staff@shop.test']);
  assert.match(sent[0].subject, new RegExp(`New order ${o.id}`));
  assert.match(sent[0].text, /admin\/#\/orders\/ORD-1001/);
  db.sqlite.exec("UPDATE meta SET value = 'rehearsal' WHERE key = 'mode'");
  assert.equal((await store.notifyOrder(o.id)).skipped, true);
  assert.equal(sent.length, 1);
});

test('d1: getCatalog gives the same feed as the sheet it was imported from', async () => {
  const raw = catalogRaw();
  const fromDb = await store.getCatalog();
  assert.equal(fromDb.ok, true);
  assert.equal(fromDb.settings.AlertEmail, undefined, 'private settings stay out of the build');
  const fresh = createTestDb();
  fresh.sqlite.exec(importSql({ catalog: raw }).sql.join('\n'));
  const exported = await createStore({ DB: fresh }).getCatalog();
  const a = buildFeed(normalizeCatalog(raw, { today: '2026-12-08' }), 'x');
  const b = buildFeed(normalizeCatalog(exported, { today: '2026-12-08' }), 'x');
  assert.equal(b.v, a.v);
});

test('d1: no database binding answers not_configured (the checkout offers WhatsApp)', async () => {
  const out = await createStore({}).createOrder(order());
  assert.equal(out.error, 'not_configured');
});
