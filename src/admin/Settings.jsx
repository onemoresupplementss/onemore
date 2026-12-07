// Settings (owner): the old Settings tab, plus where customers pay (UPI), which needs a fresh Google sign-in.
import { useEffect, useState } from 'preact/hooks';
import { UPI_ID_PATTERN } from '../shared/order.js';
import { api } from './api.js';
import { Btn, Chips, ErrorBox, Field, Input, Loading, PageHead, Section, Toggle, confirmWithGoogle, notify, useAction, useLoad } from './ui.jsx';

const GROUPS = [
  {
    title: 'Online orders',
    keys: ['AcceptingOrders', 'ClosedMessage', 'MaxQtyPerLine', 'MaxOpenOrdersPerPhone', 'RequireVerified'],
  },
  {
    title: 'Delivery and payment',
    keys: ['DeliveryFee', 'DeliveryFeePerExtraKg', 'FreeDeliveryAbove', 'CODMax', 'CallFirstCODAbove', 'PickupEnabled', 'SameDayCutoff', 'AllowPuducherry'],
  },
  { title: 'On the website', keys: ['Announcement', 'PreviewBanner', 'ShopHours', 'ReplyPromise', 'ReviewLink'] },
  { title: 'Alerts', keys: ['AlertEmail', 'AlertWhatsApp'] },
];

const INFO = {
  AcceptingOrders: ['Taking online orders', 'Closed turns off checkout and shows the message below (holiday, festival). You can still add orders here.'],
  ClosedMessage: ['Message while closed', ''],
  MaxQtyPerLine: ['Most of one item per order', 'Stops typing mistakes like 100 tubs.'],
  MaxOpenOrdersPerPhone: ['Unpaid orders allowed per phone', 'Against fake orders.'],
  RequireVerified: ['Sell only Verified products', 'Products must be ticked Verified (importer sticker and bill checked) to be sold online.'],
  DeliveryFee: ['Delivery fee, first 1 kg (₹)', 'Used for areas without their own fee.'],
  DeliveryFeePerExtraKg: ['Each extra kg (₹)', ''],
  FreeDeliveryAbove: ['Free delivery above (₹)', '0 = never free.'],
  CODMax: ['Pay on delivery up to (₹)', '0 turns pay on delivery off.'],
  CallFirstCODAbove: ['Call new customers first above (₹)', 'Pay-on-delivery orders above this from a first-time customer are marked CALL FIRST.'],
  PickupEnabled: ['Store pickup', ''],
  SameDayCutoff: ['Same-day cut-off time', 'For example 18:00.'],
  AllowPuducherry: ['Deliver to Puducherry / Karaikal', 'Needs GST registration. Turn off if not registered.'],
  Announcement: ['Announcement bar', 'Lime bar at the top of every page. Blank hides it.'],
  PreviewBanner: ['"Preview – do not order" banner', 'Turn off at launch.'],
  ShopHours: ['Shop hours', ''],
  ReplyPromise: ['Reply promise', 'Shown after an order.'],
  ReviewLink: ['Google review link', 'Shown after an order.'],
  AlertEmail: ['New-order emails go to', 'Also unpaid-order reminders. Addresses must be verified in Cloudflare Email first.'],
  AlertWhatsApp: ['Alert WhatsApp number', 'Kept from the sheet; not used for sending.'],
};

const asText = (field, raw) => {
  const v = raw[field.key];
  if (v === undefined || v === null || v === '') return field.type === 'bool' ? (field.default ? 'Yes' : 'No') : field.type === 'choice' ? 'Open' : '';
  return String(v);
};
const isYes = (v) => /^(yes|true|1|on)$/i.test(String(v));

export default function Settings() {
  const { data, error, loading, reload } = useLoad(() => api('settings'), []);
  const [f, setF] = useState(null);
  const [run, busy] = useAction();
  const start = () => Object.fromEntries(data.fields.map((x) => [x.key, asText(x, data.raw)]));
  useEffect(() => {
    if (data) setF(start());
  }, [data]);

  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  if ((loading && !data) || !f) return <Loading />;

  const fields = new Map(data.fields.map((x) => [x.key, x]));
  const before = start();
  const changed = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== before[k]));
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const save = () =>
    run(async () => {
      const out = await api('settings', { method: 'PUT', body: { values: changed } });
      notify(out.changed ? `Saved ${out.changed} ${out.changed === 1 ? 'setting' : 'settings'}.${out.feed?.skipped ? ' (Practice copy: the website is not changed.)' : ''}` : 'Nothing changed.');
      reload();
    });

  return (
    <div class="grid grid-cols-1 gap-4 pb-20">
      <PageHead title="Settings" sub="Checkout uses these at once. Words on the product pages change after the next Publish." />
      <Payment />
      {GROUPS.map((g) => (
        <Section key={g.title} title={g.title}>
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {g.keys
              .filter((k) => fields.has(k))
              .map((k) => {
                const x = fields.get(k);
                const [label, hint] = INFO[k] || [k, ''];
                if (x.type === 'bool')
                  return (
                    <div key={k} class="flex items-start justify-between gap-3 rounded-lg border border-line p-3">
                      <span>
                        <span class="block text-sm font-bold">{label}</span>
                        {hint && <span class="block text-xs text-muted">{hint}</span>}
                      </span>
                      <Toggle checked={isYes(f[k])} label={label} onChange={(v) => set(k)(v ? 'Yes' : 'No')} />
                    </div>
                  );
                if (x.type === 'choice')
                  return (
                    <Field key={k} label={label} hint={hint}>
                      <Chips label={label} value={/^closed$/i.test(f[k]) ? 'Closed' : 'Open'} options={['Open', 'Closed']} onChange={set(k)} />
                    </Field>
                  );
                return (
                  <Field key={k} label={label} hint={hint} class={x.type === 'text' && ['ClosedMessage', 'Announcement', 'AlertEmail'].includes(k) ? 'sm:col-span-2' : ''}>
                    <Input value={f[k]} onInput={set(k)} inputMode={x.type === 'money' || x.type === 'int' ? 'decimal' : undefined} placeholder={x.default === '' ? '' : String(x.default)} />
                  </Field>
                );
              })}
          </div>
        </Section>
      ))}
      {Object.keys(changed).length > 0 && (
        <div class="fixed inset-x-0 bottom-0 z-40 border-t border-lime/40 bg-surface-2">
          <div class="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <span class="text-sm font-bold">{Object.keys(changed).length} unsaved</span>
            <div class="flex gap-2">
              <Btn small onClick={() => setF(before)}>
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

function Payment() {
  const { data, error, reload } = useLoad(() => api('payment'), []);
  const [edit, setEdit] = useState(false);
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [run, busy] = useAction();
  const open = () => {
    setId(data.upiId || '');
    setName(data.upiName || '');
    setEdit(true);
  };
  const valid = UPI_ID_PATTERN.test(id.replace(/\s+/g, ''));
  const save = () =>
    run(async () => {
      const credential = await confirmWithGoogle('Changing where customers pay.');
      if (!credential) return;
      const out = await api('payment', { method: 'PUT', body: { upiId: id, upiName: name, credential } });
      notify(out.changed ? `UPI ID changed.${out.emailed ? ' An alert email was sent.' : ''}` : 'Nothing changed.');
      setEdit(false);
      reload();
    });
  return (
    <Section title="Where customers pay (UPI)">
      <ErrorBox error={error} onRetry={reload} />
      {data && !edit && (
        <div class="flex flex-wrap items-center justify-between gap-3">
          <p>
            <b class="font-mono text-lg">{data.upiId || 'not set'}</b>
            {data.upiName && <span class="ml-2 text-muted">{data.upiName}</span>}
            {!data.valid && <span class="block text-sm text-danger">Not a valid UPI ID – customers can only pay on delivery or at the shop.</span>}
          </p>
          <Btn small onClick={open}>
            Change
          </Btn>
        </div>
      )}
      {edit && (
        <div class="grid grid-cols-1 gap-3">
          <p class="text-sm text-warn">Every order shows this ID to the customer. Check it twice – a wrong ID sends money to someone else. The change is emailed to you.</p>
          <Field label="UPI ID" error={id && !valid ? 'For example onemore@okicici.' : ''}>
            <Input value={id} onInput={setId} autocomplete="off" spellcheck={false} />
          </Field>
          <Field label="Name shown in the UPI app">
            <Input value={name} onInput={setName} />
          </Field>
          <div class="flex gap-2">
            <Btn kind="lime" busy={busy} disabled={!valid} onClick={save}>
              Save
            </Btn>
            <Btn onClick={() => setEdit(false)}>Cancel</Btn>
          </div>
        </div>
      )}
    </Section>
  );
}
