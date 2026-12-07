// Add an order that came in on WhatsApp, by phone or at the counter. Same price and stock rules as the
// website (the server works out the prices and total); allowed even while online orders are Closed.
import { useMemo, useState } from 'preact/hooks';
import { deliveryFeeFor, lineLabel, round2 } from '../shared/order.js';
import { api } from './api.js';
import { go, href } from './router.js';
import { Btn, Chips, ErrorBox, Field, Input, Loading, PageHead, Section, Select, TextArea, money, notify, useAction, useLoad } from './ui.jsx';

const SOURCES = [
  ['direct', 'WhatsApp / phone'],
  ['shop', 'At the shop'],
  ['ig', 'Instagram'],
  ['gbp', 'Google'],
  ['bag', 'QR on a bag'],
];

export default function NewOrder() {
  const { data, error, loading, reload } = useLoad(() => api('order-items'), []);
  const [q, setQ] = useState('');
  const [cart, setCart] = useState([]); // [{ id, qty }]
  const [c, setC] = useState({ name: '', phone: '', fulfilment: 'delivery', area: '', pincode: '', address: '', landmark: '', notes: '' });
  const [payment, setPayment] = useState('upi');
  const [source, setSource] = useState('direct');
  const [problem, setProblem] = useState(null);
  const [run, busy] = useAction();

  const items = data?.items || [];
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const matches = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return items.filter((i) => words.every((w) => `${i.id} ${i.brand} ${i.name} ${i.size} ${i.flavour}`.toLowerCase().includes(w))).slice(0, 30);
  }, [q, items]);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  const { settings, delivery } = data;

  const set = (k) => (v) => setC((x) => ({ ...x, [k]: v }));
  const add = (id) => {
    setCart((cs) => (cs.some((l) => l.id === id) ? cs.map((l) => (l.id === id ? { ...l, qty: l.qty + 1 } : l)) : [...cs, { id, qty: 1 }]));
    setQ('');
  };
  const qty = (id, n) => setCart((cs) => (n <= 0 ? cs.filter((l) => l.id !== id) : cs.map((l) => (l.id === id ? { ...l, qty: n } : l))));

  const lines = cart.map((l) => ({ ...byId.get(l.id), qty: l.qty })).filter((l) => l.id);
  const subtotal = round2(lines.reduce((s, l) => s + l.price * l.qty, 0));
  const grams = lines.reduce((s, l) => s + (l.grams || 0) * l.qty, 0);
  const fee = lines.length ? deliveryFeeFor({ subtotal, fulfilment: c.fulfilment, area: c.area, settings, delivery, grams }) : 0;
  const pays = [['upi', 'UPI'], ...(c.fulfilment === 'pickup' ? [['shop', 'Pay at shop']] : [['cod', 'Pay on delivery']])];
  const pay = pays.some(([p]) => p === payment) ? payment : 'upi';

  const submit = (e) => {
    e.preventDefault();
    setProblem(null);
    if (!lines.length) return notify('Add at least one item.', 'bad');
    run(async () => {
      try {
        const out = await api('orders', { method: 'POST', body: { items: cart, customer: c, payment: pay, source } });
        notify(`${out.id} added.`);
        go(`/orders/${encodeURIComponent(out.id)}`);
      } catch (err) {
        setProblem(err);
        throw err;
      }
    });
  };

  return (
    <form class="grid grid-cols-1 gap-4" onSubmit={submit}>
      <PageHead back={href('/orders')} title="Add order" sub="For orders that came in on WhatsApp, by phone or at the counter. Prices come from the product list." />

      <Section title="Items">
        <Input type="search" value={q} onInput={setQ} placeholder="Search product, brand, size or flavour" aria-label="Search products" />
        {matches.length > 0 && (
          <ul class="mt-2 max-h-72 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {matches.map((i) => (
              <li key={i.id}>
                <button type="button" class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-surface-2 disabled:opacity-50" disabled={i.soldOut} onClick={() => add(i.id)}>
                  <span class="text-sm">
                    {lineLabel(i)}
                    {i.soldOut && <span class="ml-2 text-danger">out of stock</span>}
                  </span>
                  <span class="shrink-0 font-semibold">{money(i.price)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {q && !matches.length && <p class="mt-2 text-sm text-muted">Nothing on sale matches. (Hidden and "Ask" products can't be ordered – set a price first.)</p>}
        {lines.length > 0 && (
          <ul class="mt-4 divide-y divide-line">
            {lines.map((l) => (
              <li key={l.id} class="flex items-center gap-3 py-2">
                <span class="min-w-0 flex-1 text-sm">
                  {lineLabel(l)}
                  <span class="block text-xs text-muted">{money(l.price)} each</span>
                </span>
                <span class="flex items-center gap-1">
                  <Btn small onClick={() => qty(l.id, l.qty - 1)} aria-label="One less">
                    −
                  </Btn>
                  <span class="w-8 text-center font-bold">{l.qty}</span>
                  <Btn small onClick={() => qty(l.id, l.qty + 1)} aria-label="One more">
                    +
                  </Btn>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Customer">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Name">
            <Input value={c.name} onInput={set('name')} autocomplete="off" required />
          </Field>
          <Field label="Mobile number">
            <Input value={c.phone} onInput={set('phone')} inputMode="numeric" autocomplete="off" required />
          </Field>
        </div>
        <div class="mt-3">
          <Chips
            label="Delivery or pickup"
            value={c.fulfilment}
            onChange={set('fulfilment')}
            options={[
              ['delivery', 'Home delivery'],
              ...(settings.PickupEnabled ? [['pickup', 'Store pickup']] : []),
            ]}
          />
        </div>
        {c.fulfilment === 'delivery' && (
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="District / area">
              <Select value={c.area} onChange={set('area')} options={[['', 'Choose…'], ...delivery.map((d) => [d.area, d.area])]} />
            </Field>
            <Field label="Pincode">
              <Input value={c.pincode} onInput={set('pincode')} inputMode="numeric" maxLength={6} />
            </Field>
            <Field label="Address" class="sm:col-span-2">
              <TextArea value={c.address} onInput={set('address')} rows={2} />
            </Field>
            <Field label="Landmark" class="sm:col-span-2">
              <Input value={c.landmark} onInput={set('landmark')} />
            </Field>
          </div>
        )}
        <Field label="Notes" class="mt-3">
          <TextArea value={c.notes} onInput={set('notes')} rows={2} />
        </Field>
      </Section>

      <Section title="Payment">
        <Chips label="Payment method" value={pay} onChange={setPayment} options={pays} />
        <Field label="Where the order came from" class="mt-3 max-w-xs">
          <Select value={source} onChange={setSource} options={SOURCES} />
        </Field>
        <dl class="mt-4 grid gap-1 text-sm">
          <div class="flex justify-between">
            <dt class="text-muted">Items</dt>
            <dd>{money(subtotal)}</dd>
          </div>
          <div class="flex justify-between">
            <dt class="text-muted">Delivery</dt>
            <dd>{fee ? money(fee) : 'Free'}</dd>
          </div>
          <div class="flex justify-between text-base font-black">
            <dt>Total</dt>
            <dd>{money(subtotal + fee)}</dd>
          </div>
        </dl>
        <p class="mt-2 text-xs text-muted">The final total is worked out by the server with the same rules as the website.</p>
      </Section>

      <ErrorBox error={problem} />
      <div class="flex gap-2">
        <Btn type="submit" kind="lime" busy={busy}>
          Add order
        </Btn>
        <a class="btn btn-ghost" href={href('/orders')}>
          Cancel
        </a>
      </div>
    </form>
  );
}
