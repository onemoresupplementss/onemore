// Users (owner): who can sign in and what they can do, and the suppliers orders can be sent to.
import { useState } from 'preact/hooks';
import { api } from './api.js';
import { Badge, Btn, Chips, ErrorBox, Field, Input, Loading, Modal, PageHead, Section, Select, Toggle, confirmWithGoogle, notify, useAction, useLoad, when } from './ui.jsx';

const ROLE_TEXT = { owner: 'Owner – everything', staff: 'Staff', supplier: 'Supplier – only orders sent to them' };

function access(u) {
  if (u.role === 'owner') return 'Everything';
  if (u.role === 'supplier') return 'Their orders (delivery details only)';
  return [u.can_products && 'Products and prices', u.can_orders && 'Orders'].filter(Boolean).join(' + ') || 'Nothing yet';
}

export default function Users({ me }) {
  const users = useLoad(() => api('users'), []);
  const sups = useLoad(() => api('suppliers'), []);
  const [editing, setEditing] = useState(null); // user row, or {} for a new one
  const [supEdit, setSupEdit] = useState(null);

  if (users.error && !users.data) return <ErrorBox error={users.error} onRetry={users.reload} />;
  if (!users.data || !sups.data) return <Loading />;
  const suppliers = sups.data.suppliers;
  const supName = (id) => suppliers.find((s) => s.id === id)?.name || '?';

  return (
    <div class="grid grid-cols-1 gap-4">
      <PageHead
        title="Users"
        sub="Everyone signs in with their own Google account. Turning someone off signs them out at once."
        actions={
          <Btn kind="lime" onClick={() => setEditing({})}>
            + Add person
          </Btn>
        }
      />
      <ul class="grid grid-cols-1 gap-2">
        {users.data.users.map((u) => (
          <li key={u.id} class={`card flex flex-wrap items-center justify-between gap-3 p-3 ${u.active ? '' : 'opacity-60'}`}>
            <div class="min-w-0">
              <p class="truncate font-semibold">
                {u.name || u.email} {u.email === me.user.email && <span class="text-xs text-muted">(you)</span>}
              </p>
              <p class="truncate text-sm text-muted">{u.email}</p>
              <p class="mt-1 flex flex-wrap gap-1.5">
                <Badge tone={u.role === 'owner' ? 'lime' : 'muted'}>{u.role}</Badge>
                <Badge>{access(u)}</Badge>
                {u.role === 'supplier' && u.supplier_id && <Badge>{supName(u.supplier_id)}</Badge>}
                {u.notify_orders ? <Badge tone="ok">gets order emails</Badge> : null}
                {!u.active && <Badge tone="bad">off</Badge>}
              </p>
              <p class="mt-1 text-xs text-muted">{u.last_login_at ? `Last sign-in ${when(u.last_login_at)}` : u.signed_in_before ? '' : 'Has not signed in yet'}</p>
            </div>
            {u.email !== users.data.ownerEmail && (
              <Btn small onClick={() => setEditing(u)}>
                Change
              </Btn>
            )}
            {u.email === users.data.ownerEmail && <span class="text-xs text-muted">Main owner (set in Cloudflare)</span>}
          </li>
        ))}
      </ul>

      <Section
        title="Suppliers"
        actions={
          <Btn small onClick={() => setSupEdit({})}>
            + Add supplier
          </Btn>
        }
      >
        <p class="mb-3 text-sm text-muted">Orders you send to a supplier show on their own page (name, phone, address and items – never prices or payment). Add a supplier here, then add a person with the Supplier role.</p>
        <ul class="grid grid-cols-1 gap-2">
          {suppliers.map((s) => (
            <li key={s.id} class={`flex items-center justify-between gap-3 rounded-lg border border-line p-3 ${s.active ? '' : 'opacity-60'}`}>
              <span>
                <b>{s.name}</b> {s.phone && <span class="text-sm text-muted">{s.phone}</span>}
                {!s.active && <Badge tone="bad">off</Badge>}
                {s.notes && <span class="block text-xs text-muted">{s.notes}</span>}
              </span>
              <Btn small onClick={() => setSupEdit(s)}>
                Change
              </Btn>
            </li>
          ))}
        </ul>
      </Section>

      {editing && <UserModal key={editing.id ?? 'new'} u={editing} suppliers={suppliers.filter((s) => s.active)} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), users.reload())} />}
      {supEdit && <SupplierModal key={supEdit.id ?? 'new'} s={supEdit} onClose={() => setSupEdit(null)} onSaved={() => (setSupEdit(null), sups.reload())} />}
    </div>
  );
}

function UserModal({ u, suppliers, onClose, onSaved }) {
  const isNew = !u.id;
  const [f, setF] = useState(() => ({ email: u.email || '', name: u.name || '', role: u.role || 'staff', can_products: !!u.can_products, can_orders: u.id ? !!u.can_orders : true, notify_orders: !!u.notify_orders, supplier_id: u.supplier_id || suppliers[0]?.id || '', active: u.id ? !!u.active : true }));
  const [run, busy] = useAction();
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const save = () =>
    run(async () => {
      const credential = await confirmWithGoogle(isNew ? `Giving ${f.email} access to the dashboard.` : `Changing ${u.email}'s access.`);
      if (!credential) return;
      const values = { name: f.name, role: f.role, can_products: f.can_products, can_orders: f.can_orders, notify_orders: f.notify_orders, supplier_id: f.role === 'supplier' ? Number(f.supplier_id) || null : null, active: f.active };
      if (isNew) await api('users', { method: 'POST', body: { ...values, email: f.email, credential } });
      else await api(`users/${u.id}`, { method: 'PATCH', body: { changes: values, credential } });
      notify(isNew ? `${f.email} can sign in now.` : 'Saved.');
      onSaved();
    });
  return (
    <Modal open onClose={onClose} title={isNew ? 'Add a person' : `Change ${u.email}`}>
      <div class="grid grid-cols-1 gap-3">
        {isNew && (
          <Field label="Google email" hint="The Gmail (or Google Workspace) address they sign in with.">
            <Input value={f.email} onInput={set('email')} type="email" autocomplete="off" />
          </Field>
        )}
        <Field label="Name">
          <Input value={f.name} onInput={set('name')} />
        </Field>
        <Field label="Role">
          <Chips
            label="Role"
            value={f.role}
            onChange={set('role')}
            options={[
              ['staff', 'Staff'],
              ['supplier', 'Supplier'],
              ['owner', 'Owner'],
            ]}
          />
        </Field>
        <p class="text-xs text-muted">{ROLE_TEXT[f.role]}</p>
        {f.role === 'staff' && (
          <>
            <Row label="Products, prices, stock, photos, delivery areas" checked={f.can_products} onChange={set('can_products')} />
            <Row label="Orders (status, customer details, send to supplier – never payment or UPI)" checked={f.can_orders} onChange={set('can_orders')} />
          </>
        )}
        {f.role === 'supplier' &&
          (suppliers.length ? (
            <Field label="Works for">
              <Select value={String(f.supplier_id)} onChange={set('supplier_id')} options={suppliers.map((s) => [String(s.id), s.name])} />
            </Field>
          ) : (
            <p class="text-sm text-warn">Add the supplier first (Suppliers, below the list).</p>
          ))}
        {f.role !== 'supplier' && <Row label="Email them about new orders (their address must be verified in Cloudflare Email)" checked={f.notify_orders} onChange={set('notify_orders')} />}
        {!isNew && <Row label="Can sign in" checked={f.active} onChange={set('active')} />}
        {f.role === 'owner' && <p class="text-sm text-warn">An owner sees costs, payments and the UPI ID, and can change users.</p>}
        <div class="flex gap-2">
          <Btn kind="lime" busy={busy} onClick={save} disabled={isNew && !f.email}>
            {isNew ? 'Add' : 'Save'}
          </Btn>
          <Btn onClick={onClose}>Cancel</Btn>
        </div>
      </div>
    </Modal>
  );
}

function Row({ label, checked, onChange }) {
  return (
    <div class="flex items-center justify-between gap-3 rounded-lg border border-line p-3">
      <span class="text-sm">{label}</span>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function SupplierModal({ s, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ name: s.name || '', phone: s.phone || '', notes: s.notes || '', active: s.id ? !!s.active : true }));
  const [run, busy] = useAction();
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const save = () =>
    run(async () => {
      if (s.id) await api(`suppliers/${s.id}`, { method: 'PATCH', body: f });
      else await api('suppliers', { method: 'POST', body: f });
      notify('Saved.');
      onSaved();
    });
  return (
    <Modal open onClose={onClose} title={s.id ? `Change ${s.name}` : 'Add a supplier'}>
      <div class="grid grid-cols-1 gap-3">
        <Field label="Name">
          <Input value={f.name} onInput={set('name')} />
        </Field>
        <Field label="Phone">
          <Input value={f.phone} onInput={set('phone')} inputMode="tel" />
        </Field>
        <Field label="Notes (only you see this)">
          <Input value={f.notes} onInput={set('notes')} />
        </Field>
        {s.id && <Row label="Can receive orders" checked={f.active} onChange={set('active')} />}
        <div class="flex gap-2">
          <Btn kind="lime" busy={busy} onClick={save}>
            Save
          </Btn>
          <Btn onClick={onClose}>Cancel</Btn>
        </div>
      </div>
    </Modal>
  );
}
