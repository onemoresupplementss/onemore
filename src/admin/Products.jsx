// Products: every product page with its sizes/flavours. Prices, MRP, out of stock and "on the site" can be
// changed right in the list and saved together; the rest is on each product's own page.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { asset } from '../lib/env.js';
import { api, pendingProducts, rev, useSignal } from './api.js';
import { href } from './router.js';
import { Badge, Btn, Empty, ErrorBox, Input, Loading, PageHead, Toggle, cx, money, notify, useAction, useLoad } from './ui.jsx';

const FILTERS = [
  ['all', 'All'],
  ['problems', 'Needs a look'],
  ['out', 'Out of stock'],
  ['hidden', 'Off the site'],
  ['ask', 'No price ("Ask")'],
  ['unverified', 'Not verified'],
];

export const productLabel = (p) => [p.size, p.flavour].filter(Boolean).join(' · ') || p.id;
export const photoSrc = (image) => (!image ? '' : /^https:\/\//.test(image) ? image : asset(`/products/${image}`));

/** What the row looks like with unsaved quick edits applied. */
const withPending = (p, pending) => (pending.has(p.id) ? { ...p, ...pending.get(p.id).changes } : p);

export default function Products({ user }) {
  const { data, error, loading, reload, setData } = useLoad(() => api('products'), []);
  const pending = useSignal(pendingProducts);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [run, busy] = useAction();
  const r = useSignal(rev);

  // Someone else changed products: reload, unless there are unsaved edits here.
  const seen = useRef(null);
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!r || !data) return;
    if (seen.current === null) seen.current = data.catalogRev;
    if (r.catalogRev > seen.current) {
      if (pending.size) setStale(true);
      else reload();
      seen.current = r.catalogRev;
    }
  }, [r?.catalogRev, data]);

  const groups = useMemo(() => {
    if (!data) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const map = new Map();
    for (const raw of data.products) {
      const p = withPending(raw, pending);
      const check = data.checks[p.id] || '';
      const hay = `${p.id} ${p.brand} ${p.name} ${p.size} ${p.flavour} ${p.keywords} ${p.category}`.toLowerCase();
      if (words.length && !words.every((w) => hay.includes(w))) continue;
      if (filter === 'problems' && !check) continue;
      if (filter === 'out' && !p.out_of_stock) continue;
      if (filter === 'hidden' && p.active) continue;
      if (filter === 'ask' && !p.price_ask) continue;
      if (filter === 'unverified' && p.verified) continue;
      if (!map.has(p.group_slug)) map.set(p.group_slug, []);
      map.get(p.group_slug).push({ p, raw, check });
    }
    return [...map.entries()];
  }, [data, q, filter, pending]);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;

  const edit = (raw, changes) => {
    const next = new Map(pendingProducts.get());
    const cur = next.get(raw.id) || { version: raw.version, changes: {} };
    const merged = { ...cur.changes, ...changes };
    // Back to what is saved: no longer a change.
    for (const [k, v] of Object.entries(merged)) if (String(v ?? '') === String(raw[k] ?? '')) delete merged[k];
    if (Object.keys(merged).length) next.set(raw.id, { version: cur.version, changes: merged });
    else next.delete(raw.id);
    pendingProducts.set(next);
  };

  const save = () =>
    run(async () => {
      const list = [...pendingProducts.get().entries()].map(([id, v]) => ({ id, version: v.version, changes: v.changes }));
      const out = await api('products/bulk', { method: 'POST', body: { changes: list } });
      const updated = new Map(out.updated.map((p) => [p.id, p]));
      setData((d) => ({ ...d, products: d.products.map((p) => updated.get(p.id) || p) }));
      const next = new Map(pendingProducts.get());
      for (const id of updated.keys()) next.delete(id);
      for (const id of out.conflicts) next.delete(id);
      pendingProducts.set(next);
      setStale(false);
      if (out.conflicts.length) notify(`${out.conflicts.length} product(s) were changed by someone else just before – reloaded. Enter those changes again.`, 'bad');
      else notify(`Saved ${out.updated.length} ${out.updated.length === 1 ? 'product' : 'products'}.`);
      reload();
    });

  const problems = Object.values(data.checks).filter(Boolean).length;
  return (
    <div>
      <PageHead
        title="Products"
        sub={`${data.products.length} sizes/flavours · ${problems} need a look`}
        actions={
          <a class="btn btn-lime" href={href('/products/new')}>
            + Add product
          </a>
        }
      />
      {stale && (
        <div class="card mb-3 flex flex-wrap items-center justify-between gap-2 border-warn/60 p-3 text-sm text-warn">
          Someone else changed products. Save or discard your changes to see theirs.
        </div>
      )}
      <Input type="search" value={q} onInput={setQ} placeholder="Search brand, name, size, flavour or ID" aria-label="Search products" />
      <div class="no-scrollbar -mx-4 my-3 flex gap-2 overflow-x-auto px-4">
        {FILTERS.map(([v, label]) => (
          <button key={v} type="button" class="chip shrink-0" aria-pressed={filter === v ? 'true' : 'false'} onClick={() => setFilter(v)}>
            {label}
          </button>
        ))}
      </div>
      {!groups.length ? (
        <Empty>No products match.</Empty>
      ) : (
        <ul class="grid grid-cols-1 gap-3">
          {groups.map(([slug, rows]) => (
            <li key={slug}>
              <GroupCard slug={slug} rows={rows} pending={pending} onEdit={edit} owner={user.role === 'owner'} />
            </li>
          ))}
        </ul>
      )}
      {pending.size > 0 && (
        <div class="fixed inset-x-0 bottom-0 z-50 border-t border-lime/40 bg-surface-2 shadow-2xl shadow-black">
          <div class="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <p class="text-sm font-bold">
              {pending.size} unsaved {pending.size === 1 ? 'change' : 'changes'}
            </p>
            <div class="flex gap-2">
              <Btn small onClick={() => confirm('Throw away the unsaved changes?') && (pendingProducts.set(new Map()), setStale(false), reload())}>
                Discard
              </Btn>
              <Btn small kind="lime" busy={busy} onClick={save}>
                Save
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function GroupCard({ slug, rows, pending, onEdit, owner }) {
  const first = rows[0].p;
  const img = rows.find((x) => x.p.image)?.p.image;
  return (
    <div class="card overflow-hidden">
      <div class="flex items-center gap-3 border-b border-line p-3">
        <div class="size-14 shrink-0 overflow-hidden rounded-lg bg-white">{img ? <img src={photoSrc(img)} alt="" class="size-full object-contain" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} /> : null}</div>
        <div class="min-w-0 flex-1">
          <p class="truncate text-xs font-bold uppercase text-muted">{first.brand}</p>
          <p class="truncate font-extrabold">{first.name}</p>
          <p class="truncate text-xs text-muted">
            {first.category}
            {first.bestseller ? ' · Bestseller' : ''}
            {first.badge ? ` · ${first.badge}` : ''}
          </p>
        </div>
        <a class="btn btn-ghost !min-h-9 shrink-0 !px-3 text-sm" href={href(`/products/new?group=${encodeURIComponent(slug)}`)} title="Add a size or flavour to this product">
          + Size
        </a>
      </div>
      <ul class="divide-y divide-line">
        {rows.map(({ p, raw, check }) => (
          <VariantRow key={p.id} p={p} raw={raw} check={check} dirty={pending.has(p.id)} onEdit={(c) => onEdit(raw, c)} owner={owner} />
        ))}
      </ul>
    </div>
  );
}

function VariantRow({ p, raw, check, dirty, onEdit, owner }) {
  const onSite = !!p.active;
  return (
    <li class={cx('grid min-w-0 grid-cols-1 gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center', dirty && 'bg-lime/5')}>
      <div class="min-w-0">
        <a href={href(`/products/${encodeURIComponent(p.id)}`)} class="font-semibold hover:text-lime">
          {productLabel(p)} <span class="text-muted">›</span>
        </a>
        <p class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <span class="font-mono">{p.id}</span>
          {!onSite && <Badge tone="bad">Off the site</Badge>}
          {p.out_of_stock ? <Badge tone="warn">Out of stock</Badge> : null}
          {p.price_ask ? <Badge>Ask</Badge> : null}
          {p.verified ? <Badge tone="ok">Verified</Badge> : null}
          {owner && p.landing_price ? <span>cost {money(p.landing_price)}</span> : null}
        </p>
        {check && <p class="mt-1 text-xs text-warn [overflow-wrap:anywhere]">{check}</p>}
      </div>
      <div class="flex flex-wrap items-end gap-3">
        <label class="w-24">
          <span class="block text-xs text-muted">Price ₹</span>
          <input
            class="field !min-h-9 !py-1.5"
            inputMode="decimal"
            value={p.price ?? ''}
            placeholder={p.price_ask ? 'Ask' : ''}
            aria-label={`Price of ${productLabel(p)}`}
            onChange={(e) => {
              const v = e.currentTarget.value.trim();
              onEdit(v === '' ? { price: null } : { price: v, ...(raw.price_ask ? { price_ask: 0 } : {}) });
            }}
          />
        </label>
        <label class="w-24">
          <span class="block text-xs text-muted">MRP ₹</span>
          <input class="field !min-h-9 !py-1.5" inputMode="decimal" value={p.mrp ?? ''} aria-label={`MRP of ${productLabel(p)}`} onChange={(e) => onEdit({ mrp: e.currentTarget.value.trim() || null })} />
        </label>
        <span class="flex flex-col items-center gap-1">
          <span class="text-xs text-muted">In stock</span>
          <Toggle small checked={!p.out_of_stock} label={`${productLabel(p)} in stock`} onChange={(v) => onEdit({ out_of_stock: v ? 0 : 1 })} />
        </span>
        <span class="flex flex-col items-center gap-1">
          <span class="text-xs text-muted">On site</span>
          <Toggle small checked={onSite} label={`${productLabel(p)} on the website`} onChange={(v) => onEdit({ active: v ? 1 : 0 })} />
        </span>
      </div>
    </li>
  );
}
