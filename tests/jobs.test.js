// The jobs Worker's work (functions/_lib/jobs.js): reminders, nightly publish, backup, email sending.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestDb } from './helpers/d1.js';
import { importSql } from '../scripts/lib/import-map.mjs';
import { CRON_FREQUENT, CRON_NIGHTLY, runScheduled, sendMail, weeklyBackup } from '../functions/_lib/jobs.js';

const seed = (f) => JSON.parse(readFileSync(new URL(`../data/seed/${f}.json`, import.meta.url)));
const realFetch = globalThis.fetch;
let db;
let env;
let mails;
let hooks;

const T = Date.parse('2026-12-08T10:00:00Z');
const H = 3600_000;

beforeEach(() => {
  db = createTestDb();
  db.sqlite.exec(importSql({ catalog: { products: seed('products'), settings: seed('settings'), delivery: seed('delivery') }, exp: { orders: [] }, mode: 'live' }).sql.join('\n'));
  db.sqlite.exec("UPDATE settings SET value = 'owner@shop.test' WHERE key = 'AlertEmail'");
  mails = [];
  hooks = 0;
  env = {
    DB: db,
    JOBS_WORKER: '1',
    MAIL_FROM: 'orders@shop.test',
    OWNER_EMAIL: 'owner@shop.test',
    DEPLOY_HOOK_URL: 'https://hook.test/x',
    SITE_URL: 'https://shop.test',
    EMAIL: {
      send: async (m) => {
        if (m.to === 'bad@x.test') throw Object.assign(new Error('not verified'), { code: 'E_RECIPIENT_NOT_ALLOWED' });
        mails.push(m);
        return { messageId: 'm1' };
      },
    },
  };
  globalThis.fetch = async (url) => {
    if (url === env.DEPLOY_HOOK_URL) {
      hooks++;
      return new Response('{}');
    }
    throw new Error(`unexpected fetch ${url}`);
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

const addOrder = (id, createdAt, fields = {}) => {
  const o = { id, seq: Number(id.slice(4)), created_at: createdAt, updated_at: createdAt, status: 'New', payment: 'Pending', method: 'upi', total: 1500, name: 'Ravi', phone: '9876543210', ...fields };
  const cols = Object.keys(o);
  db.sqlite.prepare(`INSERT INTO orders (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => o[c]));
};

test('jobs: unpaid New orders older than 2 hours are emailed once', async () => {
  addOrder('ORD-1001', T - 3 * H);
  addOrder('ORD-1002', T - 1 * H); // too recent
  addOrder('ORD-1003', T - 5 * H, { payment: 'Paid' });
  const out = await runScheduled(env, CRON_FREQUENT, T);
  assert.equal(out.reminders.reminded, 1);
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /1 unpaid order waiting over 2 h/);
  assert.match(mails[0].text, /ORD-1001/);
  assert.doesNotMatch(mails[0].text, /ORD-1002|ORD-1003/);
  await runScheduled(env, CRON_FREQUENT, T + H);
  assert.equal(mails.length, 1, 'not reminded twice');
  assert.ok(db.sqlite.prepare("SELECT value FROM meta WHERE key = 'last_cron_at'").get().value);
});

test('jobs: nothing is sent or rebuilt from the practice copy', async () => {
  db.sqlite.exec("UPDATE meta SET value = 'rehearsal' WHERE key = 'mode'");
  addOrder('ORD-1001', T - 3 * H);
  db.sqlite.exec("UPDATE meta SET value = '99' WHERE key = 'catalog_rev'");
  assert.deepEqual(await runScheduled(env, CRON_FREQUENT, T), { skipped: 'practice copy' });
  assert.deepEqual(await runScheduled(env, CRON_NIGHTLY, T), { skipped: 'practice copy' });
  assert.equal(mails.length + hooks, 0);
});

test('jobs: the nightly rebuild runs only when something changed since the last build', async () => {
  const nightly = Date.parse('2026-12-08T23:30:00Z'); // a Wednesday in India: no backup
  db.sqlite.exec("UPDATE meta SET value = (SELECT value FROM meta WHERE key = 'catalog_rev') WHERE key = 'last_build_rev'");
  assert.equal((await runScheduled(env, CRON_NIGHTLY, nightly)).publish.published, false);
  db.sqlite.prepare('UPDATE products SET price = 1 WHERE id = (SELECT id FROM products LIMIT 1)').run();
  assert.equal((await runScheduled(env, CRON_NIGHTLY, nightly)).publish.published, true);
  assert.equal(hooks, 1);
});

test('jobs: Monday 5 am backup email carries the whole database as JSON', async () => {
  addOrder('ORD-1001', T - 3 * H);
  const out = await weeklyBackup(env, T);
  assert.equal(out.sent, true);
  const a = mails[0].attachments[0];
  assert.equal(a.type, 'application/json');
  const backup = JSON.parse(Buffer.from(a.content, 'base64').toString('utf8'));
  assert.equal(backup.tables.orders[0].id, 'ORD-1001');
  assert.ok(!('sessions' in backup.tables));
  const monday = Date.parse('2026-12-13T23:30:00Z'); // 05:00 Monday 14 Dec in India
  assert.ok((await runScheduled(env, CRON_NIGHTLY, monday)).backup.sent);
});

test('jobs: one unverified address does not stop the others', async () => {
  const out = await sendMail(env, { to: ['bad@x.test', 'Owner@Shop.test', 'owner@shop.test'], subject: 'S', text: 'T' });
  assert.equal(out.ok, true);
  assert.equal(out.sent, 1);
  assert.match(out.message, /E_RECIPIENT_NOT_ALLOWED/);
  assert.deepEqual(mails[0].from, { email: 'orders@shop.test', name: 'oneMore orders' });
  assert.equal((await sendMail({ ...env, EMAIL: undefined }, { to: 'a@b.c', subject: 'S', text: 'T' })).ok, false);
});
