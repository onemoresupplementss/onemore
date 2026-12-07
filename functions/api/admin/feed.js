// POST /api/admin/feed - send prices and stock to the website now (when it says "pending").
import { json } from '../../_lib/http.js';
import { route } from '../../_lib/admin/perms.js';
import { refreshFeed } from '../../_lib/admin/catalog.js';

export const onRequestPost = route('products', async (ctx) => {
  const out = await refreshFeed(ctx.env, { requestUrl: ctx.request.url, waitUntil: ctx.waitUntil });
  return json({ ok: !out.pending, ...out });
});
