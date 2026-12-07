// Saving product changes from the dashboard. Each change names the version it was made on, so two
// people editing at once can't silently overwrite each other ("someone else changed it - reload").
import { audit, now, OWNER_ONLY_PRODUCT_COLUMNS } from '../db.js';
import { cleanProductChanges, diff, refreshFeed } from './catalog.js';

export function productForUser(row, user) {
  if (user.role === 'owner') return row;
  const out = { ...row };
  for (const c of OWNER_ONLY_PRODUCT_COLUMNS) delete out[c];
  delete out.extra;
  return out;
}

/**
 * items: [{ id, version, changes }]. Returns { updated: [rows], conflicts: [ids], errors: [{ id, error, field }] }.
 * Price changes go to the price log (for the "lowest price in the last 30 days" rule).
 */
export async function applyProductChanges(ctx, user, items) {
  const { env } = ctx;
  const db = env.DB;
  const owner = user.role === 'owner';
  const errors = [];
  const planned = [];
  for (const it of items) {
    const { values, error, field } = cleanProductChanges(it.changes, { owner });
    if (error) errors.push({ id: it.id, error, field });
    else if (Object.keys(values).length) planned.push({ id: String(it.id), version: Number(it.version), values });
  }
  if (errors.length || !planned.length) return { updated: [], conflicts: [], errors };

  const { results: before } = await db.prepare('SELECT * FROM products WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(planned.map((p) => p.id))).all();
  const byId = new Map(before.map((r) => [r.id, r]));
  const t = now();
  const statements = planned.map(({ id, version, values }) => {
    const cols = Object.keys(values);
    const sets = cols.map((c, i) => `${c} = ?${i + 1}`).join(', ');
    const n = cols.length;
    return db
      .prepare(`UPDATE products SET ${sets}, version = version + 1, updated_at = ?${n + 1}, updated_by = ?${n + 2} WHERE id = ?${n + 3} AND version = ?${n + 4} RETURNING *`)
      .bind(...cols.map((c) => values[c]), t, user.email, id, version);
  });
  const results = await db.batch(statements);
  const updated = [];
  const conflicts = [];
  const logs = [];
  results.forEach((r, i) => {
    const row = r.results[0];
    const { id, values } = planned[i];
    if (!row) return conflicts.push(id);
    updated.push(row);
    const prev = byId.get(id);
    const changed = diff(prev, values);
    if (!Object.keys(changed).length) return;
    logs.push(audit(db, { user: user.email, action: 'product_changed', entity: 'product', entityId: id, detail: changed }));
    if ('price' in changed || 'mrp' in changed || 'price_ask' in changed) {
      logs.push(db.prepare('INSERT INTO price_log (at, product_id, price, mrp, by) VALUES (?1, ?2, ?3, ?4, ?5)').bind(t, id, row.price, row.mrp, user.email));
    }
  });
  if (logs.length) await db.batch(logs);
  if (updated.length) await refreshFeed(env, { requestUrl: ctx.request.url, waitUntil: ctx.waitUntil });
  return { updated: updated.map((r) => productForUser(r, user)), conflicts, errors: [] };
}
