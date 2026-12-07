// GET /api/admin/supplier/orders - the supplier's own page: orders sent to them, delivery details only.
import { json } from '../../../../_lib/http.js';
import { route } from '../../../../_lib/admin/perms.js';
import { supplierOrder } from '../../../../_lib/orders.js';

export const onRequestGet = route('supplier', async ({ env }, user) => {
  const db = env.DB;
  const [list, s] = await db.batch([
    db.prepare('SELECT * FROM orders WHERE supplier_id = ?1 AND sent_to_supplier_at IS NOT NULL ORDER BY created_at DESC LIMIT 200').bind(user.supplier_id),
    db.prepare('SELECT name FROM suppliers WHERE id = ?1').bind(user.supplier_id),
  ]);
  return json({ ok: true, supplier: s.results[0]?.name || '', orders: list.results.map(supplierOrder) });
});
