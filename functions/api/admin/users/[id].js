// PATCH /api/admin/users/:id { ...changes, credential } - change a person's access, or switch it off (active: false).
// Switching someone off signs them out everywhere at once.
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { confirmFresh } from '../../../_lib/admin/google.js';
import { audit } from '../../../_lib/db.js';
import { diff } from '../../../_lib/admin/catalog.js';
import { cleanUser } from './index.js';

export const onRequestPatch = route('owner', async (ctx, user) => {
  const { env, params } = ctx;
  const db = env.DB;
  const { body: b, response } = await body(ctx);
  if (response) return response;
  if (!(await confirmFresh(env, user, b.credential))) return fail('confirm', 'Please confirm with Google first.', 401);
  const target = await db.prepare('SELECT * FROM users WHERE id = ?1').bind(Number(params.id)).first();
  if (!target) return fail('not_found', 'Not found.', 404);
  const { values, error } = cleanUser(b.changes || {}, { requireEmail: false });
  if (error) return fail('bad_request', error);
  delete values.email; // to change an address, add the new one and switch the old one off
  const after = { ...target, ...values };
  const ownerEmail = String(env.OWNER_EMAIL || '').toLowerCase();
  if (target.email.toLowerCase() === ownerEmail && (after.role !== 'owner' || !after.active)) {
    return fail('bad_request', 'The main owner (OWNER_EMAIL in Cloudflare) always keeps full access.');
  }
  if (target.role === 'owner' && (after.role !== 'owner' || !after.active)) {
    const owners = await db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND active = 1").first();
    if (owners.n <= 1) return fail('bad_request', 'There must always be at least one owner.');
  }
  if (after.role === 'supplier' && !after.supplier_id) return fail('bad_request', 'Choose which supplier this person works for.');
  const changed = diff(target, values);
  if (!Object.keys(changed).length) return json({ ok: true });
  const cols = Object.keys(values);
  const statements = [
    db.prepare(`UPDATE users SET ${cols.map((c, i) => `${c} = ?${i + 1}`).join(', ')} WHERE id = ?${cols.length + 1}`).bind(...cols.map((c) => values[c]), target.id),
    audit(db, { user: user.email, action: 'user_changed', entity: 'user', entityId: target.email, detail: changed }),
  ];
  // Less access (or none): sign them out so the change takes effect now, not in 30 days.
  if (!after.active || 'role' in changed || 'can_products' in changed || 'can_orders' in changed || 'supplier_id' in changed) {
    statements.push(db.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(target.id));
  }
  await db.batch(statements);
  return json({ ok: true });
});
