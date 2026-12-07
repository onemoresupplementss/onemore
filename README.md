# oneMore – supplement shop website

Online shop for **oneMore**, a gym supplement shop in Tamil Nadu with one-day home delivery across the state.

The site has two modes, set by `orderMode` in `shop.config.json`:

| Mode | What customers see | Needs |
|---|---|---|
| **`whatsapp` – Phase 1 (current)** | Products with photos and details, **no prices**. The cart is sent to your WhatsApp as a list; you reply with the price. No customer details are collected on the site. | Only GitHub (free) |
| `checkout` – Phase 2 | Prices, live availability, full checkout with order numbers, UPI steps, and the shop dashboard at `/admin/`. | Cloudflare (free) – Google Sheets until the switch-over (Parts 1–3 below) |

- **[Phase 1 – Publish on GitHub Pages](#phase-1--publish-on-github-pages)**
- **[Part 1 – Daily use](#part-1--daily-use-owner-guide)** (phase 2): the dashboard – prices, out of stock, orders, supplier, photos
- **[Part 2 – One-time setup](#part-2--one-time-setup)**: Google, Cloudflare, domain, the dashboard, switch-over day
- **[Part 3 – Before launch](#part-3--launch-checklist)**: checklist
- **[Part 4 – For developers](#part-4--for-developers)**

---

## Phase 1 – Publish on GitHub Pages

Free, no other accounts needed. The site updates by itself about 2 minutes after every change on GitHub.

### One-time setup
1. Create a free account at github.com (turn on 2-step verification).
2. **New repository** → name it `onemore` → **Public** (free GitHub Pages needs a public repository; nothing secret is in
   this project) → don't add a README → **Create repository**.
3. Upload this project to it (the person helping you can `git push`; `node_modules` and `dist` are not uploaded).
4. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
5. Open the **Actions** tab. The **Publish website** run builds and publishes the site; when it is green, the address is shown
   there: `https://<your-username>.github.io/onemore/`. (If the first run failed because step 4 wasn't done yet,
   press **Re-run all jobs**.)
6. Optional – your own domain later: Settings → Pages → **Custom domain**, then point the domain's DNS at GitHub as the
   page explains. Links keep working; nothing in the code changes.

### Changing products
Products live in `data/seed/products.json` (one block per size/flavour) and label details in `data/seed/info.json`.
On GitHub open the file → pencil icon → edit → **Commit changes**. Copy an existing block to add a product; keep the
`ID` unique. `Active: false` hides a product. `"Out of stock": true` keeps it listed but shows **Out of stock**
(customers can ask on WhatsApp when it's back); `false` makes it orderable again. Prices are **not** shown in phase 1.
Photos: see `public/products/README.txt`.

> `npm run seed` regenerates these files from `scripts/make-seed.mjs` and **overwrites** hand edits – only use it to start over.

### What customers get
- Browse, search and filter by brand and size; product pages with photos, sizes, flavours and label details.
- **Add to cart → Send order on WhatsApp**: WhatsApp opens with a message like
  `1. Optimum Nutrition – Gold Standard 100% Whey – 2 kg – Double Rich Chocolate × 2 (ON-GS100-2KG)`, ready to send to
  `whatsappNumber`. Or **Order on WhatsApp** on a product page for a single item.
- You reply with the price, delivery charge and payment (UPI / cash on delivery / at the shop).

To move to phase 2 later, set `"orderMode": "checkout"` and follow Parts 1–3 (Cloudflare, the dashboard).

---

## Part 1 – Daily use (owner guide)

*Parts 1–3 are for phase 2 (`orderMode: "checkout"`).* Running cost: **₹0 a month** (Cloudflare free plan, Google free account).

The shop is run from the **dashboard**: **`https://onemoresupplements.in/admin/`**. On a phone, open it in Chrome →
⋮ → **Add to home screen**, and it opens like an app. Sign in with Google; only people you add on the **Users** page get in.

> **Until switch-over day** (Part 2, Step 7) the website still runs on the Google Sheets. The dashboard then shows a
> yellow **Practice copy** bar: try anything there, nothing reaches customers. Keep running the shop from the sheets
> until then (see [Before the switch-over](#before-the-switch-over-google-sheets) at the end of this part).

| Who | What they can do |
|---|---|
| You (owner) | Everything, including costs, payments, the UPI ID, settings, users and backups |
| Staff – products | Products, prices, out of stock, photos, delivery areas |
| Staff – orders | Orders (status, customer details, send to supplier, add an order) and customers. Never payments or the UPI ID |
| Supplier | Only the orders you send them: name, phone, address and items. Never prices or payment |

### Change a price, or mark something out of stock
1. **Products** → find it (search box, or the filters at the top).
2. Type the new **Price** or **MRP**, or switch **In stock** off when your supplier has run out. **On site** off takes it
   off the website completely.
3. Press **Save** at the bottom. Prices, stock and the checkout change on the website within a minute.

Product pages (their text, and the prices Google sees) are rebuilt every night at 5 am. Press **Publish now** in the bar
at the top to rebuild at once (about 2 minutes).

Yellow text under a product says what is wrong with it (for example "price is above MRP" or "photo missing"). Rows with
a serious problem are hidden from the website. The **Needs a look** filter lists them all.

### When a new order comes in
You get an email (to **AlertEmail** in Settings, and to anyone on the Users page with "Email them about new orders").

1. **Orders** → **New** (or **Pending payment** / **To pack**) → tap the order.
2. **UPI orders**: open *your own* UPI app and check the money has arrived (amount and time, and the UTR if the
   customer sent one). Only then tap **Payment → Paid**. Screenshots and UTR numbers are easy to fake. Trust only your
   own app.
3. Tap **Status → Packed**, then **Ready for pickup** or **Delivered**.
4. **Pay on delivery / at the shop**: tap **Payment → Paid** when you collect the money.
5. **CALL FIRST** orders are pay-on-delivery orders above the "call first" amount from new customers. Call them before
   packing (the order has **Call** and **WhatsApp** buttons).

Orders never cancel themselves. An order still New and unpaid after 2 hours is emailed to you once and shows
**Unpaid over 2 h**. To cancel: **Status → Cancelled**.

Orders that come in on WhatsApp, by phone or at the counter: **Orders → + Add order**. It uses the same prices and rules
as the website, and works even while online orders are Closed.

**Customers** shows one line per phone number, with their orders and total spent.

### Orders your supplier ships
1. Once: **Users → Suppliers → + Add supplier**, then **+ Add person** with role **Supplier** and the supplier's Gmail.
2. On an order: **Send to supplier**. It appears on the supplier's own page with the name, phone, address and items only.
   They never see prices, totals, payment or the UTR.
3. They mark it **Shipped** with the courier and tracking number, and you see that on the order at once. Setting
   **Delivered** is still up to you.
4. **Take back from supplier**, or **Status → Cancelled**: the supplier sees **CANCELLED – do not ship**.

### Add a new product
1. **Products → + Add product**: brand, name, category, size, flavour, price, MRP, net quantity and unit. An ID is
   suggested; it never changes and is never reused.
2. Another size or flavour of a product you already have: **+ Size** on its card. It shares the same product page.
3. Switch **Verified** on only after you've checked the Indian importer sticker and the distributor bill (Indian brands:
   just switch it on).
4. Fill in **Label details** (ingredients, nutrition, veg/non-veg, importer, country of origin, consumer care). The law
   requires them on the website.
5. New products appear on the website after **Publish now** (or the 5 am rebuild).

Cost and supplier details (landing price and so on) are shown only to you. To hide a product, switch **On site** off.
Don't delete products, because old orders refer to their IDs.

### Product photos (from your phone)
Open the product → **Take / choose photo**. The dashboard squares and compresses it; press **Upload**, then **Save**.
It shows on the website after **Publish now**. Tip: put the tub on a plain white sheet in daylight, label facing the camera.

### Settings and delivery areas
- **Settings** (owner only): online orders Open/Closed, delivery fees, the pay-on-delivery limit, the announcement bar,
  alert email and more. Each one has a short explanation. The checkout uses changes at once.
- **Delivery**: the districts customers choose from, the fee for the first kg and for each extra kg (blank = the
  Settings fee), the delivery time, and optional pincodes.

### Change the UPI ID customers pay to
**Settings → Where customers pay (UPI) → Change**. You sign in with Google once more to confirm it's you.

- A change works for the **next** order at once. Each order keeps the UPI ID it was shown.
- **Every change emails you** (OWNER_EMAIL and AlertEmail) with the old and new ID, who changed it and when. If you get
  that email and didn't make the change: change it back, check the **Users** page, and change your Google password.

### People and access
**Users → + Add person**: their Google email, role and access (confirmed with a fresh Google sign-in). Switching someone
off signs them out everywhere at once. The main owner (`OWNER_EMAIL` in Cloudflare) can't be removed.

### Change the WhatsApp number or shop details
These are in **`shop.config.json`** on GitHub (rarely changed, and kept out of the dashboard so nobody can tamper with them):
1. Open the repository on github.com → `shop.config.json` → pencil icon (Edit).
2. Change the value between the quotes. The WhatsApp number is digits only with 91 in front:
   `"whatsappNumber": "918015239686"`.
3. **Commit changes**. Cloudflare rebuilds the site in about 2 minutes.

> Keep `"upiPayLinkTested": false` unless a ₹1 payment through the "Open UPI app" button has worked in
> GPay, PhonePe, Paytm *and* BHIM. UPI apps block website pay links to most shop UPI IDs, so by default
> the site shows Copy UPI ID / Copy amount instead. That works in every app.

### Status and backups
**Status** (owner only) shows whether everything is connected and the background jobs are running. It also has
**Publish now**, **Send prices now**, a **Test email**, and the **Full backup** and **Orders for Excel** downloads.
A full backup is also emailed to you every Monday at 5 am. Keep it, and don't forward it: it has customers' phone
numbers and addresses.

### If something goes wrong
- **The website shows an old price**: the bar at the top says "Prices not on the website yet" → **Send now**. It also
  retries by itself within 10 minutes.
- **A customer says the order didn't go through**: if the database couldn't be reached, the customer could still send
  the order on WhatsApp marked **NOT SAVED**. Add it with **+ Add order**.
- **Online orders closed by mistake**: Settings → Taking online orders → **Open**.
- **"This order was changed a moment ago"**: someone else (or the supplier) saved it just before you. Reload and do it
  again.
- **No emails arrive**: Status → **Test email**. Emails only reach addresses verified in Cloudflare (Part 2, Step 6).

### Before the switch-over (Google Sheets)
Until Step 7 the sheets work as before, and changes must be made there, not in the dashboard:
prices and stock in **oneMore Products** (website updates within a minute; tick **PublishNow** to rebuild the pages),
orders in **oneMore Orders – private** (Status and Payment columns), the UPI ID in its **Payment** tab, and the supplier
through the **Send to supplier** column. To refresh the dashboard's practice copy from the sheets, run the import again
(Part 2, Step 6, point 8).

---

## Part 2 – One-time setup

Turn on **2-step verification** on your Google, GitHub and Cloudflare accounts before you start.

### Step 1 – GitHub (stores the website code)
1. Create a free account at github.com and a **private** repository called `onemore`.
2. Upload this project folder to it (or `git push` it). `node_modules` and `dist` are not needed.

### Step 2 – Google Sheets and the Apps Script
Do this on a computer, signed in to the Google account that will own the shop's data.

1. Create a new Google Sheet and name it **oneMore Orders – private**. Don't share it with anyone.
2. In that sheet: **Extensions → Apps Script**. Name the project `oneMore`.
3. Copy in the files from the `apps-script/` folder of this project:
   - For each `.gs` file (`Code.gs`, `Rules.gs`, `Feed.gs`, `Orders.gs`, `Supplier.gs`, `Setup.gs`, `SeedData.gs`, `Export.gs`): click **+ → Script**,
     give it the same name (without `.gs`), and paste the contents. Replace the starter `Code.gs` contents completely.
   - **Project Settings ⚙ → tick "Show appsscript.json manifest file"**, then open `appsscript.json` in the editor and
     paste the contents of `apps-script/appsscript.json`.
4. In the function list at the top choose **`setupAll`** and press **Run**. Google asks for permission:
   **Review permissions → your account → Advanced → Go to oneMore (unsafe) → Allow**.
   (It says "unsafe" only because the script is your own and not published by Google.)
   This:
   - creates **API_KEY** and **REFRESH_KEY** (shown in **Execution log**; you need them for Cloudflare in Step 3);
   - creates the **oneMore Products** spreadsheet filled with the starter catalogue (find it in your Google Drive);
   - formats the **Orders** tab with dropdowns and colours, and adds the **Pending payments**, **To pack**, **Today** and
     **Customers** tabs;
   - sets up the timers (price sync every 5 min, unpaid-order reminder every 30 min, website rebuild at 5 am).
5. **Deploy → New deployment → ⚙ Select type → Web app**. Description `website`, Execute as **Me**,
   Who has access **Anyone**. Press **Deploy**, and copy the **Web app URL** (ends in `/exec`).
   (Later code changes: **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**, so the URL stays the same.)
6. After Step 3 below gives you the website address and deploy hook: in the Orders sheet use menu
   **oneMore → Set website address…** (or Project Settings → Script Properties: `SITE_URL`, `DEPLOY_HOOK_URL`).
7. Fill **AlertEmail** in the Settings tab of oneMore Products, then run **`selfTest`**. Every line should say OK.
8. Share **oneMore Products** with staff who update prices (Share → Editor). Never share the Orders file.

The sheet tabs can also be built by hand from `sheets/*.csv` (File → Import), but `setupAll` does it for you.

### Step 3 – Cloudflare Pages (hosts the website for free)
1. Create a free account at dash.cloudflare.com.
2. **Compute → Workers & Pages → Create → Pages → Import an existing Git repository** → connect GitHub → pick `onemore`.
   (The plain **Create** button makes a *Worker*, which this project doesn't use – make sure it says **Pages**.)
3. Build settings: Framework preset **Astro**, Build command `npm run build`, Output directory `dist`.
4. **Variables and secrets** (Pages project → Settings → Variables and Secrets, *Production*). The build reads the
   sheet too, so the same values serve the build and the order functions. Mark the keys as **Secret**:

   | Name | Value |
   |---|---|
   | `NODE_VERSION` | `22` |
   | `PUBLIC_ORDER_MODE` | `checkout` (overrides `orderMode` in `shop.config.json`, so GitHub Pages can keep phase 1) |
   | `SITE_URL` | the site address, e.g. `https://<project>.pages.dev` |
   | `APPS_SCRIPT_URL` | the Web app URL from Step 2 (ends in `/exec`) – Secret |
   | `APPS_SCRIPT_KEY` | the `API_KEY` from Step 2 – Secret |
   | `REFRESH_KEY` | the `REFRESH_KEY` from Step 2 – Secret |
   | `TURNSTILE_SECRET` | optional, see below |

5. **KV storage for live prices**: Storage & Databases → **KV** → Create namespace `onemore-live`.
   Then your Pages project → Settings → **Bindings** → Add → KV namespace, variable name **`LIVE`**, namespace `onemore-live`.
6. **Deploy hook** (for PublishNow and the nightly rebuild): Pages project → Settings → Builds → **Deploy hooks** →
   Add (name `sheet`, branch `main`).
7. Deployments → **Retry deployment** (or push a commit) so the build picks up the settings.
   The build log should say `Catalogue (google-sheet, checkout mode): …`. If the sheet can't be read, or returns no
   products, the build stops on purpose and Cloudflare keeps the previous version online.
8. In the Orders sheet: menu **oneMore → Set website address…** → `SITE_URL` (the pages.dev address, or your domain
   later) and `DEPLOY_HOOK_URL` (from point 6). Also set `shop.config.json` → `siteUrl`.

**Optional – bot protection (free)**: Cloudflare → Turnstile → Add widget for your domain. Put the *site key* in
`shop.config.json` → `turnstileSiteKey` and the *secret key* in the `TURNSTILE_SECRET` variable.

**Free visitor statistics**: Pages project → Metrics → enable **Web Analytics** (no cookies, no banner needed).

### Step 4 – Domain
1. Buy the domain (for example `onemoresupplements.in`) from an Indian registrar that takes UPI.
2. Cloudflare → **Add a domain** (free plan) → it gives you two nameservers → enter them at your registrar
   (takes up to a few hours).
3. Pages project → **Custom domains** → add `onemoresupplements.in` and `www.onemoresupplements.in`, then press
   **Activate domain** on each (Cloudflare adds the DNS record; it can take a few minutes to show Active).
4. Update `siteUrl` in `shop.config.json` and `SITE_URL` in the Apps Script properties to the new domain.
5. **Email**: Cloudflare → your domain → Email → **Email Routing** → forward `info@onemoresupplements.in` to your Gmail. Free.

### Step 5 – Google Business Profile
Search for your shop on Google Maps. If it's there, tap **Claim this business**. If not, add it at business.google.com.
Add the website link, hours and photos, and the link `https://onemoresupplements.in/?src=gbp` (so you can see orders that came from Google).
Use `?src=ig` in your Instagram bio and `?src=bag` on the QR sticker on carry bags.

### Step 6 – The dashboard and its database (free)
Do this on a computer with this project (Node 22.13 or newer, `npm install` done), after Steps 1–5.
Sign wrangler in to the shop's Cloudflare account once: `npx wrangler login`.

1. **Database and test copies** – ✅ done on 8 Dec 2026: the D1 databases `onemore` and `onemore-staging` (APAC) and
   the KV namespace `onemore-live-staging` exist, their IDs are in `workers/jobs/wrangler.jsonc`, and the tables are
   created. When a new file appears in `migrations/` later, apply it **before** pushing code that needs it:
   ```sh
   npm run db:migrate:remote
   npm run db:migrate:staging
   ```
2. **Email** (new-order alerts, unpaid reminders, UPI-change alerts, the weekly backup). ✅ 8 Dec 2026: Email Routing
   turned on for onemoresupplements.in, and the shop Gmail added (verified). For more people: Cloudflare → your domain →
   **Email → Email Routing** → **Destination addresses** → add every address that should get
   emails (your Gmail, and staff who want order emails), and click the link in the verification email each one gets.
   Cloudflare delivers the dashboard's emails only to verified addresses. Then in Gmail, make a filter for
   `orders@onemoresupplements.in` (label it "New order", never send to spam).
3. **The jobs Worker** (timers and email – Pages has neither). ✅ 8 Dec 2026: deployed, with both secrets
   (`DEPLOY_HOOK_URL` is the Pages deploy hook named "dashboard"). To change a secret (each command asks for the value):
   ```sh
   npx wrangler secret put OWNER_EMAIL --config workers/jobs/wrangler.jsonc       # your Gmail
   npx wrangler secret put DEPLOY_HOOK_URL --config workers/jobs/wrangler.jsonc   # the deploy hook from Step 3, point 6
   ```
   Cloudflare rebuilds the website from GitHub by itself, but **not this Worker**: run `npm run deploy:jobs` again
   whenever files in `src/shared/`, `functions/_lib/` or `workers/` change.
4. **Google sign-in** – ✅ 8 Dec 2026: Google Cloud project `oneMore`, client "oneMore dashboard". To redo it (in the shop Gmail): console.cloud.google.com → new project `oneMore` →
   **Google Auth Platform** → **Branding** (app name `oneMore dashboard`, your support email) → **Audience**: External,
   then **Publish app** (sign-in with just name and email needs no Google review) → **Clients → Create client** →
   Web application, **Authorised JavaScript origins**: `https://onemoresupplements.in`, `https://onemore-dq3.pages.dev`
   and `http://localhost:8788`. Copy the **Client ID**.
5. **Photo upload from the dashboard**: github.com → your picture → Settings → Developer settings → Personal access
   tokens → **Fine-grained tokens → Generate**: Repository access **Only select repositories → onemore**, Permissions →
   **Contents: Read and write**, expiry 1 year. Copy the token. (The Status page warns two weeks before it expires.)
6. **Pages project → Settings → Bindings** – ✅ 8 Dec 2026 (Preview never had the Apps Script variables):
   - *Production*: **D1 database** `DB` → `onemore`; **Service binding** `JOBS` → `onemore-jobs`.
   - *Preview*: **D1 database** `DB` → `onemore-staging`; **KV namespace** `LIVE` → `onemore-live-staging`. Delete
     `APPS_SCRIPT_URL`, `APPS_SCRIPT_KEY` and `REFRESH_KEY` from the Preview variables, so test deployments never touch
     real data.
7. **Pages project → Settings → Variables and secrets** (*Production*) – ✅ 8 Dec 2026 except `GITHUB_TOKEN`
   (point 5):

   | Name | Value |
   |---|---|
   | `OWNER_EMAIL` | your Gmail – always the owner, can't be locked out |
   | `GOOGLE_CLIENT_ID` | the Client ID from point 4 |
   | `DEPLOY_HOOK_URL` | Secret – the deploy hook from Step 3 (for **Publish now**) |
   | `GITHUB_TOKEN` | Secret – the token from point 5 |
   | `GITHUB_REPO` | `onemoresupplementss/onemore` |
   | `BUILD_KEY` | Secret – any long random text (a password manager can make one) |

   Deployments → **Retry deployment**. When that deployment is live, add one more variable and retry again:
   `CATALOG_URL` = `https://onemoresupplements.in/api/catalog-export` (the build then reads products from the website
   itself, whichever store it uses; it needs the new code to be live first).
8. **Practice copy** – ✅ first import 8 Dec 2026 (19 orders, 778 products, verified). In the project folder, make a `.env` file (never committed) with `APPS_SCRIPT_URL` and
   `APPS_SCRIPT_KEY` (the same values as in Cloudflare). The Apps Script part (`Export.gs`) is ✅ done: web app
   version 11 (8 Dec 2026). Then:
   ```sh
   npm run import -- --production
   ```
   It copies the sheets (products, settings, delivery areas, every order, the price log and the UPI ID) into the
   database as a **practice copy** and checks the copy. It must end with **✓ Verified**. Open `/admin/`, sign in, and
   try everything. Nothing reaches customers, and no emails are sent except UPI-change alerts and test emails. Run it
   again any time to start fresh from the sheets (`--staging` fills the test database instead).

### Step 7 – Switch-over day (from the sheets to the dashboard)
Pick a quiet hour; it takes about 30 minutes.

1. Sheet **Settings → AcceptingOrders → Closed**. Wait until **SiteStatus** shows OK (the website now says it's closed).
2. Apps Script → **Triggers** (⏰ on the left) → delete every trigger. Keep the web app: the import still reads it.
3. Note an undo point: `npx wrangler d1 time-travel info onemore` (write down the bookmark it prints).
4. `npm run import -- --live`. It must end with **✓ Verified**. If it doesn't, stop here: set AcceptingOrders back to
   Open in the sheet and run `setupAll` in Apps Script (it makes the triggers again).
5. Pages → Variables and secrets (*Production*): add `DATA_STORE` = `d1`, and delete `REFRESH_KEY`.
   Deployments → **Retry deployment** (changed variables only apply to new deployments).
6. Sign in to `/admin/`: the yellow bar is gone. Check Orders, Products and **Settings → Where customers pay (UPI)**.
   Then **Settings → Taking online orders → Open** → **Save**.
7. Place a test order on the website: the email arrives and it shows in **Orders**. **Send to supplier** → it appears on
   the supplier's page → **Shipped** shows on the order. Then cancel it.
8. Rename the Google Sheets to "… (moved – read only)" and stop editing them.

**Undo, if something is badly wrong**: in the Pages variables delete `DATA_STORE` and put `REFRESH_KEY` back (the value
is in Apps Script → Project Settings → Script Properties), retry the deployment, then set AcceptingOrders → Open in the
sheet and run `setupAll`. Orders taken in the dashboard since the switch: Status →
**Orders for Excel**, and copy them into the sheet by hand.

---

## Part 3 – Launch checklist

- [ ] Written answer from the Tiruvarur **Food Safety Officer** on whether website sales need a separate/Central FSSAI licence.
- [ ] FSSAI number in `shop.config.json` → `fssaiNumber` (it shows in the footer and on terms).
- [ ] Every `[placeholder]` in `shop.config.json` replaced (the build log lists any that are left).
- [ ] UPI ID and name in the dashboard → **Settings → Where customers pay** (the sheet's **Payment** tab before the switch-over); ₹1 test payment by "Pay to UPI ID" works and shows that name.
- [ ] Real prices, MRP and NetQty/Unit for every product; placeholder rows fixed or set inactive.
- [ ] **Verified** ticked only for tubs with an importer sticker and a distributor bill.
- [ ] Product info (label details) filled at least for bestsellers; label photos added.
- [ ] Delivery areas, pincodes and fees confirmed.
- [ ] **AllowPuducherry = No** unless you are GST-registered.
- [ ] AlertEmail set and verified in Cloudflare Email; a test order reaches **Orders**, the email arrives, and an order sent to the supplier shows on their page.
- [ ] **PreviewBanner = No**.
- [ ] Domain, email forwarding, Google Business Profile done.

Things to re-check from time to time: the UPI merchant fee (0.4% above ₹2,000 announced, postponed in October 2026),
and the 2027 rule about showing the lowest price of the last 30 days next to a discount (the dashboard keeps a price log
and shows the 30-day lowest price on each product).

---

## Part 4 – For developers

**Stack**: [Astro](https://astro.build) (static pages, fast on cheap phones) + small [Preact](https://preactjs.com) islands
(cart, filters, checkout, the `/admin/` dashboard) + Tailwind CSS 4, on Cloudflare Pages with Pages Functions, KV and
D1. A small Worker (`onemore-jobs`) sends email and runs the timers. Until the switch-over the order store is the
Google Apps Script; `DATA_STORE=d1` moves it to D1. Everything stays on free plans.

```
shop.config.json              shop details (WhatsApp, UPI fallback, address, legal)
src/shared/catalog.js         catalogue rules: columns, settings, visibility, live feed  (build, browser, functions, Worker)
src/shared/order.js           order rules: validation, pricing (priceCart), delivery fee, WhatsApp text, UPI link
src/shared/checks.js          the "what is wrong with this product" checks (old Check column)
src/pages/                    pages (/, /shop/, /p/<slug>/, /checkout/, /order/, policies); [admin]/ = the dashboard page
src/admin/                    the dashboard (Preact, hash routes): App, api, screens, photo.js (square WebP in the browser)
src/components/*.jsx          shop islands; src/client/store.js = cart, live feed, saved orders
functions/api/                order.js, utr.js, live.js, refresh.js (Apps Script only), catalog-export.js (for the build)
functions/api/admin/          dashboard API; _middleware.js = sign-in, same-origin writes, no-store
functions/_lib/data/          the ONLY place that talks to the order store: apps-script.js or d1.js (DATA_STORE)
functions/_lib/admin/         Google ID-token check, sessions, permissions (route(perm, handler)), product writes, feed refresh
functions/_lib/jobs.js        what the jobs Worker does (reminders, nightly publish, weekly backup, email)
workers/jobs/                 the onemore-jobs Worker and its wrangler.jsonc (also points wrangler at migrations/)
migrations/                   D1 schema (applied with npm run db:migrate:*; only ever add)
apps-script/                  Google Apps Script (the store until the switch-over; Export.gs = exportAll for the import)
scripts/prepare-data.mjs      runs before every build: catalogue from CATALOG_URL, else Apps Script, else data/seed/
scripts/import-sheets.mjs     sheets → D1 (practice copy or live), then checks the copy
docs/data-model.md            tables, roles, modes and flows of the database version
docs/api-contract.md          the Apps Script contract (legacy after the switch-over)
```

**How data flows (D1)**
- *Dashboard*: every write goes through `functions/api/admin/*` with a permission (`any`, `owner`, `products`, `orders`,
  `supplier`) and, for products and orders, the row's `version` (a stale edit gets 409 instead of overwriting).
  The page polls `/api/admin/rev` every 30 s (one row read) and reloads lists when something changed.
- *Live prices*: after a product, settings or delivery change, `refreshFeed` rebuilds the `{id: [price, mrp,
  inStock01, visible01, grams]}` feed and writes KV only when its hash changed; if KV refuses (free plan: 1 write/s per
  key, 1,000 a day) `feed_dirty` is set and the jobs Worker retries within 10 minutes. `/api/live` serves it.
- *Build*: `prepare-data.mjs` calls `/api/catalog-export` (`X-Build-Key`) and bakes the products into the pages. A
  production build records `last_build_rev`; the dashboard's "not on the product pages yet" compares it with `catalog_rev`
  (bumped by triggers). Publish = the deploy hook; the Worker calls it at 5 am IST when something changed.
- *Orders*: `/api/order` validates, then `d1.js` re-prices with `priceCart` from the ordered rows only and inserts with
  one `INSERT … SELECT … ON CONFLICT(idem_key) DO NOTHING RETURNING` (number = max(seq, order_seq_floor) + 1, the
  open-orders limit in the same statement). The same `idemKey` always returns the same order.
- *Practice copy*: `meta.mode = 'rehearsal'` until the switch-over. Then no KV writes, no deploy hook and no order emails,
  so the dashboard can be tried with real data. `isLive()` needs `mode = live` **and** `DATA_STORE=d1` (or the Worker).

**Commands**

```sh
npm install
npm run dev              # http://localhost:4321 – pages only (data/seed/ unless .env has a catalogue source)
npm run build            # → dist/
npm test                 # shared rules, D1 store, dashboard API, import, jobs (node:sqlite stands in for D1)
npm run seed             # rebuild the starter catalogue files

# the dashboard locally, with its Functions and a local database (.wrangler/state):
PUBLIC_ORDER_MODE=checkout npm run build
npm run db:migrate:local
npm run import -- --seed           # or without --seed: the real sheets (needs APPS_SCRIPT_URL/KEY in .env)
npm run dev:admin                  # http://localhost:8788/admin/ – OWNER_EMAIL and GOOGLE_CLIENT_ID in .dev.vars

npm run db:migrate:remote          # apply new migrations to production (before pushing code that needs them)
npm run deploy:jobs                # redeploy the jobs Worker after src/shared, functions/_lib or workers/ changes
```

Rules: no wrangler config at the repository root (the site is a Pages project set up in the dashboard). Until the
switch-over, changes to `src/shared/*` must also be made in `apps-script/Rules.gs` (`npm test` compares them).

**Apps Script: never `clasp push` from `apps-script/` as it is.** The live web app (version 11, 8 Dec 2026) is version 10
plus `Export.gs`, and version 10 has `Alerts.gs` (WhatsApp/HTML order alerts) and `Partners.gs` (trainer/gym coupons),
plus coupon handling in `Code.gs`, that were edited online and are not in this folder. This folder instead has the
"district" wording, the Peanut Butter category and the Gmail-label alerts (new `mail.google.com` scope), which are not
online. A push from here would delete the online-only files. To change the script: `clasp pull` into an empty folder,
edit that, push it, then **Deploy → Manage deployments → Edit → New version**.
