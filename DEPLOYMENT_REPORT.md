# Deployment report

| Item | Value |
|---|---|
| Public URL | **https://imprintsites.omodingisaac123.workers.dev** |
| Worker name | `imprintsites` |
| First deployed | 2026-11-20 (UTC). The latest version is in the last section of this file |
| Environment | `APP_ENV=production`, `PAYMENTS_MODE=test` |
| D1 database | `imprintsites-db` (`60f0763d-31e0-4c2c-871f-a24ac493af5d`, region WEUR); migration `0001_initial.sql` applied |
| Bindings | `DB` (D1), `AI` (Workers AI), `BROWSER` (Browser Run), `ASSETS` (static assets) |
| Secrets set | `SESSION_SECRET` (random, never displayed) |
| Cron | `17 3 * * *` (session, rate-limit and error-log cleanup) |
| R2 | **Not enabled** on the account (Cloudflare error 10042). Uploads currently use D1 storage |
| Plan | Workers Free at deploy time; the owner is upgrading to Workers Paid. The code is sized for Paid limits |

The account's existing D1 databases and Workers were not touched. A database briefly created during setup (`launchprint-db`) was confirmed empty and deleted after the product was renamed.

## Routes

- **Public SPA:** `/`, `/pricing`, `/templates`, `/examples`, `/how-it-works`, `/contact`, `/terms`, `/privacy`, `/refunds`, `/login`, `/signup`, `/forgot-password`, `/reset-password`
- **Authenticated SPA:** `/dashboard`, `/dashboard/new`, `/projects/:id/{setup,editor,publish,leads,store}`, `/account`, `/admin`
- **Worker:**
  - `/api/*`
  - `/s/:slug/*` (published sites)
  - `/preview/:projectId/*` (private, owner or signed link)
  - `/media/:assetId`
  - `/robots.txt`, `/sitemap.xml`, `/healthz`
- **Demo sites:**
  - `/s/demo-portfolio/` (Kernel template)
  - `/s/demo-business/` (Savanna)
  - `/s/demo-store/` (Maison)

## Production verification (run against the live URL)

`node scripts/smoke-prod.mjs https://imprintsites.omodingisaac123.workers.dev`: **36/36 passed**
- HTTPS homepage, JS bundle and all 12 SPA routes return 200. Prices are exactly 2000/3000/10000 USD cents.
- 18 templates (9 locked anonymously). All 3 demo sites return 200 with demo labels. Store search, robots, sitemap and health check pass.
- Signup (PBKDF2 100k) and project creation work.
- **Generation with real Workers AI copy polish:** `ai used=true`, 2.9 s.
- **Workers AI refine:** `engine=ai`, valid patch, 2.3 s.
- **Inspiration via Browser Run:** `method=browser`, 4.5 s. The SSRF metadata URL is blocked (400).
- Upload and serving media (D1 storage) work.
- Publishing without payment returns 402. Checkout honestly returns `503 payments_unavailable`. A missing CSRF header returns 403.
- A real demo-store checkout created an order, and its confirmation page rendered.
- The temporary project was deleted. The smoke account and its data were then removed from production D1.

Playwright against production (public tests only): **8/8 passed**, then **2/2** after the homepage redeploy. This covers:
- desktop and mobile homepage
- pricing, legal pages and the contact form
- the template gallery and examples
- all 3 demo sites on desktop and mobile, checked with axe (WCAG 2 A/AA, no serious or critical issues) and with no console errors
- a full store purchase: search → variant → cart → checkout → confirmation

Screenshots are in `tests/e2e/screenshots/prod/`. The test support ticket was deleted afterwards. Two demo-store test orders remain; they're labelled demo and change no stock.

## Not verified / blocked

| Item | Status |
|---|---|
| Dodo checkout + webhooks in production | ❌ No API key, webhook secret or product IDs. Signature verification and idempotency are tested locally with a test secret |
| Google sign-in | ❌ Needs an OAuth client ID and secret from the owner |
| R2 media | ❌ R2 not enabled on the account |
| Email notifications / password-reset emails | ❌ No email provider configured. The UI says so and offers the support form |
| Custom domains | ❌ Not implemented (Stage 2); UI shows the truthful status |
| Workers Paid limits | ⚠️ Running on Free until the owner upgrades. All smoke checks passed on Free |

## Rollback

`npx wrangler rollback` returns the Worker to the previous version. The D1 schema is additive (a single migration). Customer sites have their own version history and per-site rollback in the product.

## Update: landing-page redesign (version `7163161e`)
- **Hero:** six real CC0 photographs rotate as the background with a slow crossfade, matching the kinds of sites customers build (freelancers, cafés, boutiques, market sellers, photographers, bakeries). There are dot and pause controls (WCAG 2.2.2), the rotation is off under reduced motion, and images are lazily preloaded WebP at about 450 KB total. Credits are in `public/hero/CREDITS.txt`.
- **Layout:** a left-aligned headline, a prompt bar and a benefits row, with the $20 / $30 / $100 plan tiles overlapping the photo. The palette is neutral, with black and grey buttons. The blue gradients, glows and emoji are removed across the site and app.
- **Fix:** the contact form's anti-bot timing check compared the visitor's clock with the server's, so visitors with a skewed clock were wrongly rejected. It now uses elapsed time measured in the browser. A test was added.
- **Re-verified:** unit 57/57, integration 33/33, local Playwright 11/11, production smoke 36/36, production Playwright (public) 8/8.

## Update: landing page, demos, web addresses, $4 hosting (version `712e0968`)
- **Hero:** the tagline "Imagine it. Build it. Launch it." over six rotating CC0 photos, each showing a step of building a site: describing it, the designed site, every device, editing, customers browsing, packing orders.
- **"What you can build":** three cards. Each pairs a lifestyle photo with a floating browser window showing the real demo site and its address.
- **"Made with ImprintSites":** a dark bento wall of real screenshots of the demo sites.
- **Pricing table** near the bottom: build fee plus **$4 / month hosting & maintenance**. The generic features grid and the footer price line were removed.
- **Demo sites rebuilt with real photography** (33 CC0 photos in `public/stock/`, credits in `CREDITS.txt`):
  - portfolio: **Lens** (photographer)
  - business: **Savanna** (safari company)
  - store: **Maison** (fashion boutique, 8 photo products)
- **Web-address picker** on the new-site screen: live availability check, reserved names blocked, and an automatic free alternative (for example `name-2`) when a name is taken.
- **Fixes:** doubled page titles on sub-pages; the contact form's clock-skew bug; the slideshow showing a blank frame on manual jumps; the address picker blocking on a taken name.
- **Test passes:**
  - local, 4 rounds: unit 59/59, integration 36/36, Playwright 11/11
  - production: smoke 36/36, Playwright full suite (including the signed-in builder flows) 11/11
- Test data was removed from production afterwards. Production holds only the demo-content account and the 3 demo sites.

## 24 November 2026: Signature templates (version 80b0606a)

- **41 new Signature templates** (59 in total):
  - 25 shop templates on 4 layouts: Editorial, Quiet, Fine Jewellery, Interiors.
  - 8 personal templates: Statement, Prose, Marquee, Spotlight, Dossier, Ledger, Executive, Laureate.
  - 8 business templates: Chambers, Capital, Counsel, Quorum, Workshop, Bench, Retreat, Coast.
- **Template gallery:** shop category tabs, Signature templates first, six shown at a time with "See more". Member templates now show static previews.
- **No-AI-slop rule enforced** (`src/shared/quality.ts`):
  - tests fail on slop in any template or demo copy;
  - AI copy polish discards suggestions that contain slop.
- **Photos:** 87 new CC0 StockSnap photos, credited in `public/stock/CREDITS.txt`.
- **Verification:**
  - unit 408/408;
  - integration 61/61 (local);
  - Playwright 12/12 (local and production);
  - production smoke test 39/39;
  - test data removed with `scripts/cleanup-test-data.sql`.

## 25 November 2026: personal Signature templates (version 6afdefaa)

- **30 new personal templates**, one for each five-star reference site, each with its own hero design: Founder, Essay, Chapters, Tiles, Warm Bento, Growth, Hello, Contour, Keynote, Creator, Shapes, Iconline, Author, Split Name, Prologue, Library Card, Poem, Cinema, Gazette, Boarding Pass, Badge, Deco, Slides, Roles, Oh Hi, Studio, Landscape, Bento, Champion and Book Cover. That brings the total to 89 templates, 44 of them personal.
- **Gallery:** shows 12 at a time with "Showing X of Y" and "See more".
- **Photos:** 25 new CC0 photos.
- **Verification:**
  - unit 588/588;
  - integration 61/61 (local);
  - Playwright 12/12 (local and production);
  - production smoke test 39/39;
  - test data removed with `scripts/cleanup-test-data.sql`.

## 25 November 2026: business Signature templates (version ba246f55)

- **10 new business templates**, one per five-star business reference: Skyline, Expedition, Atlas, Agency, Lettering, Catalogue, Monolith, Canal, Real Work and Contractor. That brings the total to 99 templates, 24 of them business.
- **Owner-supplied photos** from the owner's ATS and Motion Imprints sites appear only in template previews. `saveDraft` strips them from every customer draft, and a unit test checks this.
- **Verification:**
  - unit 650/650;
  - integration 61/61 (local);
  - Playwright 12/12 (local and production);
  - production smoke test 39/39;
  - test data removed.

## 25 November 2026: premium personal templates (version b882096c)

- **49 premium personal templates**, one per four-star reference site, each with its own hero design. That brings the total to 148 templates, 93 of them personal.
- **Privacy fix:** sample names and taglines that echoed the source sites' owners or wording were replaced across the earlier batches too. A new unit test blocks any word taken from a source domain or owner name.
- **Verification:**
  - unit 896/896;
  - integration 61/61 (local);
  - Playwright 12/12 (local) and 11/12 on production. The production run hit the signup rate limit, so all 148 live previews were checked directly instead: every one loads with its content;
  - production smoke test 39/39;
  - test data removed.

## 25 November 2026: premium business templates (version 702fd1f6)

- **39 premium business templates**, one per four-star business reference. That brings the total to 187 templates: 93 personal, 63 business and 31 shop.
- **Verification:**
  - unit 1091/1091;
  - integration 61/61 (local);
  - Playwright 12/12 (local and production);
  - production smoke test 39/39;
  - all 187 live previews checked;
  - test data removed.

## 25 November 2026: home page shows the templates (version db4fc9d8)

- **"Made with ImprintSites" replaced** by "Our templates": six live, non-clickable previews of the Signature templates per kind of site (Personal, Business, Online store tabs), a count, and "See all templates". The anchor `#made` still works, so old `/examples` links land here.
- **Verification:**
  - unit 1091/1091;
  - integration 61/61;
  - Playwright 12/12 (local) plus the production run;
  - production smoke test 39/39;
  - test data removed.

## 25 November 2026: shop batch 2 (version dc47a6ac)

- **36 shop templates**, one per five-star storefront in Beauty (13), Bags and eyewear (7), Footwear (6), Stationery (4), Fragrance (2), Wellness (2), Kids (1) and Streetwear (1). That brings the total to 223 templates: 93 personal, 63 business and 67 shop.
- **Three new storefront layouts:** Hero Object, Lifestyle and Wordmark, with the heroes objecthero, sunlit and wordgrid. There's also a new Wellness category tab.
- **Photos:** 52 new CC0 product photos. Shots showing other brands' logos or bottles were left out.
- **Verification:**
  - unit 1307/1307;
  - integration 61/61;
  - Playwright 12/12 (local) plus the production run;
  - production smoke test 39/39;
  - all 223 live previews checked;
  - test data removed.

## 25 November 2026: landing templates section, business first (version cac8fc9d)

- **Landing page:** "Our templates" now uses the gallery's own cards (preview, name, colours, description, badges, buttons). It opens on Business, and the tabs read Business, Personal, Online store. There are six cards per tab and a "See all N templates" button.
- **The owner's personal picks** appear under Personal, in this order: Essay, Tiles, Poem, Full Bleed, Kernel, Lens.
- **Business first** in the gallery's "All" view and type buttons.
- **Kernel's description** no longer mentions the grid background, which was removed under the no-slop rule.
- **Verification:**
  - unit 1307/1307;
  - integration 61/61;
  - Playwright 12/12 (local) plus the production run;
  - production smoke test 39/39;
  - test data removed.

## 25 November 2026: "Ask ImprintSites AI" assistant (version e3301281)

- A floating "Ask ImprintSites AI" pill with the logo sits on every platform page (marketing, sign-in, dashboard, editor, admin). It opens a chat panel; on the editor and setup pages it shrinks to the logo only, so the canvas stays clear.
- Answers come from DeepSeek (`deepseek-chat`) through `POST /api/assistant`. The key is the Worker secret `DEEPSEEK_API_KEY` and never reaches the browser. Optional `DEEPSEEK_MODEL` overrides the model.
- The system prompt holds the product facts (the locked $20/$30/$100 prices, hosting amounts from settings, template counts, what is coming soon) and rules: don't guess, never ask for passwords or card details, stay on topic.
- Limits: 30 questions an hour per visitor, 120 for signed-in users; messages up to 2,000 characters; 25-second timeout. The CSRF header is required. Replies are shown as plain text.
- **Not switched on yet:** the secret isn't set, so the endpoint returns 503 `not_configured` and the panel says so. To switch it on: `npx wrangler secret put DEEPSEEK_API_KEY`.
- Tests: unit 1308, integration 62, Playwright 13 (local), smoke 39/39 plus the assistant e2e on production. Smoke records were cleaned up.

## 25 November 2026: shop batch 3 (version ceae685f)

- 60 new shop templates, one per remaining five-star storefront: fashion and menswear 13, jewellery 4, furniture and home 9, coffee, drinks and food 15, tech 9, sport 5, makers 5. Library: 283 templates (personal 93, business 63, online store 127).
- Four new shop layouts: **pop** (colour block hero, tilted photo card, bordered product cards), **sport** (full-screen action photo, italic uppercase type, category strip), **tabletop** (tall photo beside a priced menu of products) and **atelier** (staggered product grid, three-photo workshop hero, commission note).
- New product kits with fictional demo shops: coffee, drinks, food, tech, gadgets, cycling, ski, golf, city bikes, ceramics, florist, woodwork and candles. 84 new CC0 photos are credited in `public/stock/CREDITS.txt`.
- Shop hero subheadings now use the first sentence of the shop's story, so they no longer repeat the headline (batch 2 fixed as well).
- Tests: unit 1668, integration 62, Playwright 13 (local, including every template), smoke 39/39, all 283 live previews return 200. Smoke records were cleaned up.

## 25 November 2026: four-star shop top-up (version dfbb5ae3)

- 16 four-star shops, ranked "standard" so they appear after the five-star ones: wellness 4, kids 4, stationery 2, drinks 2, streetwear 2 (filed under fashion), fragrance 1 and coffee 1. A new wine kit backs the natural-wine shop.
- Library: 299 templates (personal 93, business 63, online store 143). Every planned five-star site and the agreed four-star fills are now live.
- Shop categories now have at least 5 designs each, except fragrance with 3: only one four-star fragrance source exists.
- Tests: unit 1764, integration 62, Playwright 13 (local, including every template), smoke 39/39, all 299 live previews return 200. Smoke records were cleaned up.

## 25 November 2026: review fixes and the help assistant switched on (version b1ec1c98)

- Production migrations 0007 (assistant usage) and 0008 (per-reservation ledger) applied.
- Live: every fix from the Codex review of 5a23f67, plus Codex's own follow-up fixes from its 6174c29 verification. Highlights: signed-out member templates show only a hero thumbnail; owner photos never reach customer sites; templates make no unrequested offers; phone layouts fit at 320, 390 and 768 px.
- "Ask ImprintSites AI" is on, with the owner's DeepSeek key stored as the Worker secret `DEEPSEEK_API_KEY`. The model is `deepseek-flash`. Each page has its own detailed starter questions and a page guide. Answers are detailed and formatted. A service-wide daily allowance of 1,500,000 tokens applies, changeable in Admin settings (0 pauses the assistant).
- Checks: unit 2,389, integration 64, Playwright 15 (local); smoke 39/39; all 299 thumbnails 200; full member pages gated when signed out; old photo URLs serve images; live answers checked on the store manager and How it works pages, and logged in the usage table. Smoke records were cleaned up.

## 28 November 2026: 3D personal templates (version e88ffde5)

- Eight new personal templates have a live 3D hero: Orbit (free to everyone), Loop, Gyro, Tide, Carousel, Blocks, Contour and Prism. Library: 307 templates (personal 101).
- The scenes are our own code drawn with three.js 0.187.0 (MIT). `scripts/build-scenes.mjs` bundles them into `public/vendor/scenes3d.js` as part of `npm run build`. The file is 558 KB, or 141 KB gzipped. Only pages with a 3D hero load it. The scenes:
  - start when the browser is idle
  - pause when scrolled off screen
  - draw a single still frame for visitors who prefer reduced motion
  - lower their quality on small devices
- Every 3D hero has a still poster in `public/scenes/<id>.webp`, which gallery thumbnails, static pages and browsers without WebGL show instead. On phones, the scene sits above the name instead of behind it.
- Exported sites load the script from the platform. `public/_headers` allows that cross-site load (CORS) for `/vendor/*` only.
- The text shading on full-screen scenes uses a CSS mask instead of `color-mix()`, so it also works in older browsers.
- Checks:
  - unit 2,467, integration 64, Playwright 17 (local), including two new 3D checks: the scene starts with no errors, and the reduced-motion version fits a phone
  - smoke 39/39, with smoke records cleaned up
  - live: the script, the posters and the CORS header return correctly

## 29 November 2026: 3D templates easy to find (version 08eb5090)

- In the template gallery and the new-site picker, "3D" is the first style filter after "Any style". 3D templates come first among personal templates and carry a "3D" badge.
- The home page's personal picks now mix 3D and classic templates: Orbit, Essay, Loop, Tiles, Tide and Poem.
- Checks: unit 2,467, integration 64, Playwright 18 (local), smoke 39/39 with records cleaned up. The live gallery was checked in a browser.

## 29 November 2026: 3D batch 2 and the first 3D business templates (version 9ad2cce7)

- Eight new personal 3D templates:
  - Iris: an iridescent faceted form
  - Mercury: a liquid-metal blob
  - Helix: the site's photos on a turning helix that winds further on scroll
  - Shelf: books on a shelf; the nearest one slides out
  - Sway: a photo that ripples like cloth
  - Nudge: shapes the cursor pushes around
  - Current: a particle flow
  - Ribbon: a ribbon printed with the person's title
- The first four 3D business templates:
  - Spire, free to everyone: dark towers with lit floors mirrored in water, for property and architecture
  - Valley: a flight over a misty valley, for lodges and hotels
  - Compass: a dotted globe with routes drawing between offices, for firms working across borders
  - Haze: a moving wash of the brand's colours, for studios and consultancies
- On business 3D heroes the headline is the big text, with the company name on the small line above it.
- Library: 319 templates (personal 109, business 67, online store 143), 20 of them 3D. Every 3D template has a still poster in `public/scenes/`. The scene script is 575 KB (about 145 KB gzipped) and loads only on 3D pages.
- Ideas come from the 29 Nov research (`research/3D_SITES_2026-11-29.md`). All scenes are our own procedural code; no other site's code, text or images were copied.
- Checks:
  - unit 2,577, integration 64, Playwright 18 (local, including all 319 templates at phone width)
  - smoke 39/39, with smoke records cleaned up
  - the live Spire template was checked in Chrome on a real GPU

## 29 November 2026: 3D for online stores, live gallery cards, stronger 3D (version 675ef9eb)

- Six 3D store templates use the shop's own product photos:
  - Sphere (free to everyone): products on a turning sphere, for tech and audio
  - Plinth: products on stone plinths that lift under the cursor, for ceramics
  - Twist: a fashion helix
  - Weave: a product photo rippling like cloth, for textiles
  - Turntable: a ring of jewellery photos
  - Playroom: floating shapes, for toys
- Business and store 3D heroes lead with the headline.
- Library: 325 templates (personal 109, business 67, online store 149), 26 of them 3D. 3D templates lead their site type and category in the gallery.
- **Gallery cards play the real 3D scene** while they are on screen. A second, sandboxed frame (scripts only, no access to the page) loads `?static=1&live=1`, which runs only the 3D script, at low resolution. It is removed when the card scrolls away. Visitors who prefer reduced motion keep the still image. `/stock/*` and `/scenes/*` now send CORS headers so that frame can draw the photos.
- **Stronger 3D on every template:**
  - the camera moves with the pointer (real parallax) and pulls back on scroll
  - a two-second fly-in when the scene starts
  - an automatic slow drift when the pointer is still, on phones and in cards
  - soft shadows pooled under objects (desktop)
  - pixel ratio up to 2 and the high-performance GPU on desktop
- Checks:
  - unit 2,633, integration 64, Playwright 19 (local, including the new live-card test)
  - smoke 39/39, with smoke records cleaned up
  - the live gallery was checked in Chrome: cards animate on a real GPU

## 29 November 2026: fixes for the Codex audit of 3231a9e (version f6707d81)

- Every finding in `docs/integrity-review-3231a9e.md` is fixed. Details and tests are in `docs/claude-fixes-integrity-review-3231a9e.md`.
- Fixes:
  - hidden sections no longer feed 3D photos
  - customer sites have no demo posters
  - owner photos are excluded from CORS
  - $25 in link previews; prices come from one table
  - the public config never carries the stored operator name or note
  - member cards are hero-only, and photo cards have their demo photos back
  - 3D heroes have a pause button and follow reduced-motion changes live
  - poster recovery after graphics-context loss
  - a release check strips and scans for dev values
  - the 3D engine loads only on routes with a 3D hero
  - shops can filter by 3D
  - exact quote matching for payments, and a provider price check before checkout
- Checks: unit 2,642, integration 66, Playwright 23 (one full run), smoke 39/39 with cleanup.
- Migrations 0009 and 0010 were applied in production by the owner the same day.

## 23 December 2026: payment recovery, AI limit, subscription and domains (version b5b12761)

Commits `a0ca027` and `3a03c53`. The audit handoff is `docs/codex-audit-billing-domains.md`.

- **On now:** missed-payment recovery every 15 minutes, a fairer AI suggestion limit with a daily service cap, better template matching, and complete exports (photos, 3D scene, shop policy pages).
- **Deployed but off:** the subscription with hosting included, and customers' own domains. Checked live: hosting `announced`, domains `connect: false, buy: false`, the pretend payment page answers 404, and the Flutterwave webhook answers 503.
- **Database:** backed up first with `npm run backup` (49 tables, restored, row counts equal). Migrations 0011 and 0012 were rehearsed on that copy, then applied in production.
- **Checks on this build:**
  - unit 2,697; integration 68 (3 skipped); Python contracts 337
  - Playwright: 23 of 24 passed in the full run, 1 skipped. The other (personal wizard) failed on one `ERR_CONNECTION_RESET` while other jobs were running, and passed when rerun alone. The skipped tests need a hosted Python database.
  - smoke 39/39 on the live site, with its records removed

## 23 December 2026: fixes for the Codex audit of 783a4df, and ten improvements (version 97303b8a)

Commits `f99a32b` to `da3faa5`. Details: `docs/claude-fixes-integrity-review-783a4df.md`.

- **On now:** private example screenshots, stricter exports, suggested designs shown before and after, a $25 monthly AI spending limit, the administrator's second step, goals in the gallery, main buttons on the first phone screen for every template, and wording that uses only the customer's facts.
- **Deployed but off:** the subscription and customers' own domains. Payments are in test mode with no provider configured.
- **Database:** backed up first. Migrations 0013 and 0014 applied (both only add).
- **Checks:** Playwright 29 passed, 1 skipped; integration 68 (3 skipped); smoke 39/39, records removed. The audit's tests were run on the old code first: 43 of 60 failed there, and all pass now.

## 23 December 2026: finished-looking sites, example layouts, described wording (versions 9b8bbeec and 15cd4515)

Commits `7e0ee54` and `e323030`, then the one that adds this section. No new migrations.

- **New sites look finished:** free starter photos by trade when the customer has none, and labelled example products in the private preview of an empty shop. Templates themselves are unchanged.
- **Example websites:** their layout is followed as well as their colours and fonts, never their text, photos, logo or code. Addresses typed without https are accepted.
- **Design requests** such as "warmer colours and softer corners" now apply. Warm pages are cream, not yellow.
- **Polish wording** takes the customer's own description, in the editor and in set-up. Facts they state may be used; style words never become claims.
- **Small usability details** (15cd4515): prices line up, taps respond without a delay, no spell-check marks on email boxes.
- **Checks on 15cd4515:** unit 3,233; smoke 40/40 (now includes reading an example's layout in Cloudflare's browser), records removed.
- **Checks on 9b8bbeec:** browser suite against the live site, 29 passed and 1 skipped (it changes a local database). Three journeys weren't in that run: two needed more sign-ups than the live hourly limit, and `services.spec.ts` needs the local database.
- **Local browser suite before the wording box was added:** 31 passed, 1 skipped, 1 failed. The 3D gallery card test ran out of time with 0.7 GB of memory free, then passed 3 of 3 alone, and passed on the live site. Integration 68 passed, 3 skipped, also before the wording box.

## 23 December 2026: every template reviewed, smoother 3D, sturdier gallery (versions fcbf50c7 to 63fb8c6f)

The code is in the commit that adds this section. No new migrations.

- **Templates:** all 325 were drawn and looked at. Portfolios and business sites now continue in different ways below the opening (`src/shared/template-finish.ts`). Each studio has its own services and photos. Shops end in full product rows, and food, supplement and print shops sell what their pictures show. Customers' templates in use (b-meridian, b-realwork, p-folio) kept their layouts.
- **3D:** all 26 scenes reworked (`src/scenes/scenes3d.js`). Shapes bend on the graphics chip, phones get lighter scenes even inside a gallery card, and sharpness drops when frames are late. The four business scenes use real photographs or NASA's night Earth.
- **Gallery cards** show ready-made pictures (`public/thumbs`, drawn by `scripts/build-thumbs.mjs`), with one live 3D card at a time on phones and three on computers.
- **Gallery loading:** a stalled or dropped request used to leave the gallery empty with no message. It now retries, keeps the list for the Back button, and offers "Try again".
- **Awkward content:** single items are shown large, long words over photos keep a dark veil, and very long names wrap on phones. All 325 templates were measured at 390 px with a 39-character name; only two rows that are meant to scroll sideways reach past the edge.
- **Photos:** 45 more CC0 photos, plus pictures for the 3D scenes, credited in `public/stock/CREDITS.txt` and `public/scenes/CREDITS.txt`.
- **Checks on this code:** unit 3,500; Python contracts passed; every template drawn at 390 px with nothing wider than the screen.
- **Live checks:** smoke 40/40 on cd39e87a. The app browser suite passed across 07df09af and 27515519; three tests first failed on `ERR_CONNECTION_CLOSED` and passed when rerun. Test records removed; 0 test accounts left.
- **Not run:** the integration suite, which needs a local server. No Worker source file changed in this release, but shared rendering code did.

## 23 December 2026: fixes for the Codex audit of 2bdd304 (versions 970cc0dc and faf9af84)

All 23 findings, each with a permanent test. Details: `docs/claude-fixes-integrity-review-2bdd304.md`. Migration 0015 is applied in production. Payments stay in test mode; the subscription and domains stay off.

- **People using the site today:** the editor says "Saved" only when the newest change is stored, retries by itself, and keeps you on the page until it is. Publishing can't undo a refund or a suspension. "Polish wording" no longer promises what the customer asked to leave out.
- **Before payments are switched on:** agreed prices, one debit a month, refund and dispute states, names bought only for payments that were kept, test and live kept apart, receipts in the currency paid.
- **Shops:** any number of featured products fills its last row.
- **Also:** example-website visits have an overall time limit, and 3D pages carry on after the Back button.
- **Checks:** unit 3,572; API suite 68 passed, 3 skipped; browser suite passed on a local Worker with the same build, because the connection was too slow for the whole suite on the live site.
- **Live checks:** smoke 40/40 and the key journeys on 970cc0dc; details in the document above.

## 23 December 2026: fixes for Codex's d8c56dd follow-up (version 2b856d3c)

Two findings, both fixed. Details: `docs/claude-fixes-integrity-verification-d8c56dd.md`. No new migration.

- **One renewal, one payment:** while a bank is waiting for the customer to confirm, no second payment page is offered. If two payments still arrive, the second adds no time and goes to a person to return.
- **Emails:** reminders and requests are written from the current facts each time, never resent from an old copy.
- **Checks:** unit 3,591; API suite 68 passed, 3 skipped; the payment journey on a phone.
- **Live checks:** smoke 40/40; six browser journeys passed, one of them on a second run. Test records removed; the 5 real accounts are untouched.
