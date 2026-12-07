// Delivery areas (the old Delivery tab): districts customers choose at checkout, their fees and pincodes.
import { useEffect, useState } from 'preact/hooks';
import { api } from './api.js';
import { Btn, ErrorBox, Field, Input, Loading, PageHead, TextArea, Toggle, notify, useAction, useLoad } from './ui.jsx';

const toForm = (a) => ({ id: a.id, area: a.area, pincodes: a.pincodes || '', fee: a.fee ?? '', extra_kg: a.extra_kg ?? '', eta: a.eta || '', active: !!a.active });

export default function Delivery() {
  const { data, error, loading, reload } = useLoad(() => api('delivery'), []);
  const [rows, setRows] = useState(null);
  const [run, busy] = useAction();
  useEffect(() => {
    if (data) setRows(data.areas.map(toForm));
  }, [data]);

  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  if ((loading && !data) || !rows) return <Loading />;

  const dirty = JSON.stringify(rows) !== JSON.stringify(data.areas.map(toForm));
  const set = (i, k) => (v) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const move = (i, d) =>
    setRows((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const next = [...rs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const save = () =>
    run(async () => {
      const out = await api('delivery', { method: 'PUT', body: { areas: rows } });
      notify(out.feed?.skipped ? 'Saved (practice copy – the website is not changed).' : 'Saved. Checkout uses the new list now.');
      reload();
    });

  return (
    <div class="pb-20">
      <PageHead
        title="Delivery areas"
        sub="The districts customers choose at checkout, in this order. A blank fee uses the standard fee from Settings; pincodes, when filled, are the only ones accepted for that area."
        actions={
          <Btn onClick={() => setRows((rs) => [...rs, { id: null, area: '', pincodes: '', fee: '', extra_kg: '', eta: '', active: true }])}>
            + Add area
          </Btn>
        }
      />
      <ul class="grid grid-cols-1 gap-3">
        {rows.map((r, i) => (
          <li key={r.id ?? `new-${i}`} class="card grid gap-3 p-3 sm:grid-cols-[1fr_7rem_7rem_10rem]">
            <Field label="Area / district">
              <Input value={r.area} onInput={set(i, 'area')} />
            </Field>
            <Field label="Fee ₹" hint="First kg">
              <Input value={r.fee} onInput={set(i, 'fee')} inputMode="decimal" placeholder="standard" />
            </Field>
            <Field label="Extra kg ₹" hint="Each extra kg">
              <Input value={r.extra_kg} onInput={set(i, 'extra_kg')} inputMode="decimal" placeholder="standard" />
            </Field>
            <Field label="Delivery time">
              <Input value={r.eta} onInput={set(i, 'eta')} placeholder="Next day" />
            </Field>
            <Field label="Pincodes (optional)" class="sm:col-span-3" hint="Separate with commas or spaces. Leave blank to accept any valid pincode.">
              <TextArea value={r.pincodes} onInput={set(i, 'pincodes')} rows={1} inputMode="numeric" />
            </Field>
            <div class="flex items-end justify-between gap-2 sm:flex-col sm:items-end">
              <span class="flex items-center gap-2 text-sm">
                On <Toggle small checked={r.active} label={`${r.area || 'Area'} on`} onChange={set(i, 'active')} />
              </span>
              <span class="flex gap-1">
                <Btn small onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                  ↑
                </Btn>
                <Btn small onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Move down">
                  ↓
                </Btn>
                <Btn small kind="danger" onClick={() => confirm(`Remove ${r.area || 'this area'}?`) && setRows((rs) => rs.filter((_, j) => j !== i))} aria-label="Remove">
                  ✕
                </Btn>
              </span>
            </div>
          </li>
        ))}
      </ul>
      {dirty && (
        <div class="fixed inset-x-0 bottom-0 z-40 border-t border-lime/40 bg-surface-2">
          <div class="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <span class="text-sm font-bold">Unsaved changes</span>
            <div class="flex gap-2">
              <Btn small onClick={() => setRows(data.areas.map(toForm))}>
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
