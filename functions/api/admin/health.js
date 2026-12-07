// GET /api/admin/health (owner) - is everything connected and running? Replaces the sheet's SiteStatus.
import { json } from '../../_lib/http.js';
import { route } from '../../_lib/admin/perms.js';
import { getMeta, isLive } from '../../_lib/db.js';

export const onRequestGet = route('owner', async ({ env }) => {
  const db = env.DB;
  const m = await getMeta(db);
  const [counts] = await db.batch([
    db.prepare("SELECT (SELECT COUNT(*) FROM orders) AS orders, (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM users WHERE active = 1) AS users, (SELECT MAX(id) FROM orders WHERE seq = (SELECT MAX(seq) FROM orders)) AS lastOrder"),
  ]);
  let github = null;
  if (env.GITHUB_TOKEN && env.GITHUB_REPO) {
    const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}`, {
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'onemore-dashboard' },
    }).catch(() => null);
    github = { ok: !!res?.ok, status: res?.status ?? 0, expires: res?.headers.get('github-authentication-token-expiration') || '' };
  }
  return json({
    ok: true,
    mode: m.mode,
    live: isLive(env, m),
    meta: {
      importedAt: m.imported_at,
      lastCronAt: m.last_cron_at,
      feedAt: m.feed_at,
      feedDirty: m.feed_dirty === '1',
      lastBuildAt: m.last_build_at,
      lastPublishAt: m.last_publish_at || '',
      lastEmailError: m.last_email_error,
      unpublished: Math.max(0, (Number(m.catalog_rev) || 0) - (Number(m.last_build_rev) || 0)),
    },
    counts: counts.results[0],
    connections: {
      database: true,
      priceFeed: !!env.LIVE,
      email: !!env.JOBS,
      googleSignIn: !!env.GOOGLE_CLIENT_ID,
      deployHook: !!env.DEPLOY_HOOK_URL,
      photos: !!(env.GITHUB_TOKEN && env.GITHUB_REPO),
      buildKey: !!env.BUILD_KEY,
      dataStore: env.DATA_STORE || 'apps-script',
    },
    github,
  });
});
