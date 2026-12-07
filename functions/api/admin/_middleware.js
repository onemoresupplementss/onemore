// Runs before every /api/admin/* request: database present, same-site writes only, signed-in user.
// Each route then checks its own permission (functions/_lib/admin/perms.js).
import { fail } from '../../_lib/http.js';
import { readSessionCookie, sessionUser } from '../../_lib/admin/session.js';

const PUBLIC = new Set(['/api/admin/config', '/api/admin/login']);
const SAFE_METHODS = new Set(['GET', 'HEAD']);

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  let res;
  try {
    if (!env.DB) {
      res = fail('not_configured', 'The database is not connected yet (Pages → Settings → Bindings → D1 "DB").', 503);
    } else if (!SAFE_METHODS.has(request.method) && request.headers.get('Origin') !== url.origin) {
      // Only the dashboard page itself may change things (the cookie is also SameSite=Strict).
      res = fail('forbidden', 'Please use the dashboard.', 403);
    } else if (PUBLIC.has(url.pathname.replace(/\/+$/, ''))) {
      res = await context.next();
    } else {
      const user = await sessionUser(env.DB, readSessionCookie(request));
      if (!user) res = fail('signed_out', 'Please sign in again.', 401);
      else {
        context.data.user = user;
        res = await context.next();
      }
    }
  } catch (err) {
    console.error('admin middleware', err);
    res = fail('server_error', 'Something went wrong. Please try again.', 500);
  }
  // _headers does not apply to Functions: keep every admin answer out of caches and search engines.
  res = new Response(res.body, res);
  res.headers.set('Cache-Control', 'no-store');
  res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  return res;
}
