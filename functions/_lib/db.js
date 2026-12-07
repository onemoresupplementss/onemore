// Database helpers shared by the order store, the dashboard API, the jobs Worker and the import script.
// The website's catalogue rules (src/shared/catalog.js) read rows keyed by the old sheet headers,
// so products, product info and delivery areas are turned back into "sheet rows" here.
import { mapRow, PRODUCT_COLUMNS, INFO_COLUMNS, DELIVERY_COLUMNS, categoryFor, isAskPrice, parseBool, parseMoney, slugify, text } from '../../src/shared/catalog.js';

export const now = () => Date.now();

/* ---------- Products ---------- */

// [db column, sheet header, kind]. Owner-only columns come last.
export const PRODUCT_FIELDS = [
  ['id', 'ID', 'text'],
  ['group_slug', 'Group', 'text'],
  ['active', 'Active', 'bool'],
  ['verified', 'Verified', 'bool'],
  ['brand', 'Brand', 'text'],
  ['name', 'Name', 'text'],
  ['category', 'Category', 'text'],
  ['size', 'Size', 'text'],
  ['flavour', 'Flavour', 'text'],
  ['price', 'Price', 'price'],
  ['mrp', 'MRP', 'num'],
  ['out_of_stock', 'Out of stock', 'bool'],
  ['image', 'Image', 'text'],
  ['description', 'Description', 'text'],
  ['net_qty', 'NetQty', 'num'],
  ['unit', 'Unit', 'text'],
  ['ship_weight_g', 'Ship weight (g)', 'num'],
  ['bestseller', 'Bestseller', 'bool'],
  ['badge', 'Badge', 'text'],
  ['sort', 'Sort', 'num'],
  ['keywords', 'Keywords', 'text'],
];
export const OWNER_PRODUCT_FIELDS = [
  ['landing_price', 'Landing Price', 'num'],
  ['supplier_name', 'Supplier', 'text'],
  ['supplier_contact', 'Supplier Contact', 'text'],
  ['variant_source', 'Variant Source', 'text'],
];
const OWNER_COLUMNS = {
  landingPrice: ['landing price', 'landing', 'cost', 'cost price', 'buying price'],
  supplierName: ['supplier', 'supplier name'],
  supplierContact: ['supplier contact', 'supplier phone'],
  variantSource: ['variant source', 'source'],
};
export const OWNER_ONLY_PRODUCT_COLUMNS = OWNER_PRODUCT_FIELDS.map(([c]) => c);

/** A products table row -> the row object the catalogue rules read (keyed by the old sheet headers). */
export function productToSheetRow(p, { owner = false } = {}) {
  const out = {};
  for (const [col, header, kind] of owner ? [...PRODUCT_FIELDS, ...OWNER_PRODUCT_FIELDS] : PRODUCT_FIELDS) {
    const v = p[col];
    if (kind === 'bool') out[header] = !!v;
    else if (kind === 'price') out[header] = p.price_ask ? 'Ask' : (v ?? '');
    else out[header] = v ?? '';
  }
  return out;
}

const num = (v) => {
  const n = parseMoney(v);
  return n === null ? null : n;
};

/**
 * A sheet-style row (any header spelling) -> products table columns. Unknown columns go to `extra`.
 * Used by the import and by the dashboard when it adds products.
 */
export function sheetRowToProduct(row, position = 0) {
  const m = mapRow(row, PRODUCT_COLUMNS);
  const o = mapRow(row, OWNER_COLUMNS);
  const brand = text(m.brand);
  const name = text(m.name);
  const cat = categoryFor(m.category);
  const ask = isAskPrice(m.price);
  const known = new Set(
    [...Object.values(PRODUCT_COLUMNS).flat(), ...Object.values(OWNER_COLUMNS).flat(), 'check'].map((a) => a.toLowerCase().replace(/[^a-z0-9]/g, '')),
  );
  const extra = {};
  for (const [k, v] of Object.entries(row)) {
    if (!known.has(k.toLowerCase().replace(/[^a-z0-9]/g, '')) && text(v) !== '') extra[k] = v;
  }
  return {
    id: text(m.id),
    position,
    group_slug: slugify(m.group) || slugify(`${brand} ${name}`),
    active: m.active === undefined || parseBool(m.active) ? 1 : 0, // no Active column = on, blank cell = off (as before)
    verified: parseBool(m.verified) ? 1 : 0,
    brand,
    name,
    category: cat ? cat.name : text(m.category),
    size: text(m.size),
    flavour: text(m.flavour),
    price: ask ? null : num(m.price),
    price_ask: ask ? 1 : 0,
    mrp: ask ? null : num(m.mrp),
    out_of_stock: parseBool(m.outOfStock) ? 1 : 0,
    image: text(m.image),
    description: text(m.description),
    net_qty: num(m.netQty),
    unit: text(m.unit).toLowerCase(),
    ship_weight_g: num(m.shipWeight),
    bestseller: parseBool(m.bestseller) ? 1 : 0,
    badge: text(m.badge),
    sort: num(m.sort),
    keywords: text(m.keywords),
    landing_price: num(o.landingPrice),
    supplier_name: text(o.supplierName),
    supplier_contact: text(o.supplierContact),
    variant_source: text(o.variantSource),
    extra: JSON.stringify(extra),
  };
}

/* ---------- Product info ---------- */

export const INFO_FIELDS = [
  ['group_slug', 'Group'],
  ['generic_name', 'GenericName'],
  ['veg_non_veg', 'VegNonVeg'],
  ['ingredients', 'Ingredients'],
  ['nutrition', 'Nutrition'],
  ['warnings', 'Warnings'],
  ['manufacturer', 'Manufacturer'],
  ['importer', 'Importer'],
  ['country_of_origin', 'CountryOfOrigin'],
  ['consumer_care', 'ConsumerCare'],
  ['label_images', 'LabelImages'],
  ['imported', 'Imported'],
];
const INFO_KEYS = {
  group_slug: 'group',
  generic_name: 'genericName',
  veg_non_veg: 'vegNonVeg',
  ingredients: 'ingredients',
  nutrition: 'nutrition',
  warnings: 'warnings',
  manufacturer: 'manufacturer',
  importer: 'importer',
  country_of_origin: 'countryOfOrigin',
  consumer_care: 'consumerCare',
  label_images: 'labelImages',
  imported: 'imported',
};

export function infoToSheetRow(r) {
  return Object.fromEntries(INFO_FIELDS.map(([col, header]) => [header, r[col] ?? '']));
}

export function sheetRowToInfo(row) {
  const m = mapRow(row, INFO_COLUMNS);
  const out = {};
  for (const [col, key] of Object.entries(INFO_KEYS)) out[col] = col === 'group_slug' ? slugify(m.group) : text(m[key]);
  return out;
}

/* ---------- Delivery areas ---------- */

export function deliveryToSheetRow(d) {
  return { Area: d.area, Pincodes: d.pincodes ?? '', Fee: d.fee ?? '', 'Per extra kg': d.extra_kg ?? '', ETA: d.eta ?? '', Active: !!d.active };
}

export function sheetRowToDelivery(row, position = 0) {
  const m = mapRow(row, DELIVERY_COLUMNS);
  return {
    position,
    area: text(m.area),
    pincodes: text(m.pincodes)
      .split(/[^0-9]+/)
      .filter((p) => /^\d{6}$/.test(p))
      .join(', '),
    fee: num(m.fee),
    extra_kg: num(m.extraKg),
    eta: text(m.eta),
    active: m.active === undefined || text(m.active) === '' || parseBool(m.active) ? 1 : 0,
  };
}

/* ---------- Reading the catalogue ---------- */

const PRIVATE_SETTING_KEYS = new Set(['AlertEmail', 'AlertWhatsApp']);

/**
 * The whole catalogue as sheet-style rows, like the Apps Script `catalog` action returned.
 * ids: only these products (an order needs only its own rows; keeps reads and CPU low).
 * owner: include owner-only product columns. info: include product info.
 */
export async function loadCatalogRaw(db, { ids, info = true, owner = false, privateSettings = true } = {}) {
  const productQuery = ids
    ? db.prepare('SELECT * FROM products WHERE id IN (SELECT value FROM json_each(?)) ORDER BY position, id').bind(JSON.stringify(ids))
    : db.prepare('SELECT * FROM products ORDER BY position, id');
  const statements = [productQuery, db.prepare('SELECT key, value FROM settings'), db.prepare('SELECT * FROM delivery_areas ORDER BY position, id')];
  if (info) statements.push(db.prepare('SELECT * FROM product_info ORDER BY group_slug'));
  const [products, settings, delivery, infoRows] = await db.batch(statements);
  const settingsMap = {};
  for (const r of settings.results) if (privateSettings || !PRIVATE_SETTING_KEYS.has(r.key)) settingsMap[r.key] = r.value;
  return {
    products: products.results.map((p) => productToSheetRow(p, { owner })),
    info: info ? infoRows.results.map(infoToSheetRow) : [],
    settings: settingsMap,
    delivery: delivery.results.map(deliveryToSheetRow),
  };
}

/* ---------- meta ---------- */

export async function getMeta(db) {
  const { results } = await db.prepare('SELECT key, value FROM meta').all();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

export function setMeta(db, key, value) {
  return db.prepare('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, String(value));
}

/**
 * True when outside effects are allowed: the database is the live store (meta mode = live) and,
 * inside the Pages project, the site really uses it (DATA_STORE=d1). In rehearsal the dashboard
 * never writes the website's price feed, calls the deploy hook or sends email.
 */
export function isLive(env, meta) {
  return meta.mode === 'live' && (env.DATA_STORE === 'd1' || env.JOBS_WORKER === '1');
}

/** One row of the audit log. */
export function audit(db, { user = '', action, entity = '', entityId = '', detail = {} }) {
  return db
    .prepare('INSERT INTO audit_log (at, user_email, action, entity, entity_id, detail) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(now(), user, action, entity, String(entityId), JSON.stringify(detail));
}
