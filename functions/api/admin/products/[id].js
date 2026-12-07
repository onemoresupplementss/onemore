// GET   /api/admin/products/:id - one row with its price history and change history
// PATCH /api/admin/products/:id { version, changes }
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { applyProductChanges, productForUser } from '../../../_lib/admin/products.js';

export const onRequestGet = route('products', async ({ env, params }, user) => {
  const db = env.DB;
  const id = String(params.id);
  const [p, prices, history] = await db.batch([
    db.prepare('SELECT * FROM products WHERE id = ?1').bind(id),
    db.prepare('SELECT at, price, mrp, by FROM price_log WHERE product_id = ?1 ORDER BY at DESC LIMIT 60').bind(id),
    db.prepare("SELECT at, user_email, action, detail FROM audit_log WHERE entity = 'product' AND entity_id = ?1 ORDER BY at DESC LIMIT 40").bind(id),
  ]);
  if (!p.results[0]) return fail('not_found', 'Not found.', 404);
  const since = Date.now() - 30 * 86400_000;
  const recent = prices.results.filter((r) => r.at >= since && r.price > 0).map((r) => r.price);
  if (p.results[0].price > 0) recent.push(p.results[0].price);
  return json({
    ok: true,
    product: productForUser(p.results[0], user),
    prices: prices.results,
    lowest30: recent.length ? Math.min(...recent) : null,
    history: user.role === 'owner' ? history.results : history.results.map((h) => ({ ...h, detail: '{}' })),
  });
});

export const onRequestPatch = route('products', async (ctx, user) => {
  const { body: b, response } = await body(ctx);
  if (response) return response;
  const out = await applyProductChanges(ctx, user, [{ id: ctx.params.id, version: b.version, changes: b.changes }]);
  if (out.errors.length) return fail('bad_request', out.errors[0].error, 400, { field: out.errors[0].field });
  if (out.conflicts.length) return fail('conflict', 'Someone else changed this product a moment ago. Reload to see their change, then try again.', 409);
  return json({ ok: true, product: out.updated[0] || null });
});
