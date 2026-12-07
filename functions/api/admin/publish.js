// GET /api/admin/publish - how many changes are not on the website yet
// POST /api/admin/publish - rebuild the website now (Cloudflare deploy hook), ~2 minutes
import { fail, json } from '../../_lib/http.js';
import { route } from '../../_lib/admin/perms.js';
import { audit, getMeta, isLive, setMeta } from '../../_lib/db.js';

export const onRequestGet = route('products', async ({ env }) => {
  const m = await getMeta(env.DB);
  return json({
    ok: true,
    unpublished: Math.max(0, (Number(m.catalog_rev) || 0) - (Number(m.last_build_rev) || 0)),
    lastBuildAt: m.last_build_at,
    lastPublishAt: m.last_publish_at || '',
    hookSet: !!env.DEPLOY_HOOK_URL,
    live: isLive(env, m),
  });
});

export const onRequestPost = route('products', async ({ env }, user) => {
  const db = env.DB;
  const m = await getMeta(db);
  if (!isLive(env, m)) return fail('rehearsal', 'This is the practice copy: the website is not rebuilt from it yet.', 409);
  if (!env.DEPLOY_HOOK_URL) return fail('not_configured', 'The deploy hook (DEPLOY_HOOK_URL) is not set in Cloudflare.', 503);
  const res = await fetch(env.DEPLOY_HOOK_URL, { method: 'POST' }).catch((err) => ({ ok: false, status: String(err) }));
  if (!res.ok) return fail('upstream_down', `Cloudflare did not start the rebuild (${res.status}). Try again in a minute.`, 502);
  const at = new Date().toISOString();
  await db.batch([setMeta(db, 'last_publish_at', at), audit(db, { user: user.email, action: 'publish', entity: 'site' })]);
  return json({ ok: true, at });
});
