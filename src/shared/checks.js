// Product checks: what the Products sheet's "Check" column used to say for each row
// (ported from productChecks in apps-script/Rules.gs). The dashboard shows them next to each product.
import { INFO_COLUMNS, PRODUCT_COLUMNS, categoryFor, isAskPrice, mapRow, normalizeSettings, parseBool, parseMoney, slugify, text } from './catalog.js';
import { ITEM_ID_PATTERN } from './order.js';

export const UNITS = ['g', 'ml', 'tablets', 'capsules', 'softgels'];

/**
 * raw = { products: [sheet-style row], info: [sheet-style row], settings: {} }.
 * Returns { checks: [problem text per product row, '' = OK], problemRows: active rows with a problem }.
 * "- row ignored" / "- hidden" tell the owner what the website does with the row.
 */
export function productChecks(raw) {
  const settings = normalizeSettings(raw.settings);
  const infoGroups = new Set();
  for (const r of raw.info || []) {
    const g = slugify(mapRow(r, INFO_COLUMNS).group);
    if (g) infoGroups.add(g);
  }
  const firstRow = new Map();
  const checks = [];
  let problemRows = 0;
  (raw.products || []).forEach((r, i) => {
    const m = mapRow(r, PRODUCT_COLUMNS);
    const id = text(m.id);
    const brand = text(m.brand);
    const name = text(m.name);
    if (!id && !brand && !name) return checks.push('');
    const p = [];
    if (!id) p.push('Missing ID - row ignored');
    else if (firstRow.has(id)) p.push(`Duplicate ID (same as row ${firstRow.get(id) + 2}) - row ignored`);
    else {
      firstRow.set(id, i);
      if (!ITEM_ID_PATTERN.test(id)) p.push('ID may only use letters, digits, dot, dash and underscore - cannot be ordered');
    }
    if (!brand || !name) p.push('Brand and Name needed - row ignored');
    if (!categoryFor(m.category)) p.push(text(m.category) ? `Unknown category "${text(m.category)}" - row ignored` : 'Category missing - row ignored');
    const ask = isAskPrice(m.price);
    const price = ask ? null : parseMoney(m.price);
    const mrp = ask ? null : parseMoney(m.mrp);
    if (!ask && (price === null || price <= 0)) p.push('Price missing - hidden');
    if (!ask && mrp === null) p.push('MRP missing');
    else if (price !== null && mrp !== null && price > mrp) p.push('Price is above MRP - hidden');
    if (settings.RequireVerified && !parseBool(m.verified)) p.push('Not Verified - hidden until ticked');
    if (!(parseMoney(m.netQty) > 0)) p.push('NetQty missing');
    const unit = text(m.unit).toLowerCase();
    if (!unit) p.push('Unit missing');
    else if (!UNITS.includes(unit)) p.push(`Unit must be one of ${UNITS.join(', ')}`);
    if (!text(m.image)) p.push('No image');
    const group = slugify(m.group) || slugify(`${brand} ${name}`);
    if (group && !infoGroups.has(group)) p.push(`No product info for ${group}`);
    const active = m.active === undefined ? true : parseBool(m.active);
    if (p.length && active) problemRows++;
    checks.push(p.join('; '));
  });
  return { checks, problemRows };
}
