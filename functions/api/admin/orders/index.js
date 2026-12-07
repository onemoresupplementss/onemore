// GET  /api/admin/orders?view=new|pending|topack|today|all|cancelled&q=&before=
//      The old sheet tabs: Pending payments, To pack, Today. Newest first, 50 at a time.
// POST /api/admin/orders { items, customer, payment, notes } - add an order that came in on WhatsApp.
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { startOfTodayIST } from '../../../../src/shared/catalog.js';
import { adminOrder } from '../../../_lib/orders.js';
import { audit } from '../../../_lib/db.js';
import { createStore } from '../../../_lib/data/d1.js';

// Same filters as the sheet's report tabs (apps-script/Setup.gs).
export const VIEWS = {
  new: "status = 'New'",
  pending: "payment = 'Pending' AND status <> 'Cancelled'",
  topack: "status = 'New' AND (payment = 'Paid' OR method <> 'upi')",
  today: 'created_at >= ?today',
  all: '1 = 1',
  cancelled: "status = 'Cancelled'",
};
const PAGE = 50;

export const onRequestGet = route('orders', async ({ env, request }) => {
  const db = env.DB;
  const url = new URL(request.url);
  const view = VIEWS[url.searchParams.get('view')] ? url.searchParams.get('view') : 'new';
  const q = String(url.searchParams.get('q') || '').trim().toLowerCase().slice(0, 40);
  const before = Number(url.searchParams.get('before')) || 0;
  const today = startOfTodayIST();
  const where = [VIEWS[view].replace('?today', String(today))];
  const binds = [];
  if (q) {
    const digits = q.replace(/\D/g, '');
    binds.push(q);
    where.push(`(instr(lower(id), ?${binds.length}) > 0 OR instr(lower(name), ?${binds.length}) > 0${digits.length >= 4 ? ` OR instr(phone, ?${binds.push(digits)}) > 0 OR instr(utr, ?${binds.length}) > 0` : ''})`);
  }
  if (before) where.push(`created_at < ?${binds.push(before)}`);
  const order = view === 'topack' ? 'created_at ASC' : 'created_at DESC';
  const counts = Object.entries(VIEWS)
    .filter(([k]) => k !== 'all')
    .map(([k, w]) => `(SELECT COUNT(*) FROM orders WHERE ${w.replace('?today', String(today))}) AS ${k}`)
    .join(', ');
  const [list, c] = await db.batch([
    db.prepare(`SELECT * FROM orders WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${PAGE + 1}`).bind(...binds),
    db.prepare(`SELECT ${counts}, (SELECT value FROM meta WHERE key = 'orders_rev') AS rev`),
  ]);
  const rows = list.results.slice(0, PAGE);
  return json({
    ok: true,
    view,
    orders: rows.map(adminOrder),
    more: list.results.length > PAGE && view !== 'topack',
    counts: c.results[0],
    staleBefore: Date.now() - 2 * 3600_000,
  });
});

export const onRequestPost = route('orders', async (ctx, user) => {
  const { body: b, response } = await body(ctx, 16 * 1024);
  if (response) return response;
  const store = createStore(ctx.env);
  const out = await store.createOrder(
    { idemKey: crypto.randomUUID(), items: b.items, customer: b.customer || {}, payment: b.payment, source: b.source || 'shop', coupon: b.coupon },
    { createdBy: user.email, allowClosed: true, skipOpenLimit: true },
  );
  if (!out.ok) return fail(out.error, out.message, out.error === 'upstream_down' ? 503 : 400, out.details);
  await audit(ctx.env.DB, { user: user.email, action: 'order_added', entity: 'order', entityId: out.order.id, detail: { total: out.order.total } }).run();
  return json({ ok: true, id: out.order.id });
});
