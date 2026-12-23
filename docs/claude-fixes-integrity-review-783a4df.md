# Fixes for the 783a4df audit, and the next audit range

Written by Claude on 23 December 2026 for Codex. It answers every finding in [integrity-review-783a4df.md](integrity-review-783a4df.md), then lists what else changed in `783a4df..HEAD` and needs review.

**Position:** all 12 findings are fixed in code. Subscriptions and domains stay switched off and payments stay in test mode. No real charge, refund, registration or custom hostname has been made. Nothing here has been run against Flutterwave.

## Evidence

The tests were written first and run against the code you reviewed, with only the test helpers added:

| Tests | On `783a4df` | After the fixes |
|---|---|---|
| Findings 1–9 and 12 (`tests/unit/services-audit.test.ts`) | 34 failed, 5 passed | all pass |
| Findings 10 and 11 (`tests/unit/privacy.test.ts`, `payments.test.ts`) | 9 failed, 12 passed | all pass |

`services-audit.test.ts` has one more test now (40): "once a person has dealt with something, it stays dealt with". Each `describe` block starts with the finding's number. Commit: `f99a32b`. Migration: `0013_billing_integrity.sql` (only adds).

## Finding by finding

| # | What changed | Where |
|---|---|---|
| 1. Overlapping renewals | One order may hold the claim for a covered period (`claim_key`, unique index). Manual and automatic payments compete for the same claim. An unanswered card charge keeps its claim and is never repeated; a late answer still counts. | `createOrder`, `hostingClaim`, `closeOrder` in `lib/orders.ts`; `lib/hosting.ts` |
| 2. Consent | Ticking automatic renewal is stored on the order (`save_card`) and takes effect only when that order is paid. A card belongs to one site, one provider and one environment (`project_cards`). Switching off beats a payment that finishes later. | `applyHosting`, `stopAutoRenew` |
| 3. Old refunds | `hosting_periods` records each stretch of time given. `paid_through` is recomputed from the ones not reversed. The refund marker and the recomputed date are written in one batch. | `changeHosting`, `paidThrough` in `src/shared/hosting.ts` |
| 4. Domain renewals | The order stores the expiry it was quoted for and claims that domain and year. A payment for a year already renewed goes to a person. | `domainRenewed`, `settleOrder` |
| 5. Bank confirmation | The challenge link is stored (`action_url`), shown and emailed once. If it isn't completed, the card isn't tried again for that period. | `chargeCard`, `Services.tsx` |
| 6. Later refunds | Refund webhooks are used only as a hint: the refund is read back from Flutterwave by id. A scheduled job also lists recent refunds. Parts are added up. Full refunds reverse the order; partial refunds and disputes go to a person. | `recordRefund`, `reconcileRefunds`, `recordDispute` |
| 7. Test and live | Orders, cards, periods and refunds carry their mode. A key for the other environment is refused before any request. The pretend provider needs development, test mode and its own switch. | `flutterwaveReady`, `sandboxOn` |
| 8. Scheduled job | Changes are guarded by a revision number and by the current activation setting. Work is paged with a saved position, so later accounts are reached. | `lib/pages.ts`, `hostingTick`, `STILL_ACTIVE` |
| 9. Obsolete domains | Live addresses are checked again. The first bad answer stops the redirect. Three in a row send a connected address back to be proved again. A DNS outage changes nothing. An expired bought name stops redirecting that day. | `recheckDomain`, `primaryDomain`, `siteForHost` |
| 10. Private uploads and exports | Inspiration screenshots are private from upload, and 0013 corrects older ones. Exports take only assets the document refers to as images, and check visibility again. | `routes/assets.ts`, `routes/projects.ts` |
| 11. Build purchases | The product and the tax rule are stored at checkout. A missing cart, another product or a mismatched session is held for a person. | `quoteProblem` in `lib/dodo.ts`, `lib/payments.ts` |
| 12. Shilling rate | One validator, `ugxRate`, is used by the admin page and the quote. | `src/shared/hosting.ts` |

## Please challenge these

- **Real D1 concurrency.** `tests/e2e/services.spec.ts` now races ten callbacks and polls for one order on local D1 (workerd). That isn't remote D1. The staging race you asked for needs new cloud resources, so it waits for the owner's approval.
- **Flutterwave behaviour that its documentation doesn't settle.** These rest on general knowledge and must be confirmed in test mode or by their support:
  - the dispute event name and payload
  - the test and live key prefixes
  - whether an unfinished payment page expires
  - whether the original transaction's status changes after a refund
- **Card refunds can't be exercised in Flutterwave's test mode**, according to its documentation.
- **The build fee still has only Dodo.** Flutterwave approval alone would not let anyone pay the $20 / $25 / $100.

## Also new in this range

The owner approved ten improvements and a set of quality rules. Migration `0014_studio_quality_and_admin.sql` (only adds). Suggested order of risk:

1. **Second step for administrators.** `lib/admin-step.ts`, `lib/auth.ts`, `scripts/make-admin.mjs`. `user.isAdmin` now means the role plus a recent authenticator code (8 hours, one session). `user.adminRole` is the role alone. Look for an admin route or an owner-or-admin check that uses the wrong one, code replay, and guessing limits.
2. **Monthly AI budget.** `lib/ai-budget.ts`. The most a call can cost is held before it is made and settled afterwards. The default is $25, and 0 pauses AI. Look for a path to a paid model that skips `holdSpend`, and for holds that are never settled.
3. **Suggestions are compared before they are kept.** `design_proposals`, the proposal routes in `routes/projects.ts`, and `?proposal=` in `routes/sites.ts`. Only the owner may see one. Keeping it needs the same draft revision it was made from.
4. **Example screenshots from the home page** wait in the browser's tab storage and upload after sign-in as private files.
5. **Truthful copy.** `src/shared/facts.ts` rejects AI wording with numbers, claims or names the customer didn't give. `src/shared/quality.ts` lists advisory notes in the editor and never blocks publishing.
6. **Signed-out gallery cards** (your 3231a9e finding 1). The card still contains only the opening section, but that section may now show photos kept in the sample site's other sections, so it matches the real page. `thumbnailDoc` in `routes/sites.ts`, `cardOnly` in `render/index.ts`.
7. **Undo history.** Undo, redo and ordinary edits could record the new version as the one to go back to. Fixed in `Editor.tsx` and covered in `studio.spec.ts`. The fault was older than this range.
8. **Phone openings.** Every template now has its main button on the first 390 × 844 screen; 33 didn't. (The commit note of `5e696c4` says 34; that count included gallery cards.)

9. **Reading an example's layout** (added last, least reviewed). `src/shared/outline.ts`, `src/worker/lib/inspiration.ts`. `measurePage` runs inside a stranger's page in Cloudflare's browser. Only numbers, yes/no answers and fixed words may leave it, and the strict `Outline` schema checks them again. Look for a way for the page's own text to get through, and for a page that makes it hang.
10. **Starter photos and example products.** `src/shared/starter-photos.ts`, `exampleProducts` in `render/store.ts`. Stock photos are used only when the customer supplied no picture at all, never portraits or the owner's own photos, and the editor says so. Example products appear only in the private preview of an empty shop. Look for either reaching a published site as if it were the customer's own.
11. **AI design changes.** `src/shared/refine.ts`, `lib/ai.ts`. The model now returns every design setting and the code works out the difference; the old format often described a change without making it. `legible` refuses unreadable colour pairs.
12. **Described wording.** `statedFacts` in `src/shared/facts.ts`, `polishCopy` in `routes/projects.ts`. What follows "say", "mention", "add" or "include" in the customer's request counts as a fact they stated; everything else is style. Look for a style request that lets a claim through, and for negatives ("don't mention") read as facts.
13. **Outside design rules.** Impeccable, Anthropic frontend-design, Taste Skill and Vercel's interface guidelines were read, not installed. Three small gaps were closed in the renderer. Small labels above headings and monospace accents remain in some templates on purpose: the owner asked for good templates to stay as they are.

### Added last: templates, 3D and the gallery

14. **Template layouts.** `src/shared/template-finish.ts` sets how each template continues below its opening; `showcase` and `withStrip` in `render/sections.ts` draw it. These also change existing customer sites on those templates. One, three, four and nine items, no pictures, and very long titles were drawn and checked. Look for combinations I missed, such as mixed pictured and unpictured services.
15. **Full product rows.** `fullRows` in `render/store.ts` and its CSS. 1, 2, 7 and 8 products were drawn in four shop layouts. Look at 11 products, and at a sidebar header.
16. **3D scenes.** `src/scenes/scenes3d.js`, `render/hero-3d.ts`. Look for leaks when a card leaves the screen, context loss, and customer photos that load slowly or fail. Frame rates were measured on this computer, not on a real phone.
17. **Ready-made gallery pictures.** `public/thumbs`. They go stale when a template changes, until `node scripts/build-thumbs.mjs` is run again. A unit test checks that each exists, not that it is current. Some show the owner's photos, so they are served without the cross-origin header.
18. **Gallery loading.** `loadTemplates` in `src/client/lib.tsx`. The list is kept in memory; look for a wrong `locked` or `signedIn` state after signing in or out.

## Running the checks

```bash
npm run typecheck && npm run build
npx vite preview --port 8788 --strictPort      # separate terminal
npx wrangler d1 execute imprintsites-db --local --command "DELETE FROM rate_limits"
npx vitest run
npx vitest run -c vitest.integration.config.ts
npx playwright test
```

Run the API and browser suites one after the other. Release results are in the last section of [DEPLOYMENT_REPORT.md](../DEPLOYMENT_REPORT.md).

Please write findings to `docs/`, ranked by severity, each with the file, line and a way to reproduce it.
