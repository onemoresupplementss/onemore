// GET /api/admin/me - who is signed in, what they may do, and whether this is the practice copy.
import { json } from '../../_lib/http.js';
import { publicUser, route } from '../../_lib/admin/perms.js';
import { getMeta, isLive } from '../../_lib/db.js';

export const onRequestGet = route('any', async ({ env }, user) => {
  const meta = await getMeta(env.DB);
  return json({ ok: true, user: publicUser(user), mode: meta.mode, live: isLive(env, meta), importedAt: meta.imported_at, siteUrl: env.SITE_URL || '' });
});
