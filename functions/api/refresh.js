// POST /api/refresh - the Apps Script pushes the live feed here (header X-Refresh-Key).
// KV is written only when the feed's version hash changes, to stay inside the free tier.
import { cleanFeed, storeFeed } from '../_lib/feed.js';
import { fail, json, readJson, safeEqual } from '../_lib/http.js';

export async function onRequestPost({ request, env, waitUntil }) {
  // With the database the dashboard writes the feed itself; the old sheet timer must not overwrite it.
  if (env.DATA_STORE === 'd1') return fail('gone', 'Prices now come from the dashboard.', 410);
  if (!env.REFRESH_KEY || !safeEqual(request.headers.get('X-Refresh-Key'), env.REFRESH_KEY)) {
    return fail('unauthorized', 'Wrong refresh key.', 401);
  }
  if (!env.LIVE) return fail('not_configured', 'KV binding LIVE is missing.', 500);
  const { body, error } = await readJson(request, 512 * 1024);
  if (error) return fail('bad_request', 'Body is not valid JSON or too large.');
  const feed = cleanFeed(body);
  if (!feed) return fail('bad_request', 'Feed has the wrong shape.');

  const { changed } = await storeFeed(env, feed, { requestUrl: request.url, waitUntil });
  return json({ ok: true, changed });
}
