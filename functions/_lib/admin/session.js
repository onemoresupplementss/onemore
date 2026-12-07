// Dashboard sessions: a random token in an HttpOnly cookie; only its SHA-256 is stored in the database.
import { now } from '../db.js';

export const COOKIE = '__Host-om_admin';
const MAX_AGE_S = 30 * 24 * 3600;
const TOUCH_EVERY_MS = 3600_000; // last_seen / expiry are updated at most hourly (saves database writes)

export async function sha256Hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function readSessionCookie(request) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === COOKIE) return part.slice(i + 1);
  }
  return '';
}

export function sessionCookie(token) {
  return `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE_S}`;
}

export function clearedCookie() {
  return `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`;
}

export async function createSession(db, userId) {
  const token = randomToken();
  const t = now();
  await db
    .prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?3)')
    .bind(await sha256Hex(token), userId, t, t + MAX_AGE_S * 1000)
    .run();
  return token;
}

/** The signed-in, active user for this cookie value, or null. */
export async function sessionUser(db, token) {
  if (!token || token.length > 100) return null;
  const hash = await sha256Hex(token);
  const t = now();
  const row = await db
    .prepare('SELECT u.*, s.token_hash AS session_hash, s.last_seen_at AS session_seen FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1 AND s.expires_at > ?2 AND u.active = 1')
    .bind(hash, t)
    .first();
  if (!row) return null;
  if (t - row.session_seen > TOUCH_EVERY_MS) {
    await db.prepare('UPDATE sessions SET last_seen_at = ?1, expires_at = ?2 WHERE token_hash = ?3').bind(t, t + MAX_AGE_S * 1000, hash).run();
  }
  return row;
}

export async function endSession(db, token) {
  if (token) await db.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(await sha256Hex(token)).run();
}
