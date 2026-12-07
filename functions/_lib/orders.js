// How an order row from the database is shown to each audience.
import { CALL_FIRST_MARK, METHOD_LABELS, lineLabel } from '../../src/shared/order.js';

export function parseLines(row) {
  try {
    const lines = JSON.parse(row.lines_json || '[]');
    return Array.isArray(lines) ? lines : [];
  } catch {
    return [];
  }
}

/**
 * The answer the website gives the customer (same shape the Apps Script gave).
 * A repeat of the same order always says New / Pending, exactly like the first answer.
 */
export function customerOrder(row) {
  const order = {
    id: row.id,
    created: new Date(row.created_at).toISOString(),
    status: 'New',
    payment: 'Pending',
    method: row.method,
    lines: parseLines(row),
    subtotal: row.subtotal,
    deliveryFee: row.delivery_fee,
    total: row.total,
    customer: {
      name: row.name,
      phone: row.phone,
      fulfilment: row.fulfilment,
      area: row.area,
      pincode: row.pincode,
      address: row.address,
      landmark: row.landmark,
      notes: row.notes,
    },
    callFirst: !!row.call_first,
  };
  if (row.method === 'upi' && row.pay_upi_id) order.pay = { upiId: row.pay_upi_id, upiName: row.pay_upi_name };
  return order;
}

/** For the dashboard (owner and order staff). */
export function adminOrder(row) {
  return {
    id: row.id,
    seq: row.seq,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: row.status,
    payment: row.payment,
    method: row.method,
    methodLabel: METHOD_LABELS[row.method] || row.method,
    subtotal: row.subtotal,
    deliveryFee: row.delivery_fee,
    total: row.total,
    customer: {
      name: row.name,
      phone: row.phone,
      fulfilment: row.fulfilment,
      area: row.area,
      pincode: row.pincode,
      address: row.address,
      landmark: row.landmark,
      notes: row.notes,
    },
    lines: parseLines(row),
    itemsText: row.items_text,
    callFirst: !!row.call_first || row.items_text.includes(CALL_FIRST_MARK),
    utr: row.utr,
    utrFlag: row.utr_flag,
    source: row.source,
    coupon: row.coupon,
    createdBy: row.created_by,
    payUpiId: row.pay_upi_id,
    sendToSupplier: !!row.send_to_supplier,
    supplierId: row.supplier_id,
    sentToSupplierAt: row.sent_to_supplier_at,
    supplierShippedAt: row.supplier_shipped_at,
    supplierNote: row.supplier_note,
    ownerNote: row.owner_note,
    remindedAt: row.reminded_at,
    version: row.version,
  };
}

/** True when the supplier should ship it; false = they see "CANCELLED – do not ship". */
export function supplierShouldShip(row) {
  return !!row.send_to_supplier && row.status !== 'Cancelled';
}

/**
 * What the supplier sees: delivery details only. Never prices, totals, payment, method, UTR or notes
 * the shop keeps for itself. (Only these keys - tests check nothing else ever appears.)
 */
export function supplierOrder(row) {
  const pickup = row.fulfilment === 'pickup';
  return {
    id: row.id,
    date: row.created_at,
    ship: supplierShouldShip(row),
    items: parseLines(row).map((l) => `${l.qty} × ${lineLabel(l)}`),
    name: row.name,
    phone: row.phone,
    address: pickup ? 'Store pickup – send to the shop' : row.address,
    landmark: pickup ? '' : row.landmark,
    area: pickup ? '' : row.area,
    pincode: pickup ? '' : row.pincode,
    notes: row.notes,
    shipped: !!row.supplier_shipped_at,
    shippedAt: row.supplier_shipped_at,
    trackingNote: row.supplier_note,
  };
}

export const SUPPLIER_ORDER_KEYS = ['id', 'date', 'ship', 'items', 'name', 'phone', 'address', 'landmark', 'area', 'pincode', 'notes', 'shipped', 'shippedAt', 'trackingNote'];
