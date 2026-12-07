// GET /api/admin/delivery, PUT { areas: [{ id?, area, pincodes, fee, extra_kg, eta, active }] }
// The whole list is saved in the order given. Blank fee / per extra kg = the Settings value.
import { fail, json } from '../../_lib/http.js';
import { body, route } from '../../_lib/admin/perms.js';
import { audit, now } from '../../_lib/db.js';
import { refreshFeed } from '../../_lib/admin/catalog.js';

const money = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : NaN;
};

export const onRequestGet = route('products', async ({ env }) => {
  const { results } = await env.DB.prepare('SELECT * FROM delivery_areas ORDER BY position, id').all();
  return json({ ok: true, areas: results });
});

export const onRequestPut = route('products', async (ctx, user) => {
  const { body: b, response } = await body(ctx, 128 * 1024);
  if (response) return response;
  const db = ctx.env.DB;
  const list = Array.isArray(b.areas) ? b.areas : [];
  if (list.length > 500) return fail('bad_request', 'Too many areas.');
  const seen = new Set();
  const rows = [];
  for (const [i, a] of list.entries()) {
    const area = String(a.area || '').trim().slice(0, 80);
    if (!area) return fail('bad_request', `Row ${i + 1}: the area name is empty.`);
    if (seen.has(area.toLowerCase())) return fail('bad_request', `"${area}" is in the list twice.`);
    seen.add(area.toLowerCase());
    const fee = money(a.fee);
    const extra = money(a.extra_kg);
    if (Number.isNaN(fee) || Number.isNaN(extra)) return fail('bad_request', `${area}: fees must be numbers (or blank).`);
    const pincodes = String(a.pincodes || '')
      .split(/[^0-9]+/)
      .filter((p) => /^\d{6}$/.test(p));
    rows.push({ id: Number(a.id) || null, position: i + 1, area, pincodes: [...new Set(pincodes)].join(', '), fee, extra_kg: extra, eta: String(a.eta || '').trim().slice(0, 80), active: a.active === false || a.active === 0 ? 0 : 1 });
  }
  const t = now();
  const { results: current } = await db.prepare('SELECT id FROM delivery_areas').all();
  const keep = new Set(rows.filter((r) => r.id).map((r) => r.id));
  const statements = current.filter((c) => !keep.has(c.id)).map((c) => db.prepare('DELETE FROM delivery_areas WHERE id = ?1').bind(c.id));
  // Names must stay unique while rows are renamed: park the kept rows under temporary names first.
  for (const r of rows.filter((x) => x.id)) statements.push(db.prepare("UPDATE delivery_areas SET area = '~' || id WHERE id = ?1").bind(r.id));
  for (const r of rows) {
    statements.push(
      r.id
        ? db.prepare('UPDATE delivery_areas SET position = ?1, area = ?2, pincodes = ?3, fee = ?4, extra_kg = ?5, eta = ?6, active = ?7, updated_at = ?8, updated_by = ?9 WHERE id = ?10').bind(r.position, r.area, r.pincodes, r.fee, r.extra_kg, r.eta, r.active, t, user.email, r.id)
        : db.prepare('INSERT INTO delivery_areas (position, area, pincodes, fee, extra_kg, eta, active, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)').bind(r.position, r.area, r.pincodes, r.fee, r.extra_kg, r.eta, r.active, t, user.email),
    );
  }
  statements.push(audit(db, { user: user.email, action: 'delivery_saved', entity: 'delivery', detail: { areas: rows.length } }));
  await db.batch(statements);
  const feed = await refreshFeed(ctx.env, { requestUrl: ctx.request.url, waitUntil: ctx.waitUntil });
  return json({ ok: true, feed });
});
