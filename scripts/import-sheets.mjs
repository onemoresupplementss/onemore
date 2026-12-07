// Copies the Google Sheets into the dashboard's database (Cloudflare D1), then checks the copy.
//
//   node scripts/import-sheets.mjs                     sheets -> the local test database (wrangler pages dev)
//   node scripts/import-sheets.mjs --seed              starter catalogue (data/seed) -> local, no orders
//   node scripts/import-sheets.mjs --staging           sheets -> onemore-staging (practice copy)
//   node scripts/import-sheets.mjs --production        sheets -> onemore, as a practice copy (rehearsal)
//   node scripts/import-sheets.mjs --live              sheets -> onemore, live (switch-over day only - README)
//   add --force to replace a database that is already live (orders taken since would be lost!)
//
// Reads APPS_SCRIPT_URL and APPS_SCRIPT_KEY (the same values as in Cloudflare) from .env or the environment.
// Products, settings, delivery areas, orders, the price log and the UPI ID are replaced; users and the
// change history are kept. Runs again safely. The SQL file holds customers' details: it is deleted at the end.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFeed, normalizeCatalog, todayIST } from '../src/shared/catalog.js';
import { deliveryToSheetRow, infoToSheetRow, productToSheetRow } from '../functions/_lib/db.js';
import { importSql } from './lib/import-map.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
try {
  process.loadEnvFile(join(root, '.env'));
} catch {
  // no .env file
}

const args = new Set(process.argv.slice(2));
const flag = (f) => args.has(f);
const target = flag('--live') || flag('--production') ? 'production' : flag('--staging') ? 'staging' : 'local';
const mode = flag('--live') ? 'live' : 'rehearsal';
const fromSeed = flag('--seed');
if (fromSeed && target !== 'local') fail('--seed only goes into the local test database.');

const config = join(root, 'workers/jobs/wrangler.jsonc');
const wranglerBin = join(dirname(createRequire(import.meta.url).resolve('wrangler/package.json')), 'bin/wrangler.js');
const dbName = target === 'staging' ? 'onemore-staging' : 'onemore';
const where = target === 'local' ? ['--local', '--persist-to', join(root, '.wrangler/state')] : ['--remote'];
const envArgs = target === 'staging' ? ['--env', 'staging'] : [];

function fail(msg) {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
}

function wrangler(extra, { json = false } = {}) {
  const res = spawnSync(process.execPath, [wranglerBin, 'd1', 'execute', dbName, '--config', config, ...envArgs, ...where, ...extra, ...(json ? ['--json'] : []), '--yes'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, CI: '1' },
  });
  if (res.status !== 0) {
    const out = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
    throw new Error(out.slice(-2000) || `wrangler exited with ${res.status}`);
  }
  if (!json) return res.stdout;
  const parsed = JSON.parse(res.stdout);
  return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((r) => r.results || []);
}

const query = (sql) => wrangler(['--command', sql], { json: true });

async function appsScript(action) {
  const url = process.env.APPS_SCRIPT_URL;
  const key = process.env.APPS_SCRIPT_KEY;
  if (!url || !key) fail('Set APPS_SCRIPT_URL and APPS_SCRIPT_KEY (same values as in Cloudflare) in .env, or use --seed.');
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ key, action, data: {} }),
        redirect: 'follow',
        signal: AbortSignal.timeout(120_000),
      });
      const body = await res.json();
      if (!body.ok) throw new Error(`${body.error}: ${body.message || ''}`);
      return body;
    } catch (err) {
      last = err;
      console.warn(`  ${action} attempt ${attempt} failed: ${err.message}`);
      await new Promise((r) => setTimeout(r, attempt * 3000));
    }
  }
  if (action === 'exportAll' && /Unknown action/i.test(last?.message || '')) {
    fail('The Apps Script has no exportAll yet: clasp push (Export.gs), then Deploy → Manage deployments → new version.');
  }
  throw last;
}

const feedV = (raw) => buildFeed(normalizeCatalog(raw, { today: todayIST(), requirePrice: true }), '').v;

/* ---------- 1. read the sheets ---------- */

console.log(`Reading ${fromSeed ? 'the starter catalogue (data/seed)' : 'the Google Sheets'}…`);
let catalog;
let exp;
if (fromSeed) {
  const seed = (f) => JSON.parse(readFileSync(join(root, 'data/seed', `${f}.json`), 'utf8'));
  catalog = { products: seed('products'), settings: seed('settings'), delivery: seed('delivery'), info: [] };
  exp = { orders: [], payment: { UpiId: '', UpiName: '' }, priceLog: [], orderSeq: 1000, supplierOrderIds: [] };
} else {
  catalog = await appsScript('catalog');
  exp = await appsScript('exportAll');
}
const sheetV = feedV(catalog);

/* ---------- 2. is the target safe to replace? ---------- */

console.log(`Checking the ${target} database (${dbName})…`);
let current;
try {
  current = Object.fromEntries(query("SELECT key, value FROM meta WHERE key IN ('mode', 'imported_at')").map((r) => [r.key, r.value]));
} catch (err) {
  if (/no such table/i.test(err.message)) fail(`The ${target} database has no tables yet. Run: npm run db:migrate:${target === 'production' ? 'remote' : target}`);
  fail(`Could not reach the ${target} database:\n${err.message}`);
}
if (current.mode === 'live' && !flag('--force')) {
  fail(`The ${target} database is LIVE (the website takes orders from it). Importing would replace orders taken since ${current.imported_at || 'the switch-over'}.\nOnly if you are sure (e.g. rolling back the switch-over), add --force.`);
}

/* ---------- 3. write and run the SQL ---------- */

const out = importSql({ catalog, exp, mode });
for (const w of out.warnings) console.warn(`  ! ${w}`);
const dir = join(root, '.wrangler/import');
mkdirSync(dir, { recursive: true });
const file = join(dir, `import-${Date.now()}.sql`);
writeFileSync(file, out.sql.join('\n') + '\n');
console.log(`Writing ${out.counts.products} products, ${out.counts.orders} orders, ${out.counts.delivery} delivery areas, ${out.counts.settings} settings (${mode === 'live' ? 'LIVE' : 'practice copy'})…`);
try {
  wrangler(['--file', file]);
} catch (err) {
  fail(`The import did not finish (nothing is half-done: D1 runs the file as one batch):\n${err.message}`);
} finally {
  rmSync(file, { force: true });
}

/* ---------- 4. check the copy ---------- */

console.log('Checking the copy…');
const problems = [];
const [o] = query('SELECT COUNT(*) AS n, ROUND(COALESCE(SUM(total), 0), 2) AS total, COALESCE(MAX(seq), 0) AS seq FROM orders');
const want = { n: out.orders.length, total: Math.round(out.orders.reduce((s, x) => s + (x.total || 0), 0) * 100) / 100, seq: Math.max(0, ...out.orders.map((x) => x.seq || 0)) };
if (o.n !== want.n) problems.push(`orders: ${o.n} in the database, ${want.n} in the sheet`);
if (Math.abs(o.total - want.total) > 0.01) problems.push(`order totals: ₹${o.total} in the database, ₹${want.total} in the sheet`);
if (o.seq !== want.seq) problems.push(`highest order number: ${o.seq} in the database, ${want.seq} in the sheet`);
const [floor] = query("SELECT value FROM meta WHERE key = 'order_seq_floor'");
const products = query('SELECT * FROM products ORDER BY position, id');
const settings = query('SELECT key, value FROM settings');
const delivery = query('SELECT * FROM delivery_areas ORDER BY position, id');
const info = query('SELECT * FROM product_info');
const dbV = feedV({
  products: products.map((p) => productToSheetRow(p)),
  settings: Object.fromEntries(settings.map((r) => [r.key, r.value])),
  delivery: delivery.map(deliveryToSheetRow),
  info: info.map(infoToSheetRow),
});
if (dbV !== sheetV) problems.push(`prices/stock differ: the website feed from the database (${dbV}) is not the same as from the sheet (${sheetV})`);

if (problems.length) {
  console.error('\n✗ The copy does not match the sheets:');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('\nDo not switch over. Fix the sheet (or tell the developer) and run the import again.\n');
  process.exit(1);
}
console.log(`\n✓ Verified: ${o.n} orders (₹${o.total}, last ORD-${o.seq || '–'}), ${products.length} products, same prices and stock as the sheet (feed ${dbV}).`);
console.log(`  Next website order: ORD-${Math.max(Number(floor?.value) || 1000, o.seq) + 1}. Mode: ${mode === 'live' ? 'LIVE' : 'practice copy'}.`);
if (out.warnings.length) console.log(`  ${out.warnings.length} warning(s) above – rows that were skipped.`);
