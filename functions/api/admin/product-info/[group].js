// GET /api/admin/product-info/:group, PUT { info } - label details for one product page
// (ingredients, nutrition, importer... the law requires them on the website).
import { json } from '../../../_lib/http.js';
import { body, route } from '../../../_lib/admin/perms.js';
import { INFO_FIELDS, audit, now } from '../../../_lib/db.js';
import { diff } from '../../../_lib/admin/catalog.js';
import { slugify } from '../../../../src/shared/catalog.js';

const COLS = INFO_FIELDS.map(([c]) => c).filter((c) => c !== 'group_slug');

export const onRequestGet = route('products', async ({ env, params }) => {
  const row = await env.DB.prepare('SELECT * FROM product_info WHERE group_slug = ?1').bind(slugify(params.group)).first();
  return json({ ok: true, info: row || null });
});

export const onRequestPut = route('products', async (ctx, user) => {
  const { body: b, response } = await body(ctx);
  if (response) return response;
  const db = ctx.env.DB;
  const group = slugify(ctx.params.group);
  const before = await db.prepare('SELECT * FROM product_info WHERE group_slug = ?1').bind(group).first();
  const values = Object.fromEntries(COLS.map((c) => [c, String(b.info?.[c] ?? '').trim().slice(0, 4000)]));
  const t = now();
  await db.batch([
    db
      .prepare(
        `INSERT INTO product_info (group_slug, ${COLS.join(', ')}, updated_at, updated_by) VALUES (?1, ${COLS.map((_, i) => `?${i + 2}`).join(', ')}, ?${COLS.length + 2}, ?${COLS.length + 3})
         ON CONFLICT(group_slug) DO UPDATE SET ${COLS.map((c) => `${c} = excluded.${c}`).join(', ')}, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      )
      .bind(group, ...COLS.map((c) => values[c]), t, user.email),
    audit(db, { user: user.email, action: 'info_changed', entity: 'group', entityId: group, detail: diff(before || {}, values) }),
  ]);
  return json({ ok: true });
});
