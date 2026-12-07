// Orders: the old sheet tabs (New, To pack, Pending payment, Today) as one list with tabs and search.
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, rev, useSignal } from './api.js';
import { href, setQuery } from './router.js';
import { Badge, Btn, Empty, ErrorBox, Input, Loading, PageHead, ago, cx, money, paymentTone, statusTone } from './ui.jsx';

export const VIEWS = [
  ['new', 'New'],
  ['topack', 'To pack'],
  ['pending', 'Pending payment'],
  ['today', 'Today'],
  ['all', 'All'],
  ['cancelled', 'Cancelled'],
];
const HELP = {
  new: 'Every order not packed yet.',
  topack: 'Paid, or pay on delivery / at the shop – oldest first.',
  pending: 'Waiting for the UPI payment (or cash on delivery). Check the UTR against the bank app before marking Paid.',
  today: 'All orders since midnight.',
  all: '',
  cancelled: '',
};

export default function Orders({ query }) {
  const [view, setView] = useState(VIEWS.some(([v]) => v === query.get('view')) ? query.get('view') : 'new');
  const [q, setQ] = useState(query.get('q') || '');
  const [term, setTerm] = useState(q);
  const [state, setState] = useState({ list: [], counts: null, more: false, loading: true, error: null, staleBefore: 0 });
  const r = useSignal(rev);
  const seq = useRef(0);

  // Search 300 ms after typing stops.
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = async ({ before } = {}) => {
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const qs = new URLSearchParams({ view });
      if (term) qs.set('q', term);
      if (before) qs.set('before', before);
      const d = await api(`orders?${qs}`);
      if (n !== seq.current) return;
      setState((s) => ({ list: before ? [...s.list, ...d.orders] : d.orders, counts: d.counts, more: d.more, loading: false, error: null, staleBefore: d.staleBefore }));
    } catch (error) {
      if (n === seq.current) setState((s) => ({ ...s, loading: false, error }));
    }
  };

  useEffect(() => {
    setQuery({ view: view === 'new' ? '' : view, q: term });
    load();
  }, [view, term]);
  // Someone (the website, a colleague, the supplier) changed orders: refresh quietly.
  const lastRev = useRef(null);
  useEffect(() => {
    if (!r) return;
    if (lastRev.current !== null && r.ordersRev !== lastRev.current) load();
    lastRev.current = r.ordersRev;
  }, [r?.ordersRev]);

  const { list, counts, more, loading, error, staleBefore } = state;
  return (
    <div>
      <PageHead
        title="Orders"
        actions={
          <a class="btn btn-lime" href={href('/orders/new')}>
            + Add order
          </a>
        }
      />
      <div class="no-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4" role="tablist">
        {VIEWS.map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v ? 'true' : 'false'} class="chip shrink-0" aria-pressed={view === v ? 'true' : 'false'} onClick={() => setView(v)}>
            {label}
            {counts && counts[v] !== undefined && <span class={cx('ml-1.5 rounded-full px-1.5 text-xs', counts[v] ? 'bg-lime text-ink' : 'text-muted')}>{counts[v]}</span>}
          </button>
        ))}
      </div>
      <Input type="search" value={q} onInput={setQ} placeholder="Search order number, name, phone or UTR" aria-label="Search orders" class="mb-2" />
      {HELP[view] && <p class="mb-3 text-xs text-muted">{HELP[view]}</p>}
      <ErrorBox error={error} onRetry={() => load()} />
      {loading && !list.length ? (
        <Loading />
      ) : !list.length && !error ? (
        <Empty>{term ? 'No orders match that search.' : 'No orders here.'}</Empty>
      ) : (
        <ul class="grid grid-cols-1 gap-2">
          {list.map((o) => (
            <li key={o.id}>
              <OrderCard o={o} stale={o.status === 'New' && o.payment === 'Pending' && o.createdAt < staleBefore} />
            </li>
          ))}
        </ul>
      )}
      {more && (
        <div class="mt-4 text-center">
          <Btn busy={loading} onClick={() => load({ before: list[list.length - 1].createdAt })}>
            Show older orders
          </Btn>
        </div>
      )}
    </div>
  );
}

function OrderCard({ o, stale }) {
  const c = o.customer;
  const items = o.lines.length ? o.lines.map((l) => `${l.qty}× ${[l.name, l.size, l.flavour].filter(Boolean).join(' ')}`).join(', ') : o.itemsText;
  return (
    <a href={href(`/orders/${encodeURIComponent(o.id)}`)} class="card block p-3 hover:border-muted">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="font-black">{o.id}</span>
            <span class="text-xs text-muted">{ago(o.createdAt)}</span>
          </p>
          <p class="truncate font-semibold">{c.name || '–'}</p>
          <p class="truncate text-sm text-muted">{c.fulfilment === 'pickup' ? 'Store pickup' : [c.area, c.pincode].filter(Boolean).join(' · ')}</p>
        </div>
        <div class="shrink-0 text-right">
          <p class="font-black">{money(o.total)}</p>
          <p class="text-xs text-muted">{o.methodLabel}</p>
        </div>
      </div>
      <p class="mt-1 line-clamp-1 text-sm text-muted">{items}</p>
      <div class="mt-2 flex flex-wrap gap-1.5">
        <Badge tone={statusTone(o.status)}>{o.status}</Badge>
        <Badge tone={paymentTone(o.payment)}>{o.payment}</Badge>
        {stale && <Badge tone="bad">Unpaid over 2 h</Badge>}
        {o.utr && <Badge tone={o.utrFlag ? 'bad' : 'muted'}>UTR {o.utr}</Badge>}
        {o.utrFlag && <Badge tone="bad">{o.utrFlag}</Badge>}
        {o.callFirst && <Badge tone="warn">CALL FIRST</Badge>}
        {o.sendToSupplier && <Badge tone={o.supplierShippedAt ? 'ok' : 'muted'}>{o.supplierShippedAt ? 'Supplier shipped' : 'With supplier'}</Badge>}
        {o.createdBy && <Badge>Added by shop</Badge>}
      </div>
    </a>
  );
}
