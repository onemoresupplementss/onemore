// Delivery and returns facts for Google's product data ("merchant listings": price, delivery cost and
// returns shown in search results). Worked out from the same settings and delivery table the checkout
// uses, so Google never shows a lower delivery fee than a customer would pay.
import { deliveryFeeFor } from '../shared/order.js';

// Tamil Nadu pincodes start with 60–64 (Puducherry and Karaikal pincodes are inside this range too).
export const DELIVERY_REGION = {
  '@type': 'DefinedRegion',
  addressCountry: 'IN',
  postalCodeRange: { '@type': 'PostalCodeRangeSpecification', postalCodeBegin: '600000', postalCodeEnd: '643999' },
};

const WORDS = { same: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };

/** "One day" -> [1, 1], "1–2 days" -> [1, 2], "Same day" -> [0, 0]; null when there is no number in it. */
export function etaDays(eta) {
  const text = String(eta || '').toLowerCase();
  const nums = [...text.matchAll(/\b(?:\d+|same|one|two|three|four|five|six|seven)\b/g)].map((m) => (m[0] in WORDS ? WORDS[m[0]] : Number(m[0])));
  if (!nums.length) return null;
  return [Math.min(...nums), Math.max(...nums)];
}

/**
 * schema.org OfferShippingDetails for one item (one unit of a variant) delivered to Tamil Nadu.
 * The rate is the highest any delivery district pays for that weight (0 above the free-delivery
 * amount); the delivery time covers every district's "when" text. Null when no fee can be worked out.
 */
export function shippingDetailsLd({ price, grams, settings, delivery = [] }) {
  const areas = delivery.length ? delivery.map((d) => d.area) : [''];
  const fees = areas.map((area) => deliveryFeeFor({ subtotal: price, fulfilment: 'delivery', area, settings, delivery, grams }));
  const rate = Math.max(...fees);
  if (!Number.isFinite(rate)) return null;
  const out = {
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: rate, currency: 'INR' },
    shippingDestination: DELIVERY_REGION,
  };
  const days = delivery.map((d) => etaDays(d.eta)).filter(Boolean);
  if (days.length) {
    out.deliveryTime = {
      '@type': 'ShippingDeliveryTime',
      // Packed the same day, or the next day for orders after the cut-off time.
      handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: Math.min(...days.map((d) => d[0])), maxValue: Math.max(...days.map((d) => d[1])), unitCode: 'DAY' },
    };
  }
  return out;
}

/**
 * The returns policy (shipping-returns page): no change-of-mind returns, because supplements are
 * food; damaged, wrong or expired items are replaced or refunded (explained on the linked page).
 */
export function returnPolicyLd(policyUrl) {
  return {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: 'IN',
    returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
    merchantReturnLink: policyUrl,
  };
}
