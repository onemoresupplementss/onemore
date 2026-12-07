// The owner's emails, as plain text (same content the Apps Script used to send from Gmail).
// Built here and handed to the jobs Worker, which sends them through Cloudflare Email.
import { METHOD_LABELS, formatINR, formatDateIST } from '../../src/shared/order.js';

const dashLink = (siteUrl, hash) => `${String(siteUrl || '').replace(/\/$/, '')}/admin/#${hash}`;

/** order: adminOrder() shape. */
export function newOrderEmail(o, { siteUrl } = {}) {
  const c = o.customer;
  const out = [];
  out.push(`New order ${o.id} – ${formatINR(o.total)}`);
  if (o.callFirst) out.push('*** CALL FIRST: first pay-on-delivery order above the limit – confirm by phone before packing. ***');
  out.push('');
  for (const l of o.lines) out.push(`${l.qty} × ${[`${l.brand} ${l.name}`.trim(), l.size, l.flavour].filter(Boolean).join(' – ')} = ${formatINR(l.lineTotal)}`);
  out.push('');
  out.push(`Subtotal: ${formatINR(o.subtotal)}`);
  out.push(c.fulfilment === 'pickup' ? 'Delivery: store pickup' : `Delivery: ${o.deliveryFee ? formatINR(o.deliveryFee) : 'free'}`);
  out.push(`Total: ${formatINR(o.total)}`);
  out.push(`Payment: ${METHOD_LABELS[o.method] || o.method} – ${o.payment}${o.utr ? ` (UTR ${o.utr})` : ''}`);
  if (o.coupon) out.push(`Coupon: ${o.coupon}`);
  out.push('');
  out.push(`Customer: ${c.name}`);
  out.push(`Phone: ${c.phone}`);
  out.push(`Call: tel:+91${c.phone}`);
  out.push(`WhatsApp: https://wa.me/91${c.phone}`);
  if (c.fulfilment === 'pickup') out.push('Pickup from the shop');
  else {
    out.push(`District: ${c.area}${c.pincode ? ` – ${c.pincode}` : ''}`);
    out.push(`Address: ${c.address}`);
    if (c.landmark) out.push(`Landmark: ${c.landmark}`);
  }
  if (c.notes) out.push(`Notes: ${c.notes}`);
  out.push('');
  out.push(`Open in the dashboard: ${dashLink(siteUrl, `/orders/${o.id}`)}`);
  const subject = `New order ${o.id} · ${formatINR(o.total)} · ${METHOD_LABELS[o.method] || o.method}${o.callFirst ? ' · CALL FIRST' : ''}`;
  return { subject, text: out.join('\n') };
}

/** orders: adminOrder() shapes, all New + Pending for more than `hours`. */
export function staleReminderEmail(orders, { hours = 2, siteUrl } = {}) {
  const lines = [`These orders are still New and unpaid after ${hours} hours:`, ''];
  for (const o of orders) {
    lines.push(`${o.id} · ${formatDateIST(new Date(o.createdAt).toISOString())} · ${o.customer.name} · ${formatINR(o.total)} · ${METHOD_LABELS[o.method] || o.method}`);
    lines.push(`   Call tel:+91${o.customer.phone}   WhatsApp https://wa.me/91${o.customer.phone}`);
  }
  lines.push('');
  lines.push('Nothing was cancelled. Follow up, then set Status / Payment in the dashboard:');
  lines.push(dashLink(siteUrl, '/orders?view=pending'));
  const n = orders.length;
  return { subject: `${n} unpaid order${n > 1 ? 's' : ''} waiting over ${hours} h`, text: lines.join('\n') };
}

export function upiChangedEmail({ before, after, by, valid, siteUrl }) {
  const lines = [
    'The UPI details customers pay to were changed in the dashboard (Payment).',
    '',
    `Before: ${before || '(not set)'}`,
    `Now:    ${after}`,
    `By:     ${by || 'not known'}`,
    `When:   ${formatDateIST(new Date().toISOString())}`,
    '',
    valid ? 'New UPI orders will show this UPI ID.' : 'This is not a valid UPI ID, so the order page falls back to upiId in shop.config.json.',
    '',
    'If you did not make this change: fix it in the dashboard now, check the Users page for people you do not know, and change your Google password.',
    dashLink(siteUrl, '/settings'),
  ];
  return { subject: 'oneMore: UPI details changed', text: lines.join('\n') };
}

export function testEmail({ by, siteUrl }) {
  return {
    subject: 'oneMore: test email',
    text: [`This is a test email from the oneMore dashboard, sent by ${by}.`, '', 'If you can read this, order alerts will reach this address.', dashLink(siteUrl, '/health')].join('\n'),
  };
}

/** Everyone who should get order emails: AlertEmail (comma-separated) plus users who opted in. */
export async function orderAlertRecipients(db, settings) {
  const list = String(settings.AlertEmail || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
  const { results } = await db.prepare('SELECT email FROM users WHERE active = 1 AND notify_orders = 1').all();
  for (const r of results) list.push(String(r.email).toLowerCase());
  return [...new Set(list)];
}

/**
 * Sends through the jobs Worker (service binding JOBS). Never throws: email must never stop an order.
 * Returns { ok, skipped?, message? }.
 */
export async function sendEmail(env, { to, subject, text }) {
  const recipients = (Array.isArray(to) ? to : [to]).filter(Boolean);
  if (!recipients.length) return { ok: true, skipped: true, message: 'No email address set.' };
  if (!env.JOBS) return { ok: false, message: 'The jobs Worker (JOBS binding) is not connected.' };
  try {
    return await env.JOBS.send({ to: recipients, subject, text });
  } catch (err) {
    return { ok: false, message: String(err?.message || err) };
  }
}
