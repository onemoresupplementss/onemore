// PATCH /api/admin/suppliers/:id { name, phone, notes, active } (owner)
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { audit } from '../../../_lib/db.js';

export const onRequestPatch = route('owner', async (ctx, user) => {
  const { body: b, response } = await body(ctx);
  if (response) return response;
  const db = ctx.env.DB;
  const id = Number(ctx.params.id);
  const s = await db.prepare('SELECT * FROM suppliers WHERE id = ?1').bind(id).first();
  if (!s) return fail('not_found', 'Not found.', 404);
  const next = {
    name: b.name !== undefined ? String(b.name).trim().slice(0, 80) : s.name,
    phone: b.phone !== undefined ? String(b.phone).trim().slice(0, 40) : s.phone,
    notes: b.notes !== undefined ? String(b.notes).trim().slice(0, 300) : s.notes,
    active: b.active !== undefined ? (b.active ? 1 : 0) : s.active,
  };
  if (!next.name) return fail('bad_request', 'Enter the supplier’s name.');
  await db.batch([
    db.prepare('UPDATE suppliers SET name = ?1, phone = ?2, notes = ?3, active = ?4 WHERE id = ?5').bind(next.name, next.phone, next.notes, next.active, id),
    audit(db, { user: user.email, action: 'supplier_changed', entity: 'supplier', entityId: id, detail: next }),
  ]);
  return json({ ok: true });
});
