// GET /api/admin/payment, PUT { upiId, upiName, credential } (owner) - where customers pay.
// Confirmed with a fresh Google sign-in, and every change is emailed to AlertEmail and OWNER_EMAIL.
import { fail, json } from '../../_lib/http.js';
import { body, route } from '../../_lib/admin/perms.js';
import { confirmFresh } from '../../_lib/admin/google.js';
import { UPI_ID_PATTERN } from '../../../src/shared/order.js';
import { normalizeSettings } from '../../../src/shared/catalog.js';
import { audit, now } from '../../_lib/db.js';
import { paymentDetails } from '../../_lib/data/d1.js';
import { sendEmail, upiChangedEmail } from '../../_lib/emails.js';

export const onRequestGet = route('owner', async ({ env }) => {
  const p = await paymentDetails(env.DB);
  return json({ ok: true, upiId: p.rawId, upiName: p.rawName, valid: !!p.upiId });
});

export const onRequestPut = route('owner', async (ctx, user) => {
  const { env } = ctx;
  const db = env.DB;
  const { body: b, response } = await body(ctx, 16 * 1024);
  if (response) return response;
  if (!(await confirmFresh(env, user, b.credential))) return fail('confirm', 'Please confirm with Google first.', 401);
  const upiId = String(b.upiId || '').replace(/\s+/g, '');
  const upiName = String(b.upiName || '').trim().slice(0, 80);
  if (!UPI_ID_PATTERN.test(upiId)) return fail('bad_request', 'That does not look like a UPI ID (for example onemore@okicici).', 400, { field: 'upiId' });
  const before = await paymentDetails(db);
  const fingerprint = (id, name) => `${id} | ${name}`;
  if (fingerprint(before.rawId, before.rawName) === fingerprint(upiId, upiName)) return json({ ok: true, changed: false });
  const t = now();
  await db.batch([
    db.prepare("INSERT INTO payment_settings (key, value, updated_at, updated_by) VALUES ('UpiId', ?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by").bind(upiId, t, user.email),
    db.prepare("INSERT INTO payment_settings (key, value, updated_at, updated_by) VALUES ('UpiName', ?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by").bind(upiName, t, user.email),
    audit(db, { user: user.email, action: 'upi_changed', entity: 'payment', detail: { before: fingerprint(before.rawId, before.rawName), after: fingerprint(upiId, upiName) } }),
  ]);
  // Alert even in the practice copy: a UPI change is the one thing that must never go unnoticed.
  const { results } = await db.prepare("SELECT value FROM settings WHERE key = 'AlertEmail'").all();
  const alert = normalizeSettings({ AlertEmail: results[0]?.value || '' }).AlertEmail;
  const to = [...new Set([alert, env.OWNER_EMAIL, user.email].map((s) => String(s || '').trim().toLowerCase()).filter(Boolean))];
  const mail = upiChangedEmail({ before: fingerprint(before.rawId, before.rawName), after: fingerprint(upiId, upiName), by: user.email, valid: true, siteUrl: env.SITE_URL });
  const sent = await sendEmail(env, { to, ...mail });
  return json({ ok: true, changed: true, emailed: sent.ok && !sent.skipped });
});
