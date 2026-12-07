// POST /api/admin/login { credential } - Google ID token from "Sign in with Google".
// Only email addresses the owner added on the Users page get in. OWNER_EMAIL is always the owner.
import { fail, json } from '../../_lib/http.js';
import { body } from '../../_lib/admin/perms.js';
import { publicUser } from '../../_lib/admin/perms.js';
import { verifyGoogleIdToken } from '../../_lib/admin/google.js';
import { createSession, sessionCookie } from '../../_lib/admin/session.js';
import { audit, getMeta, now } from '../../_lib/db.js';

export async function onRequestPost(ctx) {
  const { env } = ctx;
  const db = env.DB;
  if (!env.GOOGLE_CLIENT_ID) return fail('not_configured', 'Google sign-in is not set up yet (GOOGLE_CLIENT_ID).', 503);
  const { body: b, response } = await body(ctx, 8192);
  if (response) return response;
  const v = await verifyGoogleIdToken(b.credential, env.GOOGLE_CLIENT_ID);
  if (v.error) return fail('bad_login', 'Google sign-in did not work. Please try again.', 401, { reason: v.error });
  const { sub, email: rawEmail, name = '' } = v.claims;
  const email = String(rawEmail).toLowerCase();
  const t = now();

  let user = await db.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first();
  const ownerEmail = String(env.OWNER_EMAIL || '').trim().toLowerCase();
  if (email === ownerEmail) {
    // The owner named in the Cloudflare settings can always get in, even with an empty users table.
    if (!user) {
      await db.prepare("INSERT INTO users (email, name, role, active, notify_orders, created_at) VALUES (?1, ?2, 'owner', 1, 0, ?3)").bind(email, name, t).run();
    } else if (user.role !== 'owner' || !user.active) {
      await db.prepare("UPDATE users SET role = 'owner', active = 1 WHERE id = ?1").bind(user.id).run();
    }
    user = await db.prepare('SELECT * FROM users WHERE email = ?1').bind(email).first();
  }
  if (!user || !user.active) {
    await audit(db, { user: email, action: 'login_refused', entity: 'user', entityId: email }).run();
    return fail('no_access', `${email} has no access to the dashboard. Ask the shop owner to add it on the Users page.`, 403);
  }
  if (user.google_sub && user.google_sub !== sub) {
    await audit(db, { user: email, action: 'login_refused', entity: 'user', entityId: email, detail: { reason: 'different Google account' } }).run();
    return fail('no_access', 'This is a different Google account from the one first used with this email.', 403);
  }
  await db.batch([
    db.prepare("UPDATE users SET google_sub = ?1, name = CASE WHEN name = '' THEN ?2 ELSE name END, last_login_at = ?3 WHERE id = ?4").bind(sub, name, t, user.id),
    audit(db, { user: email, action: 'login', entity: 'user', entityId: email }),
  ]);
  const token = await createSession(db, user.id);
  const meta = await getMeta(db);
  return json({ ok: true, user: publicUser({ ...user, google_sub: sub }), mode: meta.mode }, 200, { 'Set-Cookie': sessionCookie(token) });
}
