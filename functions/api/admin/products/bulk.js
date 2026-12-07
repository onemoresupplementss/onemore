// POST /api/admin/products/bulk { changes: [{ id, version, changes }] } - quick edits from the product list
// (price, MRP, out of stock, active), saved together.
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { applyProductChanges } from '../../../_lib/admin/products.js';

export const onRequestPost = route('products', async (ctx, user) => {
  const { body: b, response } = await body(ctx, 256 * 1024);
  if (response) return response;
  const list = Array.isArray(b.changes) ? b.changes : [];
  if (!list.length || list.length > 300) return fail('bad_request', 'Nothing to save.');
  const out = await applyProductChanges(ctx, user, list);
  if (out.errors.length) return fail('bad_request', `${out.errors[0].id}: ${out.errors[0].error}`, 400, { errors: out.errors });
  return json({ ok: true, updated: out.updated, conflicts: out.conflicts });
});
