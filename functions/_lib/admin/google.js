// "Sign in with Google": checks the ID token Google gives the dashboard page, using WebCrypto only.
// https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const SKEW_MS = 60_000;

let keyCache = { keys: null, until: 0 };

async function googleKeys(force = false) {
  if (!force && keyCache.keys && Date.now() < keyCache.until) return keyCache.keys;
  const res = await fetch(CERTS_URL);
  if (!res.ok) throw new Error(`Google keys: HTTP ${res.status}`);
  const { keys } = await res.json();
  const m = /max-age=(\d+)/.exec(res.headers.get('Cache-Control') || '');
  keyCache = { keys, until: Date.now() + (m ? Number(m[1]) * 1000 : 3_600_000) };
  return keys;
}

export function base64UrlBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const decodeJson = (s) => JSON.parse(new TextDecoder().decode(base64UrlBytes(s)));

/**
 * Returns { claims } for a genuine, unexpired Google ID token for this app, or { error }.
 * claims: sub (Google's account ID), email, email_verified, name, iat, exp.
 */
export async function verifyGoogleIdToken(token, clientId, { now = Date.now(), keys = googleKeys } = {}) {
  if (!clientId) return { error: 'not_configured' };
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return { error: 'malformed' };
  let header;
  let claims;
  try {
    header = decodeJson(parts[0]);
    claims = decodeJson(parts[1]);
  } catch {
    return { error: 'malformed' };
  }
  if (header.alg !== 'RS256' || !header.kid) return { error: 'algorithm' };
  let jwk = (await keys(false)).find((k) => k.kid === header.kid);
  if (!jwk) jwk = (await keys(true)).find((k) => k.kid === header.kid); // Google rotated its keys
  if (!jwk) return { error: 'unknown_key' };
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64UrlBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  if (!valid) return { error: 'signature' };
  if (!ISSUERS.includes(claims.iss)) return { error: 'issuer' };
  if (claims.aud !== clientId) return { error: 'audience' };
  if (!(claims.exp * 1000 > now - SKEW_MS)) return { error: 'expired' };
  if (!(claims.iat * 1000 <= now + SKEW_MS)) return { error: 'not_yet_valid' };
  if (claims.email_verified !== true || !claims.email) return { error: 'email_not_verified' };
  return { claims };
}

/**
 * Extra check before the riskiest changes (UPI ID, users): the person signs in with Google again
 * on the spot. The token must belong to the signed-in user and be under 5 minutes old.
 */
export async function confirmFresh(env, user, credential, { now = Date.now(), keys } = {}) {
  const v = await verifyGoogleIdToken(credential, env.GOOGLE_CLIENT_ID, { now, ...(keys ? { keys } : {}) });
  if (v.error) return false;
  if (String(v.claims.email).toLowerCase() !== String(user.email).toLowerCase()) return false;
  if (user.google_sub && v.claims.sub !== user.google_sub) return false;
  return now - v.claims.iat * 1000 < 5 * 60_000;
}
