// Products: one short row per product page; tap it to open its sizes/flavours. Prices, MRP, out of stock and
// "on the site" can be changed right there and saved together; the rest is on each size's own page.
// Search, brand, category and the filter chips are kept in the address, so "Back" returns to the same list.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { asset } from '../lib/env.js';
import { api, pendingProducts, rev, useSignal } from './api.js';
import { href, setQuery } from './router.js';
import { Badge, Btn, Empty, ErrorBox, Input, Loading, PageHead, Select, Toggle, cx, money, notify, useAction, useLoad } from './ui.jsx';

const FILTERS = [
  ['all', 'All'],
  ['problems', 'Needs a look'],
  ['out', 'Out of stock'],
  ['hidden', 'Off the site'],
  ['ask', 'No price ("Ask")'],
  ['unverified', 'Not verified'],
];
const PAGE = 40; // products shown at first; "Show more" adds this many again
const AUTO_OPEN = 3; // a search down to this many products opens them all

export const productLabel = (p) => [p.size, p.flavour].filter(Boolean).join(' · ') || p.id;
export const photoSrc = (image) => (!image ? '' : /^https:\/\//.test(image) ? image : asset(`/products/${image}`));

// Kept while the dashboard is open, so a product page's "Back" returns to the same list with the same rows open.
let lastListQuery = '';
const openMemory = new Map();
/** Link back to the product list as it was last left. */
export const listHref = () => href(`/products${lastListQuery ? `?${lastListQuery}` : ''}`);

/** What the row looks like with unsaved quick edits applied. */
const withPending = (p, pending) => (pending.has(p.id) ? { ...p, ...pending.get(p.id).changes } : p);

const uniqueSorted = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

export default function Products({ user, query }) {
  const { data, error, loading, reload, setData } = useLoad(() => api('products'), []);
  const pending = useSignal(pendingProducts);
  const fromAddress = () => ({
    q: query.get('q') || '',
    filter: FILTERS.some(([v]) => v === query.get('f')) ? query.get('f') : 'all',
    brand: query.get('brand') || '',
    category: query.get('cat') || '',
  });
  const [q, setQ] = useState(() => fromAddress().q);
  const [filter, setFilter] = useState(() => fromAddress().filter);
  const [brand, setBrand] = useState(() => fromAddress().brand);
  const [category, setCategory] = useState(() => fromAddress().category);
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState(() => new Map(openMemory));
  const [run, busy] = useAction();
  const r = useSignal(rev);

  // The address changed while this screen is open (the Products tab tapped again, back/forward): follow it.
  // Typing here only replaces the address, which does not make a new `query`.
  const firstQuery = useRef(query);
  useEffect(() => {
    if (query === firstQuery.current) return;
    const a = fromAddress();
    setQ(a.q);
    setFilter(a.filter);
    setBrand(a.brand);
    setCategory(a.category);
  }, [query]);

  useEffect(() => {
    const values = { q: q.trim(), f: filter === 'all' ? '' : filter, brand, cat: category };
    setQuery(values);
    lastListQuery = new URLSearchParams(Object.entries(values).filter(([, v]) => v)).toString();
    setLimit(PAGE);
  }, [q, filter, brand, category]);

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

  const brands = useMemo(() => (data ? uniqueSorted(data.products.map((p) => p.brand)) : []), [data]);
  const categories = useMemo(() => (data ? uniqueSorted(data.products.filter((p) => !brand || p.brand === brand).map((p) => p.category)) : []), [data, brand]);

  // Every size of each product (for its summary line), whatever the filters.
  const whole = useMemo(() => {
    const map = new Map();
    for (const raw of data?.products || []) {
      const p = withPending(raw, pending);
      if (!map.has(p.group_slug)) map.set(p.group_slug, []);
      map.get(p.group_slug).push({ p, check: data.checks[p.id] || '' });
    }
    return map;
  }, [data, pending]);

  const groups = useMemo(() => {
    if (!data) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const map = new Map();
    for (const raw of data.products) {
      const p = withPending(raw, pending);
      const check = data.checks[p.id] || '';
      if (brand && p.brand !== brand) continue;
      if (category && p.category !== category) continue;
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
  }, [data, q, filter, brand, category, pending]);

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

  // Open or closed: what the person chose, else open when the list is down to a few or it has unsaved edits.
  const isOpen = (slug, dirty) => (open.has(slug) ? open.get(slug) : groups.length <= AUTO_OPEN || dirty);
  const toggle = (slug, dirty) => {
    openMemory.set(slug, !isOpen(slug, dirty));
    setOpen(new Map(openMemory));
  };
  const narrowed = !!(q.trim() || brand || category || filter !== 'all');
  const clear = () => {
    setQ('');
    setBrand('');
    setCategory('');
    setFilter('all');
  };

  const problems = Object.values(data.checks).filter(Boolean).length;
  const allGroups = whole.size;
  const shown = groups.slice(0, limit);
  return (
    <div>
      <PageHead
        title="Products"
        sub={`${allGroups} products · ${data.products.length} sizes/flavours · ${problems} need a look`}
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
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Input type="search" value={q} onInput={setQ} placeholder="Search brand, name, size, flavour or ID" aria-label="Search products" class="col-span-2 sm:col-span-1" />
        <Select
          value={brand}
          onChange={(v) => {
            setBrand(v);
            setCategory('');
          }}
          options={[['', 'All brands'], ...brands]}
          aria-label="Brand"
        />
        <Select value={category} onChange={setCategory} options={[['', 'All categories'], ...categories]} aria-label="Category" />
      </div>
      <div class="no-scrollbar -mx-4 my-3 flex gap-2 overflow-x-auto px-4">
        {FILTERS.map(([v, label]) => (
          <button key={v} type="button" class="chip shrink-0" aria-pressed={filter === v ? 'true' : 'false'} onClick={() => setFilter(v)}>
            {label}
          </button>
        ))}
      </div>
      {narrowed && (
        <p class="mb-3 flex flex-wrap items-center gap-x-3 text-sm text-muted">
          {groups.length} of {allGroups} products
          <button type="button" class="font-semibold text-lime hover:underline" onClick={clear}>
            Clear filters
          </button>
        </p>
      )}
      {!groups.length ? (
        <Empty>No products match.</Empty>
      ) : (
        <ul class="grid grid-cols-1 gap-2">
          {shown.map(([slug, rows]) => {
            const dirty = rows.some((x) => pending.has(x.p.id));
            return (
              <li key={slug}>
                <GroupCard slug={slug} rows={rows} all={whole.get(slug) || rows} pending={pending} dirty={dirty} open={isOpen(slug, dirty)} onToggle={() => toggle(slug, dirty)} onEdit={edit} owner={user.role === 'owner'} />
              </li>
            );
          })}
        </ul>
      )}
      {groups.length > shown.length && (
        <div class="mt-4 flex flex-col items-center gap-1">
          <Btn onClick={() => setLimit((n) => n + PAGE)}>Show more</Btn>
          <span class="text-xs text-muted">
            Showing {shown.length} of {groups.length}
          </span>
        </div>
      )}
      {pending.size > 0 && (
        <div class="fixed inset-x-0 bottom-0 z-50 border-t border-lime/40 bg-surface-2 shadow-xl shadow-black/15">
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

/** "₹1,999" or "₹1,999 – ₹5,499", or "Ask" when no size has a price. */
function priceRange(rows) {
  const prices = rows.map((x) => Number(x.p.price)).filter((v) => Number.isFinite(v) && v > 0);
  if (!prices.length) return rows.some((x) => x.p.price_ask) ? 'Ask' : 'No price';
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  return lo === hi ? money(lo) : `${money(lo)} – ${money(hi)}`;
}

/** rows: the sizes that match the search and filters (shown when open); all: every size of the product. */
function GroupCard({ slug, rows, all, pending, dirty, open, onToggle, onEdit, owner }) {
  const first = all[0].p;
  const img = all.find((x) => x.p.image)?.p.image;
  const n = all.length;
  const off = all.filter((x) => !x.p.active).length;
  const out = all.filter((x) => x.p.out_of_stock).length;
  const looks = all.filter((x) => x.check).length;
  // "Out of stock" for a single size, else "All out of stock" / "2 out of stock".
  const some = (k, text) => (n === 1 ? text[0].toUpperCase() + text.slice(1) : k === n ? `All ${text}` : `${k} ${text}`);
  return (
    <div class={cx('card overflow-hidden', dirty && 'border-lime/50')}>
      <button type="button" class="flex w-full items-center gap-3 p-2.5 text-left hover:bg-surface-2" aria-expanded={open ? 'true' : 'false'} onClick={onToggle}>
        <div class="size-12 shrink-0 overflow-hidden rounded-lg bg-white">{img ? <img src={photoSrc(img)} alt="" class="size-full object-contain" loading="lazy" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} /> : null}</div>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm">
            <span class="text-xs font-bold uppercase text-muted">{first.brand}</span> <span class="font-extrabold">{first.name}</span>
          </p>
          <p class="truncate text-xs text-muted">
            {first.category} · {n} {n === 1 ? 'size' : 'sizes'} · <span class="font-semibold text-fg">{priceRange(all)}</span>
          </p>
          {(off || out || looks || dirty || first.bestseller || first.badge) && (
            <p class="mt-1 flex flex-wrap gap-1.5">
              {dirty ? <Badge tone="lime">Unsaved</Badge> : null}
              {off ? <Badge tone="bad">{some(off, 'off the site')}</Badge> : null}
              {out ? <Badge tone="warn">{some(out, 'out of stock')}</Badge> : null}
              {looks ? <Badge tone="warn">{n === 1 ? 'Needs a look' : `${looks} need a look`}</Badge> : null}
              {first.bestseller ? <Badge>Bestseller</Badge> : null}
              {first.badge ? <Badge>{first.badge}</Badge> : null}
            </p>
          )}
        </div>
        <svg class={cx('size-5 shrink-0 text-muted transition-transform', open && 'rotate-180')} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <>
          <ul class="divide-y divide-line border-t border-line">
            {rows.map(({ p, raw, check }) => (
              <VariantRow key={p.id} p={p} raw={raw} check={check} dirty={pending.has(p.id)} onEdit={(c) => onEdit(raw, c)} owner={owner} />
            ))}
          </ul>
          <div class="flex flex-wrap items-center justify-between gap-2 border-t border-line p-2">
            <a class="btn btn-ghost !min-h-9 !px-3 text-sm" href={href(`/products/new?group=${encodeURIComponent(slug)}`)}>
              + Add a size or flavour
            </a>
            {rows.length < n && (
              <span class="px-2 text-xs text-muted">
                {rows.length} of {n} sizes match the search or filter
              </span>
            )}
          </div>
        </>
      )}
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
