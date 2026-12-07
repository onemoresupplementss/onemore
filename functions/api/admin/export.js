// GET /api/admin/export?format=json|csv (owner) - download a full backup (JSON), or the orders as CSV
// for Excel / Google Sheets. Sessions are never exported.
import { json } from '../../_lib/http.js';
import { route } from '../../_lib/admin/perms.js';
import { audit } from '../../_lib/db.js';
import { guardText } from '../../../src/shared/order.js';

const TABLES = ['products', 'product_info', 'delivery_areas', 'settings', 'payment_settings', 'suppliers', 'orders', 'price_log', 'users', 'audit_log', 'meta'];
const ORDER_CSV = ['id', 'created_at', 'status', 'payment', 'method', 'total', 'subtotal', 'delivery_fee', 'name', 'phone', 'fulfilment', 'area', 'pincode', 'address', 'landmark', 'notes', 'items_text', 'utr', 'utr_flag', 'source', 'coupon', 'supplier_note', 'owner_note'];

const csvCell = (v) => {
  const s = guardText(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const onRequestGet = route('owner', async ({ env, request }, user) => {
  const db = env.DB;
  const format = new URL(request.url).searchParams.get('format') === 'csv' ? 'csv' : 'json';
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  await audit(db, { user: user.email, action: 'export', entity: 'backup', entityId: format }).run();
  if (format === 'csv') {
    const { results } = await db.prepare('SELECT * FROM orders ORDER BY created_at').all();
    const lines = [ORDER_CSV.join(',')];
    for (const r of results) lines.push(ORDER_CSV.map((c) => csvCell(c === 'created_at' ? new Date(r[c]).toISOString() : r[c])).join(','));
    return new Response('﻿' + lines.join('\r\n'), {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="onemore-orders-${day}.csv"` },
    });
  }
  const results = await db.batch(TABLES.map((t) => db.prepare(`SELECT * FROM ${t}`)));
  const backup = { kind: 'onemore-backup', at: new Date().toISOString(), tables: Object.fromEntries(TABLES.map((t, i) => [t, results[i].results])) };
  return json(backup, 200, { 'Content-Disposition': `attachment; filename="onemore-backup-${day}.json"` });
});
