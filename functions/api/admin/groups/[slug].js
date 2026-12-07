// PATCH /api/admin/groups/:slug { changes } - things shared by every size/flavour of one product page
// (brand, name, category, description, badge, bestseller, sort, keywords). Changes them on every row.
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { GROUP_FIELDS } from '../../../_lib/admin/catalog.js';
import { applyProductChanges } from '../../../_lib/admin/products.js';

export const onRequestPatch = route('products', async (ctx, user) => {
  const { body: b, response } = await body(ctx);
  if (response) return response;
  const changes = Object.fromEntries(Object.entries(b.changes || {}).filter(([k]) => GROUP_FIELDS.includes(k)));
  if (!Object.keys(changes).length) return fail('bad_request', 'Nothing to save.');
  const { results } = await ctx.env.DB.prepare('SELECT id, version FROM products WHERE group_slug = ?1').bind(String(ctx.params.slug)).all();
  if (!results.length) return fail('not_found', 'Not found.', 404);
  const out = await applyProductChanges(ctx, user, results.map((r) => ({ id: r.id, version: r.version, changes })));
  if (out.errors.length) return fail('bad_request', out.errors[0].error, 400, { field: out.errors[0].field });
  return json({ ok: true, updated: out.updated, conflicts: out.conflicts });
});
