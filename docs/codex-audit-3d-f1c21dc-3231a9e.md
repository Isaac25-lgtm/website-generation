# Codex audit handoff: f1c21dc..3231a9e (3D templates, live gallery cards, branding and price)

Written by Claude on 29 November 2026 for an independent code audit. The [previous handoff](claude-handoff-6174c29-fixes.md) verified everything up to `8ed61fb`, and `f1c21dc` added it. This document covers the **7 commits after it**. They are all on `main` and deployed:

| Commit | Summary |
|---|---|
| `b3f1cf2` | Phone-first home hero, assistant "New chat", phone and domain-name guidance |
| `941264a` | Business build fee $30 → **$25**, new README screenshots |
| `49011ad` | ImprintSites AI is independent: operator name defaults to "ImprintSites AI", migration 0009 |
| `c83ef53` | Footer, legal pages and assistant show only the ImprintSites AI name; no operator or sole-proprietor note |
| `b95d1d6` | 3D engine (three.js) and the first 8 personal 3D templates |
| `d039efc` | Gallery: "3D" filter right after "Any style", 3D templates first, 3D badge |
| `6b1ad65` | 8 more personal and the first 4 business 3D templates |
| `3231a9e` | 6 store 3D templates, **live 3D gallery cards**, a stronger camera and shadows in every scene |

Live: https://imprintsites.omodingisaac123.workers.dev, Worker version `675ef9eb-8e62-4ae7-8798-85d779cca89c`. Release evidence for each step is in [DEPLOYMENT_REPORT.md](../DEPLOYMENT_REPORT.md).

Diff to read, excluding generated fixtures and images: `git diff f1c21dc..3231a9e -- . ':!contracts' ':!public/scenes' ':!public/hero' ':!docs/screenshots'`. That is 42 files, about +1,470/−100 lines.

## 1. What was built

### 1.1 The 3D engine

**Bundle:** `src/scenes/scenes3d.js` is our own code on top of three.js 0.187.0 (MIT, a devDependency).

- `scripts/build-scenes.mjs` bundles it with esbuild into `public/vendor/scenes3d.js`: an ES module, about 578 KB raw, roughly 145 KB gzipped, with the three.js licence as a banner.
- `npm run build` runs that step first. The output is **gitignored**, so the bundle exists only after a build.

**Scenes:** 22 procedural scenes in `SCENES`. They use no downloaded models, and colours come from the theme's CSS variables (`--primary`, `--accent`, `--text`, `--surface`, `--bg`). Each scene returns `{ root, update(t, pointer, scroll) }`, plus these optional fields:

| Field | Purpose |
|---|---|
| `cam` | camera position |
| `lookY` | camera target height |
| `shiftX` | moves the scene right on wide screens so the text stays clear |
| `fog` | fog distance |
| `ground` | floor height for shadows |

**Runtime behaviour, in `start()`:**
- Boots in `requestIdleCallback`.
- Draws only while the hero is on screen (IntersectionObserver); `ResizeObserver` keeps the size right.
- **Reduced motion:** with `prefers-reduced-motion` it draws a single frame and redraws only when a texture arrives.
- **Small devices:** at ≤700 px wide or ≤4 cores it lowers geometry detail and pixel ratio and turns off antialiasing and shadows.
- **Desktop quality:** pixel ratio up to 2 and `powerPreference: "high-performance"`.
- **Camera:** follows the pointer (parallax), pulls back on scroll, and has a 2.4 s fly-in. When the pointer is idle for 2.5 s, or in thumbnails, it drifts automatically.
- **Shadows (desktop only):** VSM soft shadows from an overhead light onto a `ShadowMaterial` floor, for scenes that set `ground`.
- **Fallback:** if `new WebGLRenderer` throws, the poster image stays.
- **Thumbnail mode:** `?live=1` in the frame URL sets pixel ratio 0.6, no shadows and the low-power GPU.

**Server rendering:** `src/shared/render/hero-3d.ts`.

- `SCENE_HEROES` maps hero variant → `{ scene, layout: split|full, images?, lead? }`.
- `sceneHero()` outputs:
  - a `<section class="hero … h3d">` with a poster `<img>` at `/scenes/<template-id>.webp` and a `<canvas>`
  - `data-images`: up to 8 photo URLs, as JSON in an attribute; product photos come first for shops
  - `data-label`: the ribbon text, which is the hero eyebrow
- **Text hierarchy:** personal sites lead with the name. Business and shop sites (`s.tpl.type !== "personal"`) lead with the headline, with the name as the eyebrow (`h3d-lead`).
- **Hero dispatch order** in `sections.ts`: `sceneHero` → `personalHero` → `businessHero` → `premiumHero` → built-ins.
- **Page assembly,** in `render/index.ts`:
  - `SCENE_HERO_CSS` is added only when the page uses a 3D variant.
  - The module script `<script type="module" nonce src="/vendor/scenes3d.js">` is emitted only when `has3d && (!ctx.staticMode || ctx.sceneLive)`.
  - In export mode the script and poster use absolute platform URLs.

**CSP:** the existing nonce policy. The module script carries the nonce, and no inline script was added.

### 1.2 Templates (26 with 3D)

- **Personal (16):** `p3d-*` in `src/shared/templates-3d.ts`. Demo people are in `src/shared/demo-3d.ts`, built from `PERSONAL_KITS`.
- **Business (4):** `b3d-spire` (public), `b3d-valley`, `b3d-compass` and `b3d-haze`. They use `SCENE_BUSINESS_TEMPLATES` and `SCENE_BUSINESS_PERSONAS`.
- **Online store (6):** `e3d-sphere` (public), `e3d-plinth`, `e3d-twist`, `e3d-weave`, `e3d-turntable` and `e3d-playroom`. They are built with `storeRows()`, plus `"3d"` added to `styles`. The demo shops use `shopPersonas()` with the existing product kits.
- **Supporting assets:** each template has a contract fixture (`contracts/fixtures/sitedoc/valid/*3d-*.json`) and a poster (`public/scenes/<id>.webp`). The posters were captured from the live canvas with the copy, overlay and ribbon hidden.
- **Library total:** 325 templates (personal 109, business 67, store 149).

### 1.3 Gallery

In `src/client/pages/Marketing.tsx`, `TemplateGallery`:
- "3d" is always the first style button after "Any style", and is labelled "3D".
- Sorting is by rank, then type order, then 3D first, then original order.
- 3D cards carry a "3D" badge.

In `src/client/pages/Home.tsx`, `HOME_PICKS.personal` is now `p3d-orbit, p-essay, p3d-loop, p-tiles, p3d-tide, p-poem`. That removed `p-kernel` and `p-lens`.

### 1.4 Live 3D gallery cards (new trust boundary, please audit)

`SiteThumb` in `src/client/components/ui.tsx` still renders the script-free thumbnail: `?static=1`, `sandbox="allow-same-origin"`.

When `live` is set and the card is ≥50% visible (IntersectionObserver), it adds a second frame:
- `src = <template preview>?static=1&live=1`
- `sandbox="allow-scripts"` (no `allow-same-origin`, so the frame has an opaque origin)
- `aria-hidden`, `tabIndex=-1`
- `pointer-events: none` from the existing `.thumb iframe` CSS

The frame is removed when the card leaves view. It is not mounted when the visitor prefers reduced motion. `TemplateGallery` passes `live={t.styles.includes("3d")}`.

Server side, in `src/worker/routes/sites.ts` (all 3 render contexts):

```ts
sceneLive: static === "1" && live === "1"
```

For signed-out member templates, `thumbOnly` still holds, because the condition is still `static === "1"`. The document is still `thumbnailDoc()`: the home page's first section only. `sceneLive` adds only the 3D module script; the site runtime and its JSON config stay out.

A frame with an opaque origin loads the module and textures cross-origin, so `public/_headers` adds `Access-Control-Allow-Origin: *` for:

| Path | Contents |
|---|---|
| `/vendor/*` | the scene bundle (also needed by exported sites) |
| `/stock/*` | CC0 photos |
| `/scenes/*` | posters |

`/media/*` (customer uploads) has **no** CORS header, so live cards only work for stock-image demos. The flag is passed only by the template gallery, never for customer projects.

### 1.5 Non-3D changes

- **Price:**
  - Business is 2500 cents in `src/shared/pricing.ts`, a frozen object.
  - Copy, legal pages, tests, smoke checks and docs were updated.
  - Production Dodo products must also be set to $25. That is an owner action.
- **Branding:**
  - The operator name defaults to "ImprintSites AI" in `src/worker/lib/config.ts` and `backend/imprint/views.py`.
  - The footer reads "An independent website builder" and the copyright line is "© <year> ImprintSites AI".
  - Legal, contact and assistant text no longer show the operator setting or `operator_status_note`; only `supportEmail` is still read.
  - Migration `0009_independent_operator.sql` replaces the seeded name only if it is unchanged. See the open item in section 3.
- **Assistant:**
  - "New chat" button.
  - Phone and domain guidance in `assistant-guides.ts` and the system prompt in `routes/assistant.ts`.
  - "Ask ImprintSites AI" label shown in full on phones.
- **Home hero:**
  - New CC0 photos with `-m` portrait crops in `public/hero/`, credited in `public/hero/CREDITS.txt`.
  - `<picture>` per slide, with focus points and room left for the chat button.

## 2. Requested audit focus, highest risk first

1. **Live-card frame.**
   - Can `?static=1&live=1` ever expose more than the thumbnail document for a signed-out member template, or run anything other than `/vendor/scenes3d.js`?
   - Is a script-enabled, opaque-origin, `aria-hidden` frame acceptable?
   - Check: frames can't navigate the top window (they can't without `allow-top-navigation`), `pointer-events` is none, and no `postMessage` is used.
   - Confirm the gallery never passes `live` for customer projects or published sites.
2. **Attribute escaping.** `data-images` is `esc(JSON.stringify(urls))` and `data-label` is `esc(...)`.
   - The URLs come from `imageSrc()`: stock names, `/media/<id>` and art. Could any customer-controlled value create a non-image URL that `TextureLoader` fetches?
   - `scenes3d.js` filters entries to strings and takes 8. Should it also allow only same-origin or relative URLs?
3. **CORS widening.** Is `Access-Control-Allow-Origin: *` on `/stock`, `/scenes` and `/vendor` acceptable? They're public, credential-free CC0 assets and code. Confirm `_headers` cannot match Worker-first routes (`/api`, `/s`, `/preview`, `/media`).
4. **CSP and exports.**
   - The module script relies on the existing nonce.
   - Exported ZIPs load `/vendor/scenes3d.js` from the platform's absolute URL: a runtime dependency on the platform, now allowed by CORS.
   - Static thumbnails (`static=1` without `live`) must contain no `<script>`. A unit test checks this.
5. **Performance and stability.**
   - Several scenes update vertices on the CPU every frame: orb, blob, cloth, terrain, valley, field, flow and ribbon. Flow handles up to 6,500 particles.
   - Live cards can run several WebGL contexts at once. Each is removed when it scrolls away, but nothing limits how many visible cards run together.
   - Look for leaks: renderers and observers are never disposed when a live card is removed. Removing the frame should free them; please verify.
   - Should the scene bundle be split per scene? The whole of three.js is bundled.
6. **Accessibility.**
   - The `<h1>` stays real text, and the stage and canvas are `aria-hidden`.
   - Check contrast where the text sits over a full-screen scene: an overlay masked to `--bg` on the left on desktop, and a fade at the bottom of the stage on phones.
   - Check the reduced-motion path.
7. **Gallery sorting.** The 3D-first tie-break changes the first card of every type and category. One Playwright expectation changed from "Lustre" to "Turntable". Confirm this has no effect on template selection or the new-site picker beyond ordering.
8. **Demo content rules.**
   - The new personas and shops are fictional, and only CC0 `pro-*` and stock photos are used: no `owner-*` photos.
   - The reference-name fingerprint test flagged and forced renames during the work: "Freya Holmgren" → "Sunniva Bergli", "Resident services" → "Building services", "Ardent" → "Cassia Gold", and one sentence was reworded. Re-run `tests/unit/quality.test.ts`.
9. **Price change.** No stale $30 business price should remain anywhere: `pricing.ts`, the Python backend tests, `smoke-prod.mjs`, README, PRICING_AND_BILLING and the legal pages.

## 3. Known gaps and open items

- **Migration 0009 is not applied in production.** The remote setting `operator_display_name` is still "Motion Imprints Technologies". No page shows it, but the public `/api/config` JSON still returns it as `operator.name`. Apply it with `npm run db:migrate:remote`, an owner-approved production change. Alternatively, stop returning `operator.name` from `/api/config`.
- **Local Chrome is version 107.** The Playwright `channel: "chrome"` here reports HeadlessChrome/107, which lacks `color-mix()`. The 3D overlay was rewritten with `mask-image`/`-webkit-mask-image` for that reason. Other existing CSS still uses `color-mix()`, which older browsers ignore.
- **Software rendering in tests.** WebGL in tests and poster capture uses SwiftShader (`--enable-unsafe-swiftshader --use-angle=swiftshader`), launched as a separate browser inside the "3D hero" `describe` block. Putting those flags in the global config slowed the home page's full-page screenshot past the timeout. Posters come from SwiftShader frames.
- **Pointer mapping.** `stageX()`, used by shelf, plinth and push, assumes the desktop split layout, where the stage is the right 58% of the window. On phones the scenes rely on the idle drift.
- **Build copies `.dev.vars`.** The build copies `.dev.vars` into `dist/imprintsites/`. `wrangler deploy` does not upload it, and before each deploy I confirmed it contained no API key. Worth a structural fix.
- **Posters.** Posters exist only for the 26 3D templates. A new 3D template without one fails the unit test "hero has a poster that exists".
- **Owner actions still open:**
  - rotate the DeepSeek key that was pasted in chat
  - set the Dodo business product to $25
  - apply migration 0009

## 4. Verification on the final commit (3231a9e)

| Check | Result |
|---|---|
| `npm run typecheck`, `npm run build` | pass; scene bundle 578 KB |
| Unit (`npx vitest run`) | 2,633 passed |
| Integration (`npx vitest run -c vitest.integration.config.ts`, local preview on :8788) | 64 passed, 3 skipped |
| Playwright (`npx playwright test`) | The full run passed 18 and failed 1, with 1 skipped (Python read path). The failure was "template gallery and examples", which expected the old first jewellery card. After updating that expectation, it and the 3D block were re-run on their own: 5/5 passed. The 3D tests are:<ul><li>a public scene starts with no console errors</li><li>the gallery shows 3D first with a 3D filter</li><li>gallery cards go live (`iframe.thumb-live`, `sandbox="allow-scripts"`, inner `section.h3d.is-live`)</li><li>reduced motion fits a phone</li></ul> |
| All templates at phone width | "every template renders for members" passed for all 325 at 390 px: one h1, no sideways overflow |
| Production smoke (`node scripts/smoke-prod.mjs <url>`) | 39/39; cleanup SQL in `scripts/smoke-runs/` executed, records confirmed gone |
| Live checks | <ul><li>`/stock/*` returns `Access-Control-Allow-Origin: *`</li><li>`?static=1&live=1` contains exactly the scene script</li><li>`?static=1` contains no script</li><li>325 templates, 26 3D</li><li>in a real-GPU Chrome, store cards changed position between screenshots 6 s apart (they animate)</li></ul> |

New and changed tests:
- `tests/unit/render.test.ts`, block "3D hero templates":
  - each 3D template has a poster file, a canvas and exactly one scene script
  - static thumbnails carry no script; exports use absolute URLs
  - photo scenes have `data-images`, and the ribbon has `data-label`
  - business and store heroes lead with the headline
  - store scenes use product photos
  - a live card has exactly one `<script>` (the scene)
  - non-3D templates never load the bundle or its CSS
- `tests/e2e/app.spec.ts`: the "3D hero" block and the updated gallery expectations.

**Release procedure** (unchanged, see AGENTS.md §6):
1. typecheck → build
2. restart `vite preview --port 8788` (stop the old listener first; it serves the old build otherwise)
3. clear local `rate_limits`
4. run unit, integration and Playwright
5. `wrangler deploy`
6. run the smoke test, then its cleanup SQL
7. commit and push

## 5. Research notes

The design research behind the scenes (web galleries plus a signed-in X search) is in `../research/3D_SITES_2026-11-29.md`, outside the repo. Ideas only were taken; no external code, text, images or logos were copied. Licences:

- **In use:** three.js (MIT).
- **Possible future use:** ThreeUI Community (MIT, Pro excluded), Spark splats (MIT).
- **Unsuitable:** React Bits (Commons Clause) and paid template libraries (Aceternity Pro, Scrolltide, Jiro).
