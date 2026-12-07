// GET /api/admin/customers?q= - one line per phone number (the old Customers tab; cancelled orders not counted).
import { json } from '../../_lib/http.js';
import { route } from '../../_lib/admin/perms.js';

export const onRequestGet = route('orders', async ({ env, request }) => {
  const q = String(new URL(request.url).searchParams.get('q') || '').trim().toLowerCase().slice(0, 40);
  const digits = q.replace(/\D/g, '');
  const filter = q ? `HAVING instr(lower(MAX(name)), ?1) > 0${digits.length >= 4 ? ' OR instr(phone, ?2) > 0' : ''}` : '';
  const stmt = env.DB.prepare(
    `SELECT phone, MAX(name) AS name, COUNT(*) AS orders, SUM(total) AS spent, MAX(created_at) AS last_order,
            SUM(status = 'Delivered') AS delivered, SUM(status = 'New' AND payment = 'Pending') AS unpaid
     FROM orders WHERE status <> 'Cancelled' AND phone <> '' GROUP BY phone ${filter} ORDER BY last_order DESC LIMIT 300`,
  );
  const { results } = await (q ? (digits.length >= 4 ? stmt.bind(q, digits) : stmt.bind(q)) : stmt).all();
  return json({ ok: true, customers: results });
});
