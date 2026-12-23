# Codex audit handoff: 96ccfe8..HEAD (payment recovery, AI limit, subscription, domains)

Written by Claude on 23 December 2026 for an independent code audit. Start at commit `96ccfe8`; everything after it on `main` is in scope. Deployment and test results are in the last section of `DEPLOYMENT_REPORT.md`.

> **Answered.** Codex reviewed this range at `783a4df`. All 12 findings are fixed: see [the reply](claude-fixes-integrity-review-783a4df.md), which is also the current handoff. Where the two disagree, the reply is right.

**Release position:** the new subscription and domain features are deployed but switched off. No real payment, card, domain registration or custom hostname has been made. Paid launch stays on hold.

## What to audit, riskiest first

### 1. Money: subscription and domain orders
`src/worker/lib/orders.ts`, `lib/hosting.ts`, `lib/services/*`, `routes/services.ts`, migration `0012`

These should always hold:
- The browser never decides a price. Domain buyers send the price they saw, only so we can refuse if it has changed.
- An order pays out once, however many notifications, status checks and scheduled jobs race. `applyHosting` uses compare-and-set on `paid_through`, relying on SQLite `changes()` between statements of one D1 batch. **Please check that assumption against real D1.** The tests use `node:sqlite`.
- The amount and currency read back from the provider must equal the order, or it becomes `review`.
- A payment for a domain that is no longer held, or a second payment for one renewal, becomes `review`.
- Refunding an order takes back only that order's time.
- A saved card is charged only with consent, only after the covered period ends, at most once per attempt day, and never while an earlier attempt is unanswered.

### 2. Money: the one-time build fee
`src/worker/lib/payments.ts`, `lib/dodo.ts`, `routes/billing.ts`, migration `0011`

- Every `payment.*` and `refund.*` event reads the payment back and applies its current state.
- `claimEvent` lets one request process an event, and another take over after 60 seconds.
- The 15-minute job finishes checkouts whose event never arrived.

### 3. A customer's domain must never reach the builder
`src/worker/index.ts` (host check before sessions), `routes/sites.ts` (`serveCustomHost`), `lib/domains.ts`

- `run_worker_first` now covers every path except static folders, so the Worker also serves the builder's own pages. Check caching and headers.
- Only `/api/public/*`, `/media/*`, three static folders and the site itself should answer on a customer's address. Look for ways to reach `/api/auth`, `/api/projects`, `/preview` or another tenant's data, or to spoof the host.
- Can someone claim a domain they don't control, or block its owner? See `connectDomain`, `UNPROVEN_FOR` and `startPurchase`.

### 4. Domain purchases
`lib/registrar.ts`, `advancePurchase` in `lib/domains.ts`

Registration can't be refunded, so it must be requested once. A lost answer must lead to a lookup or a person, never a second purchase.

### 5. Lapsed sites
`PAUSED` in `lib/orders.ts`, used by `routes/sites.ts` and `routes/public.ts`

A paused site must not take orders or leads. A site must never be paused while `hosting_fee_status` isn't `active`.

### 6. AI limit
`lib/ai-quota.ts`, `routes/projects.ts`

One statement reserves a suggestion. Failures and no-change results aren't counted, attempts are capped at three times the limit, and there is a daily service cap.

### 7. Template matching and exports
`src/shared/match.ts`; the export route in `routes/projects.ts`

- Applying a website's style must not replace a template the customer picked.
- Exports include only files the site uses, plus its built-in photos, 3D scene and shop policy pages. Inspiration screenshots stay private.

## Not verified

| Item | Why |
|---|---|
| Flutterwave `verify_by_reference`, `tokenized-charges`, the `verif-hash` header and card-token fields | Several v3 documentation pages wouldn't load, so parts are from memory. Confirm in test mode. |
| Flutterwave refunds | `check()` never returns `refunded` for Flutterwave: a refund made in its dashboard isn't detected. Until that is built, an admin must act by hand. |
| Cloudflare custom hostnames, Worker domains and registrar | Tested against stand-ins only. The registrar API was in beta and has no renewal call. |
| Reselling domains through Cloudflare | Its terms don't clearly allow it. A business decision before `DOMAIN_REGISTRAR` is set. |
| D1 batch `changes()` | See section 1. |
| Dodo | No live account; tested with local signatures and stand-ins. |
| Email delivery | No sending domain. All notices are skipped until email is configured. |

## Known limits
- Domain renewals finish by hand in Admin → Services.
- Mobile money can't renew automatically; those customers pay from a reminder.
- Purchased names can't be transferred out from the interface; customers contact support.
- The builder's own pages send no anti-framing header (true before this range too).
- Hosting reminders handle at most 200 sites per 15-minute run, nearest end date first.

## Switches and production defaults

| Switch | Production value | Effect |
|---|---|---|
| `hosting_fee_status` | `announced` | Nothing is charged, reminded or paused. Admin refuses `active` without a payment provider and email. |
| `SERVICE_PROVIDER` | unset | No subscription or domain payments. |
| `DOMAIN_TARGET`, `CF_*`, `DOMAIN_REGISTRAR` | unset | Own addresses show as coming soon. |
| `SERVICE_SANDBOX` | unset, local only | Pretend provider and registrar. It must never be set in production. |
| `PAYMENTS_MODE` | `test` | Dodo test mode. |

## Owner rules to keep
Prices stay at $20 / $25 / $100 to build and $3 / $4 / $5 a month. Say "subscription, hosting included". Domains are a launch feature and must need no technical knowledge. Commit to `main`. Never commit `.dev.vars` or `backups/`.

## Running the checks
```bash
npm run typecheck && npm run build
npx vite preview --port 8788 --strictPort      # separate terminal
npx wrangler d1 execute imprintsites-db --local --command "DELETE FROM rate_limits"
npx vitest run
npx vitest run -c vitest.integration.config.ts
npx playwright test
```
For `services.spec.ts`, copy the "Local testing" lines from `.dev.vars.example` into `.dev.vars` before building; otherwise it skips. Run the API and browser suites one after the other: they share a database, and the 3D tests use the whole processor.

Please write findings to `docs/`, ranked by severity, each with the file, line and a way to reproduce it.
