// GET  /api/admin/users - everyone who can sign in (owner only)
// POST /api/admin/users { email, name, role, can_products, can_orders, supplier_id, notify_orders, credential }
//      credential = a fresh "Sign in with Google" from the owner (confirms it is really them).
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { confirmFresh } from '../../../_lib/admin/google.js';
import { audit, now } from '../../../_lib/db.js';

export const ROLES = ['owner', 'staff', 'supplier'];

export function cleanUser(input, { requireEmail }) {
  const out = {};
  if (requireEmail || input.email !== undefined) {
    const email = String(input.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return { error: 'Enter a valid email address.' };
    out.email = email;
  }
  if (input.name !== undefined) out.name = String(input.name || '').trim().slice(0, 80);
  if (input.role !== undefined) {
    if (!ROLES.includes(input.role)) return { error: 'Choose owner, staff or supplier.' };
    out.role = input.role;
  }
  for (const k of ['can_products', 'can_orders', 'notify_orders', 'active']) if (input[k] !== undefined) out[k] = input[k] ? 1 : 0;
  if (input.supplier_id !== undefined) out.supplier_id = input.supplier_id ? Number(input.supplier_id) : null;
  return { values: out };
}

export const onRequestGet = route('owner', async ({ env }) => {
  const { results } = await env.DB.prepare(
    'SELECT id, email, name, role, can_products, can_orders, supplier_id, notify_orders, active, created_at, last_login_at, google_sub IS NOT NULL AS signed_in_before FROM users ORDER BY active DESC, role, email',
  ).all();
  return json({ ok: true, users: results, ownerEmail: String(env.OWNER_EMAIL || '').toLowerCase() });
});

export const onRequestPost = route('owner', async (ctx, user) => {
  const { env } = ctx;
  const { body: b, response } = await body(ctx);
  if (response) return response;
  if (!(await confirmFresh(env, user, b.credential))) return fail('confirm', 'Please confirm with Google first.', 401);
  const { values: u, error } = cleanUser(b, { requireEmail: true });
  if (error) return fail('bad_request', error);
  if (!u.role) u.role = 'staff';
  if (u.role === 'supplier' && !u.supplier_id) return fail('bad_request', 'Choose which supplier this person works for.');
  const exists = await env.DB.prepare('SELECT id FROM users WHERE email = ?1').bind(u.email).first();
  if (exists) return fail('bad_request', 'That email is already on the list.');
  const row = { name: '', can_products: 0, can_orders: 0, notify_orders: 0, active: 1, supplier_id: null, ...u, created_at: now() };
  const cols = Object.keys(row);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO users (${cols.join(', ')}) VALUES (${cols.map((_, i) => `?${i + 1}`).join(', ')})`).bind(...cols.map((c) => row[c])),
    audit(env.DB, { user: user.email, action: 'user_added', entity: 'user', entityId: u.email, detail: row }),
  ]);
  return json({ ok: true });
});
