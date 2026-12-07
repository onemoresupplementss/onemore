// Hash routes (#/orders/ORD-1234): the dashboard is one static page, so links work without server routes.
import { useEffect, useState } from 'preact/hooks';

export function parseHash(hash = location.hash) {
  const h = hash.replace(/^#\/?/, '');
  const [p, q = ''] = h.split('?');
  return { parts: p.split('/').filter(Boolean).map((s) => decodeURIComponent(s)), query: new URLSearchParams(q) };
}

export function useRoute() {
  const [r, setR] = useState(() => parseHash());
  useEffect(() => {
    const on = () => {
      setR(parseHash());
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

export const href = (path) => `#${path}`;

export function go(path, { replace = false } = {}) {
  if (replace) {
    history.replaceState(null, '', href(path));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else location.hash = href(path);
}

/** Changes ?query values in place (no new history entry), e.g. the order list's tab and search. */
export function setQuery(values) {
  const { parts, query } = parseHash();
  for (const [k, v] of Object.entries(values)) {
    if (v === '' || v === null || v === undefined) query.delete(k);
    else query.set(k, v);
  }
  const qs = query.toString();
  history.replaceState(null, '', href(`/${parts.map(encodeURIComponent).join('/')}${qs ? `?${qs}` : ''}`));
}
