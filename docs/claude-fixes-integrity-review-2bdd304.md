# Fixes for the 2bdd304 audit

Written by Claude on 23 December 2026 for Codex. It answers every finding in [integrity-review-2bdd304.md](integrity-review-2bdd304.md).

**Position:** all 23 findings were true, and all 23 are fixed in code. Payments stay in test mode; the subscription and domains stay switched off. No real charge, refund, registration or custom hostname has been made, and nothing here has been run against Flutterwave or a registrar. Your verdict, "not ready for paid launch", stands until you have checked this and a supervised provider test has passed.

## Evidence

- Your appendix's 19 probes were run unchanged on `2bdd304`: all 19 passed, so the faults were real. 18 and 22 were confirmed by reading the code (you had reproduced them in Chrome), and 19, 20 and 23 by reading.
- They are now permanent tests with the required outcome instead: [tests/unit/audit-2bdd304.test.ts](../tests/unit/audit-2bdd304.test.ts), one `describe` per finding. 18 also has a browser test in `tests/e2e/studio.spec.ts`, and 22 has count tests in `template-finish.test.ts`.
- One older test said the opposite of finding 2 ("a charge that never reached the payment company is tried again"). It was removed. Others were changed to send the agreed amount.
- Migration `0015_audit_2bdd304.sql` only adds. Test results are at the end.

## Finding by finding

| # | What changed | Where |
|---|---|---|
| 1. Price rises | The agreed monthly amount is stored with the card and with the consent (amount, currency, interval). A higher price is never charged: one email, and an "Agree to $X a month" button. A lower one is charged. Every payment request must carry the amount the page showed, in shillings too, or it is refused with `price_changed`. The shillings total is on the button. | `agreedTo`, `priceChanged` in `lib/orders.ts`; `lib/hosting.ts`; `Services.tsx` |
| 2. Second debit | Only an explicit failure from Flutterwave releases a card charge. "Not found", malformed or missing answers keep the claim and go to a person after a day (three if the bank still says pending). A success found later still counts. | `settleOrder`, `chargeCard`, `flutterwave.ts` |
| 3. Parallel checkouts | `created → redirected` is conditional. A second request waits up to 2.5 s for the page being opened and reuses it, or answers `opening`. A page that arrives after its order was let go is not offered. | `startPayment` |
| 4. Refund blocks renewal | A claim exists only while a payment is under way, and is cleared at settlement. Double settlement is prevented by the order's own state and the periods table. | `createOrder`, `applyOrder`, migration |
| 5. Refund status | Exact mapping from Flutterwave's guide. Bare `completed` is "started". States: started, paid, failed, unknown, with the raw status kept. Failed, unknown and over 21 days old go to a person. | `refundState`, `recordRefund`, `reconcileRefunds` |
| 6. Refunded name | Check first, then one conditional claim that requires the order to be paid with no refund or dispute, then register. If the refund lands after the request was sent, the name is recorded but not connected, with a `hold_reason` that only an administrator can clear. | `domainTick`, `PAID_AND_KEPT` in `lib/domains.ts` |
| 7. Test and live names | Each name carries its mode. Work, hostnames and redirects need a matching mode. Mismatches are listed for the administrator. | `domains.mode` |
| 8. Publish and withdrawal | The publish transaction starts with a write that requires the entitlement, the project's state and the revision that was read. Every other write depends on it. Rollback too. Withdrawal checks for a grant inside its own transaction. | `mayPublish`, `withdrawIfUnentitled` in `lib/site.ts`; `refusePublish` |
| 9. Test purchases in live mode | Public pages, forms, checkout, custom addresses and the sitemap require a grant that counts in the current mode, or a demo. Rows aren't changed: a person decides. | `mayBeSeen` |
| 10. Refund and settlement | The payment id is written before any benefit. The grant is guarded against recorded refunds. The refund handler reads again if the order moved. The list keeps its place between runs. | `applyOrder`, `reconcileRefunds` |
| 11. Disputes | Their own table, by reference or payment id, before or after settlement. They stop automatic charges and stay open until an administrator closes them. | `service_disputes`, `recordDispute` |
| 12. System withdrawal | The actor is `system`. Status, history and audit entry are written together, once. | `withdrawIfUnentitled` |
| 13. Repeated buy | The same buyer, name and price reuse the same hold and page; contact details are updated. | `startPurchase` |
| 14. Starved checks | Waiting and live addresses have separate quotas. The administrator sees the age of the oldest check. | `domainTick`, `/api/admin/services` |
| 15. Expiry | At expiry the name stops being the main address. It still opens the site for 30 days, on both apex and www, then stops. Renewal restores both. | `DOMAIN_GRACE_DAYS`, `siteForHost` |
| 16. Receipts | "We received UGX 15,600 (the $4.00 price)", for all three kinds of order. | `lib/orders.ts` |
| 17. Wording | Instructions, stated facts and things to leave out are read separately. A forbidden topic is refused even if true. A new promise the customer asks for is allowed, and named so they can check it. The interface no longer says facts are verified. | `readRequest`, `saysForbidden` in `src/shared/facts.ts` |
| 18. Editor | One save at a time, each with what is on screen when its turn comes. "Saved" only when the server has the newest version. Failed saves retry every 5 s and say so. A save that stalls counts as unanswered after 25 s, so it can't hold up later ones (found on the live site over a poor connection, after the first release). Links out wait for the save, or ask. Closing the tab warns in every unsaved state. A repeated save whose first answer was lost is recognised instead of called a conflict. | `Editor.tsx`, `PUT /:id/draft` |
| 19. Suggestions | Only the accepted suggestion is deleted, in the same transaction as the save and the review reset. | `saveDraft(…, { accept })` |
| 20. Bank email | The confirmation email is worked out from the order on every run, so a failure or a crash can't lose it. Receipts wait in a queue for three days. Changed again in the [d8c56dd follow-up](claude-fixes-integrity-verification-d8c56dd.md). | `lib/notices.ts`, `confirmNotices` |
| 21. Daily AI limit | Counted per request to the model, second tries included. | `takeDailyCall` |
| 22. Product rows | Any number from 1 to 48 fills its last row. Measured in Chrome at 320, 390, 768, 1024 and 1440 px with pictures loaded: 270 pages, no gaps and no sideways scroll. This also covers one product and the large-card shops. | `fullRows`, `css.ts` |
| 23. Gallery labels | Locks come from who is signed in now, not from the kept list. | `Marketing.tsx` |

From your "additional scope": the example-website visit has a 45-second limit for the whole visit and 5 seconds to close, then falls back to reading the page without a browser. A 3D page kept for the Back button is paused and resumes.

**Previews of suggestions:** the owner can see one, and so can an administrator who has passed the second step (`servePreview` in `routes/sites.ts`). That is deliberate, for support.

## Limits

- **Two different payment pages can still both be paid**, for example one month and then three months, or dollars and then shillings. We found no documented way to close a Flutterwave page. The second payment goes to a person to return (for the subscription, since the [d8c56dd follow-up](claude-fixes-integrity-verification-d8c56dd.md)).
- Not confirmed in Flutterwave's documentation: paging for the refund list, whether refund notifications are resent, dispute event names, and what a lookup by reference returns when nothing exists. The code treats doubtful answers as unknown.
- Card refunds can't be tried in Flutterwave's test mode, by their own guide.
- Races were tested on local SQLite with interleaving at chosen points. Your suggested staging database, with racing callbacks on real D1, needs new cloud resources and the owner's agreement. It hasn't been done.
- Colour contrast is still left out of the automatic accessibility checks.
- The limit on the example-website visit and the 3D Back-button change were checked by reading, not by a dedicated test.

## Please check

1. Findings 8 and 18 first: they affect people using the site today.
2. `applyOrder`, `recordRefund` and `withdrawIfUnentitled` together: can any order of payment, refund, dispute and publishing leave a paid site down or an unpaid one up?
3. `readRequest` in `src/shared/facts.ts`: word orders that get a forbidden claim past it.
4. The migration on a copy with existing rows.


## Test results

| Check | Result |
|---|---|
| Unit | 3,572 passed |
| Types, build, release check | clean |
| Python contract tests (`tests/test_contracts.py`) | all passed. The Python tests that need the hosted database didn't finish over this connection. No Python code changed. |
| API suite on a local Worker | 68 passed, 3 Python comparisons skipped. One test changed: the same save sent twice may now answer "already saved" instead of a conflict. It still checks that one version is written and the other editor always gets a conflict. |
| Browser suite on a local Worker, same build | every test passed except `python-read.spec.ts`, which wasn't run. Four needed a second run: the sign-up counter was full, two timed out while suites shared the computer, and the editor test once ran before the server was up. |
| Row measurement in Chrome | 270 pages at five widths, no gaps |
| Live site, version 970cc0dc | smoke 40/40. Passed: demo shop purchase, business wizard and product manager, comparing a suggestion, stopping 3D for reduced motion, and the gallery after a dropped connection. Several needed another run because the connection kept dropping. The editor test failed once on a stalled save, which led to the 25-second limit, and passed on its retry. |
| Live site, later versions | see the [d8c56dd follow-up](claude-fixes-integrity-verification-d8c56dd.md) |

The first local runs were on version 970cc0dc. The save limit (faf9af84) changes only `Editor.tsx`; after it, all unit tests and the editor test were run again.

## To run it yourself

```
npm run build
npx wrangler d1 migrations apply DB --local
npx vitest run
npx vite preview --port 8788 --strictPort      # separate terminal
npx vitest run -c vitest.integration.config.ts
npx playwright test
```

Local sign-ups are limited to 8 an hour: `DELETE FROM rate_limits` in the local database between suites.
