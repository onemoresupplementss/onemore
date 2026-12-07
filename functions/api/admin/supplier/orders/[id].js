// PATCH /api/admin/supplier/orders/:id { shipped, trackingNote } - the supplier marks an order shipped.
// The shop sees it on the order at once; setting Delivered is still up to the shop.
import { fail, json } from '../../../../_lib/http.js';
import { body, route } from '../../../../_lib/admin/perms.js';
import { supplierOrder } from '../../../../_lib/orders.js';
import { audit, now } from '../../../../_lib/db.js';
import { trimTo } from '../../../../../src/shared/order.js';

export const onRequestPatch = route('supplier', async (ctx, user) => {
  const { body: b, response } = await body(ctx, 4096);
  if (response) return response;
  const db = ctx.env.DB;
  const row = await db
    .prepare('SELECT * FROM orders WHERE id = ?1 AND supplier_id = ?2 AND sent_to_supplier_at IS NOT NULL')
    .bind(String(ctx.params.id), user.supplier_id)
    .first();
  if (!row) return fail('not_found', 'Order not found.', 404);
  const shippedAt = b.shipped === undefined ? row.supplier_shipped_at : b.shipped ? row.supplier_shipped_at || now() : null;
  const note = b.trackingNote === undefined ? row.supplier_note : trimTo(b.trackingNote, 500);
  const [res] = await db.batch([
    db.prepare('UPDATE orders SET supplier_shipped_at = ?1, supplier_note = ?2, updated_at = ?3, version = version + 1 WHERE id = ?4 RETURNING *').bind(shippedAt, note, now(), row.id),
    audit(db, { user: user.email, action: 'supplier_update', entity: 'order', entityId: row.id, detail: { shipped: !!shippedAt, note } }),
  ]);
  return json({ ok: true, order: supplierOrder(res.results[0]) });
});
