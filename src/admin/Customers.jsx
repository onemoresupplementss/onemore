// Customers (the old Customers tab): one line per phone number, cancelled orders not counted.
import { useEffect, useState } from 'preact/hooks';
import { api } from './api.js';
import { href } from './router.js';
import { Badge, Empty, ErrorBox, Input, Loading, PageHead, money, useLoad, when } from './ui.jsx';

export default function Customers() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error, loading, reload } = useLoad(() => api(`customers${term ? `?q=${encodeURIComponent(term)}` : ''}`), [term]);

  return (
    <div>
      <PageHead title="Customers" sub="Everyone who ordered, newest first. Tap one to see their orders." />
      <Input type="search" value={q} onInput={setQ} placeholder="Search name or phone" aria-label="Search customers" class="mb-3" />
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : !data?.customers.length ? (
        <Empty>{term ? 'Nobody matches that search.' : 'No customers yet.'}</Empty>
      ) : (
        <ul class="grid grid-cols-1 gap-2">
          {data.customers.map((c) => (
            <li key={c.phone}>
              <a href={href(`/orders?view=all&q=${encodeURIComponent(c.phone)}`)} class="card flex items-center justify-between gap-3 p-3 hover:border-muted">
                <span class="min-w-0">
                  <span class="block truncate font-semibold">{c.name || '–'}</span>
                  <span class="block text-sm text-muted">
                    {c.phone} · last order {when(c.last_order)}
                  </span>
                </span>
                <span class="shrink-0 text-right">
                  <span class="block font-black">{money(c.spent)}</span>
                  <span class="flex justify-end gap-1 text-xs text-muted">
                    {c.orders} {c.orders === 1 ? 'order' : 'orders'}
                    {c.unpaid > 0 && <Badge tone="warn">{c.unpaid} unpaid</Badge>}
                    {c.delivered > 0 && c.orders > 1 && <Badge tone="ok">repeat</Badge>}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
