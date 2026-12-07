# The shop database (Cloudflare D1) and the dashboard

The dashboard at `/admin/` replaces the Google Sheets. The data lives in a Cloudflare D1 database called `onemore`
(SQLite, free plan). The schema is in `migrations/`, which only ever adds things: apply a migration before pushing code
that needs it (`npm run db:migrate:remote`).

## Tables

| Table | One row per | Notes |
|---|---|---|
| `products` | size/flavour (variant) | `id` never changes and is never reused (old orders refer to it). `group_slug` joins the variants of one product page. `price` is NULL with `price_ask = 1` for "Ask on WhatsApp". Owner-only columns: `landing_price`, `supplier_name`, `supplier_contact`, `variant_source`. Unknown sheet columns are kept in `extra` (JSON). `version` goes up on every change. |
| `product_info` | product page (`group_slug`) | Label details the law requires (ingredients, nutrition, importer…). |
| `delivery_areas` | district | `fee` / `extra_kg` NULL = the Settings fee. `pincodes`, when filled, are the only ones accepted for that area. |
| `settings` | setting | Key/value, the old Settings tab. Keys, types and defaults: `SETTINGS` in `src/shared/catalog.js`. |
| `payment_settings` | `UpiId`, `UpiName` | Kept apart from `settings` so no settings call can ever return or change them. Owner only, with a fresh Google sign-in; every change is emailed. |
| `orders` | order | `id` = `ORD-<seq>`. `lines_json` = what was ordered at what price; `items_text` = the readable list. `idem_key` makes retries return the same order. `pay_upi_id` = the UPI ID the customer was shown. Supplier: `supplier_id`, `sent_to_supplier_at`, `send_to_supplier` (0 = they see CANCELLED), `supplier_shipped_at`, `supplier_note`. `reminded_at` = the 2-hour unpaid email went out. `created_by` = who typed it in (NULL/empty = the website). |
| `suppliers` | supplier | A supplier user sees only orders with their `supplier_id`. |
| `users` | person who can sign in | `email` (Google), `google_sub` (bound at first sign-in), `role` owner / staff / supplier, `can_products`, `can_orders`, `supplier_id`, `notify_orders`, `active`. |
| `sessions` | signed-in browser | Only the SHA-256 of the cookie is stored. Switching a user off deletes their sessions. |
| `price_log` | price change | For the "lowest price in the last 30 days" rule. |
| `audit_log` | change | Who changed what, before → after. Shown as History on orders and products. |
| `meta` | fact | See below. |

### `meta`

| Key | Meaning |
|---|---|
| `mode` | `rehearsal` (practice copy: nothing reaches customers) or `live`. Set by `scripts/import-sheets.mjs`. |
| `order_seq_floor` | Order numbers continue from here (the sheet's `ORDER_SEQ` at import), so numbers never repeat. |
| `catalog_rev`, `orders_rev` | Bumped by triggers on every change; the dashboard polls them through `/api/admin/rev`. |
| `last_build_rev`, `last_build_at` | Recorded by a production build (`/api/catalog-export?record=1`). `catalog_rev > last_build_rev` = product pages are behind. |
| `feed_v`, `feed_at`, `feed_dirty` | The live price feed in KV; `feed_dirty = 1` = waiting to be sent (the jobs Worker retries). |
| `last_cron_at`, `last_email_error`, `last_publish_at`, `imported_at` | Shown on the Status page. |

## Who may do what

Every route under `functions/api/admin/` is wrapped in `route(perm, handler)` (`functions/_lib/admin/perms.js`); a test
fails if one isn't.

| Permission | Who | Routes |
|---|---|---|
| `any` | everyone signed in | `me`, `rev`, `logout` |
| `products` | owner, staff with products | `products`, `products/:id`, `products/bulk`, `groups/:slug`, `product-info/:group`, `delivery`, `photo`, `publish`, `feed` |
| `orders` | owner, staff with orders | `orders`, `orders/:id` (payment, items and prices: owner only), `order-items`, `customers`, `suppliers` (GET) |
| `owner` | owner | `settings`, `payment`, `users`, `suppliers` (POST/PATCH), `health`, `export`, `test-email` |
| `supplier` | supplier users | `supplier/orders`, `supplier/orders/:id` – a fixed list of delivery fields only (`SUPPLIER_ORDER_KEYS`) |

`_middleware.js` runs first: no database = 503, writes must come from the dashboard's own origin, every answer is
`no-store` and `noindex`. `config` and `login` are the only routes that work signed out.

## Modes

- **Rehearsal** (after `npm run import -- --production`): the website still uses the Apps Script (`DATA_STORE` unset).
  The dashboard works on a copy of the sheets; it never writes the KV feed, calls the deploy hook, or sends order
  emails. UPI-change alerts and test emails are still sent.
- **Live** (after `npm run import -- --live` and `DATA_STORE=d1`): `isLive(env, meta)` in `functions/_lib/db.js` is true
  only when both are set (the jobs Worker counts as `DATA_STORE=d1`).

## Background jobs (`onemore-jobs` Worker)

| When (UTC cron) | What |
|---|---|
| every 10 minutes | email unpaid New orders older than 2 hours (once each); resend the price feed when `feed_dirty`; heartbeat (`last_cron_at`) |
| 23:30 = 05:00 IST | rebuild the website (deploy hook) if `catalog_rev > last_build_rev`; on Mondays, email a full backup to `OWNER_EMAIL` |

The Pages Functions send email through the Worker's `send` method (Service binding `JOBS`). Emails only reach addresses
verified in Cloudflare Email Routing. The Worker is deployed separately (`npm run deploy:jobs`) and must be redeployed
when `src/shared/`, `functions/_lib/` or `workers/` change.

## Free-plan limits that shaped the code

- Pages Functions get 10 ms CPU per request: placing an order reads only the ordered product rows.
- KV: 1 write per second per key, 1,000 writes a day. The feed is written only when its hash changes.
- D1: 5 million rows read and 100,000 written a day. The dashboard polls one row (`rev`) every 30 s, and only while the
  tab is visible.
- No R2 or Cloudflare Access (they can ask for a card): photos are committed to `public/products/` through the GitHub
  API and go live with the next build; sign-in is Google's free sign-in button.
