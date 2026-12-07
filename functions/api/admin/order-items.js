// GET /api/admin/order-items - what can go on an order typed in by the shop (Add order screen).
// For order staff too, who cannot open the product list: names and selling prices only, no costs.
import { json } from '../../_lib/http.js';
import { route } from '../../_lib/admin/perms.js';
import { normalizeCatalog, publicSettings, todayIST, variantsById } from '../../../src/shared/catalog.js';
import { loadCatalogRaw } from '../../_lib/db.js';

export const onRequestGet = route('orders', async ({ env }) => {
  const raw = await loadCatalogRaw(env.DB, { info: false });
  const catalog = normalizeCatalog(raw, { today: todayIST(), requirePrice: true });
  const items = [];
  for (const v of variantsById(catalog).values()) {
    if (!v.orderable) continue;
    items.push({ id: v.id, brand: v.brand, name: v.name, size: v.size, flavour: v.flavour, price: v.price, mrp: v.mrp, grams: v.grams, soldOut: !!v.soldOut });
  }
  return json({ ok: true, items, delivery: catalog.delivery, settings: publicSettings(catalog.settings) });
});
