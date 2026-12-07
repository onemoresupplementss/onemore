// What the onemore-jobs Worker does (workers/jobs/src/index.js), kept here so it can be tested in Node.
// Replaces the Apps Script timers: unpaid-order reminders, the nightly website rebuild, price feed retries.
import { normalizeSettings } from '../../src/shared/catalog.js';
import { audit, getMeta, isLive, now, setMeta } from './db.js';
import { orderAlertRecipients, staleReminderEmail } from './emails.js';
import { adminOrder } from './orders.js';
import { refreshFeed } from './admin/catalog.js';

export const STALE_HOURS = 2;
export const CRON_FREQUENT = '*/10 * * * *';
export const CRON_NIGHTLY = '30 23 * * *'; // 05:00 in India

/**
 * Sends one email per recipient through the Cloudflare Email binding (EMAIL), so one unverified
 * address can't stop the others. Never throws. Returns { ok, sent, message }.
 */
export async function sendMail(env, { to, subject, text, attachments }) {
  const list = [...new Set((Array.isArray(to) ? to : [to]).map((s) => String(s || '').trim().toLowerCase()).filter(Boolean))];
  if (!list.length) return { ok: true, skipped: true, sent: 0, message: 'No email address.' };
  if (!env.EMAIL) return { ok: false, sent: 0, message: 'The EMAIL binding is missing on the jobs Worker.' };
  if (!env.MAIL_FROM) return { ok: false, sent: 0, message: 'MAIL_FROM is not set on the jobs Worker.' };
  const errors = [];
  let sent = 0;
  for (const addr of list.slice(0, 20)) {
    try {
      await env.EMAIL.send({ from: { email: env.MAIL_FROM, name: 'oneMore orders' }, to: addr, subject: String(subject).slice(0, 900), text, ...(attachments ? { attachments } : {}) });
      sent++;
    } catch (err) {
      errors.push(`${addr}: ${err?.code || ''} ${err?.message || err}`.trim());
    }
  }
  return { ok: sent > 0, sent, message: errors.join('; ') };
}

async function settingsOf(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  return normalizeSettings(Object.fromEntries(results.map((r) => [r.key, r.value])));
}

/** Unpaid New orders older than 2 hours, emailed once. Nothing is ever cancelled. */
export async function remindStaleOrders(env, t = now()) {
  const db = env.DB;
  const { results } = await db
    .prepare("SELECT * FROM orders WHERE status = 'New' AND payment = 'Pending' AND created_at < ?1 AND reminded_at IS NULL ORDER BY created_at LIMIT 50")
    .bind(t - STALE_HOURS * 3600_000)
    .all();
  if (!results.length) return { reminded: 0 };
  const to = await orderAlertRecipients(db, await settingsOf(db));
  if (!to.length) return { reminded: 0, message: 'AlertEmail is blank' }; // leave unmarked, like the sheet did
  const sent = await sendMail(env, { to, ...staleReminderEmail(results.map(adminOrder), { hours: STALE_HOURS, siteUrl: env.SITE_URL }) });
  if (!sent.ok) {
    await setMeta(db, 'last_email_error', `${new Date(t).toISOString()} reminder: ${sent.message}`).run();
    return { reminded: 0, message: sent.message }; // try again next time
  }
  await db.prepare('UPDATE orders SET reminded_at = ?1 WHERE id IN (SELECT value FROM json_each(?2))').bind(t, JSON.stringify(results.map((r) => r.id))).run();
  return { reminded: results.length };
}

/** Rebuild the website at night when products, prices or settings changed since the last build. */
export async function nightlyPublish(env) {
  const db = env.DB;
  const m = await getMeta(db);
  const pending = (Number(m.catalog_rev) || 0) - (Number(m.last_build_rev) || 0);
  if (pending <= 0 || !env.DEPLOY_HOOK_URL) return { published: false, pending };
  const res = await fetch(env.DEPLOY_HOOK_URL, { method: 'POST' }).catch(() => null);
  if (!res?.ok) return { published: false, pending, message: `deploy hook ${res?.status ?? 'unreachable'}` };
  await db.batch([setMeta(db, 'last_publish_at', new Date().toISOString()), audit(db, { user: 'nightly', action: 'publish', entity: 'site' })]);
  return { published: true, pending };
}

const BACKUP_TABLES = ['products', 'product_info', 'delivery_areas', 'settings', 'payment_settings', 'suppliers', 'orders', 'price_log', 'users', 'meta'];

/** A copy of everything, emailed to the owner once a week (the database keeps only 7 days of undo on the free plan). */
export async function weeklyBackup(env, t = now()) {
  if (!env.OWNER_EMAIL) return { sent: false, message: 'OWNER_EMAIL not set' };
  const db = env.DB;
  const results = await db.batch(BACKUP_TABLES.map((name) => db.prepare(`SELECT * FROM ${name}`)));
  const backup = { kind: 'onemore-backup', at: new Date(t).toISOString(), tables: Object.fromEntries(BACKUP_TABLES.map((name, i) => [name, results[i].results])) };
  const bytes = new TextEncoder().encode(JSON.stringify(backup));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const day = new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);
  const sent = await sendMail(env, {
    to: env.OWNER_EMAIL,
    subject: `oneMore weekly backup ${day}`,
    text: `The attached file is a full copy of the shop's data (products, orders, settings) on ${day}.\nKeep it: the dashboard can restore from it if ever needed. Do not forward it - it contains customers' phone numbers and addresses.`,
    attachments: [{ content: btoa(bin), filename: `onemore-backup-${day}.json`, type: 'application/json', disposition: 'attachment' }],
  });
  return { sent: sent.ok, message: sent.message };
}

/** The Worker's scheduled() handler. */
export async function runScheduled(env, cron, t = now()) {
  const db = env.DB;
  const meta = await getMeta(db);
  await setMeta(db, 'last_cron_at', new Date(t).toISOString()).run();
  if (!isLive(env, meta)) return { skipped: 'practice copy' };
  const out = {};
  if (cron === CRON_NIGHTLY) {
    out.publish = await nightlyPublish(env);
    if (new Date(t + 5.5 * 3600_000).getUTCDay() === 1) out.backup = await weeklyBackup(env, t); // Monday 5 am
  } else {
    out.reminders = await remindStaleOrders(env, t);
    if (meta.feed_dirty === '1') out.feed = await refreshFeed(env);
  }
  return out;
}
