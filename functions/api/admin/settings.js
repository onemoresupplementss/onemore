// GET /api/admin/settings, PUT { values: { Key: value } } (owner) - the old Settings tab.
// Keys, types and defaults are SETTINGS in src/shared/catalog.js.
import { fail, json } from '../../_lib/http.js';
import { body, route } from '../../_lib/admin/perms.js';
import { SETTINGS, normalizeSettings, parseMoney } from '../../../src/shared/catalog.js';
import { audit, now } from '../../_lib/db.js';
import { diff, refreshFeed } from '../../_lib/admin/catalog.js';

export const onRequestGet = route('owner', async ({ env }) => {
  const { results } = await env.DB.prepare('SELECT key, value, updated_at, updated_by FROM settings').all();
  const raw = Object.fromEntries(results.map((r) => [r.key, r.value]));
  return json({
    ok: true,
    raw,
    values: normalizeSettings(raw),
    fields: Object.entries(SETTINGS).map(([key, [type, def, isPublic]]) => ({ key, type, default: def, public: isPublic })),
  });
});

function settingText(type, v) {
  if (type === 'bool') return v === true || /^(yes|true|1|on)$/i.test(String(v)) ? 'Yes' : 'No';
  if (type === 'choice') return /^closed$/i.test(String(v)) ? 'Closed' : 'Open';
  if (type === 'money' || type === 'int') {
    if (String(v ?? '').trim() === '') return '';
    const n = parseMoney(v);
    if (n === null || n < 0) return null;
    return String(type === 'int' ? Math.trunc(n) : n);
  }
  return String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, 500);
}

export const onRequestPut = route('owner', async (ctx, user) => {
  const { body: b, response } = await body(ctx);
  if (response) return response;
  const db = ctx.env.DB;
  const input = b.values || {};
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const before = Object.fromEntries(results.map((r) => [r.key, r.value]));
  const next = {};
  for (const [key, v] of Object.entries(input)) {
    if (!SETTINGS[key]) return fail('bad_request', `Unknown setting ${key}.`);
    const t = settingText(SETTINGS[key][0], v);
    if (t === null) return fail('bad_request', `${key} must be a number.`, 400, { field: key });
    next[key] = t;
  }
  const changed = diff(before, next);
  if (!Object.keys(changed).length) return json({ ok: true, changed: 0 });
  const t = now();
  await db.batch([
    ...Object.keys(changed).map((key) =>
      db.prepare('INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by').bind(key, next[key], t, user.email),
    ),
    audit(db, { user: user.email, action: 'settings_changed', entity: 'settings', detail: changed }),
  ]);
  const feed = await refreshFeed(ctx.env, { requestUrl: ctx.request.url, waitUntil: ctx.waitUntil });
  return json({ ok: true, changed: Object.keys(changed).length, feed });
});
