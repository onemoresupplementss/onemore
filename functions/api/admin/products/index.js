// GET  /api/admin/products - every product row (variant), product info, and what is wrong with each row
// POST /api/admin/products { product } - add a size/flavour (to an existing product page via group_slug, or a new one)
import { fail, json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { CATEGORIES, slugify } from '../../../../src/shared/catalog.js';
import { UNITS, productChecks } from '../../../../src/shared/checks.js';
import { audit, getMeta, infoToSheetRow, now, productToSheetRow } from '../../../_lib/db.js';
import { cleanProductChanges, refreshFeed, validProductId } from '../../../_lib/admin/catalog.js';
import { productForUser } from '../../../_lib/admin/products.js';

export const onRequestGet = route('products', async ({ env }, user) => {
  const db = env.DB;
  const [products, info, settings] = await db.batch([
    db.prepare('SELECT * FROM products ORDER BY position, id'),
    db.prepare('SELECT * FROM product_info ORDER BY group_slug'),
    db.prepare('SELECT key, value FROM settings'),
  ]);
  const { checks } = productChecks({
    products: products.results.map((p) => productToSheetRow(p)),
    info: info.results.map(infoToSheetRow),
    settings: Object.fromEntries(settings.results.map((r) => [r.key, r.value])),
  });
  const meta = await getMeta(db);
  return json({
    ok: true,
    products: products.results.map((p) => productForUser(p, user)),
    info: info.results,
    checks: Object.fromEntries(products.results.map((p, i) => [p.id, checks[i] || ''])),
    categories: CATEGORIES.map((c) => c.name),
    units: UNITS,
    catalogRev: Number(meta.catalog_rev) || 0,
    unpublished: Math.max(0, (Number(meta.catalog_rev) || 0) - (Number(meta.last_build_rev) || 0)),
  });
});

export const onRequestPost = route('products', async (ctx, user) => {
  const db = ctx.env.DB;
  const { body: b, response } = await body(ctx);
  if (response) return response;
  const input = { ...(b.product || {}) };
  const id = String(input.id || '').trim();
  delete input.id;
  if (!validProductId(id)) return fail('bad_request', 'The ID may only use letters, digits, dot, dash and underscore (for example MB-BIOZ-1KG-02).', 400, { field: 'id' });
  if (await db.prepare('SELECT 1 AS x FROM products WHERE id = ?1').bind(id).first()) {
    return fail('bad_request', 'That ID is already used (IDs are never reused, even for hidden products).', 400, { field: 'id' });
  }
  // Adding a size/flavour to an existing product page: it shares the page's brand, name and category.
  const group = input.group_slug ? slugify(input.group_slug) : '';
  if (group) {
    const first = await db.prepare('SELECT brand, name, category, description, badge, bestseller, sort, keywords FROM products WHERE group_slug = ?1 ORDER BY position LIMIT 1').bind(group).first();
    if (first) for (const [k, v] of Object.entries(first)) if (input[k] === undefined || input[k] === '') input[k] = v;
  }
  for (const k of ['brand', 'name', 'category']) if (!String(input[k] ?? '').trim()) return fail('bad_request', `${k[0].toUpperCase()}${k.slice(1)} is required.`, 400, { field: k });
  if (!group) input.group_slug = slugify(`${input.brand} ${input.name}`);
  const { values, error, field } = cleanProductChanges(input, { owner: user.role === 'owner' });
  if (error) return fail('bad_request', error, 400, { field });
  const t = now();
  const row = { active: 1, ...values, id, created_at: t, updated_at: t, updated_by: user.email };
  const cols = Object.keys(row);
  const insert = db
    .prepare(`INSERT INTO products (${cols.join(', ')}, position) VALUES (${cols.map((_, i) => `?${i + 1}`).join(', ')}, (SELECT COALESCE(MAX(position), 0) + 1 FROM products)) RETURNING *`)
    .bind(...cols.map((c) => row[c]));
  const statements = [insert, audit(db, { user: user.email, action: 'product_added', entity: 'product', entityId: id, detail: row })];
  if (row.price !== undefined && row.price !== null) {
    statements.push(db.prepare('INSERT INTO price_log (at, product_id, price, mrp, by) VALUES (?1, ?2, ?3, ?4, ?5)').bind(t, id, row.price, row.mrp ?? null, user.email));
  }
  const [inserted] = await db.batch(statements);
  await refreshFeed(ctx.env, { requestUrl: ctx.request.url, waitUntil: ctx.waitUntil });
  return json({ ok: true, product: productForUser(inserted.results[0], user) });
});
