// One order: call / WhatsApp the customer, status, payment (owner), details, items, supplier, notes, history.
import { useEffect, useState } from 'preact/hooks';
import { PAYMENT_STATES, STATUSES, lineLabel, round2 } from '../shared/order.js';
import { api } from './api.js';
import { href } from './router.js';
import { Badge, Btn, Chips, ErrorBox, Field, Input, Loading, Modal, PageHead, Section, Select, TextArea, money, notify, paymentTone, statusTone, useAction, useLoad, when } from './ui.jsx';

const ACTION_LABELS = {
  order_changed: 'changed',
  order_added: 'added the order',
  supplier_update: 'supplier update',
  payment_ref: 'customer sent UTR',
};

export default function OrderDetail({ id, user }) {
  const owner = user.role === 'owner';
  const { data, error, loading, reload, setData } = useLoad(() => api(`orders/${encodeURIComponent(id)}`), [id]);
  const [run, busy] = useAction();
  const [editCustomer, setEditCustomer] = useState(false);
  const [editItems, setEditItems] = useState(false);
  const [conflict, setConflict] = useState(false);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  const { order: o, suppliers, others, history } = data;
  const c = o.customer;

  const save = (changes, ok = 'Saved.') =>
    run(async () => {
      try {
        const d = await api(`orders/${encodeURIComponent(o.id)}`, { method: 'PATCH', body: { version: o.version, changes } });
        setData((prev) => ({ ...prev, order: d.order }));
        setConflict(false);
        notify(ok);
        reload();
        return true;
      } catch (err) {
        if (err.status === 409) setConflict(true);
        throw err;
      }
    });

  const phone = c.phone ? `+91${c.phone}` : '';
  const wa = c.phone ? `https://wa.me/91${c.phone}?text=${encodeURIComponent(`Hi ${c.name || ''}, this is oneMore about your order ${o.id}.`)}` : '';

  return (
    <div class="grid grid-cols-1 gap-4">
      <PageHead
        back={href('/orders')}
        title={o.id}
        sub={`${when(o.createdAt)} · ${o.methodLabel}${o.createdBy ? ` · added by ${o.createdBy}` : ''}${o.source && o.source !== 'direct' ? ` · from ${o.source}` : ''}`}
        actions={
          <>
            {phone && (
              <a class="btn btn-ghost" href={`tel:${phone}`}>
                Call
              </a>
            )}
            {wa && (
              <a class="btn btn-wa" href={wa} target="_blank" rel="noopener">
                WhatsApp
              </a>
            )}
          </>
        }
      />
      {conflict && (
        <div class="card flex flex-wrap items-center justify-between gap-3 border-warn/60 p-3 text-sm text-warn">
          Someone else changed this order a moment ago.
          <Btn small onClick={() => (setConflict(false), reload())}>
            Reload
          </Btn>
        </div>
      )}
      <div class="flex flex-wrap gap-1.5">
        <Badge tone={statusTone(o.status)}>{o.status}</Badge>
        <Badge tone={paymentTone(o.payment)}>{o.payment}</Badge>
        {o.callFirst && <Badge tone="warn">CALL FIRST – confirm on the phone before packing</Badge>}
      </div>

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Status">
          <Chips label="Order status" value={o.status} options={STATUSES} disabled={busy} onChange={(s) => (s !== 'Cancelled' || confirm(`Cancel ${o.id}?${o.sendToSupplier ? ' The supplier will see CANCELLED – do not ship.' : ''}`)) && save({ status: s }, `Marked ${s}.`)} />
          <div class="mt-4">
            <p class="label">Payment</p>
            {owner ? (
              <Chips label="Payment status" value={o.payment} options={PAYMENT_STATES} disabled={busy} onChange={(p) => save({ payment: p }, `Payment: ${p}.`)} />
            ) : (
              <p class="text-sm text-muted">{o.payment} (only the owner changes payment)</p>
            )}
            {o.utr && (
              <p class="mt-3 text-sm">
                Customer's UTR: <b class="font-mono">{o.utr}</b>
                {o.utrFlag && <span class="ml-2 text-danger">{o.utrFlag}</span>}
              </p>
            )}
            {o.method === 'upi' && o.payment === 'Pending' && <p class="mt-2 text-xs text-muted">Check that {money(o.total)} arrived in the bank app (match the UTR) before marking Paid.</p>}
            {owner && o.payUpiId && <p class="mt-2 text-xs text-muted">Customer was shown UPI ID {o.payUpiId}.</p>}
          </div>
        </Section>

        <Section
          title="Customer"
          actions={
            !editCustomer && (
              <Btn small onClick={() => setEditCustomer(true)}>
                Edit
              </Btn>
            )
          }
        >
          {editCustomer ? (
            <CustomerForm c={c} busy={busy} onCancel={() => setEditCustomer(false)} onSave={async (ch) => (await save(ch)) && setEditCustomer(false)} />
          ) : (
            <dl class="grid grid-cols-1 gap-1 text-sm">
              <Row k="Name" v={c.name} />
              <Row k="Phone" v={c.phone} />
              <Row k="How" v={c.fulfilment === 'pickup' ? 'Store pickup' : 'Home delivery'} />
              {c.fulfilment !== 'pickup' && (
                <>
                  <Row k="Address" v={c.address} />
                  <Row k="Landmark" v={c.landmark} />
                  <Row k="Area" v={[c.area, c.pincode].filter(Boolean).join(' – ')} />
                </>
              )}
              {c.notes && <Row k="Notes" v={c.notes} />}
            </dl>
          )}
        </Section>
      </div>

      <Section
        title="Items"
        actions={
          owner &&
          !editItems && (
            <Btn small onClick={() => setEditItems(true)}>
              Edit items
            </Btn>
          )
        }
      >
        {editItems ? (
          <ItemsForm o={o} busy={busy} onCancel={() => setEditItems(false)} onSave={async (ch) => (await save(ch, 'Items and total saved.')) && setEditItems(false)} />
        ) : (
          <>
            {o.lines.length ? (
              <ul class="divide-y divide-line text-sm">
                {o.lines.map((l, i) => (
                  <li key={i} class="flex justify-between gap-3 py-2">
                    <span>
                      <b>{l.qty} ×</b> {lineLabel(l)}
                      <span class="block text-xs text-muted">
                        {money(l.price)} each{l.id ? ` · ${l.id}` : ''}
                      </span>
                    </span>
                    <span class="shrink-0 font-semibold">{money(l.lineTotal)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p class="whitespace-pre-line text-sm">{o.itemsText || '–'}</p>
            )}
            <dl class="mt-3 grid gap-1 border-t border-line pt-3 text-sm">
              <Row k="Items" v={money(o.subtotal)} />
              <Row k="Delivery" v={o.deliveryFee ? money(o.deliveryFee) : 'Free'} />
              <Row k="Total" v={<b class="text-base">{money(o.total)}</b>} />
            </dl>
            {o.coupon && <p class="mt-2 text-xs text-muted">Coupon: {o.coupon}</p>}
          </>
        )}
      </Section>

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SupplierBox o={o} suppliers={suppliers} busy={busy} save={save} />
        <NoteBox o={o} busy={busy} save={save} />
      </div>

      {others.length > 0 && (
        <Section title={`Other orders from ${c.phone}`}>
          <ul class="grid grid-cols-1 gap-1 text-sm">
            {others.map((x) => (
              <li key={x.id}>
                <a class="flex flex-wrap justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2" href={href(`/orders/${encodeURIComponent(x.id)}`)}>
                  <span>
                    <b>{x.id}</b> <span class="text-muted">{when(x.created_at)}</span>
                  </span>
                  <span class="flex gap-1.5">
                    <Badge tone={statusTone(x.status)}>{x.status}</Badge>
                    <Badge tone={paymentTone(x.payment)}>{x.payment}</Badge>
                    <span class="font-semibold">{money(x.total)}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {history.length > 0 && (
        <Section title="History">
          <ul class="grid grid-cols-1 gap-2 text-sm">
            {history.map((h, i) => (
              <li key={i} class="border-l-2 border-line pl-3">
                <span class="text-muted">{when(h.at)}</span> · <b>{h.user_email || 'website'}</b> {ACTION_LABELS[h.action] || h.action}
                <HistoryDetail detail={h.detail} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

function Row({ k, v }) {
  return (
    <div class="flex gap-3">
      <dt class="w-20 shrink-0 text-muted">{k}</dt>
      <dd class="min-w-0 flex-1 break-words">{v || '–'}</dd>
    </div>
  );
}

const SHOWN = { status: 'Status', payment: 'Payment', name: 'Name', phone: 'Phone', address: 'Address', landmark: 'Landmark', area: 'Area', pincode: 'Pincode', notes: 'Notes', owner_note: 'Shop note', total: 'Total', delivery_fee: 'Delivery', send_to_supplier: 'Send to supplier', shipped: 'Shipped', note: 'Tracking note' };

function HistoryDetail({ detail }) {
  let d = {};
  try {
    d = typeof detail === 'string' ? JSON.parse(detail) : detail || {};
  } catch {
    return null;
  }
  const parts = Object.entries(d)
    .filter(([k]) => SHOWN[k])
    .map(([k, v]) => {
      const val = Array.isArray(v) ? `${fmt(v[0])} → ${fmt(v[1])}` : fmt(v);
      return `${SHOWN[k]}: ${val}`;
    });
  return parts.length ? <span class="block text-xs text-muted">{parts.join(' · ')}</span> : null;
}

const fmt = (v) => (v === null || v === undefined || v === '' ? '–' : v === true ? 'yes' : v === false ? 'no' : String(v));

function CustomerForm({ c, busy, onSave, onCancel }) {
  const [f, setF] = useState({ ...c });
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const submit = (e) => {
    e.preventDefault();
    const changes = {};
    for (const k of ['name', 'phone', 'address', 'landmark', 'area', 'pincode', 'notes']) if ((f[k] ?? '') !== (c[k] ?? '')) changes[k] = f[k];
    if (!Object.keys(changes).length) return onCancel();
    onSave(changes);
  };
  return (
    <form class="grid grid-cols-1 gap-3" onSubmit={submit}>
      <Field label="Name">
        <Input value={f.name} onInput={set('name')} autocomplete="off" />
      </Field>
      <Field label="Phone">
        <Input value={f.phone} onInput={set('phone')} inputMode="numeric" autocomplete="off" />
      </Field>
      {c.fulfilment !== 'pickup' && (
        <>
          <Field label="Address">
            <TextArea value={f.address} onInput={set('address')} rows={2} />
          </Field>
          <Field label="Landmark">
            <Input value={f.landmark} onInput={set('landmark')} />
          </Field>
          <div class="grid grid-cols-2 gap-3">
            <Field label="Area">
              <Input value={f.area} onInput={set('area')} />
            </Field>
            <Field label="Pincode">
              <Input value={f.pincode} onInput={set('pincode')} inputMode="numeric" maxLength={6} />
            </Field>
          </div>
        </>
      )}
      <Field label="Customer's notes">
        <TextArea value={f.notes} onInput={set('notes')} rows={2} />
      </Field>
      <div class="flex gap-2">
        <Btn type="submit" kind="lime" busy={busy}>
          Save
        </Btn>
        <Btn onClick={onCancel}>Cancel</Btn>
      </div>
    </form>
  );
}

function ItemsForm({ o, busy, onSave, onCancel }) {
  const [lines, setLines] = useState(o.lines.map((l) => ({ ...l, qty: String(l.qty), price: String(l.price) })));
  const [fee, setFee] = useState(String(o.deliveryFee ?? 0));
  const set = (i, k) => (v) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  const subtotal = round2(lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.price) || 0), 0));
  if (!o.lines.length) return <p class="text-sm text-muted">This order was typed into the sheet without item details, so its items cannot be edited here.</p>;
  const submit = (e) => {
    e.preventDefault();
    if (!lines.length) return notify('An order needs at least one item. Cancel the order instead.', 'bad');
    onSave({ lines: lines.map((l) => ({ ...l, qty: Number(l.qty), price: Number(l.price) })), deliveryFee: Number(fee) });
  };
  return (
    <form class="grid grid-cols-1 gap-3" onSubmit={submit}>
      {lines.map((l, i) => (
        <div key={i} class="rounded-lg border border-line p-3">
          <p class="text-sm font-semibold">{lineLabel(l)}</p>
          <div class="mt-2 flex items-end gap-2">
            <Field label="Qty" class="w-20">
              <Input value={l.qty} onInput={set(i, 'qty')} inputMode="numeric" />
            </Field>
            <Field label="Price each (₹)" class="flex-1">
              <Input value={l.price} onInput={set(i, 'price')} inputMode="decimal" />
            </Field>
            <Btn kind="danger" small onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label={`Remove ${lineLabel(l)}`}>
              Remove
            </Btn>
          </div>
        </div>
      ))}
      <Field label="Delivery fee (₹)" hint="The total is worked out again from the items and this fee.">
        <Input value={fee} onInput={setFee} inputMode="decimal" />
      </Field>
      <p class="text-sm">
        New total: <b>{money(round2(subtotal + (Number(fee) || 0)))}</b> <span class="text-muted">(was {money(o.total)})</span>
      </p>
      <div class="flex gap-2">
        <Btn type="submit" kind="lime" busy={busy}>
          Save items
        </Btn>
        <Btn onClick={onCancel}>Cancel</Btn>
      </div>
    </form>
  );
}

function SupplierBox({ o, suppliers, busy, save }) {
  const active = suppliers.filter((s) => s.active);
  const [pick, setPick] = useState(o.supplierId || active[0]?.id || '');
  const [open, setOpen] = useState(false);
  useEffect(() => setPick(o.supplierId || active[0]?.id || ''), [o.supplierId]);
  const name = suppliers.find((s) => s.id === o.supplierId)?.name || 'the supplier';
  return (
    <Section title="Supplier">
      {o.sendToSupplier ? (
        <>
          <p class="text-sm">
            Sent to <b>{name}</b> {o.sentToSupplierAt && <span class="text-muted">on {when(o.sentToSupplierAt)}</span>}
          </p>
          <p class="mt-1 text-sm">{o.supplierShippedAt ? <span class="text-ok">Shipped {when(o.supplierShippedAt)}</span> : <span class="text-muted">Not shipped yet</span>}</p>
          {o.supplierNote && <p class="mt-1 text-sm">Tracking: {o.supplierNote}</p>}
          {o.status === 'Cancelled' && <p class="mt-1 text-sm text-danger">The supplier sees CANCELLED – do not ship.</p>}
          <Btn small class="mt-3" busy={busy} onClick={() => confirm('Take this order back from the supplier? They will see CANCELLED – do not ship.') && save({ sendToSupplier: false }, 'Taken back from the supplier.')}>
            Take back from supplier
          </Btn>
        </>
      ) : !active.length ? (
        <p class="text-sm text-muted">No supplier yet. The owner adds suppliers on the Users page.</p>
      ) : (
        <>
          <p class="mb-3 text-sm text-muted">{o.sentToSupplierAt ? `${name} has it marked CANCELLED – do not ship.` : 'The supplier sees the name, phone, address and items only – no prices or payment.'}</p>
          {active.length > 1 && !o.sentToSupplierAt && (
            <Field label="Supplier" class="mb-3">
              <Select value={String(pick)} onChange={setPick} options={active.map((s) => [String(s.id), s.name])} />
            </Field>
          )}
          <Btn kind="lime" busy={busy} onClick={() => setOpen(true)}>
            Send to supplier
          </Btn>
          <Modal open={open} onClose={() => setOpen(false)} title="Send to supplier?">
            <p class="mb-4 text-sm">
              {o.id} for {o.customer.name} goes on {active.find((s) => String(s.id) === String(pick))?.name || name}'s list to ship.
              {o.payment !== 'Paid' && o.method === 'upi' && <b class="mt-2 block text-warn">The payment is still {o.payment}.</b>}
            </p>
            <div class="flex gap-2">
              <Btn kind="lime" busy={busy} onClick={async () => (await save({ sendToSupplier: true, supplierId: Number(pick) || undefined }, 'Sent to the supplier.')) && setOpen(false)}>
                Send
              </Btn>
              <Btn onClick={() => setOpen(false)}>Cancel</Btn>
            </div>
          </Modal>
        </>
      )}
    </Section>
  );
}

function NoteBox({ o, busy, save }) {
  const [note, setNote] = useState(o.ownerNote || '');
  useEffect(() => setNote(o.ownerNote || ''), [o.ownerNote]);
  const dirty = note !== (o.ownerNote || '');
  return (
    <Section title="Shop note">
      <TextArea value={note} onInput={setNote} rows={3} placeholder="Only the shop sees this (not the customer or supplier)." aria-label="Shop note" />
      {dirty && (
        <Btn small kind="lime" class="mt-2" busy={busy} onClick={() => save({ ownerNote: note }, 'Note saved.')}>
          Save note
        </Btn>
      )}
    </Section>
  );
}
