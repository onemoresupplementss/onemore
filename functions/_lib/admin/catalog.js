// Catalogue changes from the dashboard: field rules for products, and keeping the website's live
// price feed (KV) in step after every change.
import { buildFeed, categoryFor, normalizeCatalog, slugify, todayIST } from '../../../src/shared/catalog.js';
import { ITEM_ID_PATTERN } from '../../../src/shared/order.js';
import { UNITS } from '../../../src/shared/checks.js';
import { storeFeed } from '../feed.js';
import { OWNER_ONLY_PRODUCT_COLUMNS, getMeta, isLive, loadCatalogRaw, setMeta } from '../db.js';

// Column -> kind. id is set once when a product is added and never changes.
export const PRODUCT_EDITABLE = {
  group_slug: 'slug',
  active: 'bool',
  verified: 'bool',
  brand: 'text',
  name: 'text',
  category: 'category',
  size: 'text',
  flavour: 'text',
  price: 'money',
  price_ask: 'bool',
  mrp: 'money',
  out_of_stock: 'bool',
  image: 'image',
  description: 'longtext',
  net_qty: 'number',
  unit: 'unit',
  ship_weight_g: 'number',
  bestseller: 'bool',
  badge: 'text',
  sort: 'number',
  keywords: 'text',
  landing_price: 'money',
  supplier_name: 'text',
  supplier_contact: 'text',
  variant_source: 'text',
};
// Shared by every size/flavour of one product page: changing them changes them all.
export const GROUP_FIELDS = ['brand', 'name', 'category', 'description', 'badge', 'bestseller', 'sort', 'keywords'];

/**
 * Checks and converts dashboard input for product columns.
 * Returns { values } or { error, field }. Owner-only columns need owner = true.
 */
export function cleanProductChanges(changes, { owner }) {
  const values = {};
  for (const [col, raw] of Object.entries(changes || {})) {
    const kind = PRODUCT_EDITABLE[col];
    if (!kind) return { error: `Unknown field ${col}.`, field: col };
    if (!owner && OWNER_ONLY_PRODUCT_COLUMNS.includes(col)) return { error: 'Only the owner can change cost and supplier details.', field: col };
    const v = raw === undefined ? null : raw;
    switch (kind) {
      case 'bool':
        values[col] = v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0;
        break;
      case 'money':
      case 'number': {
        if (v === null || v === '') {
          values[col] = null;
          break;
        }
        const n = Number(String(v).replace(/[₹,\s]/g, ''));
        if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return { error: 'Enter a number.', field: col };
        values[col] = kind === 'money' ? Math.round(n * 100) / 100 : n;
        break;
      }
      case 'category': {
        const c = categoryFor(v);
        if (!c) return { error: 'Choose a category from the list.', field: col };
        values[col] = c.name;
        break;
      }
      case 'unit': {
        const u = String(v ?? '').trim().toLowerCase();
        if (u && !UNITS.includes(u)) return { error: `Unit must be one of ${UNITS.join(', ')}.`, field: col };
        values[col] = u;
        break;
      }
      case 'slug': {
        const s = slugify(v);
        if (!s) return { error: 'The product page key cannot be empty.', field: col };
        values[col] = s;
        break;
      }
      case 'image': {
        const s = String(v ?? '').trim();
        if (s && !/^https:\/\/\S+$/.test(s) && !/^[A-Za-z0-9._-]+\.(webp|jpg|jpeg|png|avif)$/i.test(s)) return { error: 'Photo must be a file name like whey-1kg.webp.', field: col };
        values[col] = s;
        break;
      }
      case 'longtext':
        values[col] = String(v ?? '').trim().slice(0, 4000);
        break;
      default:
        values[col] = String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
    }
  }
  if ('brand' in values && !values.brand) return { error: 'Brand is required.', field: 'brand' };
  if ('name' in values && !values.name) return { error: 'Name is required.', field: 'name' };
  if (values.price_ask === 1) values.price = null;
  return { values };
}

export function validProductId(id) {
  return ITEM_ID_PATTERN.test(String(id || '')) && String(id).length <= 64;
}

/** Fields that differ, as { col: [before, after] } (for the audit log). */
export function diff(before, after) {
  const out = {};
  for (const [k, v] of Object.entries(after)) if ((before?.[k] ?? null) !== (v ?? null)) out[k] = [before?.[k] ?? null, v ?? null];
  return out;
}

/**
 * Rebuilds the live price feed from the database and stores it in KV, when the database is live.
 * Never throws: when KV refuses (free limit: 1 write a second, 1,000 a day) the feed is marked
 * pending and the jobs Worker retries within 10 minutes.
 */
export async function refreshFeed(env, { requestUrl, waitUntil } = {}) {
  const db = env.DB;
  const meta = await getMeta(db);
  if (!isLive(env, meta)) return { skipped: true };
  const at = new Date().toISOString();
  try {
    const raw = await loadCatalogRaw(db, { info: false });
    const feed = buildFeed(normalizeCatalog(raw, { today: todayIST(), requirePrice: true }), at);
    const { changed } = await storeFeed(env, feed, { requestUrl, waitUntil });
    await db.batch([setMeta(db, 'feed_v', feed.v), setMeta(db, 'feed_dirty', '0'), setMeta(db, 'feed_at', at)]);
    return { changed };
  } catch (err) {
    console.error('feed refresh failed', err);
    await setMeta(db, 'feed_dirty', '1').run();
    return { pending: true, message: String(err?.message || err) };
  }
}
