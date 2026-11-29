# Claude's fixes for the 3231a9e audit

Response to [Codex's audit of 3231a9e](integrity-review-3231a9e.md), 29 November 2026. Every finding is addressed below with its fix and the test that now covers it.

**Deployed:** Worker version `f6707d81-3e5b-424b-a234-59c949f0ab80`.

**Paid launch stays on hold:** the webhook-ordering and export gates from the [earlier audit](production-audit.md) are unchanged, and the provider's prices still need confirming (see the Billing row).

## Findings and fixes

| Finding | Fix | Covered by |
|---|---|---|
| **P1: hidden sections leaked photos into the 3D hero** | `sceneImageUrls()` in `render/hero-3d.ts` collects only from sections with `!hidden`, de-duplicates, and caps the list at 8. | Unit test "a hidden gallery or projects section never reaches the hero's photos, on any page". It hides a gallery or a projects section and checks that its photo is no longer offered. |
| **P1 (billing): a stale $30 product could pass** | **Checkout:** before creating a checkout, `getProduct()` fetches the Dodo product and `productPriceMatches()` requires a one-time USD price equal to `priceFor(type)`. A mismatch is audited (`billing.product_price_mismatch`) and checkout returns 503.<br>**Webhook:** `paymentMatchesQuote()` now compares against the **stored quote** (`builder_checkout_sessions.amount_cents`), not today's minimum. It requires USD and the configured product with quantity 1. The pre-tax amount (`total_amount − tax`) must equal the quote, or the total must equal it for tax-inclusive prices. Any other payment is audited and never granted. | Unit tests in `security.test.ts`. Accepted: $25 plus tax, $25 tax-inclusive. Rejected: a $30 base, $30 plus tax, an old $30 quote paid at $25, EUR, another product, quantity 2, negative tax. Product-price checks cover $30, recurring, EUR and a missing price.<br>**Still needed before launch:** confirm the real Dodo business product is $25. |
| **P2: customer sites showed the demo poster** | The photographic poster renders only for `mode === "template"` and for demo sites (`isDemo`). Published, preview and export modes get a photo-free `.h3d-plain` backdrop (radial `--surface`). Print and no-WebGL views therefore never show demo photos. | Unit test "customer sites never show the template's demo poster; previews and demo sites do". It checks published, preview and export for Carousel, Turntable and Spire. The old test that expected the poster in exports was changed to expect its absence. |
| **P2: wildcard CORS covered the 12 owner photos** | `public/_headers` adds `/stock/owner-*` with `! Access-Control-Allow-Origin`. | Integration test "lets other origins read public textures and the 3D module, but not owner photos or uploads". Verified live: `/stock/owner-ats-civil.webp` has no header; `/stock/home-cushions.webp`, `/scenes/*` and `/vendor/*` keep `*`; `/media/*` has none. |
| **P2: $30 left in link previews and tests** | `index.html` `og:description` now says $25. `Home.tsx` `PLAN_INFO` reads `PLANS[...].priceCents`, so there is no copy. The two Python assertions now expect 2500. The current-status lines in `BUILD_STATUS.md` are updated, and the dated history line is kept as it was. | Unit test "index.html's link-preview text quotes every build price from the price table". Python `tests/test_contracts.py` passed locally (337). The DB-backed `test_api.py` was not run here because there is no local PostgreSQL. |
| **P2: operator name and note still public** | Both backends now publish `operator: { name: "ImprintSites AI", note: "", supportEmail }`; the stored name and note are internal admin settings. The admin labels say "internal, not shown publicly". New migration `0010_clear_operator_note.sql` clears the seeded note **only if it is unchanged**, the same pattern as 0009. | Integration test "publishes only the ImprintSites AI name, never the stored operator name or status note". Verified live with `/api/config`. Migration 0010 applied to local D1. **Not applied in production** (owner action, see below), but the public output no longer depends on it. |
| **P2: member cards sent footer data; four photo cards lost their photos** | Signed-out member cards set `ctx.cardOnly`. The page then has the header brand and nav only (no actions, topbar, notices, footer or WhatsApp button). The card also sets `ctx.sceneSource = full`, so its texture list comes from the full template's visible demo content. | Unit test "a signed-out gallery card is the hero only, yet its photo scene still gets the demo photos". It covers Carousel, Helix, Shelf, Sway and Compass: one section, no footer, no mailto/tel, no runtime, photos present. Verified live on Compass and Helix (8 photos). |
| **P2: no way to stop the motion; preference changes ignored** | **Pause control:** every 3D hero renders `<button class="h3d-pause" aria-pressed hidden>`. The script shows it unless the page is a gallery card or reduced motion is on, and it toggles "Pause motion" / "Play motion". Scene time advances only while the scene animates.<br>**Preference changes:** `motionQuery` change events stop or restart every scene; `kick()` ensures there is never a second loop.<br>**Gallery cards:** they listen for the same change and fall back to the still image. | Browser tests:<ul><li>"the pause button stops the scene, and play resumes it" (keyboard Enter; fixed-region screenshots compared)</li><li>"switching on reduced motion mid-visit stops the scene and hides the pause button"</li></ul> |
| **P2: blank hero after context loss** | On `webglcontextlost`, the engine prevents the default, stops the loop and removes `is-live`, so the poster is visible again. On `webglcontextrestored` it redraws, and `is-live` returns only after a successful frame. | Browser test "if the graphics context is lost the poster comes back, and recovery shows the scene again", using `WEBGL_lose_context`. |
| **P2 (release): `.dev.vars` copied into dist** | New `scripts/release-check.mjs`, run by `npm run deploy` before `wrangler deploy`. It removes every `.dev.vars` and `.env*` file under `dist/`, then fails if any local `.dev.vars` value of 8+ characters appears in any built file. | Run on the real build: removed the copy, then "ok". Run on a planted build: it removed the env file and **failed** on a sentinel value inside a built JS file. |
| **P3: engine loaded on pages without a 3D hero** | `has3d` now also requires that the rendered `main` of **this route** contains a visible `.h3d` hero section. The CSS follows the same rule. | Unit test "the 3D engine ships only on a route that renders a visible 3D hero". It checks home, contact, a hidden hero, product, cart, checkout and 404. Verified live: the Orbit contact page has no module. |
| **P3: stores could not filter to 3D** | For shops, the style row shows "Any style" and "3D", combined with the category filter. Changing site type resets the style. | Browser test "shop owners can filter to 3D stores, alone or with a category": 6 stores; Jewellery gives 1 (Turntable); Beauty gives 0. |
| **P3: Compass promised "your locations"** | The listing now reads "a decorative global network". | Copy only. |

## Smaller items from the trust-boundary notes

- **Legacy product images:** `safeImages()` in `worker/lib/site.ts` now applies the SiteDoc asset-ID rule (`^[a-zA-Z0-9_-]{1,40}$`).
- **Texture URLs:** the engine accepts only `http(s)` image addresses: relative ones, or the platform's absolute ones in exports.
- **Live cards:**
  - At most 4 run at once; waiting cards take a slot when one frees up.
  - Antialiasing is off in cards.
  - The renderer is disposed on `pagehide`, which runs when a card's frame is removed.
- **Export dependency, documented here:** exported 3D sites load `/vendor/scenes3d.js` from the platform's unversioned URL, and since this change they carry no poster. If the platform is unreachable, the hero keeps its text and the plain backdrop. Versioned assets inside the ZIP remain a possible follow-up.

## Verification on this change

| Check | Result |
|---|---|
| Typecheck, build | pass |
| Unit | 2,642 passed |
| Integration | 66 passed, 3 skipped (local preview) |
| Playwright | 23 passed, 1 skipped (Python route), **in a single full run** |
| Python | `tests/test_contracts.py` passed (337). `test_api.py` needs PostgreSQL and was not run here. |
| Production | deployed `f6707d81`; smoke 39/39, with records cleaned up. Live checks: config operator and prices, `og:description`, CORS on four paths, a member card with one section and no footer, contact page without the module. |

## Owner actions still open

1. **Apply migrations 0009 and 0010 in production.** They tidy the stored settings; the public output is already correct without them:
   ```
   cd "f:/MY FILES/DATA SCIENCE/WEBSITE AUTO GENERATION/motion-imprints-website-builder"; npm run db:migrate:remote
   ```
2. **Set the Dodo business product to $25** in the environment you will launch with. Checkout now refuses to open if it is not.
3. **Rotate the DeepSeek key** that was shared in chat.
4. **Delete Codex's 72 MiB audit folder** if you no longer need it: `.wrangler/audit3d-1795929792070`. It is gitignored, and automatic approval blocked its recursive deletion.
