import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildFeed, normalizeCatalog, normalizeSettings, variantVisible } from '../src/shared/catalog.js';
import { buildOrderListText, buildWhatsAppText, chargeableKg, formatNetQty, deliveryFeeFor, paymentOptions, pincodeProblem, shipGrams, unitPrice, validateCustomer } from '../src/shared/order.js';
import vm from 'node:vm';

const seed = (f) => JSON.parse(readFileSync(new URL(`../data/seed/${f}.json`, import.meta.url)));
const settings = normalizeSettings({});

test('seed catalogue normalises without warnings', () => {
  const c = normalizeCatalog({ products: seed('products'), info: seed('info'), settings: seed('settings'), delivery: seed('delivery') }, { today: '2026-10-14' });
  assert.deepEqual(c.warnings, []);
  assert.equal(c.products.length, new Set(seed('products').map((p) => p.Group)).size);
  const ids = c.products.flatMap((p) => p.variants.map((v) => v.id));
  assert.equal(new Set(ids).size, ids.length);
});

test('header names are matched loosely', () => {
  const c = normalizeCatalog(
    { products: [{ 'Product ID': 'X-1', Brand: 'B', 'Product Name': 'N', Category: 'creatine', 'Price (₹)': '₹1,299', MRP: 1500, 'Sold out': 'yes', Verified: true }] },
    { today: '2026-10-14' },
  );
  assert.equal(c.products[0].variants[0].price, 1299);
  assert.equal(c.products[0].category, 'creatine');
  assert.equal(c.products[0].variants[0].soldOut, true);
});

test('price above MRP hides the variant with a warning', () => {
  const c = normalizeCatalog({ products: [{ ID: 'X', Brand: 'B', Name: 'N', Category: 'BCAA', Price: 900, MRP: 800, Verified: true }] }, { today: '2026-10-14' });
  assert.equal(c.products.length, 0);
  assert.match(c.warnings[0], /above MRP/);
});

test('visibility: active, verified, priced; out of stock stays listed', () => {
  const v = { active: true, verified: true, price: 100 };
  assert.equal(variantVisible(v, settings), true);
  assert.equal(variantVisible({ ...v, soldOut: true }, settings), true);
  assert.equal(variantVisible({ ...v, active: false }, settings), false);
  assert.equal(variantVisible({ ...v, verified: false }, settings), false);
  assert.equal(variantVisible({ ...v, verified: false }, { ...settings, RequireVerified: false }), true);
  assert.equal(variantVisible({ ...v, price: 0 }, settings), false);
});

test('Out of stock tick box: in the feed as 0, product not in stock when every option is out', () => {
  const row = (id, out) => ({ ID: id, Group: 'g', Brand: 'B', Name: 'N', Category: 'Creatine', Size: id, Price: 500, MRP: 600, 'Out of stock': out, Verified: true });
  const c = normalizeCatalog({ products: [row('A', true), row('B', '')] }, { today: '2026-10-14' });
  // 5th value = item weight for delivery (no weight in the size here, so the 250 g default).
  assert.deepEqual(buildFeed(c, 'x').items, { A: [500, 600, 0, 1, 250], B: [500, 600, 1, 1, 250] });
  assert.equal(c.products[0].inStock, true);
  const all = normalizeCatalog({ products: [row('A', true)] }, { today: '2026-10-14' });
  assert.equal(all.products[0].inStock, false);
});

test('WhatsApp mode: products without a price are still shown', () => {
  const raw = { products: [{ ID: 'X-1', Brand: 'B', Name: 'N', Category: 'Creatine', Price: '', Verified: true }] };
  assert.equal(normalizeCatalog(raw, { today: '2026-10-14' }).products[0].variants[0].visible, false);
  assert.equal(normalizeCatalog(raw, { today: '2026-10-14', requirePrice: false }).products[0].variants[0].visible, true);
});

test('WhatsApp order list: items, sizes, quantities and codes, no customer details', () => {
  const t = buildOrderListText(
    [
      { id: 'ON-GS100-2KG', brand: 'Optimum Nutrition', name: 'Gold Standard 100% Whey', size: '2 kg', flavour: 'Double Rich Chocolate', qty: 2 },
      { id: 'ON-OM-150TB', brand: 'Optimum Nutrition', name: 'Opti-Men', size: '150 tablets', flavour: '', qty: 1 },
    ],
    { name: 'oneMore' },
  );
  assert.equal(
    t,
    [
      'Hi oneMore, I would like to order:',
      '',
      '1. Optimum Nutrition – Gold Standard 100% Whey – 2 kg – Double Rich Chocolate × 2 (ON-GS100-2KG)',
      '2. Optimum Nutrition – Opti-Men – 150 tablets × 1 (ON-OM-150TB)',
      '',
      'Please confirm the price and availability.',
    ].join('\n'),
  );
  assert.doesNotMatch(t, /₹/);
});

test('feed hash changes only when data changes', () => {
  const c = normalizeCatalog({ products: seed('products'), settings: { RequireVerified: 'No' } }, { today: '2026-10-14' });
  const a = buildFeed(c, 'x');
  const b = buildFeed(c, 'y');
  assert.equal(a.v, b.v);
  c.products[0].variants[0].soldOut = !c.products[0].variants[0].soldOut;
  assert.notEqual(buildFeed(c, 'x').v, a.v);
});

test('delivery fee: pickup free, threshold free, zone fee, default', () => {
  const delivery = [{ area: 'Far', fee: 80 }, { area: 'Town', fee: null }];
  const s = { ...settings, DeliveryFee: 40, FreeDeliveryAbove: 2999 };
  assert.equal(deliveryFeeFor({ subtotal: 500, fulfilment: 'pickup', area: '', settings: s, delivery }), 0);
  assert.equal(deliveryFeeFor({ subtotal: 2999, fulfilment: 'delivery', area: 'Far', settings: s, delivery }), 0);
  assert.equal(deliveryFeeFor({ subtotal: 500, fulfilment: 'delivery', area: 'Far', settings: s, delivery }), 80);
  assert.equal(deliveryFeeFor({ subtotal: 500, fulfilment: 'delivery', area: 'Town', settings: s, delivery }), 40);
  assert.equal(deliveryFeeFor({ subtotal: 500, fulfilment: 'delivery', area: 'Elsewhere', settings: s, delivery }), 40);
});

test('item weight for delivery: Ship weight, then net weight, then size, then 250 g', () => {
  assert.equal(shipGrams({ shipWeight: 2400, netQty: 2000, unit: 'g' }), 2400);
  assert.equal(shipGrams({ netQty: 2000, unit: 'g', size: '2 kg' }), 2000);
  assert.equal(shipGrams({ netQty: 1.5, unit: 'kg' }), 1500);
  assert.equal(shipGrams({ size: '2.27 kg (5 lbs)' }), 2270);
  assert.equal(shipGrams({ size: '5 lbs' }), 2268);
  assert.equal(shipGrams({ size: '250 g' }), 250);
  assert.equal(shipGrams({ netQty: 60, unit: 'capsules', size: '60 capsules' }), 250);
  assert.equal(shipGrams({ size: '30 servings' }), 250);
  assert.equal(shipGrams(), 250);
  const c = normalizeCatalog({ products: [{ ID: 'W', Brand: 'B', Name: 'N', Category: 'Whey Protein', Size: '2 kg', NetQty: 2000, Unit: 'g', Price: 1, MRP: 1, Verified: true }] }, { today: '2026-10-14' });
  assert.equal(c.products[0].variants[0].grams, 2000);
});

test('courier weight slabs: up to 1 kg is 1 kg, then every started kg', () => {
  assert.equal(chargeableKg(0), 1);
  assert.equal(chargeableKg(250), 1);
  assert.equal(chargeableKg(1000), 1);
  assert.equal(chargeableKg(1001), 2);
  assert.equal(chargeableKg(2250), 3);
  assert.equal(chargeableKg(5000), 5);
});

test('delivery fee: zone + weight like ST Courier (Tiruvarur 40+15, TN 60+25, Puducherry 70+30)', () => {
  const delivery = [
    { area: 'Tiruvarur', fee: 40, extraKg: 15 },
    { area: 'Chennai', fee: null, extraKg: null },
    { area: 'Puducherry', fee: 70, extraKg: 30 },
  ];
  const s = { ...settings, DeliveryFee: 60, DeliveryFeePerExtraKg: 25, FreeDeliveryAbove: 0 };
  const fee = (area, grams, subtotal = 99999) => deliveryFeeFor({ subtotal, fulfilment: 'delivery', area, settings: s, delivery, grams });
  assert.equal(fee('Tiruvarur', 1000), 40);
  assert.equal(fee('Tiruvarur', 3000), 70);
  assert.equal(fee('Chennai', 250), 60);
  assert.equal(fee('Chennai', 2000), 85);
  assert.equal(fee('Chennai', 2250), 110);
  assert.equal(fee('Madurai', 3000), 110); // not listed: Settings fees
  assert.equal(fee('Puducherry', 1000), 70);
  assert.equal(fee('Puducherry', 5000), 190);
  assert.equal(fee('Chennai', 0), 60); // no weight known counts as up to 1 kg
  assert.equal(deliveryFeeFor({ subtotal: 500, fulfilment: 'pickup', area: 'Chennai', settings: s, delivery, grams: 5000 }), 0);
  // FreeDeliveryAbove still works when set.
  assert.equal(deliveryFeeFor({ subtotal: 3000, fulfilment: 'delivery', area: 'Chennai', settings: { ...s, FreeDeliveryAbove: 2999 }, delivery, grams: 5000 }), 0);
  // No DeliveryFeePerExtraKg setting (older sheet): same fee for any weight.
  assert.equal(deliveryFeeFor({ subtotal: 500, fulfilment: 'delivery', area: 'Chennai', settings: { ...settings, DeliveryFee: 100, FreeDeliveryAbove: 0 }, delivery: [], grams: 5000 }), 100);
});

test('delivery tab: Per extra kg column is read; Settings has DeliveryFeePerExtraKg', () => {
  const c = normalizeCatalog({ products: [], settings: seed('settings'), delivery: seed('delivery') }, { today: '2026-10-14' });
  const tvr = c.delivery.find((d) => d.area === 'Tiruvarur');
  assert.deepEqual([tvr.fee, tvr.extraKg], [40, 15]);
  const chennai = c.delivery.find((d) => d.area === 'Chennai');
  assert.deepEqual([chennai.fee, chennai.extraKg], [null, null]);
  assert.equal(c.settings.DeliveryFeePerExtraKg, 25);
  assert.equal(c.settings.FreeDeliveryAbove, 0);
});

test('Apps Script Rules.gs charges the same delivery fee and weights as the website', () => {
  const code = readFileSync(new URL('../apps-script/Rules.gs', import.meta.url), 'utf8');
  const gs = vm.runInNewContext(`${code}\n;({ deliveryFeeFor, shipGrams, chargeableKg, normalizeDelivery, normalizeSettings, buildCatalogModel })`, {});
  const raw = { products: seed('products'), settings: seed('settings'), delivery: seed('delivery') };
  const site = normalizeCatalog(raw, { today: '2026-10-14' });
  const model = gs.buildCatalogModel(raw, '2026-10-14');
  const gsDelivery = gs.normalizeDelivery(raw.delivery);
  assert.deepEqual(JSON.parse(JSON.stringify(gsDelivery)), site.delivery);
  for (const p of site.products) for (const v of p.variants) assert.equal(model.byId.get(v.id).grams, v.grams, v.id);
  for (const area of ['Tiruvarur', 'Chennai', 'Puducherry', 'Karaikal (Puducherry)', 'Nowhere']) {
    for (const grams of [0, 250, 1000, 1001, 2270, 4500, 9000]) {
      const o = { subtotal: 500, fulfilment: 'delivery', area, settings: site.settings, delivery: site.delivery, grams };
      assert.equal(gs.deliveryFeeFor({ ...o, settings: model.settings, delivery: gsDelivery }), deliveryFeeFor(o), `${area} ${grams} g`);
    }
  }
});

test('payment options follow fulfilment and COD limit', () => {
  assert.deepEqual(paymentOptions({ fulfilment: 'pickup', total: 50000, settings }), ['upi', 'shop']);
  assert.deepEqual(paymentOptions({ fulfilment: 'delivery', total: 10000, settings }), ['upi', 'cod']);
  assert.deepEqual(paymentOptions({ fulfilment: 'delivery', total: 10001, settings }), ['upi']);
});

test('Puducherry pincodes follow AllowPuducherry', () => {
  assert.equal(pincodeProblem('605001', { AllowPuducherry: true }), '');
  assert.match(pincodeProblem('609602', { AllowPuducherry: false }), /Tamil Nadu/);
  assert.equal(pincodeProblem('614713', { AllowPuducherry: false }), '');
  assert.notEqual(pincodeProblem('560001', settings), '');
});

test('customer validation cleans phone and requires address for delivery', () => {
  const ok = validateCustomer({ name: 'Ravi', phone: '+91 98765-43210', fulfilment: 'delivery', area: 'Town', pincode: '614713', address: '12 North Street', landmark: 'Temple' }, settings);
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.value.phone, '9876543210');
  const bad = validateCustomer({ name: 'R', phone: '12345', fulfilment: 'delivery' }, settings);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['address', 'area', 'landmark', 'name', 'phone', 'pincode']);
  const pickup = validateCustomer({ name: 'Ravi', phone: '9876543210', fulfilment: 'pickup', address: 'x' }, settings);
  assert.deepEqual(pickup.errors, {});
  assert.equal(pickup.value.address, '');
});

test('unit price per Legal Metrology', () => {
  assert.equal(unitPrice(5499, 2000, 'g'), '₹2,749.50/kg');
  assert.equal(unitPrice(899, 250, 'g'), '₹3.60/g');
  assert.equal(unitPrice(999, 60, 'softgels'), '₹16.65/softgel');
});

test('WhatsApp message carries every field', () => {
  const order = {
    id: 'ORD-1001',
    created: '2026-10-14T06:30:00Z',
    method: 'upi',
    lines: [{ brand: 'ON', name: 'Gold Standard', size: '2 kg', flavour: 'Chocolate', qty: 1, price: 5499, lineTotal: 5499 }],
    subtotal: 5499,
    deliveryFee: 0,
    total: 5499,
    customer: { name: 'Ravi', phone: '9876543210', fulfilment: 'delivery', area: 'Town', pincode: '614713', address: '12 North St', landmark: 'Temple', notes: 'Call first' },
  };
  const t = buildWhatsAppText(order, { name: 'oneMore' }, { utr: '412345678901' });
  for (const s of ['ORD-1001', 'ON – Gold Standard – 2 kg – Chocolate × 1', '₹5,499', 'Ravi', '9876543210', '12 North St', 'Temple', 'Call first', 'UTR: 412345678901', 'Pending']) {
    assert.ok(t.includes(s), `missing ${s}`);
  }
  assert.match(buildWhatsAppText(order, { name: 'oneMore' }, { notSaved: true }), /NOT SAVED/);
});

test('net quantity reads naturally', () => {
  assert.equal(formatNetQty(2000, 'g'), '2 kg');
  assert.equal(formatNetQty(2270, 'g'), '2.27 kg');
  assert.equal(formatNetQty(750, 'g'), '750 g');
  assert.equal(formatNetQty(60, 'capsules'), '60 capsules');
  assert.equal(formatNetQty(0, 'g'), '');
});

/* ---------- Rules moved from the Apps Script (used by the database store and the dashboard) ---------- */
import { mergeCartItems, priceCart, isCallFirst, itemsText, zonePincodeProblem, guardText } from '../src/shared/order.js';
import { variantsById, startOfTodayIST } from '../src/shared/catalog.js';
import { productChecks } from '../src/shared/checks.js';

const row = (o) => ({ ID: 'A-1', Brand: 'B', Name: 'Whey', Category: 'Whey Protein', Size: '1 kg', Price: 1000, MRP: 1200, Verified: true, Active: true, NetQty: 1000, Unit: 'g', Image: 'a.webp', ...o });
const catalogOf = (rows, s = seed('settings')) => normalizeCatalog({ products: rows, settings: s, delivery: seed('delivery') }, { today: '2026-12-08' });

test('mergeCartItems adds up the same ID and refuses bad lines', () => {
  assert.deepEqual(mergeCartItems([{ id: 'A', qty: 1 }, { id: 'B', qty: 2 }, { id: 'A', qty: '3' }]).items, [{ id: 'A', qty: 4 }, { id: 'B', qty: 2 }]);
  assert.equal(mergeCartItems([]).error, 'empty');
  assert.equal(mergeCartItems([{ id: 'A', qty: 0 }]).error, 'bad_qty');
  assert.equal(mergeCartItems([{ id: '', qty: 1 }]).error, 'bad_id');
});

test('priceCart re-prices from the catalogue and applies the order rules', () => {
  const cat = catalogOf([row(), row({ ID: 'A-2', Size: '2 kg', Price: 1900, MRP: 2400, NetQty: 2000 }), row({ ID: 'A-3', 'Out of stock': true }), row({ ID: 'A-4', Price: 'Ask' }), row({ ID: 'A-5', Active: false })]);
  const variants = variantsById(cat);
  const s = cat.settings; // seed settings: DeliveryFee 60, per extra kg 25, never free
  const customer = { fulfilment: 'delivery', area: 'Tiruvarur', pincode: '614713' };
  const ok = priceCart({ items: [{ id: 'A-1', qty: 2 }, { id: 'A-2', qty: 1 }], variants, customer, payment: 'upi', settings: s, delivery: cat.delivery });
  assert.equal(ok.ok, true);
  assert.equal(ok.subtotal, 3900);
  assert.equal(ok.grams, 4000);
  assert.equal(ok.deliveryFee, 40 + 15 * 3); // Tiruvarur: 40 first kg + 15 per extra kg
  assert.equal(ok.total, 3985);
  assert.equal(ok.lines[0].lineTotal, 2000);
  const p = (items, extra = {}) => priceCart({ items, variants, customer, payment: 'upi', settings: s, delivery: cat.delivery, ...extra });
  assert.deepEqual(p([{ id: 'NOPE', qty: 1 }, { id: 'A-4', qty: 1 }, { id: 'A-5', qty: 1 }]).details, ['NOPE', 'A-4', 'A-5']);
  assert.equal(p([{ id: 'A-1', qty: 11 }]).error, 'bad_request');
  assert.equal(p([{ id: 'A-3', qty: 1 }]).error, 'sold_out');
  assert.equal(p([{ id: 'A-1', qty: 1 }], { payment: 'shop' }).error, 'bad_request');
  assert.equal(p([{ id: 'A-1', qty: 1 }], { payment: 'cod', customer: { fulfilment: 'pickup' } }).error, 'bad_request');
  assert.equal(p([{ id: 'A-1', qty: 10 }], { payment: 'cod', settings: { ...s, CODMax: 5000 } }).details.payment, 'cod above CODMax');
  assert.equal(p([{ id: 'A-1', qty: 1 }], { payment: 'shop', customer: { fulfilment: 'pickup' } }).deliveryFee, 0);
});

test('call first, items text, zone pincodes and CSV guard', () => {
  const s = normalizeSettings({ CallFirstCODAbove: 3000 });
  assert.equal(isCallFirst({ payment: 'cod', total: 3001, settings: s, hasDelivered: false }), true);
  assert.equal(isCallFirst({ payment: 'cod', total: 3001, settings: s, hasDelivered: true }), false);
  assert.equal(isCallFirst({ payment: 'upi', total: 9999, settings: s, hasDelivered: false }), false);
  const t = itemsText([{ qty: 2, brand: 'ON', name: 'Gold', size: '2 kg', flavour: 'Choc', price: 5499 }], { callFirst: true, settings: s });
  assert.equal(t, '2 × ON Gold – 2 kg – Choc @ ₹5,499\nCALL FIRST – first pay-on-delivery order above ₹3,000');
  const delivery = [{ area: 'Tiruvarur', pincodes: ['614713'] }, { area: 'Chennai', pincodes: [] }];
  assert.equal(zonePincodeProblem({ fulfilment: 'delivery', area: 'Tiruvarur', pincode: '614713' }, delivery), '');
  assert.match(zonePincodeProblem({ fulfilment: 'delivery', area: 'Tiruvarur', pincode: '600001' }, delivery), /do not deliver/);
  assert.equal(zonePincodeProblem({ fulfilment: 'delivery', area: 'Chennai', pincode: '600001' }, delivery), '');
  assert.equal(zonePincodeProblem({ fulfilment: 'delivery', area: 'Elsewhere', pincode: '600001' }, delivery), '');
  assert.equal(guardText('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(guardText('Ravi'), 'Ravi');
  assert.equal(startOfTodayIST(new Date('2026-12-08T20:00:00Z')), Date.parse('2026-12-09T00:00:00+05:30'));
});

test('product checks say what is wrong with a row, like the old Check column', () => {
  const { checks, problemRows } = productChecks({
    products: [row(), row(), row({ ID: 'C', Price: 1300 }), row({ ID: 'D', Unit: 'kg', Image: '' }), row({ ID: 'E', Category: 'Cake' }), row({ ID: 'F G' })],
    info: [{ Group: 'b-whey' }],
    settings: {},
  });
  assert.equal(checks[0], '');
  assert.match(checks[1], /Duplicate ID \(same as row 2\)/);
  assert.match(checks[2], /above MRP/);
  assert.match(checks[3], /Unit must be one of/);
  assert.match(checks[3], /No image/);
  assert.match(checks[4], /Unknown category "Cake"/);
  assert.match(checks[5], /cannot be ordered/);
  assert.equal(problemRows, 5);
});

test('search data: delivery cost and time for Google match the checkout, returns link the policy page', async () => {
  const { etaDays, returnPolicyLd, shippingDetailsLd } = await import('../src/lib/merchant.js');
  assert.deepEqual(etaDays('One day'), [1, 1]);
  assert.deepEqual(etaDays('1–2 days'), [1, 2]);
  assert.deepEqual(etaDays('Same day'), [0, 0]);
  assert.equal(etaDays('We call you'), null);
  assert.equal(etaDays('None'), null); // "one" inside a word is not a number
  const settings = { DeliveryFee: 60, DeliveryFeePerExtraKg: 25, FreeDeliveryAbove: 0 };
  const delivery = [
    { area: 'Tiruvarur', fee: 40, extraKg: 15, eta: 'One day' },
    { area: 'Chennai', fee: null, extraKg: null, eta: '1–2 days' },
  ];
  // 2 kg tub: the dearest district (Chennai: 60 + 25) is what Google is told, never less than checkout.
  const ship = shippingDetailsLd({ price: 5000, grams: 2000, settings, delivery });
  assert.equal(ship.shippingRate.value, 85);
  assert.equal(ship.shippingRate.value, deliveryFeeFor({ subtotal: 5000, fulfilment: 'delivery', area: 'Chennai', settings, delivery, grams: 2000 }));
  assert.equal(ship.shippingRate.currency, 'INR');
  assert.equal(ship.shippingDestination.addressCountry, 'IN');
  assert.deepEqual([ship.deliveryTime.transitTime.minValue, ship.deliveryTime.transitTime.maxValue], [1, 2]);
  // Free delivery above the threshold.
  assert.equal(shippingDetailsLd({ price: 5000, grams: 2000, settings: { ...settings, FreeDeliveryAbove: 3000 }, delivery }).shippingRate.value, 0);
  // No delivery table: the Settings fee, and no delivery time.
  const plain = shippingDetailsLd({ price: 900, grams: 500, settings, delivery: [] });
  assert.equal(plain.shippingRate.value, 60);
  assert.equal(plain.deliveryTime, undefined);
  const policy = returnPolicyLd('https://example.com/shipping-returns/');
  assert.equal(policy.returnPolicyCategory, 'https://schema.org/MerchantReturnNotPermitted');
  assert.equal(policy.merchantReturnLink, 'https://example.com/shipping-returns/');
});
