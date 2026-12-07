/**
 * exportAll - everything the dashboard's database needs from the Orders file, for the one-time move
 * (scripts/import-sheets.mjs in the website project). Read-only: nothing in any sheet changes.
 * Called with the same API_KEY as the website: { action: 'exportAll', key }.
 *
 * Answer: { ok, orders, payment, priceLog, orderSeq, supplierOrderIds, exportedAt }
 *   orders            every Orders-tab row as { header: value }; dates as ISO text; the Order ID cell's
 *                     note (the "stale – reminded" marks) as _note, the sheet row number as _row
 *   payment           the Payment tab: { UpiId, UpiName } exactly as typed
 *   priceLog          the Products file's "Price log" tab as { Date, ID, Price, MRP }
 *   orderSeq          ORDER_SEQ (last order number handed out), so numbers continue without a gap or repeat
 *   supplierOrderIds  order IDs on the supplier file (orders sent to the supplier at some point)
 */
function actionExportAll_() {
  const sheet = ordersSheet_();
  const values = sheet.getDataRange().getValues();
  const header = (values[0] || []).map((h) => text(h));
  const idCol = findCol(values[0] || [], ['Order ID']);
  const notes = values.length > 1 && idCol >= 0 ? sheet.getRange(2, idCol + 1, values.length - 1, 1).getNotes() : [];
  const orders = [];
  for (let r = 1; r < values.length; r++) {
    const o = {};
    header.forEach((h, c) => {
      if (h) o[h] = exportValue_(values[r][c]);
    });
    if (idCol < 0 || !text(values[r][idCol])) continue;
    o._note = notes[r - 1] ? String(notes[r - 1][0] || '') : '';
    o._row = r + 1;
    orders.push(o);
  }

  const pay = paymentDetails_();

  let priceLog = [];
  if (prop_('PRODUCTS_SHEET_ID')) {
    const log = findSheet_(productsSpreadsheet_(), 'Price log');
    if (log) {
      priceLog = rowsAsObjects_(log.getDataRange().getValues()).map((row) => {
        const out = {};
        Object.keys(row).forEach((k) => (out[k] = exportValue_(row[k])));
        return out;
      });
    }
  }

  const supplierOrderIds = [];
  const sid = prop_('SUPPLIER_SHEET_ID');
  if (sid) {
    const s = findSheet_(SpreadsheetApp.openById(sid), SUPPLIER_TAB);
    if (s) {
      const v = s.getDataRange().getValues();
      for (let r = 1; r < v.length; r++) {
        const oid = unguardText(text(v[r][0]));
        if (oid) supplierOrderIds.push(oid);
      }
    }
  }

  return {
    ok: true,
    orders: orders,
    payment: { UpiId: pay.rawId, UpiName: pay.rawName },
    priceLog: priceLog,
    orderSeq: Number(prop_('ORDER_SEQ')) || 0,
    supplierOrderIds: supplierOrderIds,
    exportedAt: new Date().toISOString(),
  };
}

function exportValue_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : v.toISOString();
  return v;
}
