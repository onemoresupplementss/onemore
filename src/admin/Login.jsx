// Sign-in page: "Sign in with Google". Only addresses the owner added on the Users page get in.
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, googleButton, loadSession } from './api.js';
import { Spinner } from './ui.jsx';

// Google blocks its sign-in inside app browsers (Instagram, Facebook); WhatsApp links open in Chrome on Android.
const inAppBrowser = () => /Instagram|FBAN|FBAV|FB_IAB|Line\/|; wv\)/i.test(navigator.userAgent);

export default function Login({ error: startError }) {
  const holder = useRef(null);
  const [error, setError] = useState(startError || '');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    googleButton(holder.current, async (credential) => {
      setBusy(true);
      setError('');
      try {
        await api('login', { method: 'POST', body: { credential } });
        await loadSession();
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
    })
      .then(() => setReady(true))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <div class="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-5 py-10">
      <p class="display text-4xl">
        one<span class="text-lime">More</span>
      </p>
      <h1 class="mt-2 text-lg font-bold text-muted">Shop dashboard</h1>
      <div class="card mt-8 p-5">
        <p class="mb-5 text-sm text-muted">Sign in with the Google account the shop owner added for you.</p>
        <div ref={holder} class="flex min-h-11 justify-center" />
        {!ready && !error && (
          <p class="flex items-center justify-center gap-2 text-sm text-muted">
            <Spinner /> Loading Google sign-in…
          </p>
        )}
        {busy && (
          <p class="mt-4 flex items-center justify-center gap-2 text-sm">
            <Spinner /> Signing in…
          </p>
        )}
        {error && (
          <p class="mt-4 text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
      {inAppBrowser() && (
        <p class="mt-4 rounded-lg border border-warn/60 p-3 text-sm text-warn">
          Google sign-in does not work inside the Instagram or Facebook app. Tap ⋮ and choose <b>Open in Chrome</b>.
        </p>
      )}
      <p class="mt-6 text-xs text-muted">Tip: in Chrome, tap ⋮ → Add to home screen to open the dashboard like an app.</p>
    </div>
  );
}
