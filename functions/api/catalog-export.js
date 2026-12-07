// GET /api/catalog-export (header X-Build-Key: BUILD_KEY) - the catalogue for the website build
// (scripts/prepare-data.mjs via CATALOG_URL). Same shape as the Apps Script "catalog" action, from
// whichever store is in use. Never includes the UPI ID, alert emails, or cost and supplier columns.
import { createStore } from '../_lib/data/index.js';
import { fail, json, safeEqual } from '../_lib/http.js';
import { getMeta, setMeta } from '../_lib/db.js';
import { PRODUCT_COLUMNS, normKey } from '../../src/shared/catalog.js';

const PRIVATE = new Set(['alertemail', 'alertwhatsapp']);
// Only the columns the website reads (the sheet may also hold Landing Price, Supplier...).
const PUBLIC_PRODUCT_KEYS = new Set(Object.values(PRODUCT_COLUMNS).flat().map(normKey));
const publicRow = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => PUBLIC_PRODUCT_KEYS.has(normKey(k))));

export async function onRequestGet({ request, env }) {
  if (!env.BUILD_KEY || !safeEqual(request.headers.get('X-Build-Key'), env.BUILD_KEY)) return fail('unauthorized', 'Wrong build key.', 401);
  const usesDb = env.DATA_STORE === 'd1' && env.DB;
  const meta = usesDb ? await getMeta(env.DB) : null; // read first: changes made during the build count as unpublished
  const out = await createStore(env).getCatalog();
  if (!out.ok) return json(out, 503);
  const settings = Object.fromEntries(Object.entries(out.settings || {}).filter(([k]) => !PRIVATE.has(k.toLowerCase().replace(/[^a-z]/g, ''))));
  if (usesDb && new URL(request.url).searchParams.get('record') === '1') {
    await env.DB.batch([setMeta(env.DB, 'last_build_rev', meta.catalog_rev), setMeta(env.DB, 'last_build_at', new Date().toISOString())]);
  }
  return json({ ok: true, products: out.products.map(publicRow), info: out.info, settings, delivery: out.delivery, generatedAt: out.generatedAt });
}
