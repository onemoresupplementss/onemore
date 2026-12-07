// POST /api/admin/test-email { to? } (owner) - checks that alert emails arrive. Works in the practice copy too.
import { fail, json } from '../../_lib/http.js';
import { body, route } from '../../_lib/admin/perms.js';
import { sendEmail, testEmail } from '../../_lib/emails.js';

export const onRequestPost = route('owner', async (ctx, user) => {
  const { body: b, response } = await body(ctx, 4096);
  if (response) return response;
  const to = String(b.to || user.email).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return fail('bad_request', 'Enter an email address.');
  const sent = await sendEmail(ctx.env, { to, ...testEmail({ by: user.email, siteUrl: ctx.env.SITE_URL }) });
  if (!sent.ok) return fail('email_failed', `Not sent: ${sent.message}`, 502);
  return json({ ok: true, to });
});
