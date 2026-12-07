// POST /api/admin/logout
import { json } from '../../_lib/http.js';
import { route } from '../../_lib/admin/perms.js';
import { clearedCookie, endSession, readSessionCookie } from '../../_lib/admin/session.js';

export const onRequestPost = route('any', async ({ request, env }) => {
  await endSession(env.DB, readSessionCookie(request));
  return json({ ok: true }, 200, { 'Set-Cookie': clearedCookie() });
});
