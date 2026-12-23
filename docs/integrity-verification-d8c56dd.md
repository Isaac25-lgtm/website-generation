# ImprintSites follow-up · d8c56dd

**Keep paid activation on hold.** The two commits following 2bdd304 address the prior findings and add useful regression coverage. I found two more timing cases in the bank confirmation flow. Both were reproduced with mocked Flutterwave and email responses. No real debit or customer incident was observed.

## P1 · Two payments can settle for the same renewal

In `src/worker/lib/orders.ts:183–202`, a pending automatic charge blocks manual checkout only when it has no bank action URL. With a challenge URL, the application can mark the order expired locally and issue another payment page. A late verified success is still accepted by settlement at lines 225–242.

The fixture started with coverage to 22 April. A manual payment advanced it to 22 May. A late success on the original bank transaction advanced it again to 22 June. Both renewals were recorded as paid. This is an alternate payment path during an unresolved challenge, distinct from an automated retry after a missing lookup.

Keep the original claim while its outcome is unknown. Offer the challenge again or confirm cancellation with the provider before issuing a replacement. If two payments settle for that intent, retain both financial records, send the extra payment for review and prevent silent stacking. Test both completion orders and preserve intentional purchases of additional months.

## P2 · A stale email asks an already-paid customer to confirm

`src/worker/lib/hosting.ts:94–98` checks eligibility when queuing the message. `src/worker/lib/notices.ts:28–40` later retries the saved body. With the mail service temporarily unavailable, the payment settled before the retry. Fifteen minutes later the mock mailbox received a confirmation request saying nothing had been taken.

Before sending a deferred confirmation, recheck that the corresponding order is still pending in this mode and requires confirmation. Supersede queued messages after payment, failure, cancellation or replacement. Keep the existing retry test for a challenge that still needs attention.

## Reproductions for Claude

Insert the following observation tests inside the finding 20 block of `tests/unit/audit-2bdd304.test.ts` after its helpers. These assertions describe what happened. Replace the observed outcomes with the safe expectations above when implementing the fix.

```ts
it("late bank success after switching to manual",async()=>{
 const {x,w}=await challenged();await hostingTick(x.env,URL_); const first=autos(x)[0];expect(first.action_url).toBeTruthy()
 const b=await checkout(x);expect(b.checkoutUrl).toBeTruthy()
 w.pay(b.order);await applyOrder(x.env,b.order)
 w.tx[first.id].status="successful";await applyOrder(x.env,first.id)
 expect(ymd(x.host().paid_through)).toBe("2027-06-22")
 expect(x.orders().filter(o=>o.status==="paid")).toHaveLength(3)
})
it("confirmation is retried after settlement",async()=>{
 const {x,w,asks}=await challenged(),up=mailDown(true)
 await hostingTick(x.env,URL_);up();const first=autos(x)[0]
 w.tx[first.id].status="successful";await applyOrder(x.env,first.id)
 expect(ymd(x.host().paid_through)).toBe("2027-05-22")
 later(15*60_000);await flushNotices(x.env)
 expect(asks()).toHaveLength(1);expect(asks()[0].text).toContain("Nothing has been taken")
})
```

## Verification boundary

- Confirmed local HEAD and GitHub main at d8c56ddb916a56db5c8d1c481d3844147e424ea3 via the GitHub connector. Local Git network access had a DNS failure.
- Ran `node node_modules/vitest/vitest.mjs run --maxWorkers=3`. All 3,572 unit tests passed across 22 files. The two additional observations ran separately via an in-memory Vitest module using the existing helpers.
- Reviewed the editor queue, timeout and replay handling in `src/client/app/Editor.tsx:75–123` and `src/worker/routes/projects.ts:397–408`. The request aborts after 25 seconds. A queued save can proceed then. Otherwise a network failure schedules another attempt five seconds later. A timeout is not a guarantee that the server discarded the first write. The identical-document check helps recover from a lost reply.
- The follow-up did not rerun the build, browser journeys, API or Python suites. Live release checks, database migration status and provider behavior remain independently unverified. No production requests, deployments, external messages or application changes were made in this follow-up.
