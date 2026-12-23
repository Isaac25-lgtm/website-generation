# ImprintSites release review · 783a4df

**Hold paid launch.** Keep subscriptions announced and domain purchases off. The main reason is the risk of charging twice for one renewal or removing time a customer already paid for. No real charge was attempted.

Reviewed main from 96ccfe8 through 783a4df, including a0ca027 and 3a03c53. Paths below are relative to src/worker unless otherwise marked. P1 blocks the affected feature. P2 should be fixed before widening the rollout. “Reproduced” means a local reviewer test demonstrated the result. “Inspection” identifies a code path and a test to add, without claiming a live incident.

## What approval would actually unlock

The one-time $20 / $25 / $100 build fees still use Dodo in routes/billing.ts:19–38. The service adapter in lib/services/index.ts:23–32 provides Flutterwave for subscriptions and domains, plus a test sandbox. Flutterwave approval alone leaves the publish purchase disconnected. Either get both flows approved or implement and test a build-fee adapter that issues and reverses the correct publishing entitlement. Keep the $3 / $4 / $5 monthly subscription prices, hosting included, and three included months.

At review time the [public configuration](https://imprintsites.omodingisaac123.workers.dev/api/config) showed announced hosting, unconfigured Dodo in test mode, email disabled and both domain features disabled. This says nothing about underwriting approval. No company approval was verified.

## P1 · Money and access

Use the fixture in tests/unit/services.test.ts:33 with the clock fixed to 22 March 2027. Promote the five temporary reviewer cases below into permanent tests.

1. **Manual and automatic renewal can overlap. Reproduced.** lib/hosting.ts:43–51 and lib/orders.ts:183–190. Pay for one month with a saved card. On 22 April leave a manual renewal awaiting payment and run hostingTick. Two redirected orders exist, including an automatic attempt. The check counts only automatic orders. This demonstrates duplicate attempts, not two bank debits. An unanswered automatic order can also age out after three days. Claim one renewal per project and covered period before contacting the provider. Recheck consent and coverage at claim time. Reconcile an unknown payment before allowing another attempt. Test both completion orders, two workers and a delayed callback after day three.

2. **An abandoned checkout changes card consent. Reproduced.** routes/services.ts:49–66 and lib/orders.ts:164–178. Begin a one-month USD checkout with autoRenew enabled and abandon the redirect. The project already has auto_renew=1. An account card from another project can become eligible. An unchecked abandoned checkout can also turn renewal off. Stage consent on the order, bind it to the chosen payment method and project, and activate it only after verified payment. Keep a separate immediate cancellation action. Test cancellation followed by a late success.

3. **An old refund cancels a later month. Reproduced.** lib/orders.ts:139–149. Pay 22 March to 22 April, lapse, then pay 1 June to 1 July. Refund March. The resulting coverage ends 31 May instead of 1 July. Subtracting days from the latest end date crosses the unpaid gap. Record the actual coverage intervals and recompute from unreversed grants. Commit the reversal marker and benefit change together. Test replay and an interruption between the two writes.

4. **Two payments can buy the same domain renewal. Reproduced.** routes/services.ts:190–199, lib/orders.ts:98–109 and routes/admin.ts:173–178. Start two checkouts for one expiry, settle the first, mark the renewal complete in admin, then settle the second. It becomes paid and opens renewal again. Persist the quoted expiry, allow one claim per domain and expiry, and route stale payments to review. Assert that only one registrar action is requested.

5. **A card challenge has no recovery path. Reproduced with a mocked provider.** lib/services/flutterwave.ts:34–40 and lib/orders.ts:59–70. Return an authentication redirect from the tokenized charge. Its link is discarded and the order remains redirected. [Flutterwave’s card tokenization guide](https://developer.flutterwave.com/docs/recurring-payments/card-tokenization) describes 3DS on subsequent charges by default. Obtain written confirmation of unattended payment eligibility. Otherwise offer customer-assisted renewal. Persist the required action, notify the customer, verify completion and prevent retries while waiting.

6. **A later Flutterwave refund may never reverse benefits. Inspection.** lib/services/flutterwave.ts:20–31, routes/services.ts:84–88 and lib/orders.ts:183–190. Complete an order, then simulate a separate refund while the original transaction still verifies as successful. Status polling skips applied orders and scheduled reconciliation targets pending orders. No refund mapping was found in this adapter. Reconcile [refund status](https://developer.flutterwave.com/docs/payment-operations/refunds) separately from [transaction status](https://developer.flutterwave.com/api/transactions/verify-transaction-with-tx-ref). Test signed [notifications](https://developer.flutterwave.com/docs/webhooks), missed events, partial refunds, disputes and replay. Send irreversible domain cases to human review.

7. **Test mode alone does not isolate payments. Inspection.** wrangler.jsonc:34, lib/services/index.ts:23–32, lib/services/flutterwave.ts:7–15 and lib/orders.ts:55,170–176. Flutterwave uses one configured secret. Saved cards are scoped by account and provider without a mode boundary. In a disposable database create test benefits and a fake token, change the mode with a mocked adapter and assert production cannot see either. Reject mismatched credentials before requests. Use separate staging bindings and databases, disable sandbox outside local development and scope payment methods by environment.

8. **The scheduled job can pause a renewed site or miss later accounts. Inspection.** lib/hosting.ts:29–51. Stop the job after reading a paid row overdue by more than 14 days. Complete a renewal that keeps the state paid, then resume. The old state alone still matches. Guard updates with the observed coverage dates and current activation setting. Separately seed 201 due projects with the first 200 still eligible on every run. Verify the last gets processed and reminded. Use bounded pagination with a stable cursor. Retest orders and lead forms during grace, pause, restoration and announced mode.

9. **An obsolete domain can remain the primary redirect. Inspection.** lib/domains.ts:36–43,182–188 and routes/sites.ts:45–47. In a registrar fixture activate a primary domain, simulate confirmed expiry or loss of DNS control, run the job and request the platform address. Pending-domain checks do not retire the previously active destination. Revalidate active domains, distinguish transient failures from confirmed loss, remove unsafe redirects and fall back to the platform URL. Require ownership confirmation on restoration.

## P2 · Data handling and checkout integrity

10. **Manual inspiration uploads and exports need a privacy boundary. Inspection.** src/client/app/Wizard.tsx:163–170, routes/assets.ts:41,63,154,168–175 and routes/projects.ts:527–531,545–556. A manually supplied screenshot uses the ordinary public upload path. ZIP inclusion searches serialized content for an asset ID. In a local fixture put an unrelated asset ID in ordinary text and inspect the archive. Assert that only explicitly referenced, publishable assets are included. Mark inspiration private at upload and check visibility and purpose again during export.

11. **Build purchases need a stable product check. Inspection.** lib/dodo.ts:89–96 and lib/payments.ts:24–75,89–120. Event recovery has improved, but missing cart data can skip product checks and current configuration can change after checkout. Mock a missing cart, changed product mapping, mismatched session and tax-inclusive versus exclusive totals. Persist the provider product, checkout reference and pricing rules at creation. Hold ambiguous results for review. Retest missed callbacks, duplicate events and the 60-second claim timeout.

12. **UGX rate boundaries disagree. Inspection.** routes/admin.ts:207 and lib/orders.ts:39. Save 1000 or 20000 in local admin and quote a UGX purchase. The admin accepts endpoints that the order logic excludes. Use a shared validator and test both endpoints and their immediate neighbours.

## Evidence and remaining checks

- Local build succeeded in an isolated archive of 783a4df using synthetic development settings, local sandbox payments and registrar, and local dependency path adjustments for Three.js and Wrangler. Local D1 migrated through 0012. No live AI or Browser Run bindings were used.
- First npm run test:unit had 2,696 passes and one catalogue fixture timeout under load. The complete rerun with `node node_modules/vitest/vitest.mjs run --testTimeout=30000 --maxWorkers=3` passed 2,697/2,697 across 14 files. The five additional temporary probes reproduced findings 1–5 and are outside that count.
- Worker integration suite passed 68 with three Python comparison checks skipped. Playwright tests/e2e/services.spec.ts passed 1/1 locally, covering the mobile publish, subscription, renewal and domain path. No full browser or Python rerun on this revision. Earlier checks on 96ccfe8 passed 2,642 unit, 66 Worker and 361 Python tests. Those counts apply only to that revision.
- Existing coverage supports basic host routing, AI quota reservation and daily limits, template matching and ordinary checkout. The happy path exercised local D1 batch behavior. **Remote D1 concurrency remains unverified.** On disposable Cloudflare staging race two callbacks and a poll for one order. Require exactly one grant and one paid-through advance. Repeat after a lost response. Verify registrar timeouts lead to lookup or review before any second purchase. Exercise custom hostname routing, cache separation and certificate recovery on domains controlled for testing.
- No production database writes, deployments, actual payments, registrations, emails or provider applications. No application code changed.

## Suggested delivery order for Claude

First add failing tests for 1–5 and correct consent, renewal claims and the coverage ledger. Next implement provider reconciliation and environment isolation. Fix the scheduled job and domain lifecycle before enabling either feature. Close 10–12, run full suites and perform an isolated provider test covering initial payment, challenge, decline, timeout, cancellation, refund and replay. Record provider references without secrets. Keep activation separate from deployment.

## Merchant inquiry draft · unsent

**Subject — Uganda merchant eligibility for ImprintSites**

Hello Merchant Onboarding Team,

Can you confirm in writing whether you support a Uganda-based website builder selling one-time website builds in USD ($20, $25 or $100), monthly subscriptions with hosting included ($3, $4 or $5 after three included months), and third-party domain registrations and renewals?

We need international USD card payments and one-time UGX mobile money payments. Do you support unattended recurring card payments for this business model? How should we handle a subsequent authentication challenge, refund or chargeback, and which notifications are available?

Please share eligibility requirements, application documents, settlement currencies and timing, minimum amounts, fees, reserves, limits and sandbox access. Please flag any separate approval required for hosting or domain resale.

Thank you,  
ImprintSites
