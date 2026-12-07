// Runs the built site with its Functions and a local copy of the database, for trying the dashboard:
//   npm run build && npm run db:migrate:local && npm run import -- --seed && npm run dev:admin
// then open http://localhost:8788/admin/ (add that address to the Google sign-in client's origins).
// Secrets for this go in .dev.vars (never committed): OWNER_EMAIL=you@gmail.com, GOOGLE_CLIENT_ID=...
// The local database lives in .wrangler/state, the same place `npm run import` writes to.
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// wrangler.jsonc allows comments; strip them (not inside strings) before parsing.
const jsonc = readFileSync(join(root, 'workers/jobs/wrangler.jsonc'), 'utf8').replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => s || '');
const cfg = JSON.parse(jsonc.replace(/,(\s*[}\]])/g, '$1'));
const db = cfg.d1_databases.find((d) => d.binding === 'DB');
const kv = cfg.kv_namespaces.find((k) => k.binding === 'LIVE');

const wrangler = join(dirname(createRequire(import.meta.url).resolve('wrangler/package.json')), 'bin/wrangler.js');
const args = [
  wrangler,
  'pages',
  'dev',
  'dist',
  '--port',
  '8788',
  '--compatibility-date',
  cfg.compatibility_date,
  '--d1',
  `DB=${db.database_id}`,
  '--kv',
  `LIVE=${kv.id}`,
  '--persist-to',
  join(root, '.wrangler/state'),
  '--binding',
  'DATA_STORE=d1',
  '--binding',
  'SITE_URL=http://localhost:8788',
  ...process.argv.slice(2),
];
spawn(process.execPath, args, { cwd: root, stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 0));
