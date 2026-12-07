// Talking to /api/admin/*, the signed-in session, Google sign-in, and small shared state for the dashboard.
import { useEffect, useState } from 'preact/hooks';
import { url } from '../lib/env.js';

/* ---------- tiny observable values ---------- */

export function signal(initial) {
  let value = initial;
  const subs = new Set();
  return {
    get: () => value,
    set(next) {
      value = typeof next === 'function' ? next(value) : next;
      subs.forEach((fn) => fn(value));
    },
    sub(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

export function useSignal(s) {
  const [v, setV] = useState(s.get());
  useEffect(() => {
    setV(s.get());
    return s.sub(setV);
  }, [s]);
  return v;
}

/** undefined = still checking, null = signed out, otherwise the /api/admin/me answer. */
export const session = signal(undefined);
/** The polled /api/admin/rev answer: catalogRev, ordersRev, unpublished, feedDirty, mode. */
export const rev = signal(null);

/* ---------- API ---------- */

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'error', details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const apiUrl = (path) => url(`/api/admin/${path}`);

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(apiUrl(path), {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('Could not reach the server. Check the internet connection and try again.', { code: 'offline' });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data || data.ok === false) {
    if (res.status === 401 && data?.error === 'signed_out') session.set(null);
    throw new ApiError(data?.message || `The server answered ${res.status}. Please try again.`, { status: res.status, code: data?.error || 'http', details: data?.details });
  }
  return data;
}

export async function loadSession() {
  try {
    session.set(await api('me'));
  } catch (err) {
    session.set(err.status === 401 ? null : { error: err.message });
  }
}

export async function signOut() {
  await api('logout', { method: 'POST' }).catch(() => {});
  try {
    window.google?.accounts?.id?.disableAutoSelect();
  } catch {
    // Google script not loaded - nothing to forget
  }
  session.set(null);
}

/* ---------- Google sign-in (Google Identity Services) ---------- */

let gisPromise = null;
let gisClientId = '';
let onCredential = () => {};

function loadGis() {
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve(window.google);
      s.onerror = () => {
        gisPromise = null;
        reject(new Error('Could not load Google sign-in. Check the connection, or open this page in Chrome.'));
      };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}

let configPromise = null;
export function adminConfig() {
  if (!configPromise) configPromise = api('config').catch((err) => ((configPromise = null), Promise.reject(err)));
  return configPromise;
}

/**
 * Draws the "Sign in with Google" button in `el`. `handler(credential)` gets each new ID token.
 * The same Google setup serves the sign-in page and the "confirm it's you" step.
 */
export async function googleButton(el, handler, { text = 'signin_with' } = {}) {
  const { googleClientId } = await adminConfig();
  if (!googleClientId) throw new Error('Google sign-in is not set up yet: add GOOGLE_CLIENT_ID in Cloudflare (see README).');
  const google = await loadGis();
  onCredential = handler;
  if (gisClientId !== googleClientId) {
    google.accounts.id.initialize({
      client_id: googleClientId,
      callback: (r) => onCredential(r.credential),
      auto_select: false,
      cancel_on_tap_outside: true,
      context: 'signin',
    });
    gisClientId = googleClientId;
  }
  el.replaceChildren();
  google.accounts.id.renderButton(el, { theme: 'filled_black', size: 'large', shape: 'pill', text, width: Math.min(320, el.clientWidth || 320) });
}

/* ---------- unsaved edits ---------- */

/** Product quick edits waiting for "Save": id -> { version, changes }. Kept while moving between screens. */
export const pendingProducts = signal(new Map());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (pendingProducts.get().size) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}
