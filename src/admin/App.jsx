// The dashboard at /admin/: sign-in, the menu for each kind of user, and the screens.
import { useEffect, useState } from 'preact/hooks';
import { api, loadSession, rev, session, signOut, useSignal } from './api.js';
import { href, useRoute } from './router.js';
import { Btn, GoogleConfirmHost, Loading, Toasts, cx, notify, useAction, when } from './ui.jsx';
import Login from './Login.jsx';
import Orders from './Orders.jsx';
import OrderDetail from './OrderDetail.jsx';
import NewOrder from './NewOrder.jsx';
import Products from './Products.jsx';
import ProductEdit from './ProductEdit.jsx';
import Delivery from './Delivery.jsx';
import Customers from './Customers.jsx';
import Settings from './Settings.jsx';
import Users from './Users.jsx';
import Health from './Health.jsx';
import Supplier from './Supplier.jsx';

const NAV = [
  { path: '/orders', label: 'Orders', perm: 'orders' },
  { path: '/products', label: 'Products', perm: 'products' },
  { path: '/delivery', label: 'Delivery', perm: 'products' },
  { path: '/customers', label: 'Customers', perm: 'orders' },
  { path: '/settings', label: 'Settings', perm: 'owner' },
  { path: '/users', label: 'Users', perm: 'owner' },
  { path: '/health', label: 'Status', perm: 'owner' },
];

const POLL_MS = 30_000;

function usePolling(enabled) {
  useEffect(() => {
    if (!enabled) return undefined;
    let timer;
    const tick = async () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        try {
          rev.set(await api('rev'));
        } catch {
          // offline for a moment - try again next time
        }
      }
      timer = setTimeout(tick, POLL_MS);
    };
    const onVisible = () => document.visibilityState === 'visible' && tick();
    tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);
}

export default function App() {
  const s = useSignal(session);
  useEffect(() => {
    loadSession();
  }, []);
  usePolling(!!s?.user);

  if (s === undefined) return <Loading label="Opening the dashboard…" />;
  if (s === null) return <Login />;
  if (s.error)
    return (
      <div class="mx-auto max-w-md px-5 py-16">
        <p class="card p-5 text-danger">{s.error}</p>
        <Btn class="mt-4" onClick={() => location.reload()}>
          Try again
        </Btn>
      </div>
    );
  return (
    <>
      <Shell me={s} />
      <Toasts />
      <GoogleConfirmHost />
    </>
  );
}

function Shell({ me }) {
  const { user } = me;
  const route = useRoute();
  const [menu, setMenu] = useState(false);
  const nav = NAV.filter((n) => user.can[n.perm]);
  const supplierOnly = user.role === 'supplier';
  const first = supplierOnly ? '/supplier' : nav[0]?.path || '/';
  const section = route.parts[0] || '';
  useEffect(() => {
    if (!section) location.replace(href(first));
    setMenu(false);
  }, [section]);

  return (
    <div class="min-h-dvh pb-24">
      <PracticeBanner me={me} />
      <header class="sticky top-0 z-40 border-b border-line bg-ink/95 backdrop-blur">
        <div class="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
          <a href={href(first)} class="display shrink-0 text-xl">
            one<span class="text-lime">More</span>
          </a>
          <nav class="no-scrollbar -mx-1 flex min-w-0 flex-1 gap-1 overflow-x-auto px-1" aria-label="Dashboard">
            {!supplierOnly &&
              nav.map((n) => (
                <a key={n.path} href={href(n.path)} class={cx('whitespace-nowrap rounded-lg px-3 py-2 text-sm font-bold', `/${section}` === n.path ? 'bg-surface-2 text-lime' : 'text-muted hover:text-fg')} aria-current={`/${section}` === n.path ? 'page' : undefined}>
                  {n.label}
                </a>
              ))}
          </nav>
          <div class="relative shrink-0">
            <button type="button" class="flex size-10 items-center justify-center rounded-full border border-line font-black uppercase" onClick={() => setMenu(!menu)} aria-expanded={menu ? 'true' : 'false'} aria-label="Account">
              {(user.name || user.email).slice(0, 1)}
            </button>
            {menu && (
              <div class="card absolute right-0 top-12 z-50 w-64 p-3 shadow-xl shadow-black/15">
                <p class="truncate text-sm font-bold">{user.name || user.email}</p>
                <p class="truncate text-xs text-muted">{user.email}</p>
                <p class="mt-1 text-xs text-muted">{user.role === 'owner' ? 'Owner' : user.role === 'supplier' ? 'Supplier' : `Staff: ${[user.can.products && 'products', user.can.orders && 'orders'].filter(Boolean).join(' + ') || 'no access yet'}`}</p>
                <Btn small class="mt-3 w-full" onClick={signOut}>
                  Sign out
                </Btn>
              </div>
            )}
          </div>
        </div>
      </header>
      {user.can.products && <PublishBar />}
      <main class="mx-auto max-w-6xl px-4 py-5">
        <Screen route={route} user={user} me={me} />
      </main>
    </div>
  );
}

function Screen({ route, user, me }) {
  const [a, b] = route.parts;
  const can = user.can;
  if (user.role === 'supplier') return <Supplier />;
  if (a === 'orders' && can.orders) {
    if (b === 'new') return <NewOrder />;
    if (b) return <OrderDetail id={b} user={user} />;
    return <Orders query={route.query} />;
  }
  if (a === 'products' && can.products) {
    if (b) return <ProductEdit id={b === 'new' ? null : b} group={route.query.get('group') || ''} user={user} />;
    return <Products user={user} query={route.query} />;
  }
  if (a === 'delivery' && can.products) return <Delivery />;
  if (a === 'customers' && can.orders) return <Customers />;
  if (a === 'settings' && can.owner) return <Settings />;
  if (a === 'users' && can.owner) return <Users me={me} />;
  if (a === 'health' && can.owner) return <Health me={me} />;
  if (!a) return <Loading />;
  return (
    <p class="card p-6 text-muted">
      This page is not available for your account. <a class="text-lime underline" href="#/">Go to the start</a>
    </p>
  );
}

function PracticeBanner({ me }) {
  const r = useSignal(rev);
  const mode = r?.mode || me.mode;
  if (mode === 'live' && me.live) return null;
  return (
    <div class="bg-warn px-4 py-1.5 text-center text-xs font-bold text-ink">
      {mode === 'live'
        ? 'The database is marked live, but the website still takes orders from the Google Sheet (DATA_STORE is not d1).'
        : `Practice copy${me.importedAt ? ` of the sheets from ${when(me.importedAt)}` : ''} – changes here do not reach the website and no emails are sent.`}
    </div>
  );
}

function PublishBar() {
  const r = useSignal(rev);
  const [run, busy] = useAction();
  if (!r || (!r.unpublished && !r.feedDirty)) return null;
  const live = r.mode === 'live';
  const pushFeed = () =>
    run(async () => {
      const out = await api('feed', { method: 'POST' });
      rev.set({ ...r, feedDirty: !!out.pending });
      notify(out.skipped ? 'Practice copy: nothing sent.' : 'Prices and stock sent to the website.');
    });
  const publish = () =>
    run(
      async () => {
        await api('publish', { method: 'POST' });
      },
      { ok: 'Website rebuild started – it is live in about 2 minutes.' },
    );
  return (
    <div class="border-b border-line bg-surface">
      <div class="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm">
        {r.feedDirty && live && (
          <span class="flex items-center gap-2 text-warn">
            Prices not on the website yet.
            <Btn small busy={busy} onClick={pushFeed}>
              Send now
            </Btn>
          </span>
        )}
        {r.unpublished > 0 && (
          <span class="flex flex-wrap items-center gap-2 text-muted">
            {live ? 'Changes not on the product pages yet – they are rebuilt tonight at 5 am.' : 'Changes not on the product pages yet (practice copy – the website is not rebuilt from it).'}
            {live && (
              <Btn small kind="lime" busy={busy} onClick={publish}>
                Publish now
              </Btn>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
