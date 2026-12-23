# Local characterization checks for 2bdd304

These checks record the behavior observed on the audited commit. Passing means the behavior was reproduced. For a fix, change the expectations to the required outcomes in [the review](integrity-review-2bdd304.md). Run only inside a disposable checkout. All network calls in the payment fixture are mocked. No keys or provider accounts are needed.

## Service orders and wording

Create `tests/unit/check-again.test.ts` from lines 1–47 and 187–196 of `tests/unit/services-audit.test.ts` at 2bdd304, in that order. Append the following block. It reuses only the synthetic test setup, mock provider and domain fixture.

```ts
import { statedFacts, unsupportedClaim } from "../../src/shared/facts";
it("stale claim after refund", async () => {
  const x = setup(), a = await checkout(x);
  await settle(x, a.order);
  later(1e3);
  const b = await checkout(x);
  await settle(x, b.order);
  await settle(x, a.order, "refunded");
  expect(ymd(x.host().paid_through)).toBe("2027-04-22");
  expect((await checkout(x)).code).toBe("busy");
});
it("unknown charge lookup and late success", async () => {
  const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x, { autoRenew: true });
  w.pay(a.order);
  await applyOrder(x.env, a.order);
  x.at("2027-04-22");
  w.charge = "lost";
  await hostingTick(x.env, URL_);
  const old = autos(x)[0];
  w.charge = "ok";
  later(3 * DAY);
  await reconcileOrders(x.env);
  await hostingTick(x.env, URL_);
  expect(w.charges.length).toBe(2);
  w.pay(old.id);
  for (const o of autos(x)) await applyOrder(x.env, o.id);
  expect(ymd(x.host().paid_through)).toBe("2027-06-22");
});
it("concurrent manual pages", async () => {
  const x = setup(FLW);
  flutterwaveWorld();
  const real = world.net;
  let release, started;
  const wait = new Promise((r) => release = r), ready = new Promise((r) => started = r);
  let first = true;
  world.net = async (url, init) => {
    if (first && url.endsWith("/payments")) {
      first = false;
      started();
      await wait;
    }
    return real(url, init);
  };
  const a = checkout(x);
  await ready;
  const b = await checkout(x);
  release();
  const one = await a;
  expect(one.checkoutUrl).toBeTruthy();
  expect(b.checkoutUrl).toBeTruthy();
  expect(one.order).not.toBe(b.order);
  expect(x.orders().map((o) => o.status)).toEqual(["redirected", "redirected"]);
});
it("expired still resolves", async () => {
  const x = setup();
  await bought(x);
  x.at("2028-03-23");
  expect(await primaryDomain(x.env, PID)).toBeNull();
  expect(await siteForHost(x.env, "www.jinjacakes.com")).toEqual({ project_id: PID });
});
it("pending work prevents active checks", async () => {
  const x = setup();
  await bought(x);
  later(366 * DAY);
  x.db.prepare("INSERT INTO domains (id,project_id,hostname,kind,status,source,target,created_at,updated_at) VALUES ('dom_wait',?,'www.example.test','custom','pending_dns','owned','target',?,?)").run(PID, Date.now(), Date.now());
  world.net = () => Response.json({ Status: 3 });
  const read = () => x.db.prepare("SELECT checked_at FROM domains WHERE source='purchased'").get();
  const before = read();
  for (let i = 0; i < 5; i++) {
    later(36e5);
    await domainTick(x.env, 1);
  }
  expect(read()).toEqual(before);
});
it("mode switch uses live registrar for old sandbox order", async () => {
  const x = setup();
  const id = await startPurchase(x.env, { projectId: PID, name: "review.example", contact, costCents: 1046, priceCents: 1300, renewalCents: 1300 });
  await settle(x, await x.pay(12, { kind: "domain_registration", domainId: id, cents: 1300 }));
  let called = false;
  world.net = (url) => {
    if (url.endsWith("/registrations")) called = true;
    return Response.json({ success: true, result: { domains: [{ name: "review.example", registrable: true, pricing: { currency: "USD", registration_cost: 10 } }] } });
  };
  Object.assign(x.env, { PAYMENTS_MODE: "live", DOMAIN_REGISTRAR: "cloudflare", SERVICE_SANDBOX: "", CF_ACCOUNT_ID: "fake", CF_API_TOKEN: "fake" });
  await domainTick(x.env);
  expect(called).toBe(true);
});
it("negative and style facts", () => {
  expect(unsupportedClaim("Free delivery", statedFacts("Please do not ever mention free delivery"))).toBeNull();
  expect(unsupportedClaim("Free delivery", statedFacts("Add a heading without promising free delivery"))).toBeNull();
});
import { recordRefund, recordDispute } from "../../src/worker/lib/orders";
it("price increased after saved-card consent", async () => {
  const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x, { autoRenew: true });
  w.pay(a.order);
  await applyOrder(x.env, a.order);
  x.db.exec("UPDATE system_settings SET value='9' WHERE key='hosting_fee_amount_business'");
  x.at("2027-04-22");
  await hostingTick(x.env, URL_);
  expect(w.charges[0].amount).toBe(9);
});
it("dispute before payment", async () => {
  const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x, { autoRenew: true });
  w.pay(a.order);
  later(1);
  expect(await recordDispute(x.env, "flutterwave", { reference: a.order })).toBe(true);
  expect(x.orders()[0].review_reason).toBeTruthy();
  await applyOrder(x.env, a.order);
  expect(x.orders()[0].review_reason).toBeNull();
});
it("refund races the paid write", async () => {
  const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x);
  const tx = w.pay(a.order);
  const batch = x.env.DB.batch.bind(x.env.DB);
  let once = true;
  x.env.DB.batch = async (b) => {
    if (once) {
      once = false;
      expect(await recordRefund(x.env, serviceProvider(x.env), { id: "r", paymentId: String(tx.id), amount: 4, done: true })).toBe("ignored");
    }
    return batch(b);
  };
  await applyOrder(x.env, a.order);
  expect(once).toBe(false);
  expect(x.orders()[0].status).toBe("paid");
  expect(x.host().paid_through).toBeGreaterThan(NOW);
});
it("receipt currency", async () => {
  const x = setup();
  x.db.exec("UPDATE system_settings SET value='3900' WHERE key='ugx_per_usd'");
  const a = await checkout(x, { currency: "UGX" });
  await settle(x, a.order);
  expect(x.orders()[0].charge_minor).toBe(15600);
  expect(world.mails[0].text).toContain("$4.00");
  expect(world.mails[0].text).not.toContain("UGX");
});
it("initiated refund followed by failure", async () => {
  const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x);
  const tx = w.pay(a.order);
  await applyOrder(x.env, a.order);
  const r = { id: 900, transaction_id: tx.id, amount_refunded: 4, status: "completed" };
  w.refunds.push(r);
  await hook(x, { id: 900, TransactionId: tx.id });
  expect(x.orders()[0].status).toBe("refunded");
  r.status = "failed";
  await hook(x, { id: 900, TransactionId: tx.id });
  expect(x.orders()[0].status).toBe("refunded");
  expect(x.host().paid_through).toBeNull();
});
it("two domain checkout pages", async () => {
  const x = setup();
  const buy = async () => (await x.req("/s/projects/prj_test000001/domains/buy", { name: "jinjacakes.com", expectedCents: 1300, contact, agree: true })).json;
  const a = await buy(), b = await buy();
  expect(a.checkoutUrl).toBeTruthy();
  expect(b.checkoutUrl).toBeTruthy();
  expect(a.order).not.toBe(b.order);
  expect(await settle(x, a.order)).toBe("review");
  expect(await settle(x, b.order)).toBe("paid");
});
it("refunded domain still goes to registration during check", async () => {
  const x = setup();
  const id = await startPurchase(x.env, { projectId: PID, name: "review.example", contact, costCents: 1046, priceCents: 1300, renewalCents: 1300 });
  const order = await x.pay(12, { kind: "domain_registration", domainId: id, cents: 1300 });
  await settle(x, order);
  const reg = registrar(x.env);
  const check = reg.check.bind(reg);
  const spy = vi.spyOn(reg, "register");
  const gate = vi.spyOn(reg, "check").mockImplementation(async (env, names) => {
    await settle(x, order, "refunded");
    return check(env, names);
  });
  try {
    await domainTick(x.env);
    expect(x.orders()[0].status).toBe("refunded");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(x.db.prepare("SELECT stage FROM domains").get()).toEqual({ stage: "attach" });
  } finally {
    spy.mockRestore();
    gate.mockRestore();
  }
});
```

## Publication state

Create `tests/unit/check-pub.test.ts` from lines 1–26 of `tests/unit/privacy.test.ts` at 2bdd304. Append this block.

```ts
import { withdrawIfUnentitled, activeEntitlement } from "../../src/worker/lib/site";
function seeded() {
  const x = setup();
  const doc = generateSiteDoc("business", "b-meridian", PERSONAS["b-meridian"].answers);
  x.db.prepare("UPDATE projects SET draft_json = ? WHERE id = ?").run(JSON.stringify(doc), PID);
  x.db.prepare("INSERT INTO entitlements(id,project_id,user_id,site_type,source,status,created_at) VALUES ('one',?,'usr_1','business','payment_test','active',1)").run(PID);
  return { ...x, publish: () => x.get("/p/" + PID + "/publish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ contentRightsAck: true, aiReviewAck: true }) }) };
}
it("publish vs withdrawal", async () => {
  const x = seeded();
  expect((await x.publish()).status).toBe(200);
  let once = true;
  const batch = x.env.DB.batch.bind(x.env.DB);
  x.env.DB.batch = async (b) => {
    if (once) {
      once = false;
      x.db.exec("UPDATE entitlements SET status='revoked'");
      expect(await withdrawIfUnentitled(x.env, PID, "usr_1", "local test")).toBe(true);
    }
    return batch(b);
  };
  expect((await x.publish()).status).toBe(200);
  expect(await activeEntitlement(x.env, PID)).toBeNull();
  expect(x.db.prepare("SELECT status FROM published_sites").get()).toEqual({ status: "live" });
});
it("test publish then switch", async () => {
  const x = seeded();
  expect((await x.publish()).status).toBe(200);
  Object.assign(x.env, { PAYMENTS_MODE: "live" });
  expect(await activeEntitlement(x.env, PID)).toBeNull();
  x.visitor();
  expect((await x.get("/s/prj-test000001/")).status).toBe(200);
});
it("system refund withdrawal log", async () => {
  const x = seeded();
  expect((await x.publish()).status).toBe(200);
  x.db.exec("UPDATE entitlements SET status='revoked'");
  await expect(withdrawIfUnentitled(x.env, PID, null, "payment refunded")).rejects.toThrow(/NOT NULL constraint failed: publication_jobs.user_id/);
  expect(x.db.prepare("SELECT status FROM published_sites").get()).toEqual({ status: "unpublished" });
});
it("negative instruction is accepted as promise in a saved proposal",async()=>{
  const x=seeded()
  Object.assign(x.env,{AI:{run:async()=>({response:{heroHeading:"Free delivery",heroSubheading:"",about:"",serviceDescriptions:[],seoDescription:""},usage:{prompt_tokens:100,completion_tokens:20}})}})
  const res=await x.get("/p/"+PID+"/ai/copy",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({preview:true,request:"Please do not ever mention free delivery"})})
  expect(res.status).toBe(200)
  const proposal=x.db.prepare("SELECT doc_json FROM design_proposals").get() as any
  expect(proposal.doc_json).toContain("Free delivery")
  expect((x.db.prepare("SELECT draft_json FROM projects").get() as any).draft_json).not.toMatch(/free delivery/i)
  expect(x.db.prepare("SELECT state FROM ai_spend").get()).toEqual({state:"settled"})
})
it("one daily call still sends two provider requests",async()=>{
 const x=seeded()
 x.db.exec("INSERT OR REPLACE INTO system_settings(key,value,updated_at) VALUES ('ai_daily_call_budget','1',1)")
 let calls=0
 Object.assign(x.env,{AI:{run:async()=>{calls++;return {response:{},usage:{prompt_tokens:10,completion_tokens:5}}}}})
 const ask=()=>x.get("/p/"+PID+"/ai/copy",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({preview:true})})
 await ask()
 expect(calls).toBe(2)
 expect(x.db.prepare("SELECT count(*) n FROM ai_spend").get()).toEqual({n:2})
 await ask()
 expect(calls).toBe(2)
})
```

Run `node node_modules/vitest/vitest.mjs run tests/unit/check-again.test.ts tests/unit/check-pub.test.ts`. The tests create fresh in-memory SQLite databases with the repository migrations. Remove the temporary test files from the disposable checkout after reviewing the results.

## Delayed editor response in Chrome

Use the signup helper and business site setup in tests/e2e/studio.spec.ts lines 1–11, 18–31 and 90–100. Give the test a distinct name. Replace the remaining body with this code. Run only with TEST_BASE_URL pointing to a disposable localhost preview. The first request lands on the server. Only its reply is delayed.

```ts
await page.locator(".panel.tree > div > button").filter({hasText:"Home"}).first().click()
const field=page.getByLabel("Title (shown in menu)")
let arrived!:()=>void,release!:()=>void;const ready=new Promise<void>(r=>arrived=r),gate=new Promise<void>(r=>release=r);let count=0;
await page.route("**/api/projects/*/draft",async route=>{const r=await route.fetch();if(++count===1){arrived();await gate}await route.fulfill({response:r})})
await field.fill("First")
await ready
await field.fill("Second")
await expect(page.getByText("Save failed",{exact:true})).toBeVisible({timeout:15000})
release()
await expect(page.getByText("Saved",{exact:true})).toBeVisible()
await expect(field).toHaveValue("Second")
const pid=new URL(page.url()).pathname.split("/")[2];const result=await (await page.request.get("/api/projects/"+pid)).json()
expect(result.doc.pages[0].title).toBe("First")
})
```
