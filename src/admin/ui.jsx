// Small building blocks shared by the dashboard screens (styles come from src/styles/global.css).
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { formatINR } from '../shared/order.js';
import { googleButton, signal, useSignal } from './api.js';

/* ---------- formatting ---------- */

export const money = (n) => (n === null || n === undefined || n === '' ? '–' : formatINR(n));

const dtf = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const dfy = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

/** "8 Dec, 3:05 pm" in India time. Accepts milliseconds or an ISO string. */
export function when(t) {
  if (t === null || t === undefined || t === '') return '–';
  const d = new Date(typeof t === 'string' && /^\d+$/.test(t) ? Number(t) : t);
  if (Number.isNaN(d.getTime())) return '–';
  return Date.now() - d.getTime() > 300 * 86400_000 ? dfy.format(d) : dtf.format(d);
}

export function ago(t) {
  const ms = Date.now() - new Date(t).getTime();
  if (!Number.isFinite(ms)) return '';
  const m = Math.round(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : when(t);
}

export const cx = (...c) => c.filter(Boolean).join(' ');

/* ---------- loading data ---------- */

/** { data, error, loading, reload, setData } for an async loader. Keeps old data while reloading. */
export function useLoad(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const run = useCallback(async () => {
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await loader();
      if (n === seq.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (n === seq.current) setState((s) => ({ ...s, error, loading: false }));
    }
  }, deps);
  useEffect(() => {
    run();
  }, [run]);
  return { ...state, reload: run, setData: (fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })) };
}

/** Runs an action with a busy flag; errors become a toast. Returns [run, busy]. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (fn, { ok } = {}) => {
    if (busy) return undefined;
    setBusy(true);
    try {
      const out = await fn();
      if (ok) notify(ok);
      return out;
    } catch (err) {
      notify(err.message || String(err), 'bad');
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return [run, busy];
}

/* ---------- notices ---------- */

const toasts = signal([]);
let toastId = 0;

export function notify(text, tone = 'ok') {
  const id = ++toastId;
  toasts.set((list) => [...list.slice(-2), { id, text, tone }]);
  setTimeout(() => toasts.set((list) => list.filter((t) => t.id !== id)), tone === 'bad' ? 8000 : 3500);
}

export function Toasts() {
  const list = useSignal(toasts);
  return (
    <div class="pointer-events-none fixed inset-x-3 bottom-20 z-[70] flex flex-col items-center gap-2 sm:bottom-6" role="status" aria-live="polite">
      {list.map((t) => (
        <div
          key={t.id}
          class={cx('toast-in pointer-events-auto w-full max-w-md rounded-xl border px-4 py-3 text-sm font-semibold shadow-2xl shadow-black/60', t.tone === 'bad' ? 'border-danger/50 bg-[#2a1210] text-danger' : 'border-lime/40 bg-surface-2 text-fg')}
          onClick={() => toasts.set((l) => l.filter((x) => x.id !== t.id))}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

/* ---------- controls ---------- */

export function Btn({ kind = 'ghost', small, busy, class: extra, children, type = 'button', ...rest }) {
  return (
    <button
      type={type}
      class={cx('btn', kind === 'lime' && 'btn-lime', kind === 'ghost' && 'btn-ghost', kind === 'danger' && 'border border-danger/60 text-danger hover:bg-danger/10', kind === 'plain' && 'hover:bg-surface-2', small && '!min-h-9 !px-3 !py-1.5 text-sm', extra)}
      disabled={busy || rest.disabled}
      aria-busy={busy ? 'true' : undefined}
      {...rest}
    >
      {busy ? <Spinner /> : null}
      {children}
    </button>
  );
}

export function Spinner({ big }) {
  return <span class={cx('inline-block animate-spin rounded-full border-2 border-current border-t-transparent', big ? 'size-8' : 'size-4')} aria-hidden="true" />;
}

export function Field({ label, hint, error, children, class: extra }) {
  return (
    <label class={cx('block', extra)}>
      {label && <span class="label">{label}</span>}
      {children}
      {error ? <span class="mt-1 block text-sm text-danger">{error}</span> : hint ? <span class="mt-1 block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Input({ value, onInput, class: extra, ...rest }) {
  return <input class={cx('field', extra)} value={value ?? ''} onInput={(e) => onInput?.(e.currentTarget.value)} {...rest} />;
}

export function TextArea({ value, onInput, rows = 3, class: extra, ...rest }) {
  return <textarea class={cx('field', extra)} rows={rows} value={value ?? ''} onInput={(e) => onInput?.(e.currentTarget.value)} {...rest} />;
}

export function Select({ value, onChange, options, class: extra, ...rest }) {
  return (
    <select class={cx('field', extra)} value={value ?? ''} onChange={(e) => onChange?.(e.currentTarget.value)} {...rest}>
      {options.map((o) => {
        const [v, label] = Array.isArray(o) ? o : [o, o];
        return (
          <option key={v} value={v}>
            {label}
          </option>
        );
      })}
    </select>
  );
}

/** On/off switch. */
export function Toggle({ checked, onChange, label, disabled, small }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked ? 'true' : 'false'}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      class={cx('relative inline-flex shrink-0 items-center rounded-full border transition-colors', small ? 'h-6 w-10' : 'h-7 w-12', checked ? 'border-lime bg-lime' : 'border-line bg-surface-2', disabled && 'opacity-50')}
    >
      <span class={cx('inline-block rounded-full transition-transform', small ? 'size-4' : 'size-5', checked ? (small ? 'translate-x-5 bg-ink' : 'translate-x-6 bg-ink') : 'translate-x-1 bg-muted')} />
    </button>
  );
}

/** Row of pill buttons, one chosen. */
export function Chips({ value, options, onChange, disabled, label }) {
  return (
    <div class="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
      {options.map((o) => {
        const [v, text] = Array.isArray(o) ? o : [o, o];
        return (
          <button key={v} type="button" role="radio" class="chip" aria-checked={value === v ? 'true' : 'false'} disabled={disabled} onClick={() => value !== v && onChange(v)}>
            {text}
          </button>
        );
      })}
    </div>
  );
}

const TONES = {
  lime: 'border-lime/50 text-lime',
  ok: 'border-ok/50 text-ok',
  warn: 'border-warn/60 text-warn',
  bad: 'border-danger/60 text-danger',
  muted: 'border-line text-muted',
};

export function Badge({ tone = 'muted', children, title }) {
  return (
    <span class={cx('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-bold', TONES[tone])} title={title}>
      {children}
    </span>
  );
}

export const statusTone = (s) => ({ New: 'lime', Packed: 'warn', 'Ready for pickup': 'warn', Delivered: 'ok', Cancelled: 'bad' })[s] || 'muted';
export const paymentTone = (p) => ({ Paid: 'ok', Pending: 'warn', Refunded: 'muted' })[p] || 'muted';

export function ErrorBox({ error, onRetry }) {
  if (!error) return null;
  return (
    <div class="card flex flex-wrap items-center justify-between gap-3 border-danger/50 p-4 text-sm text-danger">
      <span class="min-w-0 [overflow-wrap:anywhere]">{error.message || String(error)}</span>
      {onRetry && (
        <Btn small onClick={onRetry}>
          Try again
        </Btn>
      )}
    </div>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div class="flex items-center justify-center gap-3 py-16 text-muted">
      <Spinner big />
      <span>{label}</span>
    </div>
  );
}

export function Empty({ children }) {
  return <p class="card p-6 text-center text-muted">{children}</p>;
}

export function Section({ title, actions, children, class: extra }) {
  return (
    <section class={cx('card p-4', extra)}>
      {(title || actions) && (
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 class="text-base font-extrabold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHead({ title, sub, actions, back }) {
  return (
    <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div class="min-w-0">
        {back && (
          <a href={back} class="mb-1 inline-block text-sm text-muted hover:text-fg">
            ← Back
          </a>
        )}
        <h1 class="display text-2xl sm:text-3xl">{title}</h1>
        {sub && <p class="mt-1 text-sm text-muted">{sub}</p>}
      </div>
      {actions && <div class="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/* ---------- dialog ---------- */

export function Modal({ open, onClose, title, children, wide }) {
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    document.body.style.overflow = 'hidden';
    box.current?.querySelector('input,select,textarea,button')?.focus();
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      if (prev instanceof HTMLElement) prev.focus();
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div class="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div class="sheet-fade absolute inset-0 bg-black/70" onClick={onClose} />
      <div ref={box} class={cx('relative max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl border border-line bg-ink p-5 shadow-2xl sm:rounded-2xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
        <div class="mb-4 flex items-center justify-between gap-3">
          <h2 class="text-lg font-extrabold">{title}</h2>
          <button type="button" class="inline-flex size-10 items-center justify-center rounded-lg hover:bg-surface-2" onClick={onClose} aria-label="Close">
            <svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/* ---------- "confirm it's you" with Google (UPI ID and user changes) ---------- */

const confirmState = signal(null);

/** Resolves with a fresh Google ID token, or null when the person closes the box. */
export function confirmWithGoogle(reason) {
  return new Promise((resolve) => confirmState.set({ reason, resolve }));
}

export function GoogleConfirmHost() {
  const st = useSignal(confirmState);
  const holder = useRef(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!st || !holder.current) return;
    setError('');
    googleButton(
      holder.current,
      (credential) => {
        confirmState.set(null);
        st.resolve(credential);
      },
      { text: 'continue_with' },
    ).catch((err) => setError(err.message));
  }, [st]);
  const close = () => {
    confirmState.set(null);
    st?.resolve(null);
  };
  return (
    <Modal open={!!st} onClose={close} title="Confirm it's you">
      <p class="mb-4 text-sm text-muted">{st?.reason} For safety, sign in with Google once more.</p>
      <div ref={holder} class="flex min-h-11 justify-center" />
      {error && <p class="mt-3 text-sm text-danger">{error}</p>}
    </Modal>
  );
}
