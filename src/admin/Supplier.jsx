// The supplier's own page: orders the shop sent them, delivery details only. They mark each one
// shipped with a tracking note; the shop sees it on the order at once. Replaces the supplier sheet.
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, rev, useSignal } from './api.js';
import { Badge, Btn, Chips, Empty, ErrorBox, Input, Loading, PageHead, notify, useAction, useLoad, when } from './ui.jsx';

export default function Supplier() {
  const { data, error, loading, reload, setData } = useLoad(() => api('supplier/orders'), []);
  const [view, setView] = useState('todo');
  const r = useSignal(rev);
  const last = useRef(null);
  useEffect(() => {
    if (!r) return;
    if (last.current !== null && r.ordersRev !== last.current) reload();
    last.current = r.ordersRev;
  }, [r?.ordersRev]);

  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  const todo = data.orders.filter((o) => o.ship && !o.shipped);
  const list = view === 'todo' ? todo : view === 'shipped' ? data.orders.filter((o) => o.shipped) : data.orders.filter((o) => !o.ship);
  const replace = (o) => setData((d) => ({ ...d, orders: d.orders.map((x) => (x.id === o.id ? o : x)) }));

  return (
    <div>
      <PageHead title="Orders to ship" sub={data.supplier ? `For ${data.supplier}` : ''} actions={<Btn onClick={reload}>Refresh</Btn>} />
      <div class="mb-4">
        <Chips
          label="Show"
          value={view}
          onChange={setView}
          options={[
            ['todo', `To ship (${todo.length})`],
            ['shipped', 'Shipped'],
            ['cancelled', 'Cancelled'],
          ]}
        />
      </div>
      {!list.length ? (
        <Empty>{view === 'todo' ? 'Nothing to ship right now.' : 'Nothing here.'}</Empty>
      ) : (
        <ul class="grid grid-cols-1 gap-3">
          {list.map((o) => (
            <li key={o.id}>
              <SupplierCard o={o} onSaved={replace} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SupplierCard({ o, onSaved }) {
  const [note, setNote] = useState(o.trackingNote || '');
  const [run, busy] = useAction();
  useEffect(() => setNote(o.trackingNote || ''), [o.trackingNote]);
  const save = (body, ok) =>
    run(async () => {
      const out = await api(`supplier/orders/${encodeURIComponent(o.id)}`, { method: 'PATCH', body });
      onSaved(out.order);
      notify(ok);
    });
  return (
    <div class={`card p-4 ${o.ship ? '' : 'border-danger/60'}`}>
      <div class="flex flex-wrap items-start justify-between gap-2">
        <p>
          <b class="text-lg">{o.id}</b> <span class="text-sm text-muted">{when(o.date)}</span>
        </p>
        {!o.ship ? <Badge tone="bad">CANCELLED – do not ship</Badge> : o.shipped ? <Badge tone="ok">Shipped {when(o.shippedAt)}</Badge> : <Badge tone="lime">To ship</Badge>}
      </div>
      <ul class="mt-2 text-sm font-semibold">
        {o.items.map((i, n) => (
          <li key={n}>{i}</li>
        ))}
      </ul>
      <div class="mt-3 grid gap-0.5 text-sm">
        <p>
          <b>{o.name}</b> ·{' '}
          <a class="text-lime underline" href={`tel:+91${o.phone}`}>
            {o.phone}
          </a>
        </p>
        <p>{o.address}</p>
        {o.landmark && <p class="text-muted">Near {o.landmark}</p>}
        {(o.area || o.pincode) && <p>{[o.area, o.pincode].filter(Boolean).join(' – ')}</p>}
        {o.notes && <p class="text-muted">Note: {o.notes}</p>}
      </div>
      {o.ship && (
        <div class="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3">
          <label class="min-w-48 flex-1">
            <span class="block text-xs text-muted">Courier and tracking number</span>
            <Input value={note} onInput={setNote} placeholder="ST Courier 1234567890" />
          </label>
          {o.shipped ? (
            <>
              {note !== (o.trackingNote || '') && (
                <Btn small busy={busy} onClick={() => save({ trackingNote: note }, 'Tracking saved.')}>
                  Save tracking
                </Btn>
              )}
              <Btn small busy={busy} onClick={() => confirm(`Mark ${o.id} as not shipped?`) && save({ shipped: false }, 'Marked not shipped.')}>
                Not shipped
              </Btn>
            </>
          ) : (
            <Btn kind="lime" busy={busy} onClick={() => save({ shipped: true, trackingNote: note }, `${o.id} marked shipped.`)}>
              Mark shipped
            </Btn>
          )}
        </div>
      )}
    </div>
  );
}
