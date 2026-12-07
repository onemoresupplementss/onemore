// One size/flavour of a product, its product page (shared by all sizes/flavours), label details and photo.
// Also used to add a new product, or a new size/flavour to an existing page (#/products/new?group=...).
import { useEffect, useMemo, useState } from 'preact/hooks';
import { CATEGORIES, slugify } from '../shared/catalog.js';
import { UNITS } from '../shared/checks.js';
import { api } from './api.js';
import { go, href } from './router.js';
import { squarePhoto } from './photo.js';
import { photoSrc, productLabel } from './Products.jsx';
import { Badge, Btn, ErrorBox, Field, Input, Loading, Modal, PageHead, Section, Select, TextArea, Toggle, money, notify, useAction, useLoad, when } from './ui.jsx';

const VARIANT_FIELDS = ['size', 'flavour', 'price', 'price_ask', 'mrp', 'out_of_stock', 'active', 'verified', 'image', 'net_qty', 'unit', 'ship_weight_g', 'group_slug'];
const OWNER_FIELDS = ['landing_price', 'supplier_name', 'supplier_contact', 'variant_source'];
const GROUP_FIELDS = ['brand', 'name', 'category', 'description', 'badge', 'bestseller', 'sort', 'keywords'];
const INFO = [
  ['generic_name', 'Generic name', 'For example "Whey protein concentrate powder".'],
  ['veg_non_veg', 'Veg / non-veg', 'Veg or Non-veg, as on the label.'],
  ['ingredients', 'Ingredients', ''],
  ['nutrition', 'Nutrition (per serving)', 'One line per nutrient, e.g. "Protein: 24 g".'],
  ['warnings', 'Warnings', ''],
  ['manufacturer', 'Manufacturer', 'Name and address.'],
  ['importer', 'Importer (India)', 'Name, address and FSSAI licence from the importer sticker.'],
  ['country_of_origin', 'Country of origin', ''],
  ['consumer_care', 'Consumer care', 'Phone / email on the label.'],
  ['label_images', 'Label photos', 'File names or links, separated by commas.'],
  ['imported', 'Imported', 'Yes for imported products.'],
];

const blank = { id: '', group_slug: '', active: 1, verified: 0, brand: '', name: '', category: '', size: '', flavour: '', price: '', price_ask: 0, mrp: '', out_of_stock: 0, image: '', description: '', net_qty: '', unit: '', ship_weight_g: '', bestseller: 0, badge: '', sort: '', keywords: '', landing_price: '', supplier_name: '', supplier_contact: '', variant_source: '' };

const same = (a, b) => String(a ?? '') === String(b ?? '');

/** A suggested ID like ON-GSW-1KG-CHO, made unique against the existing ones. */
function suggestId(p, taken) {
  const initials = (s, n) =>
    String(s || '')
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .slice(0, n)
      .map((w) => (/^\d+$/.test(w) ? w : w[0]))
      .join('');
  const size = String(p.size || '').replace(/[^A-Za-z0-9.]+/g, '');
  const base = [initials(p.brand, 3), initials(p.name, 4), size, p.flavour ? initials(p.flavour, 3) : '']
    .filter(Boolean)
    .join('-')
    .toUpperCase()
    .slice(0, 40);
  if (!base) return '';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${String(n).padStart(2, '0')}`;
  return id;
}

export default function ProductEdit({ id, group, user }) {
  const owner = user.role === 'owner';
  const isNew = !id;
  const list = useLoad(() => api('products'), []);
  const one = useLoad(() => (id ? api(`products/${encodeURIComponent(id)}`) : Promise.resolve(null)), [id]);
  const base = one.data?.product;
  const slug = base?.group_slug || (group ? slugify(group) : '');
  const info = useLoad(() => (slug ? api(`product-info/${encodeURIComponent(slug)}`) : Promise.resolve({ info: null })), [slug]);

  const [f, setF] = useState(null);
  const [inf, setInf] = useState(null);
  const [idTouched, setIdTouched] = useState(false);
  const [run, busy] = useAction();
  const [photo, setPhoto] = useState(null); // { previewUrl, data, ext, bytes, name }
  const [preview, setPreview] = useState('');

  const siblings = useMemo(() => (list.data && slug ? list.data.products.filter((p) => p.group_slug === slug) : []), [list.data, slug]);
  const taken = useMemo(() => new Set((list.data?.products || []).map((p) => p.id)), [list.data]);

  // Start the form from the saved row, or for a new size/flavour from the product page's first row.
  useEffect(() => {
    if (isNew) {
      if (!list.data) return;
      const first = siblings[0];
      setF({ ...blank, ...(first ? Object.fromEntries(GROUP_FIELDS.map((k) => [k, first[k] ?? ''])) : {}), group_slug: first ? slug : '', image: first?.image || '', unit: first?.unit || '' });
    } else if (base) setF(Object.fromEntries(Object.keys(blank).map((k) => [k, base[k] ?? ''])));
  }, [base, list.data, isNew]);
  useEffect(() => {
    if (info.data) setInf(Object.fromEntries(INFO.map(([k]) => [k, info.data.info?.[k] ?? ''])));
  }, [info.data]);
  useEffect(() => {
    if (isNew && f && !idTouched) setF((x) => ({ ...x, id: suggestId(x, taken) }));
  }, [isNew, f?.brand, f?.name, f?.size, f?.flavour, idTouched]);

  useEffect(() => setPreview(''), [id]);

  const err = (one.error && !one.data) || (list.error && !list.data) ? one.error || list.error : null;
  if (err) return <ErrorBox error={err} onRetry={() => (one.reload(), list.reload())} />;
  if ((one.loading && !one.data && !isNew) || (list.loading && !list.data) || !f) return <Loading />;

  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const setI = (k) => (v) => setInf((x) => ({ ...x, [k]: v }));
  const check = !isNew && list.data?.checks[id];
  const groupLocked = isNew && siblings.length > 0;

  const changed = (fields) => Object.fromEntries(fields.filter((k) => !same(f[k], base?.[k])).map((k) => [k, f[k] === '' ? null : f[k]]));
  const infoChanged = inf && info.data && INFO.some(([k]) => !same(inf[k], info.data.info?.[k]));

  const save = () =>
    run(async () => {
      if (isNew) {
        const product = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== '' && v !== null && (owner || !OWNER_FIELDS.includes(k))));
        const out = await api('products', { method: 'POST', body: { product } });
        const newSlug = out.product.group_slug;
        if (inf && INFO.some(([k]) => inf[k])) await api(`product-info/${encodeURIComponent(newSlug)}`, { method: 'PUT', body: { info: inf } });
        notify('Product added.');
        go(`/products/${encodeURIComponent(out.product.id)}`, { replace: true });
        return;
      }
      const v = changed([...VARIANT_FIELDS, ...(owner ? OWNER_FIELDS : [])]);
      const g = changed(GROUP_FIELDS);
      const pageKey = v.group_slug ? slugify(v.group_slug) : slug;
      if (v.price !== undefined && v.price !== null && f.price_ask) v.price_ask = 0;
      let n = 0;
      if (Object.keys(v).length) {
        await api(`products/${encodeURIComponent(id)}`, { method: 'PATCH', body: { version: base.version, changes: v } });
        n++;
      }
      if (Object.keys(g).length) {
        await api(`groups/${encodeURIComponent(pageKey)}`, { method: 'PATCH', body: { changes: g } });
        n++;
      }
      if (infoChanged) {
        await api(`product-info/${encodeURIComponent(pageKey)}`, { method: 'PUT', body: { info: inf } });
        n++;
      }
      notify(n ? 'Saved.' : 'Nothing changed.');
      one.reload();
      list.reload();
      info.reload();
    });

  const pickPhoto = async (e) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      const out = await squarePhoto(file);
      const stem = (f.image && /^[a-z0-9-]+\.(webp|jpg)$/.test(f.image) ? f.image.replace(/\.(webp|jpg)$/, '') : slug || slugify(`${f.brand} ${f.name}`)) || 'product';
      setPhoto({ ...out, name: `${stem}.${out.ext}` });
    } catch (error) {
      notify(error.message, 'bad');
    }
  };
  const uploadPhoto = () =>
    run(async () => {
      const name = photo.name.trim().toLowerCase();
      const out = await api('photo', { method: 'POST', body: { name, data: photo.data } });
      setF((x) => ({ ...x, image: out.name }));
      setPreview(photo.previewUrl);
      setPhoto(null);
      notify(`Photo saved as ${out.name}. Press Save, then Publish – it shows on the website after the next rebuild.`);
    });

  const dirty = isNew || Object.keys(changed([...VARIANT_FIELDS, ...(owner ? OWNER_FIELDS : []), ...GROUP_FIELDS])).length > 0 || infoChanged;
  const title = isNew ? (groupLocked ? `New size/flavour` : 'Add product') : `${base.brand} ${base.name}`;

  return (
    <div class="grid grid-cols-1 gap-4 pb-16">
      <PageHead back={href('/products')} title={title} sub={isNew ? (groupLocked ? `${siblings[0].brand} ${siblings[0].name}` : 'A new product page on the website.') : `${productLabel(base)} · ${base.id}`} />
      {check && <p class="card border-warn/60 p-3 text-sm text-warn [overflow-wrap:anywhere]">{check}</p>}

      {!isNew && siblings.length > 1 && (
        <div class="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          {siblings.map((s) => (
            <a key={s.id} href={href(`/products/${encodeURIComponent(s.id)}`)} class="chip shrink-0" aria-pressed={s.id === id ? 'true' : 'false'}>
              {productLabel(s)}
            </a>
          ))}
          <a href={href(`/products/new?group=${encodeURIComponent(slug)}`)} class="chip shrink-0">
            + Size / flavour
          </a>
        </div>
      )}

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title={isNew && !groupLocked ? 'Size / flavour' : 'This size / flavour'}>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {isNew && (
              <Field label="ID" hint="Never changes and is never reused. Letters, digits, dash." class="sm:col-span-2">
                <Input value={f.id} onInput={(v) => (setIdTouched(true), set('id')(v.toUpperCase()))} autocomplete="off" />
              </Field>
            )}
            <Field label="Size" hint="For example 1 kg, 2 lb, 60 tablets.">
              <Input value={f.size} onInput={set('size')} />
            </Field>
            <Field label="Flavour">
              <Input value={f.flavour} onInput={set('flavour')} />
            </Field>
            <Field label="Price ₹" hint={f.price_ask ? 'Customers ask on WhatsApp. Type a price to sell it online.' : 'Selling price.'}>
              <Input value={f.price} onInput={(v) => setF((x) => ({ ...x, price: v, ...(v ? { price_ask: 0 } : {}) }))} inputMode="decimal" placeholder={f.price_ask ? 'Ask' : ''} />
            </Field>
            <Field label="MRP ₹" hint="From the label. Price can't be above it.">
              <Input value={f.mrp} onInput={set('mrp')} inputMode="decimal" />
            </Field>
            <Switch label="No price yet – customers ask on WhatsApp" checked={!!f.price_ask} onChange={(v) => setF((x) => ({ ...x, price_ask: v ? 1 : 0, ...(v ? { price: '' } : {}) }))} />
            <Switch label="In stock" checked={!f.out_of_stock} onChange={(v) => set('out_of_stock')(v ? 0 : 1)} />
            <Switch label="On the website" checked={!!f.active} onChange={(v) => set('active')(v ? 1 : 0)} />
            <Switch label="Verified (importer sticker and bill checked)" checked={!!f.verified} onChange={(v) => set('verified')(v ? 1 : 0)} />
            <Field label="Net quantity" hint="Number only, e.g. 1000.">
              <Input value={f.net_qty} onInput={set('net_qty')} inputMode="decimal" />
            </Field>
            <Field label="Unit">
              <Select value={f.unit} onChange={set('unit')} options={[['', '–'], ...UNITS]} />
            </Field>
            <Field label="Parcel weight (g)" hint="Packed weight for the delivery fee. Blank = worked out from the size.">
              <Input value={f.ship_weight_g} onInput={set('ship_weight_g')} inputMode="numeric" />
            </Field>
            {!isNew && (
              <Field label="Product page key" hint="Sizes/flavours with the same key share one page. Change only to move this one to another page.">
                <Input value={f.group_slug} onInput={set('group_slug')} autocomplete="off" />
              </Field>
            )}
          </div>
        </Section>

        <Section title="Photo">
          <div class="flex items-start gap-4">
            <div class="size-32 shrink-0 overflow-hidden rounded-xl bg-white">{(preview || f.image) && <img src={preview || photoSrc(f.image)} alt="" class="size-full object-contain" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />}</div>
            <div class="grid min-w-0 flex-1 grid-cols-1 gap-3">
              <label class="btn btn-ghost">
                Take / choose photo
                <input type="file" accept="image/*" class="sr-only" onChange={pickPhoto} />
              </label>
              <Field label="Photo file" hint="Shared by sizes with the same photo. A full https:// link also works.">
                <Input value={f.image} onInput={set('image')} autocomplete="off" />
              </Field>
            </div>
          </div>
          <p class="mt-3 text-xs text-muted">Tip: tub on a plain white sheet in daylight, label facing the camera. The dashboard squares and compresses it.</p>
        </Section>
      </div>

      <Section title={groupLocked || !isNew ? `Product page${siblings.length > 1 ? ` (all ${siblings.length} sizes/flavours)` : ''}` : 'Product page'}>
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Brand">
            <Input value={f.brand} onInput={set('brand')} disabled={groupLocked} />
          </Field>
          <Field label="Name">
            <Input value={f.name} onInput={set('name')} disabled={groupLocked} />
          </Field>
          <Field label="Category">
            <Select value={f.category} onChange={set('category')} options={[['', 'Choose…'], ...CATEGORIES.map((c) => c.name)]} disabled={groupLocked} />
          </Field>
          <Field label="Badge" hint="Short label on the card, e.g. New, Combo offer.">
            <Input value={f.badge} onInput={set('badge')} disabled={groupLocked} />
          </Field>
          <Field label="Description" class="sm:col-span-2" hint="Shown on the product page. Blank lines start new paragraphs.">
            <TextArea value={f.description} onInput={set('description')} rows={5} disabled={groupLocked} />
          </Field>
          <Field label="Search words" hint="Other names customers type, separated by commas." class="sm:col-span-2">
            <Input value={f.keywords} onInput={set('keywords')} disabled={groupLocked} />
          </Field>
          <Field label="Sort" hint="Lower numbers show first.">
            <Input value={f.sort} onInput={set('sort')} inputMode="numeric" disabled={groupLocked} />
          </Field>
          <Switch label="Bestseller" checked={!!f.bestseller} onChange={(v) => set('bestseller')(v ? 1 : 0)} disabled={groupLocked} />
        </div>
        {groupLocked && <p class="mt-3 text-xs text-muted">These come from the product page. Change them on any of its sizes/flavours.</p>}
      </Section>

      {owner && (
        <Section title="Cost and supplier (only you see this)">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Landing price ₹">
              <Input value={f.landing_price} onInput={set('landing_price')} inputMode="decimal" />
            </Field>
            <Field label="Supplier">
              <Input value={f.supplier_name} onInput={set('supplier_name')} />
            </Field>
            <Field label="Supplier contact">
              <Input value={f.supplier_contact} onInput={set('supplier_contact')} />
            </Field>
            <Field label="Variant source">
              <Input value={f.variant_source} onInput={set('variant_source')} />
            </Field>
          </div>
          {f.landing_price && f.price ? <p class="mt-2 text-sm text-muted">Margin: {money(Number(f.price) - Number(f.landing_price))}</p> : null}
        </Section>
      )}

      {inf && (
        <Section title="Label details (the law requires these on the website)">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {INFO.map(([k, label, hint]) => (
              <Field key={k} label={label} hint={hint} class={['ingredients', 'nutrition', 'warnings', 'manufacturer', 'importer'].includes(k) ? 'sm:col-span-2' : ''}>
                {['ingredients', 'nutrition', 'warnings', 'manufacturer', 'importer'].includes(k) ? <TextArea value={inf[k]} onInput={setI(k)} rows={3} /> : <Input value={inf[k]} onInput={setI(k)} />}
              </Field>
            ))}
          </div>
        </Section>
      )}

      {!isNew && one.data && <PriceHistory d={one.data} owner={owner} />}

      <div class="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface-2">
        <div class="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          <span class="text-sm text-muted">{dirty ? (isNew ? 'Not added yet' : 'Unsaved changes') : 'All saved'}</span>
          <div class="flex gap-2">
            <a class="btn btn-ghost !min-h-9 !px-3 text-sm" href={href('/products')}>
              {dirty && !isNew ? 'Cancel' : 'Back'}
            </a>
            <Btn small kind="lime" busy={busy} disabled={!dirty} onClick={save}>
              {isNew ? 'Add' : 'Save'}
            </Btn>
          </div>
        </div>
      </div>

      <Modal open={!!photo} onClose={() => setPhoto(null)} title="Upload photo">
        {photo && (
          <div class="grid grid-cols-1 gap-3">
            <img src={photo.previewUrl} alt="Preview" class="mx-auto size-56 rounded-xl bg-white object-contain" />
            <p class="text-center text-xs text-muted">
              {photo.ext.toUpperCase()} · {Math.round(photo.bytes / 1024)} KB
            </p>
            <Field label="File name" hint="Lowercase letters, digits and dashes. The same name replaces the old photo.">
              <Input value={photo.name} onInput={(v) => setPhoto((p) => ({ ...p, name: v }))} autocomplete="off" />
            </Field>
            <Btn kind="lime" busy={busy} onClick={uploadPhoto}>
              Upload
            </Btn>
          </div>
        )}
      </Modal>
    </div>
  );
}

function Switch({ label, checked, onChange, disabled }) {
  return (
    <div class="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2">
      <span class="text-sm font-semibold">{label}</span>
      <Toggle checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </div>
  );
}

function PriceHistory({ d, owner }) {
  return (
    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Section title="Price history">
        {d.lowest30 !== null && <p class="mb-2 text-sm">Lowest price in the last 30 days: <b>{money(d.lowest30)}</b></p>}
        {d.prices.length ? (
          <ul class="grid grid-cols-1 gap-1 text-sm">
            {d.prices.slice(0, 15).map((p, i) => (
              <li key={i} class="flex justify-between gap-2">
                <span class="text-muted">{when(p.at)}</span>
                <span>
                  {money(p.price)} <span class="text-muted">/ MRP {money(p.mrp)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p class="text-sm text-muted">No price changes recorded yet.</p>
        )}
      </Section>
      <Section title="Changes">
        {d.history.length ? (
          <ul class="grid grid-cols-1 gap-2 text-sm">
            {d.history.slice(0, 15).map((h, i) => (
              <li key={i}>
                <span class="text-muted">{when(h.at)}</span> · <b>{h.user_email}</b> <Badge>{h.action.replace(/_/g, ' ')}</Badge>
                {owner && <ChangeList detail={h.detail} />}
              </li>
            ))}
          </ul>
        ) : (
          <p class="text-sm text-muted">No changes from the dashboard yet.</p>
        )}
      </Section>
    </div>
  );
}

function ChangeList({ detail }) {
  let d;
  try {
    d = JSON.parse(detail || '{}');
  } catch {
    return null;
  }
  const parts = Object.entries(d)
    .filter(([, v]) => Array.isArray(v))
    .map(([k, [a, b]]) => `${k}: ${a ?? '–'} → ${b ?? '–'}`);
  return parts.length ? <span class="block truncate text-xs text-muted">{parts.join(' · ')}</span> : null;
}
