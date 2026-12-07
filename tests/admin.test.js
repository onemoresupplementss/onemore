// Dashboard API (functions/api/admin/*) through the real middleware, with a fake Google signing key
// and a real SQLite database. Who may do what, conflicts, supplier privacy, the live price feed.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createTestDb } from './helpers/d1.js';
import { importSql } from '../scripts/lib/import-map.mjs';
import { onRequest as middleware } from '../functions/api/admin/_middleware.js';
import * as login from '../functions/api/admin/login.js';
import * as me from '../functions/api/admin/me.js';
import * as users from '../functions/api/admin/users/index.js';
import * as userId from '../functions/api/admin/users/[id].js';
import * as products from '../functions/api/admin/products/index.js';
import * as productId from '../functions/api/admin/products/[id].js';
import * as settings from '../functions/api/admin/settings.js';
import * as payment from '../functions/api/admin/payment.js';
import * as orders from '../functions/api/admin/orders/index.js';
import * as orderId from '../functions/api/admin/orders/[id].js';
import * as orderItems from '../functions/api/admin/order-items.js';
import * as suppliers from '../functions/api/admin/suppliers/index.js';
import * as supplierOrders from '../functions/api/admin/supplier/orders/index.js';
import * as supplierOrderId from '../functions/api/admin/supplier/orders/[id].js';
import * as catalogExport from '../functions/api/catalog-export.js';
import { SUPPLIER_ORDER_KEYS } from '../functions/_lib/orders.js';
import { createStore } from '../functions/_lib/data/d1.js';

const SITE = 'https://shop.test';
const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const seed = (f) => JSON.parse(readFileSync(new URL(`../data/seed/${f}.json`, import.meta.url)));
const realFetch = globalThis.fetch;

/* ---------- fake Google ---------- */
const keyPair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64u = (bytes) => Buffer.from(bytes).toString('base64url');
async function googleToken(email, { sub = `sub-${email}`, iat = Math.floor(Date.now() / 1000), aud = CLIENT_ID } = {}) {
  const head = b64u(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: 'https://accounts.google.com', aud, sub, email, email_verified: true, name: email.split('@')[0], iat, exp: iat + 3600 }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, new TextEncoder().encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(new Uint8Array(sig))}`;
}

/* ---------- harness ---------- */
let db;
let env;
let kv;
let mails;

beforeEach(() => {
  db = createTestDb();
  const raw = { products: seed('products'), info: seed('info'), settings: { ...seed('settings'), RequireVerified: 'No' }, delivery: seed('delivery') };
  db.sqlite.exec(importSql({ catalog: raw, exp: { orders: [], payment: { UpiId: 'old@okicici', UpiName: 'OLD' }, orderSeq: 1000 }, mode: 'rehearsal' }).sql.join('\n'));
  db.sqlite.exec("UPDATE products SET price = 1000, mrp = 1200, price_ask = 0, active = 1 WHERE id IN (SELECT id FROM products ORDER BY position LIMIT 2)");
  kv = new Map();
  mails = [];
  env = {
    DB: db,
    DATA_STORE: 'd1',
    GOOGLE_CLIENT_ID: CLIENT_ID,
    OWNER_EMAIL: 'owner@shop.test',
    SITE_URL: SITE,
    BUILD_KEY: 'build-secret',
    LIVE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) },
    JOBS: { send: async (m) => (mails.push(m), { ok: true }) },
  };
  globalThis.fetch = async (url) => {
    if (String(url).includes('googleapis.com/oauth2/v3/certs')) return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'Cache-Control': 'max-age=60' } });
    throw new Error(`unexpected fetch ${url}`);
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Calls a route module through the admin middleware, like Cloudflare Pages does. */
async function call(mod, { method = 'GET', path = '/api/admin/x', body, cookie = '', params = {}, origin = SITE } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (origin && method !== 'GET') headers.Origin = origin;
  const request = new Request(SITE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const handler = mod[`onRequest${method[0]}${method.slice(1).toLowerCase()}`];
  const ctx = { request, env, params, data: {}, waitUntil: () => {} };
  ctx.next = () => handler(ctx);
  const res = await middleware(ctx);
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
}

async function signIn(email) {
  const res = await call(login, { method: 'POST', path: '/api/admin/login', body: { credential: await googleToken(email) } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.headers.get('Set-Cookie').split(';')[0];
}

function addUser(email, fields) {
  const row = { email, role: 'staff', can_products: 0, can_orders: 0, supplier_id: null, active: 1, ...fields };
  db.sqlite.prepare('INSERT INTO users (email, role, can_products, can_orders, supplier_id, active) VALUES (?, ?, ?, ?, ?, ?)').run(row.email, row.role, row.can_products, row.can_orders, row.supplier_id, row.active);
}

const firstProduct = () => db.sqlite.prepare('SELECT * FROM products ORDER BY position LIMIT 1').get();

/* ---------- tests ---------- */

test('admin: only listed Google accounts get in; OWNER_EMAIL is always the owner', async () => {
  const refused = await call(login, { method: 'POST', path: '/api/admin/login', body: { credential: await googleToken('stranger@gmail.com') } });
  assert.equal(refused.status, 403);
  const wrongApp = await call(login, { method: 'POST', path: '/api/admin/login', body: { credential: await googleToken('owner@shop.test', { aud: 'other-app' }) } });
  assert.equal(wrongApp.status, 401);
  const cookie = await signIn('owner@shop.test');
  assert.match(cookie, /^__Host-om_admin=/);
  const who = await call(me, { cookie });
  assert.equal(who.body.user.role, 'owner');
  assert.equal(who.body.mode, 'rehearsal');
  assert.equal(who.headers.get('Cache-Control'), 'no-store');
  assert.equal((await call(me, {})).status, 401);
  assert.equal((await call(me, { cookie: '__Host-om_admin=forged' })).status, 401);
});

test('admin: changes are refused from other websites', async () => {
  const cookie = await signIn('owner@shop.test');
  const res = await call(settings, { method: 'PUT', cookie, body: { values: { Announcement: 'x' } }, origin: 'https://evil.test' });
  assert.equal(res.status, 403);
});

test('admin: product staff edit prices (logged), but not cost columns, settings or orders', async () => {
  addUser('staff@shop.test', { can_products: 1 });
  const cookie = await signIn('staff@shop.test');
  const list = await call(products, { cookie });
  assert.equal(list.status, 200);
  assert.ok(!('landing_price' in list.body.products[0]), 'cost price hidden from staff');
  const p = firstProduct();
  const ok = await call(productId, { method: 'PATCH', cookie, params: { id: p.id }, body: { version: p.version, changes: { price: 999, out_of_stock: true } } });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.product.price, 999);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM price_log WHERE product_id = ?').get(p.id).n, 1);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'product_changed'").get().n, 1);
  const stale = await call(productId, { method: 'PATCH', cookie, params: { id: p.id }, body: { version: p.version, changes: { price: 998 } } });
  assert.equal(stale.status, 409, 'an edit made on an old copy is refused');
  const cost = await call(productId, { method: 'PATCH', cookie, params: { id: p.id }, body: { version: p.version + 1, changes: { landing_price: 500 } } });
  assert.equal(cost.status, 400);
  assert.equal((await call(settings, { cookie })).status, 403);
  assert.equal((await call(orders, { cookie })).status, 403);
});

test('admin: adding a product checks the ID and joins an existing product page', async () => {
  const cookie = await signIn('owner@shop.test');
  const p = firstProduct();
  const bad = await call(products, { method: 'POST', cookie, body: { product: { id: 'has space', brand: 'B', name: 'N', category: 'Creatine' } } });
  assert.equal(bad.status, 400);
  const dup = await call(products, { method: 'POST', cookie, body: { product: { id: p.id, brand: 'B', name: 'N', category: 'Creatine' } } });
  assert.equal(dup.status, 400);
  const add = await call(products, { method: 'POST', cookie, body: { product: { id: 'NEW-1', group_slug: p.group_slug, size: '5 lbs', price: 4999, mrp: 5999, landing_price: 4000 } } });
  assert.equal(add.status, 200, JSON.stringify(add.body));
  assert.equal(add.body.product.brand, p.brand);
  assert.equal(add.body.product.group_slug, p.group_slug);
  assert.equal(add.body.product.landing_price, 4000);
});

test('admin: order staff change status, not payment; the owner marks Paid', async () => {
  const store = createStore(env);
  const placed = await store.createOrder({ idemKey: 'k'.repeat(20), items: [{ id: firstProduct().id, qty: 1 }], customer: { name: 'Ravi', phone: '9876543210', fulfilment: 'delivery', area: 'Tiruvarur', pincode: '614713', address: '12 North Street', landmark: 'Temple' }, payment: 'upi' });
  assert.equal(placed.ok, true, JSON.stringify(placed));
  const id = placed.order.id;
  addUser('packer@shop.test', { can_orders: 1 });
  const staff = await signIn('packer@shop.test');
  const list = await call(orders, { cookie: staff, path: '/api/admin/orders?view=pending' });
  assert.equal(list.body.orders[0].id, id);
  assert.equal(list.body.counts.pending, 1);
  const v = list.body.orders[0].version;
  assert.equal((await call(orderId, { method: 'PATCH', cookie: staff, params: { id }, body: { version: v, changes: { payment: 'Paid' } } })).status, 403);
  const packed = await call(orderId, { method: 'PATCH', cookie: staff, params: { id }, body: { version: v, changes: { status: 'Packed', landmark: 'Big temple' } } });
  assert.equal(packed.status, 200, JSON.stringify(packed.body));
  assert.equal(packed.body.order.status, 'Packed');
  const owner = await signIn('owner@shop.test');
  const paid = await call(orderId, { method: 'PATCH', cookie: owner, params: { id }, body: { version: packed.body.order.version, changes: { payment: 'Paid' } } });
  assert.equal(paid.body.order.payment, 'Paid');
  const detail = await call(orderId, { cookie: owner, params: { id } });
  assert.equal(detail.body.history.length, 2);
});

test('admin: order staff add a WhatsApp order from the item list (selling prices only, no costs or private settings)', async () => {
  db.sqlite.exec("UPDATE products SET landing_price = 700, supplier_name = 'Secret Distributor'");
  db.sqlite.exec("UPDATE settings SET value = 'owner@shop.test' WHERE key = 'AlertEmail'");
  addUser('counter@shop.test', { can_orders: 1 });
  const staff = await signIn('counter@shop.test');
  const items = await call(orderItems, { cookie: staff, path: '/api/admin/order-items' });
  assert.equal(items.status, 200, JSON.stringify(items.body));
  const text = JSON.stringify(items.body);
  assert.doesNotMatch(text, /landing|Secret Distributor|AlertEmail|owner@shop\.test/);
  for (const i of items.body.items) assert.deepEqual(Object.keys(i), ['id', 'brand', 'name', 'size', 'flavour', 'price', 'mrp', 'grams', 'soldOut']);
  const first = items.body.items.find((i) => i.id === firstProduct().id);
  assert.equal(first.price, 1000);
  const added = await call(orders, { method: 'POST', cookie: staff, path: '/api/admin/orders', body: { items: [{ id: first.id, qty: 2 }], payment: 'shop', customer: { name: 'Walk In', phone: '9123456780', fulfilment: 'pickup' } } });
  assert.equal(added.status, 200, JSON.stringify(added.body));
  const row = db.sqlite.prepare('SELECT * FROM orders WHERE id = ?').get(added.body.id);
  assert.equal(row.total, 2000);
  assert.equal(row.created_by, 'counter@shop.test');
  addUser('shelf@shop.test', { can_products: 1 });
  assert.equal((await call(orderItems, { cookie: await signIn('shelf@shop.test'), path: '/api/admin/order-items' })).status, 403);
});

test('admin: the supplier sees only orders sent to them, delivery details only, and marks them shipped', async () => {
  const owner = await signIn('owner@shop.test');
  const sup = await call(suppliers, { method: 'POST', cookie: owner, body: { name: 'Chennai Distributor' } });
  const supplierId = sup.body.id;
  addUser('supplier@shop.test', { role: 'supplier', supplier_id: supplierId });
  const store = createStore(env);
  const mk = async (k, phone) =>
    (await store.createOrder({ idemKey: k.repeat(20), items: [{ id: firstProduct().id, qty: 1 }], customer: { name: 'Ravi', phone, fulfilment: 'delivery', area: 'Tiruvarur', pincode: '614713', address: '12 North Street', landmark: 'Temple', notes: 'Ring twice' }, payment: 'upi' })).order.id;
  const a = await mk('a', '9876543210');
  await mk('b', '9876543211'); // never sent
  const send = await call(orderId, { method: 'PATCH', cookie: owner, params: { id: a }, body: { version: 1, changes: { sendToSupplier: true, supplierId, ownerNote: 'secret margin' } } });
  assert.equal(send.status, 200, JSON.stringify(send.body));

  const cookie = await signIn('supplier@shop.test');
  const mine = await call(supplierOrders, { cookie });
  assert.equal(mine.body.orders.length, 1);
  const o = mine.body.orders[0];
  assert.deepEqual(Object.keys(o).sort(), [...SUPPLIER_ORDER_KEYS].sort());
  const text = JSON.stringify(mine.body);
  for (const secret of ['1000', 'secret margin', 'upi', 'old@okicici', 'Pending']) assert.ok(!text.includes(secret), `supplier must not see ${secret}`);
  assert.equal(o.ship, true);
  assert.equal(o.notes, 'Ring twice');
  assert.equal((await call(orders, { cookie })).status, 403, 'the supplier cannot open the shop’s order list');

  const shipped = await call(supplierOrderId, { method: 'PATCH', cookie, params: { id: a }, body: { shipped: true, trackingNote: 'ST Courier 123' } });
  assert.equal(shipped.body.order.shipped, true);
  const seen = await call(orderId, { cookie: owner, params: { id: a } });
  assert.equal(seen.body.order.supplierNote, 'ST Courier 123');
  assert.ok(seen.body.order.supplierShippedAt);

  await call(orderId, { method: 'PATCH', cookie: owner, params: { id: a }, body: { version: seen.body.order.version, changes: { status: 'Cancelled' } } });
  assert.equal((await call(supplierOrders, { cookie })).body.orders[0].ship, false, 'cancelled after sending -> CANCELLED – do not ship');
});

test('admin: practice copy never writes the website feed; live mode does', async () => {
  const cookie = await signIn('owner@shop.test');
  const p = firstProduct();
  await call(productId, { method: 'PATCH', cookie, params: { id: p.id }, body: { version: p.version, changes: { price: 900 } } });
  assert.equal(kv.size, 0);
  db.sqlite.exec("UPDATE meta SET value = 'live' WHERE key = 'mode'");
  await call(productId, { method: 'PATCH', cookie, params: { id: p.id }, body: { version: p.version + 1, changes: { price: 950 } } });
  const feed = JSON.parse(kv.get('feed'));
  assert.equal(feed.items[p.id][0], 950);
  assert.equal(db.sqlite.prepare("SELECT value FROM meta WHERE key = 'feed_dirty'").get().value, '0');
});

test('admin: UPI change needs a fresh Google confirmation and is emailed', async () => {
  const cookie = await signIn('owner@shop.test');
  const noConfirm = await call(payment, { method: 'PUT', cookie, body: { upiId: 'new@okaxis', upiName: 'NEW' } });
  assert.equal(noConfirm.status, 401);
  const oldToken = await googleToken('owner@shop.test', { iat: Math.floor(Date.now() / 1000) - 600 });
  assert.equal((await call(payment, { method: 'PUT', cookie, body: { upiId: 'new@okaxis', upiName: 'NEW', credential: oldToken } })).status, 401);
  const res = await call(payment, { method: 'PUT', cookie, body: { upiId: 'new@okaxis', upiName: 'NEW', credential: await googleToken('owner@shop.test') } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(mails.length, 1);
  assert.match(mails[0].text, /old@okicici \| OLD/);
  assert.match(mails[0].text, /new@okaxis \| NEW/);
});

test('admin: users - add, switch off (signs them out), and the main owner cannot be removed', async () => {
  const cookie = await signIn('owner@shop.test');
  const fresh = async () => googleToken('owner@shop.test');
  assert.equal((await call(users, { method: 'POST', cookie, body: { email: 'new@shop.test', role: 'staff', can_orders: true } })).status, 401);
  assert.equal((await call(users, { method: 'POST', cookie, body: { email: 'new@shop.test', role: 'staff', can_orders: true, credential: await fresh() } })).status, 200);
  const staffCookie = await signIn('new@shop.test');
  const id = db.sqlite.prepare("SELECT id FROM users WHERE email = 'new@shop.test'").get().id;
  await call(userId, { method: 'PATCH', cookie, params: { id }, body: { changes: { active: false }, credential: await fresh() } });
  assert.equal((await call(me, { cookie: staffCookie })).status, 401);
  const ownerId = db.sqlite.prepare("SELECT id FROM users WHERE email = 'owner@shop.test'").get().id;
  const demote = await call(userId, { method: 'PATCH', cookie, params: { id: ownerId }, body: { changes: { role: 'staff' }, credential: await fresh() } });
  assert.equal(demote.status, 400);
});

test('catalog export: needs the build key, leaves out private settings and cost columns, records the build', async () => {
  db.sqlite.exec("UPDATE products SET landing_price = 123, supplier_name = 'X'; UPDATE settings SET value = 'me@x.in' WHERE key = 'AlertEmail'");
  const get = (key, q = '') => catalogExport.onRequestGet({ request: new Request(`${SITE}/api/catalog-export${q}`, { headers: { 'X-Build-Key': key } }), env });
  assert.equal((await get('wrong')).status, 401);
  const res = await get('build-secret', '?record=1');
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.settings.AlertEmail, undefined);
  assert.ok(!JSON.stringify(body.products).includes('Landing'));
  const meta = Object.fromEntries(db.sqlite.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
  assert.equal(meta.last_build_rev, meta.catalog_rev);
});

test('every dashboard route declares who may use it', async () => {
  const dir = new URL('../functions/api/admin/', import.meta.url);
  const files = [];
  (function walk(d) {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (f.endsWith('.js')) files.push(p);
    }
  })(dir.pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const open = ['_middleware.js', 'config.js', 'login.js'];
  assert.ok(files.length > 20);
  for (const f of files) {
    if (open.some((o) => f.endsWith(o))) continue;
    const mod = await import(new URL(`file:///${f.replace(/\\/g, '/')}`).href);
    const handlers = Object.entries(mod).filter(([k]) => /^onRequest/.test(k));
    assert.ok(handlers.length, `${f} has no handler`);
    for (const [k, h] of handlers) assert.ok(h.perm, `${f} ${k} has no permission`);
  }
});
