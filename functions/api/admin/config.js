// GET /api/admin/config - what the sign-in page needs before anyone is signed in.
import { json } from '../../_lib/http.js';

export function onRequestGet({ env }) {
  return json({ ok: true, googleClientId: env.GOOGLE_CLIENT_ID || '' });
}
