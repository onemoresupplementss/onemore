// GET  /api/admin/suppliers - suppliers you can send orders to (owner and order staff)
// POST /api/admin/suppliers { name, phone, notes } (owner)
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { audit, now } from '../../../_lib/db.js';

export const onRequestGet = route('orders', async ({ env }) => {
  const { results } = await env.DB.prepare('SELECT id, name, phone, notes, active FROM suppliers ORDER BY active DESC, name').all();
  return json({ ok: true, suppliers: results });
});

export const onRequestPost = route('owner', async (ctx, user) => {
  const { body: b, response } = await body(ctx);
  if (response) return response;
  const name = String(b.name || '').trim().slice(0, 80);
  if (!name) return fail('bad_request', 'Enter the supplier’s name.');
  const db = ctx.env.DB;
  const res = await db
    .prepare('INSERT INTO suppliers (name, phone, notes, active, created_at) VALUES (?1, ?2, ?3, 1, ?4) RETURNING id')
    .bind(name, String(b.phone || '').trim().slice(0, 40), String(b.notes || '').trim().slice(0, 300), now())
    .first();
  await audit(db, { user: user.email, action: 'supplier_added', entity: 'supplier', entityId: res.id, detail: { name } }).run();
  return json({ ok: true, id: res.id });
});
