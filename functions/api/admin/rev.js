// GET /api/admin/rev - tiny answer the dashboard polls (one database read) to know when to reload lists.
import { json } from '../../_lib/http.js';
import { route } from '../../_lib/admin/perms.js';
import { getMeta } from '../../_lib/db.js';

export const onRequestGet = route('any', async ({ env }) => {
  const m = await getMeta(env.DB);
  const catalogRev = Number(m.catalog_rev) || 0;
  const lastBuildRev = Number(m.last_build_rev) || 0;
  return json({
    ok: true,
    catalogRev,
    ordersRev: Number(m.orders_rev) || 0,
    mode: m.mode,
    feedDirty: m.feed_dirty === '1',
    unpublished: Math.max(0, catalogRev - lastBuildRev),
  });
});
