<div align="center">

<img src="public/logo-mark.svg" alt="ImprintSites AI logo" width="84" height="84" />

# ImprintSites AI

### Imagine it. Build it. Launch it.

**A no-code website builder for personal portfolios, businesses and online stores.**<br />
Describe the website you need, preview it on every device, refine it in a live editor, and publish it to its own web address, all running on Cloudflare's edge.

[**Live site**](https://imprintsites.omodingisaac123.workers.dev) ·
[Portfolio demo](https://imprintsites.omodingisaac123.workers.dev/s/demo-portfolio/) ·
[Business demo](https://imprintsites.omodingisaac123.workers.dev/s/demo-business/) ·
[Store demo](https://imprintsites.omodingisaac123.workers.dev/s/demo-store/)

![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflare&logoColor=white)
![D1](https://img.shields.io/badge/Database-D1-F38020?logo=cloudflare&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Hono](https://img.shields.io/badge/Hono-API-E36002?logo=hono&logoColor=white)
![Python](https://img.shields.io/badge/Python-Django%206%20·%20Neon%20Postgres-3776AB?logo=python&logoColor=white)
![Tests](https://img.shields.io/badge/tests-unit%203233%20·%20integration%2068%20·%20e2e%2034%20·%20python%20337-2ea44f)

<sub>A Locus Analytics product, built by Omoding Isaac</sub>

</div>

<br />

![ImprintSites AI home page](docs/screenshots/home-hero.jpg)

---

## Contents

- [Overview](#overview)
- [Screenshots](#screenshots)
- [Features](#features)
- [Pricing model](#pricing-model)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Testing](#testing)
- [Deployment](#deployment)
- [Operations](#operations)
- [Security](#security)
- [Status and roadmap](#status-and-roadmap)
- [Documentation](#documentation)
- [Credits and licensing](#credits-and-licensing)

---

## Overview

ImprintSites AI turns a plain-language description into a polished, mobile-ready website, then lets its owner keep it up to date without writing code. It sells three kinds of site:

| Product | What the customer gets | Build fee |
|---|---|---:|
| **Personal & portfolio** | About, experience, projects with galleries, downloadable CV, contact form | **$20** |
| **Business** | Multi-page site with services, gallery, map, opening hours, WhatsApp, contact and quote forms | **$25** |
| **Online store** | Product catalogue with variants and stock, search and filters, cart, checkout, orders dashboard | **$100** |

Every published site also has **a monthly subscription with hosting included, per site: $3 for a personal site, $4 for a business site, $5 for an online store**.

**How a site is made:**

1. A **guided wizard** collects the customer's content. Answers save automatically, and the store flow is the most detailed of the three.
2. The customer **chooses a template** from **nearly 300 complete templates** (67 business, 109 personal, 149 online store), **shares the link of a website they love**, or both. The platform reads that site's high-level style (palette, type, spacing, shapes, layout rhythm), names the best-matching templates and applies the style to an original design. Nothing is copied.
3. A **deterministic generator** builds a strictly validated site document from the answers. Optional **Workers AI** can polish the wording, but it never adds facts, and the owner reviews every suggestion.
4. The **editor** shows the real site at desktop, tablet and mobile sizes, with a one-click **Light / Dark** switch, sections, theme controls, undo/redo, checkpoints, template switching, and plain-English design requests ("make it more elegant").
5. The customer **picks a web address** (availability-checked, set up automatically with HTTPS), chooses light or dark one last time on the publish page, pays the one-time build fee, and the site goes live with version history and rollback. A ZIP copy of the site can be downloaded at any time.

---

## Screenshots

<table>
<tr>
<td width="100%"><img src="docs/screenshots/how-it-works.jpg" alt="Five steps from description to live site" /><br /><sub><b>How it works</b>: five steps, including picking a web address</sub></td>
</tr>
</table>

![Our templates on the home page](docs/screenshots/home-templates.jpg)
<sub><b>Our templates</b>: complete-site templates on the home page, business first, with the full gallery one click away</sub>

<table>
<tr>
<td width="62%"><img src="docs/screenshots/assistant.jpg" alt="Ask ImprintSites AI answering a pricing question" /><br /><sub><b>Ask ImprintSites AI</b>: a help assistant on every page, with questions for that page and detailed, step-by-step answers</sub></td>
<td width="38%"><img src="docs/screenshots/home-mobile.jpg" alt="Home page on a phone" /><br /><sub><b>On a phone</b>: everything, from building to publishing and hosting, works in a phone's browser</sub></td>
</tr>
</table>

<table>
<tr>
<td width="33%"><img src="docs/screenshots/demo-store.jpg" alt="Fashion store demo" /><br /><sub><b>Store demo</b>: Maison template</sub></td>
<td width="33%"><img src="docs/screenshots/demo-business.jpg" alt="Consultancy business demo" /><br /><sub><b>Business demo</b>: Meridian template</sub></td>
<td width="33%"><img src="docs/screenshots/demo-portfolio.jpg" alt="Photographer portfolio demo" /><br /><sub><b>Portfolio demo</b>: Lens template</sub></td>
</tr>
</table>

<table>
<tr>
<td width="50%"><img src="docs/screenshots/editor.jpg" alt="Site editor with live preview" /><br /><sub><b>Editor</b>: pages, sections, theme and live preview</sub></td>
<td width="50%"><img src="docs/screenshots/editor-refine.jpg" alt="Editor refine request on a mobile preview" /><br /><sub><b>Refine with AI</b>: plain-English design changes, compared before and after</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/dashboard.jpg" alt="Dashboard with the two ways to start a website" /><br /><sub><b>Dashboard</b>: start from a template or a website you love</sub></td>
<td width="50%"><img src="docs/screenshots/new-site-address.jpg" alt="New website form with template and inspiration choices and a web address check" /><br /><sub><b>New website</b>: choose a template and/or share a website you love, then pick a web address with a live availability check</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/wizard.jpg" alt="Guided intake wizard" /><br /><sub><b>Guided wizard</b>: autosaving, step-by-step intake</sub></td>
<td width="50%"><img src="docs/screenshots/what-you-can-build.jpg" alt="Three kinds of site" /><br /><sub><b>Three kinds of site</b>: personal, business and online store</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/product-editor.jpg" alt="Product editor with variants and stock" /><br /><sub><b>Product editor</b>: variants, stock, categories and photos</sub></td>
<td width="50%"><img src="docs/screenshots/checkout.jpg" alt="Store checkout" /><br /><sub><b>Store checkout</b>: server-priced totals and delivery options</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/templates.jpg" alt="Template gallery" /><br /><sub><b>Template gallery</b>: 325 templates with type, category and style filters; a free account opens member templates in full</sub></td>
<td width="50%"><img src="docs/screenshots/pricing.jpg" alt="Pricing table" /><br /><sub><b>Pricing</b>: one-time build fee ($20 / $25 / $100) plus $3–$5 a month, hosting included</sub></td>
</tr>
</table>

---

## Features

### Marketing site
- Photographic hero with a rotating slideshow of the website-building journey: dot controls, a pause button, and no rotation for visitors who prefer reduced motion.
- A prompt-first start: describe your site, pick a type, optionally paste a website you love.
- Pages: pricing, template gallery with filters, live examples, how-it-works, contact and support form, Terms, Privacy, Refund & Cancellation.

### Builder
- **Three intake wizards** with autosave, repeatable lists (experience, projects, services, team, FAQs), media library, CSV/PDF uploads and Openverse photos with licence and attribution recorded.
- **325 complete-site templates** (67 business, 109 personal, 149 online store), each a full multi-page site with its own hero design and fictional sample content; Signature designs first, then Premium, then the rest.
- **Ask ImprintSites AI:** a DeepSeek-powered help assistant on every platform page, with page-specific starter questions, detailed step-by-step answers, a service-wide daily token cap and no server-side storage of conversations.
- **Inspiration from a link (recommended in the UI):** Cloudflare Browser Run renders the page and extracts computed styles, with an HTML/CSS fallback and a screenshot-upload fallback. The result is a plain-language style brief, a palette and named, clickable template matches. A link pasted on the home page is analysed automatically when the customer reaches the design step.
- **Editor:** page and section management, inspector forms for 21 section types, theme tokens (colours, fonts, radius, density, motion), undo/redo, checkpoints, template switching, click-to-select in the preview, and true-size device previews.
- **AI refinement:** design requests become validated token patches. Workers AI (`llama-3.3-70b-instruct-fp8-fast`, JSON mode) is used when available, within a 20-second budget, with a deterministic rule-based fallback that is labelled as such.
- **Light and dark:** a Light / Dark switch in the editor and on the publish page. Light restores the template's own palette; brand colours are automatically kept readable on either background (WCAG contrast, tested for every template in both modes).

### Publishing
- Path-based sites at `/s/<your-address>/`, with addresses checked for availability, reserved names blocked, and free alternatives suggested automatically.
- Immutable published versions, one-click rollback, unpublish, signed 7-day private preview links, and a static ZIP export (HTML, assets and `site.json`).
- Customer sites are server-rendered HTML/CSS with a strict nonce-based Content Security Policy. The only script is the platform's own runtime.

### Online stores
- Products, variants (two option axes), stock tracking, backorders, max-per-order limits, categories, and CSV import with column mapping and per-row validation.
- Prices are parsed strictly in every currency: `19,95` and `1.234,50` work, ambiguous values like `1,234` are rejected with an explanation. Variant SKUs are unique per store, and replaying a save never changes stock twice.
- Server-rendered search, category filters and sorting; product pages with variant pickers; cart; checkout.
- Orders: totals computed server-side, idempotent submission, **atomic oversell protection** (a D1 trigger aborts any batch that would push stock below zero), status workflow, restocking on cancellation, CSV export.
- Seller-controlled payment methods (pay on delivery, pay on pickup, bank transfer, mobile wallet, WhatsApp) and delivery or pickup options with fees.

### Accounts and admin
- Email/password accounts (PBKDF2-SHA256), sessions in HttpOnly cookies, CSRF protection, rate limiting, password reset, data export and deletion requests.
- Google sign-in (OAuth 2.0 with PKCE and safe account linking: an account already linked to another Google identity is never switched over), active once a client ID is configured. While the Google app is in Testing mode, only its listed test users can sign in, and others see a clear message.
- Role-based admin console: overview metrics, users, projects (audited demo entitlements and suspensions), support tickets, payments and webhooks, orders, settings (including the hosting fee), and a full audit log.

### Billing (the platform's own service)
- Dodo Payments checkout for the build fees, with prices read from server-side constants.
- Standard Webhooks signature verification, idempotency by webhook ID, re-fetch of the payment from the provider before any entitlement is granted, refund handling, and separation of test and live modes.

---

## Pricing model

| | Personal & portfolio | Business | Online store |
|---|---:|---:|---:|
| **Build fee (one-time)** | $20 | $25 | $100 |
| **Subscription, hosting included** | $3 / month | $4 / month | $5 / month |

- **Build fees** are locked in [`src/shared/pricing.ts`](src/shared/pricing.ts) and are never accepted from the client.
- **The subscription price** is stored in `system_settings` and can be changed in the admin console. Monthly billing is not live yet; customers are told they'll agree to the plan before any monthly charge.
- **Store revenue** belongs to each seller and never passes through the platform's payment account.

Full details: [PRICING_AND_BILLING.md](PRICING_AND_BILLING.md).

---

## Architecture

The live product runs as **one Cloudflare Worker**: a Hono API, a server-side site renderer, and a React SPA served as static assets. A **Python backend** (Django + DRF on Neon PostgreSQL) is being introduced route by route; today it serves a parity-tested project read locally and is not yet deployed. See [backend/README.md](backend/README.md) and [docs/claude-handoff.md](docs/claude-handoff.md).

```mermaid
flowchart LR
  V[Visitor / customer] -->|HTTPS| W["Cloudflare Worker: imprintsites"]
  subgraph W_[" "]
    W --> SPA["Static assets<br/>React SPA (marketing + builder)"]
    W --> API["/api/* - Hono API<br/>auth · projects · commerce · billing · admin"]
    W --> SITES["/s/:address/* - published sites<br/>server-rendered from SiteDoc"]
    W --> PREV["/preview/:id - private drafts"]
    W --> MEDIA["/media/:id - uploads"]
  end
  API --> D1[("D1<br/>imprintsites-db")]
  SITES --> D1
  MEDIA --> D1
  MEDIA -.->|when enabled| R2[("R2<br/>media")]
  API --> AI["Workers AI<br/>copy polish · refine"]
  API --> BR["Browser Run<br/>inspiration capture"]
  API --> DODO["Dodo Payments<br/>build-fee checkout + webhooks"]
  PY["Python backend (Django + DRF)<br/>migration in progress"] -.->|read path, parity-tested| PG[("Neon PostgreSQL")]
```

**Key ideas**

- **SiteDoc:** every website is one strictly validated JSON document ([`src/shared/schema.ts`](src/shared/schema.ts)). The wizard, AI, editor and refine engine all produce SiteDocs, and only the platform renderer turns them into HTML, so no user or model code ever runs on a customer site.
- **Shared rendering:** [`src/shared/render/`](src/shared/render/) is used both by the Worker (published sites, previews, exports) and by the tests.
- **Truthful by design:** features that aren't configured (payments, Google sign-in, email, custom domains) say so in the UI instead of pretending.

More detail: [docs/architecture.md](docs/architecture.md).

---

## Tech stack

| Layer | Technology |
|---|---|
| Runtime and hosting | Cloudflare Workers with static assets (`@cloudflare/vite-plugin`) |
| API | [Hono](https://hono.dev), Zod validation |
| Frontend | React 19, React Router, hand-written CSS design system (Outfit and Inter) |
| Data | Cloudflare D1 (SQLite), with R2 for media once enabled |
| AI | Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, JSON mode) |
| Headless browser | Cloudflare Browser Run (`@cloudflare/puppeteer`) |
| Payments | Dodo Payments (Standard Webhooks) |
| Testing | Vitest (unit and integration), Playwright with axe-core (end-to-end and accessibility) |
| Language | TypeScript (strict) |
| Python backend (migration in progress) | Django 6, Django REST Framework, PostgreSQL on Neon. It serves the project read path today; see [backend/README.md](backend/README.md) |
| Shared contracts | `contracts/`: SiteDoc JSON Schema, public config and a fixture corpus, all generated from the TypeScript source and validated in both languages |

---

## Project structure

```
.
├── src/
│   ├── shared/              # Used by Worker and tests
│   │   ├── schema.ts        # SiteDoc schema (Zod)
│   │   ├── pricing.ts       # Locked build fees
│   │   ├── templates.ts     # template registry (325 templates across several files)
│   │   ├── generate.ts      # Wizard answers -> SiteDoc (never invents facts)
│   │   ├── refine.ts        # Design patches + rule-based refine engine
│   │   ├── demo.ts          # Demo personas and public demo sites
│   │   └── render/          # HTML/CSS renderer, storefront pages, platform runtime JS
│   ├── worker/
│   │   ├── index.ts         # Hono app, security headers, cron
│   │   ├── routes/          # auth, projects, assets, commerce, public, billing, admin, sites
│   │   ├── lib/             # auth, crypto, storage (R2/D1), ssrf, ai, dodo, inspiration, zip, email
│   │   └── seed.ts          # Idempotent demo-site seeding
│   └── client/              # React SPA
│       ├── pages/           # Home, marketing, auth, legal
│       ├── app/             # Dashboard, wizard, editor, store manager, publish, admin
│       └── components/      # UI kit, spec-driven forms, media library
├── backend/                 # Python backend (Django + DRF), migration in progress: see backend/README.md
├── contracts/               # SiteDoc JSON Schema, public config and fixtures shared by TypeScript and Python
├── migrations/              # D1 schema and settings migrations (0001–0014)
├── public/                  # Logo, hero photos, demo photos (CC0), showcase screenshots
├── tests/
│   ├── unit/                # Renderer (all templates), security, pricing, webhooks
│   ├── integration/         # API tests against a running Worker
│   └── e2e/                 # Playwright browser flows + accessibility
├── scripts/                 # Production smoke test (exact-id cleanup records), admin bootstrap, gallery pictures, showcase capture
└── docs/                    # Architecture, setup, costs, Dodo, domains, QA, screenshots
```

---

## Getting started

### Prerequisites
- Node.js 20 or newer (developed on Node 24)
- A Cloudflare account, with Wrangler logged in (`npx wrangler login`) for AI and Browser Run during local preview
- Google Chrome (Playwright uses the installed channel)

### Install and run locally

```bash
npm install
cp .dev.vars.example .dev.vars          # set SESSION_SECRET to a long random string
npm run db:migrate:local                # create the local D1 schema
npm run build
npx vite preview --port 8788 --strictPort
```

Open http://localhost:8788. The demo sites are created automatically on first visit. For hot-reloading development, use `npm run dev`.

> **Note:** restart `vite preview` after every `npm run build`, because it serves the built `dist/` folder.

---

## Configuration

**Bindings** (in `wrangler.jsonc`)

| Binding | Resource | Purpose |
|---|---|---|
| `DB` | D1 `imprintsites-db` | All application data |
| `AI` | Workers AI | Copy polish and design refinement |
| `BROWSER` | Browser Run | Rendering inspiration websites |
| `ASSETS` | Static assets | React SPA and images |
| `MEDIA` | R2 `imprintsites-media` | Uploads (commented out until R2 is enabled) |

**Variables:** `APP_NAME`, `APP_ENV`, `PAYMENTS_MODE` (`test` or `live`), `AI_MODEL`.

**Secrets** (set with `npx wrangler secret put <NAME>`, or in `.dev.vars` locally; never commit them)

| Secret | Required | Purpose |
|---|---|---|
| `SESSION_SECRET` | Yes | Signs preview links and order tokens; salts IP hashes |
| `ADMIN_EMAILS` | Optional | Google-verified emails that get admin access |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional | Google sign-in |
| `DODO_API_KEY`, `DODO_WEBHOOK_SECRET` | For payments | Dodo checkout and webhook verification |
| `DODO_PRODUCT_PERSONAL`, `DODO_PRODUCT_BUSINESS`, `DODO_PRODUCT_ECOMMERCE` | For payments | Dodo product IDs for the three build fees |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional | Transactional email |
| `PUBLIC_BASE_URL` | Optional | Canonical base URL (defaults to the request host) |

Step-by-step owner setup: [docs/cloudflare-setup.md](docs/cloudflare-setup.md).

---

## Testing

| Suite | Command | What it covers |
|---|---|---|
| **Unit** (3,500) | `npm run test:unit` | All 325 templates render every page, with one h1, working links and their declared hero; HTML escaping and link sanitising; no invented content; locked pricing; SSRF URL checks; webhook signatures; password hashing; upload type sniffing; CSV parsing; WCAG contrast of every template in light and dark mode; strict price parsing; Google account-linking rules; contracts |
| **Integration** (68, +3 parity) | `npm run test:integration` | Against a running Worker: auth and CSRF, private previews, payment-gated publishing, versions and rollback, leads, tenant isolation, upload security, SSRF, checkout, concurrent orders that can't oversell, exactly-once restocking, web-address picker, webhook verification |
| **End-to-end** (34) | `npx playwright test` | Real browser flows with axe-core accessibility checks and console-error checks: marketing pages, demo sites on desktop and mobile, full store purchase, sign-up → wizard → editor → publish gate, following an example website's layout, a new shop with starter photos, comparing a suggested design, subscriptions and own addresses with pretend payments, the administrator's second step, every template on a desktop and a phone; saves screenshots |
| **Merchant regressions** (18, part of integration) | `npx vitest run -c vitest.integration.config.ts tests/integration/merchant-regressions.test.ts` | Audit findings: one store currency everywhere; CSV re-import keeps variants and stock; editing or replaying a save after a sale never reverses it; strict decimal-comma prices; variant-SKU rows price only that variant; duplicate SKUs refused |
| **Python backend** (53) | `cd backend && .venv/Scripts/python -m pytest` | Contracts, legacy session auth, project read shape and errors, D1 → PostgreSQL importer. Worker ↔ Python parity and a browser test are documented in [backend/README.md](backend/README.md) |
| **Production smoke** (40) | `node scripts/smoke-prod.mjs <url>` | Live checks, with separate checks that Workers AI and Browser Run really ran (not a fallback); deletes its project and writes exact-id cleanup SQL for anything else |

Integration and end-to-end tests read `TEST_BASE_URL` (default `http://localhost:8788`), so the same suites run against production:

```bash
TEST_BASE_URL=https://imprintsites.omodingisaac123.workers.dev npx playwright test
```

Production test runs create real records. Each smoke run writes `scripts/smoke-runs/<run>.sql` (gitignored) that removes exactly that run's records; review it, then run it with `npx wrangler d1 execute DB --remote --file scripts/smoke-runs/<run>.sql`. Prefer an isolated staging environment for destructive browser suites.

---

## Deployment

```bash
npm run typecheck
npm run build
npm run db:migrate:remote
npx wrangler deploy
node scripts/smoke-prod.mjs https://imprintsites.omodingisaac123.workers.dev
```

The release checklist is in [docs/quality-checklist.md](docs/quality-checklist.md), and deploy history with verification evidence is in [DEPLOYMENT_REPORT.md](DEPLOYMENT_REPORT.md). To roll back the Worker, run `npx wrangler rollback`. Customer sites have their own per-site version rollback in the product.

---

## Operations

- **Make yourself admin:** sign up on the site, then run `node scripts/make-admin.mjs you@example.com`. It prints a one-time setup code; sign in, open Admin, enter the code and connect an authenticator app. Run it again if the phone is lost.
- **Demo sites** are seeded lazily from [`src/shared/demo.ts`](src/shared/demo.ts). Bump `SEED_VERSION` in [`src/worker/seed.ts`](src/worker/seed.ts) to regenerate them after changing personas.
- **Showcase screenshots** for the home page come from `node scripts/make-showcase.mjs <url>`. Re-run it after visual changes to the demos, then rebuild.
- **Hosting fee and operator details** are edited in Admin → Settings and shown on every page that mentions them.
- **Daily cron** (`17 3 * * *`) cleans up expired sessions, old rate-limit windows, used reset tokens and old error logs.

---

## Security

- **Tenant isolation:** every project-scoped query checks ownership. Cross-tenant access returns 404.
- **Customer sites:** escaped output, an allow-list for links, a strict nonce-based CSP, and no user or AI-supplied scripts.
- **Uploads:** file types are detected from their contents, not their names; SVG and HTML are rejected; size limits and per-project quotas apply; media is served with `nosniff` and a sandbox CSP.
- **SSRF protection** for inspiration and image imports: private, loopback, link-local and metadata addresses are blocked; DNS answers are checked; redirects are re-validated; timeouts and byte caps apply.
- **Accounts:** PBKDF2 password hashing, HttpOnly SameSite cookies, CSRF header plus Origin checks, and database-backed rate limits.
- **Payments:** verified webhooks, idempotent processing, and server-side amount checks. A browser redirect never unlocks publishing.

Full threat model and residual risks: [SECURITY_NOTES.md](SECURITY_NOTES.md).

---

## Status and roadmap

**Live and tested:** marketing site, accounts, wizards, generator, 325 templates, the help assistant, inspiration analysis, editor with AI refine and a Light / Dark switch, publishing with versions and rollback, web-address picker, stores with orders and stock control, leads, admin console, billing code.

**Release decision:** paid launch is on hold until the remaining production-audit items are closed, chiefly billing-webhook handling and taking sites down when access is revoked ([docs/production-audit.md](docs/production-audit.md), [docs/release-audit-6a1cc2c.md](docs/release-audit-6a1cc2c.md)).

**Waiting on account setup:**

| Item | Status |
|---|---|
| Workers Paid plan | Upgrade pending (the code is sized for Paid limits) |
| R2 media storage | Not enabled yet; uploads use D1 storage until then |
| Google sign-in | Code ready; needs an OAuth client (Testing mode with named test users) and its two secrets |
| Dodo Payments | Needs test-mode keys, products and a webhook |
| Email notifications | Needs a Resend key |

**Next on the roadmap:**

1. **Monthly hosting billing:** Dodo subscriptions for the $3 / $4 / $5 monthly plans, with explicit opt-in.
2. **Custom domains:** an owned zone plus Cloudflare for SaaS custom hostnames ([docs/domain-publishing.md](docs/domain-publishing.md)).
3. **Seller card payments:** each store connects its own card payment provider; seller revenue never passes through the platform.
4. Turnstile on public forms, edge caching for published pages, and prerendered marketing pages for SEO.

Detailed checklist: [BUILD_STATUS.md](BUILD_STATUS.md).

---

## Documentation

| Document | Contents |
|---|---|
| [AGENTS.md](AGENTS.md) | Handoff guide for coding agents: rules, conventions, release procedure, environment quirks |
| [docs/claude-handoff.md](docs/claude-handoff.md) | Target architecture (React frontend, Python backend, shared contracts) and migration sequence |
| [docs/production-audit.md](docs/production-audit.md) · [docs/release-audit-6a1cc2c.md](docs/release-audit-6a1cc2c.md) | Independent audits: findings, fixes and what is still open |
| [backend/README.md](backend/README.md) | Python backend: setup on Neon, commands, tests, parity checks |
| [BUILD_STATUS.md](BUILD_STATUS.md) | Feature checklist, test results, fixed defects, priorities |
| [DEPLOYMENT_REPORT.md](DEPLOYMENT_REPORT.md) | Deployments, bindings and production verification evidence |
| [PRICING_AND_BILLING.md](PRICING_AND_BILLING.md) | Locked pricing, hosting fee, Dodo flow, marketplace segregation |
| [SECURITY_NOTES.md](SECURITY_NOTES.md) | Trust boundaries, controls, residual risks |
| [docs/architecture.md](docs/architecture.md) | System design and data model |
| [docs/cloudflare-setup.md](docs/cloudflare-setup.md) | Owner setup steps (Paid plan, R2, Google, Dodo, email) |
| [docs/dodo-integration.md](docs/dodo-integration.md) | Payments integration and onboarding checklist |
| [docs/domain-publishing.md](docs/domain-publishing.md) | Path-based publishing today; custom domains next |
| [docs/operating-costs.md](docs/operating-costs.md) | Cost model at 100, 1,000 and 10,000 customers |
| [docs/quality-checklist.md](docs/quality-checklist.md) | Release checklist |

---

## Credits and licensing

- **Photography:** all hero and demo-site photos are **CC0 1.0** (public domain), from StockSnap and rawpixel via Openverse. Per-image credits are in [`public/hero/CREDITS.txt`](public/hero/CREDITS.txt) and [`public/stock/CREDITS.txt`](public/stock/CREDITS.txt).
- **Fonts:** Outfit, Inter and the template typefaces are served by Google Fonts under the SIL Open Font License.
- **Demo content** (people, businesses, products and orders) is fictional and labelled as such wherever it appears.

**License:** no open-source license has been granted. © 2026 Omoding Isaac (Locus Analytics). All rights reserved.
