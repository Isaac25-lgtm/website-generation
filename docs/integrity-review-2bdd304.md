# ImprintSites independent review · 2bdd304

**Hold paid launch and registrar activation.** The new tests cover real improvements, including several fixes to the previous audit. Additional local checks show that someone can still pay twice, lose access before a refund completes, or be unable to renew a paid site. The most immediate risks while billing remains off are publishing during a revocation, editor saves under latency, and inaccurate AI suggestions.

Reviewed local main and GitHub HEAD at `2bdd30410be264222ed0182470e472bf162c25e1`, from `783a4df`. This report supersedes the earlier release verdict for the changed code. It does not certify the deployed revision. All payment, registrar, mail and clock simulations were local. No customer incident is inferred from a simulation.

**Evidence key** — R means reproduced with the real route or business logic, local SQLite and synthetic inputs. I means a source finding with a proposed regression case. The [test appendix](review-probes-2bdd304.md) includes runnable observations. Tests there pass when the reported behavior is present. Reverse the relevant expectations for permanent regression tests. File paths start at the repository root.

## Priority overview

There are **10 high, 10 medium and 3 low priority findings**. Issue numbers are stable references for the handoff. The editor issue is listed with the other high priorities. Fix 18 and 8 first for current users. For payment activation, start with 1–7. One issue can have more than one supporting test.

## P1 · Block the affected release

### 1. A changed monthly price silently changes the next saved-card request · R

`src/client/app/Services.tsx:64–80`, `src/worker/lib/orders.ts:237–255`, `src/worker/lib/hosting.ts:36–67`.

A business owner agreed to $4 a month. Change the setting to $9 before 22 April. The mock received a $9 automatic charge request. The consent record has a version but no agreed amount or ceiling used at renewal. A manual checkout also sends no expected subscription price. Store amount, currency, interval and pricing version with the authorization. Stop automatic increases until the owner confirms the new terms. Reject stale manual quotes and show the actual UGX total before redirecting.

### 2. An ambiguous bank response can cause a second automatic charge · R

`src/worker/lib/services/flutterwave.ts:24–31`, `src/worker/lib/orders.ts:355–375`, `src/worker/lib/hosting.ts:58–70`.

Lose the initial provider response. Return HTTP 400 without a definitive transaction result, then run reconciliation and the next eligible renewal on day three. Two requests were issued. Returning success for both moved coverage to 22 June instead of 22 May. This models delayed visibility and does not establish how often a provider exhibits it. The existing case in `tests/unit/services-audit.test.ts:105–113` assumes a missing record means the first charge never arrived. Keep the claim on ambiguous errors, distinguish explicit terminal failure from missing or malformed data, and reconcile the original reference before retrying. Require one provider debit per renewal intent.

### 3. Two parallel manual checkouts can both open · R

`src/worker/lib/orders.ts:135–151,162–185`. Pause the first provider create response. Start an identical payment. The second request expires the first order while it is still being created. Releasing the response restores its redirected state. Both URLs exist, with different references. Treat creation as in progress, condition the final update on ownership and status, and reuse one provider transaction. Recheck that only one URL is usable when a response arrives late.

### 4. A refund can permanently block the next legitimate renewal · R

`migrations/0013_billing_integrity.sql:4–5`, `src/worker/lib/orders.ts:126–138,263–282`, `src/worker/routes/services.ts:65–73`.

Buy two consecutive monthly periods, then refund the first. The ledger correctly moves coverage back to 22 April. The second paid order still owns the unique claim for 22 April. A fresh checkout returns `busy` even though there is no pending payment. The automatic path uses the same key. Separate permanent settlement history from active claims. Rebuild the renewal identity atomically when a reversal moves the due date back. Test manual and automatic renewal after partial ledger rewinds.

### 5. Refund initiation is treated as final disbursement · R and provider documentation

`src/worker/lib/services/flutterwave.ts:11,47–60`, `src/worker/lib/orders.ts:295–307`, `tests/unit/services-audit.test.ts:252–264`.

Flutterwave's [v3 refund status table](https://developer.flutterwave.com/docs/payment-operations/refunds) says bare `completed` still means disbursement is pending. The prefix match marks that status final. A mocked completed → failed sequence left the order refunded and removed all paid time. Store the actual provider state and use an explicit terminal-state mapping. Track initiated, paid, failed and ambiguous results separately. Reconcile reversals and alert support. The same guide notes that card refunds are unavailable in test mode, so keep documented fixtures and arrange supervised provider verification before accepting real payments.

### 6. A refunded name can still be registered · R

`src/worker/lib/domains.ts:169–171,180–195,222–224`. Finish the refund while the registrar's availability check is running. The sandbox registrar still received the registration request and the domain progressed to `attach`. Separate preflight from irrevocable submission. Check the exact payment and refund state atomically when claiming submission. A subsequent uncertain or in-flight result must go to lookup and operator review. Never erase that review flag on completion.

### 7. Domain work can cross from sandbox to a live registrar · R, conditional on sharing data

`src/worker/lib/domains.ts:158–160,180–190,227–234`, `src/worker/lib/registrar.ts:66–70`. Queue a paid sandbox registration and change the fixture to live configuration on the same database. The Cloudflare adapter attempted a registration against a mocked endpoint. This requires mixed data or a reused database. The registrar selection guard alone cannot protect queued work. Bind every job to its original mode, provider and paid order. Refuse mismatches at dispatch and use separate databases. Inventory pending rows before enabling live jobs.

### 8. A concurrent publish can undo withdrawal · R

`src/worker/routes/projects.ts:478–519,546–558`, `src/worker/lib/site.ts:115–126`. An in-memory test withdrew the final grant after the publish read but before the write. Withdrawal succeeded. The pending publish also succeeded and restored live status with no active entitlement. Rollback has the same separation by inspection. Atomically guard the write with the current entitlement, project state and expected revision. Condition every dependent write on success. Exercise both operation orders, suspension and rollback.

### 9. Previously published test purchases survive the live-mode switch · R, conditional on reusing a database

`src/worker/lib/site.ts:96–101`, `src/worker/routes/sites.ts:43–54`. Publish with a test entitlement, switch the local environment to live and read the public page. The entitlement lookup returns null while the page returns HTTP 200. The read path relies on publication status. Before enabling payments, reconcile existing public rows against valid grants. Preserve legitimate demo and live grants, report exceptions for review, and check all public surfaces including forms and checkout.

### 18. Editor reports Saved while the most recent change is absent · R in Chrome

`src/client/app/Editor.tsx:64–93,159`. Delay the response to a successful save of the menu title “First”. Type “Second” before releasing it. A second save uses the old revision and gets a conflict. Release the first response. Chrome now displays “Saved” beside “Second”, but a fresh project read returns “First”. The error state also loses its unload warning. This is customer work at risk even with billing disabled. Serialize saves, retain subsequent edits, and acknowledge only the latest document that actually landed. Warn on dirty, saving and failed states. Check both reply orders and navigation away.

## P2 · Correctness and customer support

### 10. Refund and payment settlement can miss each other · R

`src/worker/lib/orders.ts:213–217,247,295–317`. Insert a verified full refund just after the payment checked for refunds and before its first benefit write. The refund handler cannot yet find the payment ID and returns ignored. The order becomes paid. Later reconciliation may repair it. Register the payment identity before releasing benefits and guard the grant against recorded refunds in the same transaction. Retain unmatched events for retry. The list scan also stops at ten pages and only looks back 30 days. Add a durable cursor and a backlog alarm.

### 11. Settlement erases an unresolved dispute · R

`src/worker/lib/orders.ts:221–225,247,321–326`. Record a dispute by reference before settlement, then process success. The dispute reason disappears. Store disputes separately from payment state and preserve them until an operator or authoritative resolution closes them. Test by reference and payment ID, including out-of-order notifications.

### 12. Automated withdrawal writes a null actor to a required column · R

`src/worker/lib/payments.ts:49–57`, `src/worker/lib/site.ts:115–126`, `migrations/0001_initial.sql:210–216`. With a live publication and no remaining grant, call withdrawal with the system actor used for refunds. The page goes offline, then inserting the publication job throws a NOT NULL error on user_id. A retry sees an offline page and skips the missing history. Model system activity explicitly and write status, job and audit together. Verify one complete withdrawal on duplicate callbacks.

### 13. Repeating the domain buy action replaces the existing hold · R

`src/worker/routes/services.ts:186–209`, `src/worker/lib/domains.ts:152–161`. Submit the same $13 domain choice twice before paying. Two payment pages are returned. Paying the first goes to review and the second succeeds. The review prevents a second registration but creates avoidable refund work. Preserve and reuse the original hold for the same buyer and quote. Require a confirmed cancellation before replacing it.

### 14. Pending domains can starve active ownership checks · R

`src/worker/lib/domains.ts:227–234`. With a batch size of one, keep one pending DNS record beside a due active record. Five ticks left the active record untouched. The default limit is 20 and pending records always sort first. Give active and pending checks separate quotas and cursors. Measure the age of the oldest unchecked address. Make a missed verification observable.

### 15. Expiry stops forwarding but leaves the hostname mapped · R

`src/worker/lib/domains.ts:36–48,112–137`, `src/worker/index.ts:43`. The day after purchased expiry the primary redirect correctly returns null. The www hostname still maps to the old project. Actual reachability depends on DNS and routing. Define a deliberate grace rule and suspend hostname serving when ownership ends. Check both apex and www. A valid renewal must restore them.

### 16. UGX payment receipts report only dollars · R

`src/worker/lib/orders.ts:329–334`. At 3,900 UGX/USD the simulated order charged UGX 15,600. Its email reported $4.00 without UGX. Render the verified charge currency and minor amount, with the USD base price separately if useful. Test rounding and all three order kinds.

### 17. Negative wording requests can authorize invented promises · R in the validator and proposal route

`src/shared/facts.ts:127–143`, `src/worker/routes/projects.ts:218–231`. Both “Please do not ever mention free delivery” and “Add a heading without promising free delivery” allowed “Free delivery” through the validator. A second test supplied mocked model output to the copy route. It saved the prohibited promise in a proposal while the original draft remained unchanged. Separate confirmed business facts from instructions, preserve negative constraints and require confirmation for new commercial promises. Avoid assuring users that every fact is verified.

### 19. Proposal cleanup can delete another tab's suggestion · I

`src/worker/routes/projects.ts:294–316`, `src/worker/lib/site.ts:167–180`. Keep suggestion A, pause after saving its draft, create suggestion B against the new revision, then resume cleanup. The deletion only checks project ID. Scope cleanup to the accepted proposal ID and revision. Commit acceptance, acknowledgment reset and removal together. Existing revision checks are useful but do not cover this interval.

### 20. Bank confirmation email can be lost after one transient failure · I

`src/worker/lib/hosting.ts:64–74`, `src/worker/lib/notices.ts:5–14`. Simulate a challenge, fail the first email, then run the next scheduled tick. The email helper releases the notice key but the charge is deliberately never recreated, so its notification branch is not revisited. Queue delivery independently of charging. Verify a retry sends one confirmation message without charging again.

### 21. The daily AI call setting counts suggestions, including those with retries · R

`src/worker/lib/ai-quota.ts:38–48`, `src/worker/lib/ai.ts:27–50`. Set the daily call budget to one and have the model return an invalid structured response. One suggestion made two provider requests. Both had separate monthly spend entries and the next suggestion was refused. This is a daily control mismatch, not evidence of exceeding the monthly cap. Reserve daily capacity per provider attempt or label the setting as suggestion attempts with up to two calls each. Keep the monthly check on each retry.

## P3 · Presentation and reliability

### 22. Eleven featured products leave an incomplete last row · R in Chrome

`src/shared/render/store.ts:55–56,97–102`, `src/shared/render/css.ts:318–321`, `src/shared/schema.ts:122`. In e-drape, set the featured limit to 11 and provide 11 featured products. With assets disabled, the row counts were 3/3/3/2 at 1024 and 1440 and 2/2/2/2/2/1 at 768. At 320 and 390 the first item spanned both columns and the remaining rows were full. There was no horizontal overflow. The default featured limit is eight. Handle the supported counts generally or narrow the full-row promise. Add a sidebar fixture and check width with images loaded.

### 23. Gallery membership labels can be stale offline · I

`src/client/lib.tsx:29–38`, `src/client/pages/Marketing.tsx:66–78,141`. Prime the list signed in, sign out, then make the next list request unavailable. The component initializes from the previous account state. Refresh usually corrects it, but an offline failure cannot. Cache the catalogue independently from session flags or clear the flags when authentication changes. The server still applies the member gate at `src/worker/routes/sites.ts:153–166`.

## Previous audit follow-up

| Previous item | Current assessment |
| --- | --- |
| 1 · renewal overlap | Shared claim helps in the normal case. Findings 2–4 still block release. |
| 2 · consent | Staged card saving and cancellation are improved. The price boundary in finding 1 remains. |
| 3 · old refund | The lapsed-period example is covered. Back-to-back periods expose finding 4. |
| 4 · duplicate domain year | Expiry snapshot and manual review are present. New registration retries still create separate checkouts. |
| 5 · bank challenge | The action link is saved and displayed. Delivery retries need work. |
| 6 · later refunds | Lookup and reconciliation exist. Findings 5, 10 and 11 prevent sign-off. |
| 7 · environment isolation | Key, card and period guards improved. Queued registration and published test sites need separate protection. |
| 8 · scheduled work | Hosting uses a cursor and revision checks. Domain verification uses a different queue with the starvation issue in 14. |
| 9 · domain loss | Primary redirects stop on expiry. Inbound mapping still needs a lifecycle rule. |
| 10 · screenshot privacy | Original case passed. The export query now filters public assets and structured references in routes/projects.ts:597–601. |
| 11 · build quote | Product, quantity and checkout matching are present in lib/dodo.ts:91–96. System refund logging is separately broken. |
| 12 · UGX boundaries | Shared validation and boundary tests passed. Receipt accuracy is a separate issue. |

## Additional scope and limits

- **Admin.** The local authenticator journey passed. The role and unlocked session are distinguished in `src/worker/lib/auth.ts:55–56,94–95`. The setup and code routes have account limits. Code consumption uses a conditional write. Verify session changes on disposable remote D1 before release. The proposal preview explicitly admits an unlocked admin in addition to the owner (`routes/sites.ts:113–116`). Document that exception if the promise remains owner-only.
- **Studio and AI.** The editor comparison, undo, private screenshot, example layout, starter shop and member preview journeys were exercised. The strict outline schema restricts the saved structure, but evaluation and screenshots after navigation lack an explicit end-to-end deadline (`src/worker/lib/inspiration.ts:256–295`). Bound the total job, including close and fallback. The outline test is local. It does not measure hosted Browser Run. Unknown AI pricing uses a fallback estimate and uncertain usage keeps the hold. Monitor aged holds and actual provider invoices.
- **Templates.** Local API returned 325 entries. 325 gallery files totaled 9,970,026 bytes on disk. File existence cannot establish visual freshness. Compare image hashes or screenshots on template changes. All 67 business templates retained all three service titles across rendered pages with two images and one missing. This was a content assertion, not a visual inspection of each layout. Empty-shop example generation is scoped to preview in `src/shared/render/index.ts:108–109`. Real product photos are separate from the intake data used to choose starter imagery (`src/worker/routes/projects.ts:273–275`, `src/shared/generate.ts:180–184`). Check that product-only shops want this behavior.
- **3D.** Offscreen cancellation and context recovery exist. At `src/scenes/scenes3d.js:872–902` pagehide disposes the renderer without a corresponding persisted page restore path. Check browser back/forward cache, missing textures and repeated card mount/unmount cycles on real phones. No claim about a measured leak. Accessibility assertions in `tests/e2e/app.spec.ts:8–11` explicitly disable color contrast.
- **Production boundary.** No deployments, customer data access, cloud migrations, live account changes, real AI spend, registrar requests, payment submissions or provider outreach. The one-time build flow still uses Dodo. Flutterwave for services does not enable build purchases. No new evidence of merchant approval. Python was outside the changed Worker and browser flows. No Python database or parity tests ran.

## Suggested sequence for Claude

1. Reproduce findings 18, 8 and 12 on a clean branch. Serialize editor saves, guard publication and fix atomic withdrawal history. These affect existing journeys.
2. Pin agreed prices, introduce durable renewal identities, and preserve pending provider outcomes. Fix 1–5 and 10–11 before any card testing.
3. Bind registration to a verified same-environment payment. Close 6–7, 9 and 13–15. Test an operator-approved staging database separately, including racing callbacks, late success, refund failure, cancellation during registration and environment transitions.
4. Complete receipts, communications, copy validation and UI fixes. Retain the negative cases as permanent regression tests. Keep provider activation independent of deployment and do not infer a successful payment from a passing local suite.

## Verification record

- `playwright test app.spec.ts` passed **24/24** in Chrome. This included the full member preview sweep, demo store checkout, business and personal wizards, 3D playback, pause, context restoration, offline gallery and reduced motion. The studio sweep checked all 325 templates at 390 × 844 with static mode. Across the three original browser files the total was **33 passed, 1 timed out**. A separate workspace edit raised the phone sweep timeout after this review started. The isolated tests used the original 240-second limit and completed the sweep in 41.2 seconds.

- Confirmed the local branch and origin HEAD matched. Ran `node node_modules/vitest/vitest.mjs run --maxWorkers=3` on the repository. **3,500/3,500** tests passed in 21 files.
- Built an isolated `git archive` of 2bdd304 with synthetic development settings. Adapted the scratch build and service test paths to find the existing Three.js and Wrangler installation. Removing optional bindings before type generation initially produced missing AI and BROWSER type errors. Regenerated Worker types from the tracked configuration. TypeScript build and Vite build passed. Disabled remote AI and Browser Run bindings for local execution. Applied migrations 0001–0014 to isolated local D1. Previewed at localhost:8796 with the sandbox registrar and payments.
- `vitest run -c vitest.integration.config.ts` passed 68, with 3 Python comparisons skipped. `playwright test services.spec.ts studio.spec.ts` passed 9 of 10. The wording case at studio.spec.ts:276 timed out waiting for the disabled AI checkbox. This environment cannot confirm that journey with a real model. The mobile services test includes a local callback race. It does not establish remote D1 behavior.
- **19 additional Vitest characterization tests** reproduced the recorded outcomes. One separate Playwright test demonstrated the false Saved state. One extra layout test used Chrome measurements and rendered business pages. These checks are separate from the repository counts. The [appendix](review-probes-2bdd304.md) contains the 19 cases and the delayed editor response test.
- A separate UI-only retry of the timed-out wording journey passed using an intercepted availability response and a synthetic proposal on local D1. It confirmed request wording, comparison rendering and acceptance. It does not count as a pass for the original end-to-end test. The API-side mock in the appendix independently exercised the actual wording route with a synthetic model response.
