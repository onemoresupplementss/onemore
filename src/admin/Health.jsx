// Status (owner): is everything connected and running, publish, test email and backups.
// Replaces the sheet's SiteStatus box and the Apps Script selfTest.
import { useState } from 'preact/hooks';
import { api, apiUrl } from './api.js';
import { Badge, Btn, ErrorBox, Field, Input, Loading, PageHead, Section, ago, notify, useAction, useLoad, when } from './ui.jsx';

const CONNECTIONS = [
  ['database', 'Database (D1)', 'Pages → Settings → Bindings → D1 "DB".'],
  ['priceFeed', 'Live prices (KV)', 'Binding "LIVE" – the website reads prices and stock from it.'],
  ['email', 'Email (jobs Worker)', 'Service binding "JOBS" to the onemore-jobs Worker.'],
  ['googleSignIn', 'Google sign-in', 'GOOGLE_CLIENT_ID.'],
  ['deployHook', 'Website rebuild', 'DEPLOY_HOOK_URL (Publish button).'],
  ['photos', 'Photo upload', 'GITHUB_TOKEN and GITHUB_REPO.'],
  ['buildKey', 'Build reads the database', 'BUILD_KEY (and CATALOG_URL in the build settings).'],
];

export default function Health({ me }) {
  const { data, error, loading, reload } = useLoad(() => api('health'), []);
  const [run, busy] = useAction();
  const [to, setTo] = useState(me.user.email);

  if (error && !data) return <ErrorBox error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  const m = data.meta;
  const cronLate = !m.lastCronAt || Date.now() - Date.parse(m.lastCronAt) > 30 * 60_000;
  const tokenDays = data.github?.expires ? Math.floor((Date.parse(data.github.expires) - Date.now()) / 86400_000) : null;

  const publish = () => run(() => api('publish', { method: 'POST' }).then(reload), { ok: 'Website rebuild started – live in about 2 minutes.' });
  const feed = () =>
    run(async () => {
      const out = await api('feed', { method: 'POST' });
      notify(out.skipped ? 'Practice copy: nothing sent.' : out.changed ? 'Prices sent to the website.' : 'The website already had these prices.');
      reload();
    });
  const testEmail = () => run(() => api('test-email', { method: 'POST', body: { to } }), { ok: `Test email sent to ${to}. Check the inbox (and spam).` });

  return (
    <div class="grid grid-cols-1 gap-4">
      <PageHead title="Status" actions={<Btn onClick={reload}>Refresh</Btn>} />

      <Section title="Mode">
        {data.live ? (
          <p>
            <Badge tone="ok">Live</Badge> The website takes orders from this database.
          </p>
        ) : (
          <p class="text-sm">
            <Badge tone="warn">{data.mode === 'live' ? 'Live, but not connected' : 'Practice copy'}</Badge>{' '}
            {data.mode === 'live' ? 'The database is marked live but the website still uses the Google Sheet (DATA_STORE).' : `Imported from the sheets ${when(m.importedAt)}. The website still uses the Google Sheet; nothing here reaches customers. The README's switch-over steps make it live.`}
          </p>
        )}
        <p class="mt-2 text-xs text-muted">Website order store: {data.connections.dataStore}</p>
      </Section>

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Connections">
          <ul class="grid grid-cols-1 gap-2 text-sm">
            {CONNECTIONS.map(([k, label, hint]) => (
              <li key={k} class="flex items-start gap-2">
                <span class={data.connections[k] ? 'text-ok' : 'text-danger'} aria-hidden="true">
                  {data.connections[k] ? '✓' : '✕'}
                </span>
                <span>
                  {label}
                  {!data.connections[k] && <span class="block text-xs text-muted">Missing: {hint}</span>}
                </span>
              </li>
            ))}
          </ul>
          {data.github && (
            <p class={`mt-3 text-sm ${data.github.ok && (tokenDays === null || tokenDays > 14) ? 'text-muted' : 'text-warn'}`}>
              GitHub token: {data.github.ok ? 'works' : `refused (${data.github.status})`}
              {tokenDays !== null && ` · expires in ${tokenDays} days – make a new one before then`}
            </p>
          )}
        </Section>

        <Section title="Background jobs">
          <dl class="grid grid-cols-1 gap-1.5 text-sm">
            <Item k="Last check" v={m.lastCronAt ? ago(m.lastCronAt) : 'never'} bad={cronLate} hint={cronLate ? 'The jobs Worker runs every 10 minutes. Not seen for 30 minutes: check it is deployed.' : ''} />
            <Item k="Prices on website" v={m.feedAt ? ago(m.feedAt) : '–'} bad={m.feedDirty} hint={m.feedDirty ? 'Waiting to be sent – retried within 10 minutes.' : ''} />
            <Item k="Last build" v={m.lastBuildAt ? when(m.lastBuildAt) : '–'} />
            <Item k="Last publish" v={m.lastPublishAt ? when(m.lastPublishAt) : '–'} />
            <Item k="Product pages" v={m.unpublished ? 'Changes waiting for Publish (or tonight’s rebuild)' : 'Up to date'} />
            {m.lastEmailError && <Item k="Last email error" v={m.lastEmailError} bad />}
          </dl>
          <div class="mt-3 flex flex-wrap gap-2">
            <Btn small busy={busy} onClick={publish} disabled={!data.live}>
              Publish now
            </Btn>
            <Btn small busy={busy} onClick={feed}>
              Send prices now
            </Btn>
          </div>
        </Section>
      </div>

      <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Test email">
          <p class="mb-3 text-sm text-muted">Order alerts only reach addresses verified in Cloudflare (Email → Destination addresses).</p>
          <div class="flex gap-2">
            <Field class="flex-1">
              <Input value={to} onInput={setTo} type="email" aria-label="Send test email to" />
            </Field>
            <Btn busy={busy} onClick={testEmail}>
              Send
            </Btn>
          </div>
        </Section>

        <Section title="Backup">
          <p class="mb-3 text-sm text-muted">
            A copy of everything is also emailed to you every Monday at 5 am. Keep downloads private – they contain customers' phone numbers and addresses.
          </p>
          <div class="flex flex-wrap gap-2">
            <a class="btn btn-ghost" href={apiUrl('export?format=json')} download>
              Full backup (JSON)
            </a>
            <a class="btn btn-ghost" href={apiUrl('export?format=csv')} download>
              Orders for Excel (CSV)
            </a>
          </div>
          <p class="mt-3 text-xs text-muted">
            {data.counts.orders} orders · {data.counts.products} products · {data.counts.users} people · last order {data.counts.lastOrder || '–'}
          </p>
        </Section>
      </div>
    </div>
  );
}

function Item({ k, v, bad, hint }) {
  return (
    <div class="flex gap-3">
      <dt class="w-36 shrink-0 text-muted">{k}</dt>
      <dd class={bad ? 'text-warn' : ''}>
        {v}
        {hint && <span class="block text-xs text-muted">{hint}</span>}
      </dd>
    </div>
  );
}
