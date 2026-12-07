// The live price/availability feed: pushed by the Apps Script to /api/refresh, or (with the
// database) written straight from the dashboard by storeFeed().
// items: { id: [price, mrp, inStock 1/0, visible 1/0, grams] } (grams = item weight for delivery; older feeds have 4)
// Stored as one KV value under FEED_KEY (binding name: LIVE).
import { normalizeSettings } from '../../src/shared/catalog.js';

export const FEED_KEY = 'feed';

export async function readFeedText(env) {
  if (!env.LIVE) return null;
  return env.LIVE.get(FEED_KEY);
}

// Public settings from the latest feed, with defaults filled in for the rest.
export async function currentSettings(env) {
  try {
    const text = await readFeedText(env);
    if (text) return normalizeSettings(JSON.parse(text).settings || {});
  } catch {
    // ignore - fall back to defaults
  }
  return normalizeSettings({});
}

const num = (n) => typeof n === 'number' && Number.isFinite(n);

/** Checks and copies a pushed feed. Returns null when the shape is wrong. */
export function cleanFeed(body) {
  if (!body || typeof body !== 'object') return null;
  if (typeof body.v !== 'string' || !body.v || body.v.length > 64) return null;
  if (!body.items || typeof body.items !== 'object' || Array.isArray(body.items)) return null;
  const items = {};
  for (const [id, row] of Object.entries(body.items)) {
    if (id.length > 64 || !Array.isArray(row) || (row.length !== 4 && row.length !== 5) || !row.every(num)) return null;
    items[id] = [row[0], row[1], row[2] ? 1 : 0, row[3] ? 1 : 0];
    if (row.length === 5 && row[4] > 0) items[id].push(Math.round(row[4]));
  }
  const settings = body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings) ? body.settings : {};
  const delivery = Array.isArray(body.delivery)
    ? body.delivery
        .filter((d) => d && typeof d.area === 'string')
        .map((d) => ({
          area: d.area.slice(0, 80),
          pincodes: Array.isArray(d.pincodes) ? d.pincodes.filter((p) => /^\d{6}$/.test(p)) : [],
          fee: num(d.fee) ? d.fee : null,
          extraKg: num(d.extraKg) ? d.extraKg : null,
          eta: typeof d.eta === 'string' ? d.eta.slice(0, 80) : '',
        }))
    : [];
  return { v: body.v, at: typeof body.at === 'string' ? body.at : new Date().toISOString(), items, settings, delivery };
}

/**
 * Saves a feed in KV unless the stored one has the same version hash (KV's free tier allows
 * 1,000 writes a day). Clears this data centre's cached /api/live when it changed.
 * Returns { changed }. Throws when KV refuses the write (the caller marks the feed as pending).
 */
export async function storeFeed(env, feed, { requestUrl, waitUntil } = {}) {
  if (!env.LIVE) throw new Error('KV binding LIVE is missing.');
  let currentV = '';
  try {
    const current = await readFeedText(env);
    currentV = current ? JSON.parse(current).v : '';
  } catch {
    // stored value unreadable - overwrite it
  }
  if (currentV === feed.v) return { changed: false };
  await env.LIVE.put(FEED_KEY, JSON.stringify(feed));
  if (requestUrl && typeof caches !== 'undefined') {
    const purge = caches.default.delete(new Request(new URL('/api/live', requestUrl).toString()));
    if (waitUntil) waitUntil(purge);
    else await purge;
  }
  return { changed: true };
}
