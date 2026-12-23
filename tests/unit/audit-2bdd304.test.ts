import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { DAY } from "../../src/shared/hosting";
import { PERSONAS } from "../../src/shared/demo";
import { generateSiteDoc } from "../../src/shared/generate";
import { HttpError } from "../../src/worker/env";
import { domainTick, primaryDomain, siteForHost, startPurchase } from "../../src/worker/lib/domains";
import { hostingTick } from "../../src/worker/lib/hosting";
import { flushNotices } from "../../src/worker/lib/notices";
import { applyOrder, reconcileOrders, reconcileRefunds, recordDispute, recordRefund } from "../../src/worker/lib/orders";
import { registrar } from "../../src/worker/lib/registrar";
import { serviceProvider } from "../../src/worker/lib/services";
import { refundState } from "../../src/worker/lib/services/flutterwave";
import { activeEntitlement, withdrawIfUnentitled } from "../../src/worker/lib/site";
import { projects } from "../../src/worker/routes/projects";
import { publicApi } from "../../src/worker/routes/public";
import { sites } from "../../src/worker/routes/sites";
import { freshEnv, seedProject } from "../helpers/d1";
import { autos, bought, checkout, contact, FLW, flutterwaveWorld, hook, iso, later, NOW, pay, PID, settle, setup, shows, URL_, useServicesWorld, world, ymd, type X } from "../helpers/services";

// Regression tests for docs/integrity-review-2bdd304.md. They began as Codex's own reproductions (docs/review-probes-2bdd304.md),
// which all showed the fault; here each asks for the required outcome. Findings 18, 22 and 23 are also tested in a browser.
useServicesWorld();

const price = (x: X, usd: string) => x.db.prepare("UPDATE system_settings SET value = ? WHERE key = 'hosting_fee_amount_business'").run(usd);
/** Do something at the exact moment before the next transaction is written. */
function before(env: X["env"], what: () => Promise<unknown>) {
  const real = env.DB.batch.bind(env.DB); let once = true;
  (env.DB as any).batch = async (list: never[]) => { if (once) { once = false; await what(); } return real(list); };
  return () => { expect(once, "the moment never came").toBe(false); };
}
const saved = async () => { const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x, { autoRenew: true }); w.pay(a.order); await applyOrder(x.env, a.order); expect(x.host().auto_renew).toBe(1); return { x, w }; };

describe("1. only the agreed price is charged", () => {
  it("a higher price is never charged until the owner agrees to it, and then once", async () => {
    const { x, w } = await saved(); price(x, "9"); x.at("2027-04-22");
    for (let i = 0; i < 3; i++) await hostingTick(x.env, URL_);
    expect(w.charges).toHaveLength(0);
    expect(world.mails.filter((m) => /price .* changed/.test(m.subject))).toHaveLength(1);
    expect((await x.req(`/s/projects/${PID}`)).json.hosting).toMatchObject({ askAgain: true, monthlyCents: 900, card: { agreedCents: 400 } });
    const agree = (expectedCents?: number) => x.req(`/s/projects/${PID}/hosting/auto-renew`, { on: true, expectedCents });
    for (const wrong of [undefined, 400]) expect((await agree(wrong)).json.code).toBe("price_changed");
    expect((await agree(900)).status).toBe(200);
    await hostingTick(x.env, URL_); expect(w.charges.map((c) => c.amount)).toEqual([9]);
    expect(x.db.prepare("SELECT detail_json FROM consents WHERE kind = 'auto_renew' ORDER BY created_at").all().map((r: any) => JSON.parse(r.detail_json).amountCents)).toEqual([400, 900]);
  });
  it("a lower price is simply charged", async () => {
    const { x, w } = await saved(); price(x, "3"); x.at("2027-04-22"); await hostingTick(x.env, URL_);
    expect(w.charges.map((c) => c.amount)).toEqual([3]);
  });
  it("a price raised between reading it and charging stops the charge", async () => {
    const { x, w } = await saved(); x.at("2027-04-22"); x.db.exec("UPDATE project_cards SET agreed_cents = 399"); await hostingTick(x.env, URL_);
    expect(w.charges).toHaveLength(0);
  });
  it("paying by hand needs the amount the page showed, in the currency it is paid in", async () => {
    const x = setup(); x.db.exec("UPDATE system_settings SET value='3900' WHERE key='ugx_per_usd'");
    expect((await x.req(`/s/projects/${PID}`)).json.hosting.ugxPerUsd).toBe(3900);
    expect((await x.req(`/s/projects/${PID}/hosting/pay`, { months: 1 })).status).not.toBe(200);
    expect((await pay(x, { currency: "UGX", expectedMinor: undefined })).json.code).toBe("price_changed");
    expect((await pay(x, { currency: "UGX", expectedMinor: 15500 })).json.code).toBe("price_changed");
    price(x, "9"); expect((await pay(x)).json.code).toBe("price_changed");
    expect(x.orders()).toHaveLength(0);
    price(x, "4"); expect((await pay(x, { currency: "UGX" })).status).toBe(200); expect(x.orders()[0].charge_minor).toBe(15600);
  });
});

describe("2. one debit for each renewal", () => {
  it("a charge they have no record of keeps its claim, is never repeated, and counts if it turns up late", async () => {
    const { x, w } = await saved(); x.at("2027-04-22"); w.charge = "lost"; await hostingTick(x.env, URL_);
    const id = autos(x)[0].id; w.charge = "ok";
    for (let i = 0; i < 20; i++) { later(DAY); await reconcileOrders(x.env); await hostingTick(x.env, URL_); }
    expect(w.charges).toHaveLength(1); expect(x.host().state).not.toBe("paused");
    expect(x.orders().find((o) => o.id === id)).toMatchObject({ status: "review", review_reason: expect.stringMatching(/no record/) });
    expect((await pay(x)).json.code).toBe("in_review");
    w.pay(id); later(DAY); await reconcileOrders(x.env);
    expect(ymd(x.host().paid_through)).toBe("2027-06-13"); // found 21 days late, so the month they paid for starts now
    expect(x.orders().filter((o) => o.status === "paid")).toHaveLength(2);
  });
  it("once a person has checked that nothing was taken, it is charged again", async () => {
    const { x, w } = await saved(); x.at("2027-04-22"); w.charge = "lost"; await hostingTick(x.env, URL_);
    w.charge = "ok"; later(3 * DAY); await reconcileOrders(x.env); await hostingTick(x.env, URL_); expect(w.charges).toHaveLength(1);
    x.asAdmin(); await x.req(`/a/service-orders/${autos(x)[0].id}/close`, {});
    await hostingTick(x.env, URL_); expect(w.charges).toHaveLength(2);
  });
  it("an outright refusal is a real answer, so the next try is allowed", async () => {
    const { x, w } = await saved(); x.at("2027-04-22"); w.charge = "lost"; await hostingTick(x.env, URL_);
    w.pay(autos(x)[0].id, { status: "failed" }); w.charge = "ok"; later(3 * DAY); await reconcileOrders(x.env); await hostingTick(x.env, URL_);
    expect(w.charges).toHaveLength(2);
  });
  it("an answer that makes no sense is not an answer", async () => {
    const { x, w } = await saved(); x.at("2027-04-22"); w.charge = "lost"; await hostingTick(x.env, URL_); const id = autos(x)[0].id;
    world.net = () => Response.json({ status: "success", data: null });
    await expect(applyOrder(x.env, id)).rejects.toThrow(/no sense/); expect(autos(x)[0].status).toBe("redirected");
  });
});

describe("3. one payment page at a time", () => {
  const slow = () => {
    const real = world.net; let release!: () => void, started!: () => void, first = true;
    const gate = new Promise<void>((ok) => { release = ok; }), ready = new Promise<void>((ok) => { started = ok; });
    world.net = async (url, init) => { if (first && url.endsWith("/payments")) { first = false; started(); await gate; } return real(url, init); };
    return { release, ready };
  };
  it("a second window waits for the first page and gets the same one", async () => {
    const x = setup(FLW); flutterwaveWorld(); const s = slow();
    const a = checkout(x); await s.ready; const b = checkout(x); setTimeout(s.release, 200);
    const [one, two] = await Promise.all([a, b]);
    expect(two).toEqual(one); expect(one.checkoutUrl).toBeTruthy(); expect(x.orders()).toHaveLength(1);
  });
  it("if the first is still opening, the second is told to wait", async () => {
    const x = setup(FLW); flutterwaveWorld(); const s = slow();
    const a = checkout(x); await s.ready; expect((await checkout(x)).code).toBe("opening");
    s.release(); expect((await a).checkoutUrl).toBeTruthy(); expect(x.orders()).toHaveLength(1);
  });
  it("a page that arrives after its order was let go never comes back to life", async () => {
    const x = setup(FLW); flutterwaveWorld(); const s = slow();
    const a = checkout(x); await s.ready; later(2 * 60_000); const b = await checkout(x); expect(b.checkoutUrl).toBeTruthy();
    s.release(); expect((await a).checkoutUrl).toBeUndefined();
    expect(x.orders().map((o) => o.status)).toEqual(["expired", "redirected"]);
  });
  it("many windows at the same moment open one page", async () => {
    const x = setup(FLW); flutterwaveWorld(); const all = await Promise.all(Array.from({ length: 6 }, () => checkout(x)));
    expect(new Set(all.map((r) => r.order)).size).toBe(1); expect(x.orders()).toHaveLength(1);
  });
});

describe("4. a refund never blocks the next renewal", () => {
  it("by hand", async () => {
    const x = setup(), a = await checkout(x); await settle(x, a.order); later(1000);
    await settle(x, (await checkout(x)).order); await settle(x, a.order, "refunded"); expect(ymd(x.host().paid_through)).toBe("2027-04-22"); later(1000);
    const again = await checkout(x); expect(again.checkoutUrl).toBeTruthy(); expect(await settle(x, again.order)).toBe("paid"); expect(ymd(x.host().paid_through)).toBe("2027-05-22");
  });
  it("on the saved card, for a period that was charged before", async () => {
    const x = setup(); await settle(x, (await checkout(x, { autoRenew: true })).order); // to 22 April
    x.at("2027-04-22"); await hostingTick(x.env, URL_); const april = autos(x)[0].id; await settle(x, april); expect(ymd(x.host().paid_through)).toBe("2027-05-22");
    later(1000); await settle(x, april, "refunded"); expect(ymd(x.host().paid_through)).toBe("2027-04-22");
    // They agree to a card again for the period before the one refunded, so the same due date comes round once more.
    x.db.prepare("UPDATE site_hosting SET auto_renew = 1").run();
    x.db.prepare("INSERT INTO project_cards SELECT ?, 'sandbox', 'test', 'o', token_enc, email, last4, expiry, updated_at, agreed_cents FROM (SELECT ? AS token_enc, 'e@x.test' AS email, NULL AS last4, NULL AS expiry, 1 AS updated_at, 400 AS agreed_cents)").run(PID, await sealed(x));
    await hostingTick(x.env, URL_); expect(autos(x)).toHaveLength(2);
  });
  async function sealed(x: X) { const y = setup(); await settle(y, (await checkout(y, { autoRenew: true })).order); void x; return (y.db.prepare("SELECT token_enc FROM project_cards").get() as any).token_enc; }
  it("a refunded domain renewal can be bought again", async () => {
    const x = setup(), { id } = await bought(x); const renew = async () => (await x.req(`/s/projects/${PID}/domains/${id}/renew`, shows(x, 1300))).json;
    const a = await renew(); await settle(x, a.order); await settle(x, a.order, "refunded"); x.asAdmin(); await x.req(`/a/domains/${id}/notrenewed`, {}); x.asOwner();
    const b = await renew(); expect(b.checkoutUrl).toBeTruthy(); expect(await settle(x, b.order)).toBe("paid");
  });
});

describe("5. a refund counts when the money has been sent", () => {
  it("reads every status in Flutterwave's guide", () => {
    for (const s of ["completed-bank-transfer", "completed-momo", "completed-mpgs", "completedmpgs", "completed-offline", "completed-preauth"]) expect(refundState(s), s).toBe("paid");
    for (const s of ["completed", "new", "processing", "pending-momo", "pending-bank-transfer", "pending-mpgs"]) expect(refundState(s), s).toBe("started");
    expect(refundState("failed")).toBe("failed"); expect(refundState("completed", '{"disburse_status":"failed"}')).toBe("failed");
    for (const s of ["", undefined, "successful", "completed-something-new"]) expect(refundState(s), String(s)).toBe("unknown");
  });
  const ready = async (status: string) => { const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x), tx = w.pay(a.order); await applyOrder(x.env, a.order); const r = { id: 900, transaction_id: tx.id, amount_refunded: 4, status }; w.refunds.push(r); const tell = () => hook(x, { id: 900, TransactionId: tx.id }); return { x, w, r, tell }; };
  const admin = async (x: X) => { x.asAdmin(); return (await x.req("/a/services")).json.orders[0]; };
  it("started, then failed: the customer keeps everything and a person is told", async () => {
    const { x, r, tell } = await ready("completed"); await tell();
    expect(x.orders()[0].status).toBe("paid"); expect(ymd(x.host().paid_through)).toBe("2027-04-22");
    r.status = "failed"; expect((await tell()).json.result).toBe("failed");
    expect(x.orders()[0].status).toBe("paid"); expect((await admin(x)).review_reason).toMatch(/refund of this payment failed/);
  });
  it("started, then sent: taken back once", async () => {
    const { x, r, tell } = await ready("completed"); await tell(); r.status = "completed-mpgs"; await tell(); await tell();
    expect(x.orders()[0].status).toBe("refunded"); expect(x.host().paid_through).toBeNull();
  });
  it("sent, then failed after all: a person puts it right", async () => {
    const { x, r, tell } = await ready("completed-momo"); await tell(); r.status = "failed"; await tell();
    expect((await admin(x)).review_reason).toMatch(/not been refunded after all/);
  });
  it("a missed ending is asked about, even when the list no longer shows it, and a very late one reaches a person", async () => {
    const { x, w, r, tell } = await ready("completed"); await tell(); const list = world.net;
    world.net = (url, init) => (/\/refunds\?/.test(url) ? Response.json({ status: "success", data: [] }) : list(url, init));
    later(22 * DAY); await reconcileRefunds(x.env); expect((await admin(x)).review_reason).toMatch(/three weeks/);
    r.status = "completed-bank-transfer"; later(DAY); await reconcileRefunds(x.env); expect(x.orders()[0].status).toBe("refunded"); void w;
  });
});

const hold = (x: X, name = "review.example") => startPurchase(x.env, { projectId: PID, name, contact, costCents: 1046, priceCents: 1300, renewalCents: 1300 });
const paidName = async (x: X) => { const id = await hold(x), order = await x.pay(12, { kind: "domain_registration", domainId: id, cents: 1300 }); await settle(x, order); return { id, order, d: () => x.db.prepare("SELECT * FROM domains WHERE id = ?").get(id) as any }; };

describe("6. a refunded name is not bought", () => {
  const during = async (step: "check" | "register", what: (x: X, order: string) => Promise<unknown>) => {
    const x = setup(), n = await paidName(x), reg = registrar(x.env)!, real = reg[step].bind(reg) as any, bought = vi.spyOn(reg, "register");
    const gate = step === "check" ? vi.spyOn(reg, "check").mockImplementation(async (...a: any[]) => { await what(x, n.order); return real(...a); }) : bought.mockImplementation(async (...a: any[]) => { await what(x, n.order); return real(...a); });
    try { await domainTick(x.env); return { x, ...n, calls: bought.mock.calls.length }; } finally { gate.mockRestore(); bought.mockRestore(); }
  };
  it("refunded while the registry is being asked: never registered", async () => {
    const r = await during("check", (x, o) => settle(x, o, "refunded")); expect(r.calls).toBe(0); expect(r.d()).toMatchObject({ stage: "failed", status: "failed" });
  });
  it("a refund only started, or a dispute, also stops it and waits for a person", async () => {
    for (const what of [(x: X, o: string) => recordDispute(x.env, "sandbox", { reference: o }), (x: X, o: string) => recordRefund(x.env, serviceProvider(x.env)!, { id: "r1", paymentId: `sbxpay_${o}`, amount: 13, state: "started", raw: "completed" })]) {
      const r = await during("check", what); expect(r.calls).toBe(0); expect(r.d().stage).toBe("register"); expect(r.d().hold_reason).toBeTruthy();
    }
  });
  it("refunded once the request is on its way: recorded as bought, but not connected until a person decides", async () => {
    const r = await during("register", (x, o) => settle(x, o, "refunded")); expect(r.calls).toBe(1);
    for (let i = 0; i < 3; i++) await domainTick(r.x.env);
    expect(r.d()).toMatchObject({ stage: "attach", hold_reason: expect.stringMatching(/refunded/) }); expect(r.d().expires_at).toBeGreaterThan(NOW);
    r.x.asAdmin(); expect((await r.x.req("/a/services")).json.domains[0].last_error).toMatch(/refunded/);
    expect((await r.x.req(`/a/domains/${r.id}/sorted`, {})).status).toBe(200); await domainTick(r.x.env); expect(r.d().status).toBe("active");
  });
  it("two workers at once register it once", async () => {
    const x = setup(), n = await paidName(x), spy = vi.spyOn(registrar(x.env)!, "register");
    try { await Promise.all([domainTick(x.env), domainTick(x.env), domainTick(x.env)]); expect(spy).toHaveBeenCalledTimes(1); expect(n.d().stage).not.toBe("failed"); } finally { spy.mockRestore(); }
  });
});

describe("7. test orders never reach a real registrar", () => {
  it("queued, connected or being renewed: nothing is done and nothing is shown", async () => {
    const x = setup(), done = await bought(x), waiting = await paidName(x); let calls = 0;
    world.net = (url) => { if (/registrar|zones/.test(url)) calls++; return Response.json({ success: true, result: { domains: [{ name: "review.example", registrable: true, pricing: { currency: "USD", registration_cost: 10 } }] } }); };
    Object.assign(x.env, { PAYMENTS_MODE: "live", DOMAIN_REGISTRAR: "cloudflare", SERVICE_SANDBOX: "", CF_ACCOUNT_ID: "fake", CF_API_TOKEN: "fake" });
    for (let i = 0; i < 3; i++) { later(2 * DAY); await domainTick(x.env); }
    expect(calls).toBe(0); expect(waiting.d().stage).toBe("register");
    expect(await primaryDomain(x.env, PID)).toBeNull(); expect(await siteForHost(x.env, "www.jinjacakes.com")).toBeNull(); expect(done.d().status).toBe("active");
    x.asAdmin(); expect((await x.req("/a/services")).json.domains.find((d: any) => d.id === waiting.id)).toMatchObject({ other_mode: 1, mode: "test" });
  });
});

function site(env: Record<string, unknown> = {}) {
  const x = freshEnv({ PUBLIC_BASE_URL: "https://imprints.test", ASSETS: { fetch: async () => new Response("x") }, ...env }); seedProject(x.db);
  const doc = generateSiteDoc("business", "b-meridian", PERSONAS["b-meridian"].answers as any);
  x.db.prepare("UPDATE projects SET draft_json = ?, draft_revision = 1 WHERE id = ?").run(JSON.stringify(doc), PID);
  const grant = (id = "one", source = "payment_test") => x.db.prepare("INSERT INTO entitlements(id,project_id,user_id,site_type,source,status,created_at) VALUES (?,?,'usr_1','business',?,'active',1)").run(id, PID, source);
  grant();
  const app = new Hono(); let as: any = { id: "usr_1", email: "a@b.test", name: "T", role: "customer" };
  app.onError((e, c) => c.json({ error: e.message, code: (e as HttpError).code }, (e instanceof HttpError ? e.status : 500) as 400));
  app.use("*", async (c, next) => { c.set("user" as never, as as never); await next(); });
  app.route("/p", projects as never).route("/api/public", publicApi as never).route("/", sites as never);
  const req = (path: string, body?: unknown, method = "POST") => app.request(path, body === undefined ? {} : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, x.env as never, { waitUntil() {}, passThroughOnException() {} } as never);
  const status = () => (x.db.prepare("SELECT status FROM published_sites").get() as any)?.status ?? null, n = (t: string) => (x.db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as any).n as number;
  const revoke = () => x.db.exec("UPDATE entitlements SET status='revoked'");
  return { ...x, doc, req, grant, status, n, revoke, publish: () => req(`/p/${PID}/publish`, { contentRightsAck: true, aiReviewAck: true }), visit: () => { as = null; return req("/s/prj-test000001/"); }, visitor: () => { as = null; }, project: () => x.db.prepare("SELECT * FROM projects").get() as any };
}

describe("8. publishing can't undo a withdrawal", () => {
  const events: [string, (x: ReturnType<typeof site>) => Promise<unknown>, number][] = [
    ["a refund", async (x) => { x.revoke(); await withdrawIfUnentitled(x.env, PID, null, "refund"); }, 402],
    ["a suspension", async (x) => { x.db.exec("UPDATE projects SET status='suspended'; UPDATE published_sites SET status='suspended'"); }, 403],
    ["a deletion", async (x) => { x.db.exec("UPDATE projects SET deleted_at = 5, status='deleted'; UPDATE published_sites SET status='unpublished'"); }, 404],
  ];
  it.each(events)("%s that lands while publishing wins, for a first publication and a later one", async (_n, happens, code) => {
    for (const first of [true, false]) {
      const x = site(); if (!first) expect((await x.publish()).status).toBe(200);
      const versions = x.n("site_versions"), jobs = () => x.db.prepare("SELECT COUNT(*) AS n FROM publication_jobs WHERE action='publish'").get() as any, was = jobs().n, consents = x.n("consents"), check = before(x.env, () => happens(x));
      expect((await x.publish()).status).toBe(code); check();
      expect(x.status()).not.toBe("live"); expect(x.project().status).not.toBe("published");
      expect([x.n("site_versions"), jobs().n, x.n("consents")]).toEqual([versions, was, consents]); if (first) expect(x.n("site_hosting")).toBe(0);
    }
  });
  it.each(events)("%s that lands while going back to an old version wins", async (_n, happens, code) => {
    const x = site(); await x.publish(); const v = (x.db.prepare("SELECT id FROM site_versions").get() as any).id, check = before(x.env, () => happens(x));
    expect((await x.req(`/p/${PID}/versions/${v}/rollback`, {})).status).toBe(code); check(); expect(x.status()).not.toBe("live");
  });
  it("the other way round, a refund after publishing takes it down", async () => {
    const x = site(); await x.publish(); expect(x.status()).toBe("live"); x.revoke(); expect(await withdrawIfUnentitled(x.env, PID, null, "refund")).toBe(true); expect(x.status()).toBe("unpublished");
  });
  it("a draft changed while publishing isn't published unseen", async () => {
    const x = site(), check = before(x.env, async () => x.db.exec("UPDATE projects SET draft_revision = 2")); const r = await x.publish(); check();
    expect([r.status, ((await r.json()) as any).code]).toEqual([409, "conflict"]); expect(x.status()).toBeNull();
  });
  it("a new grant that lands during a withdrawal keeps the site up", async () => {
    const x = site(); await x.publish(); x.revoke(); const check = before(x.env, async () => x.grant("two"));
    expect(await withdrawIfUnentitled(x.env, PID, null, "refund")).toBe(false); check(); expect(x.status()).toBe("live");
  });
});

describe("9. a site published on a test purchase", () => {
  it("isn't shown anywhere once payments are live; real purchases, grants and demos are", async () => {
    const x = site(); await x.publish(); expect((await x.visit()).status).toBe(200);
    const form = () => x.req(`/api/public/sites/${PID}/leads`, { name: "Ann", email: "a@b.test", message: "Hello there" });
    const open = (await form()).status; expect(open).not.toBe(404);
    Object.assign(x.env, { PAYMENTS_MODE: "live" }); expect(await activeEntitlement(x.env, PID)).toBeNull();
    expect((await x.visit()).status).toBe(404); expect((await form()).status).toBe(404); expect(x.status()).toBe("live"); // nothing is destroyed: a person decides
    for (const source of ["payment_live", "admin_demo"]) { x.grant(source, source); expect((await x.visit()).status, source).toBe(200); expect((await form()).status).toBe(open); x.db.prepare("DELETE FROM entitlements WHERE id = ?").run(source); expect((await x.visit()).status).toBe(404); }
    x.db.exec("UPDATE projects SET is_demo = 1"); expect((await x.visit()).status).toBe(200);
  });
});

describe("10. a refund and a payment at the same moment", () => {
  it("the refund wins, whichever is written first, and no receipt is sent", async () => {
    const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x), tx = w.pay(a.order), refund = () => recordRefund(x.env, serviceProvider(x.env)!, { id: "r", paymentId: String(tx.id), amount: 4, state: "paid", raw: "completed-momo" });
    let first = true; const real = x.env.DB.batch.bind(x.env.DB);
    // The first transaction only writes down which payment this is; the refund lands just before the one that gives the time.
    (x.env.DB as any).batch = async (list: any[]) => { if (list.length > 2 && first) { first = false; expect(await refund()).toBe("refunded"); } return real(list as never); };
    expect(await applyOrder(x.env, a.order)).toBe("refunded"); expect(first).toBe(false);
    expect(x.orders()[0].status).toBe("refunded"); expect(x.host().paid_through).toBeNull(); expect(world.mails).toHaveLength(0);
  });
  it("a payment applied while its refund is being handled is still taken back", async () => {
    const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x), tx = w.pay(a.order);
    x.db.prepare("UPDATE service_orders SET provider_payment_id = ?").run(String(tx.id)); const check = before(x.env, () => applyOrder(x.env, a.order));
    expect(await recordRefund(x.env, serviceProvider(x.env)!, { id: "r", paymentId: String(tx.id), amount: 4, state: "paid", raw: "completed-momo" })).toBe("refunded"); check();
    expect(x.orders()[0].status).toBe("refunded"); expect(x.host().paid_through ?? 0).toBeLessThanOrEqual(NOW);
  });
  it("a long list is read to its end over several runs, from where the last one stopped", async () => {
    const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x), tx = w.pay(a.order); await applyOrder(x.env, a.order);
    const asked: number[] = [], rest = world.net;
    world.net = (url, init) => { const u = new URL(url); if (!u.pathname.endsWith("/refunds")) return rest(url, init); const p = Number(u.searchParams.get("page")); asked.push(p); return Response.json({ status: "success", data: [{ id: 5000 + p, transaction_id: p === 25 ? tx.id : 1, amount_refunded: 4, status: "completed-momo" }], meta: { page_info: { total_pages: 25 } } }); };
    for (let i = 0; i < 3; i++) { later(15 * 60_000); await reconcileRefunds(x.env); }
    expect(asked).toEqual(Array.from({ length: 25 }, (_, i) => i + 1)); expect(x.orders()[0].status).toBe("refunded");
    later(60_000); await reconcileRefunds(x.env); expect(asked).toHaveLength(25); // finished: not again for six hours
  });
});

describe("11. a dispute stays until a person closes it", () => {
  const listed = async (x: X) => { x.asAdmin(); const o = (await x.req("/a/services")).json.orders[0]; x.asOwner(); return o; };
  it.each(["reference", "payment id"])("told by %s before the payment is applied", async (by) => {
    const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x, { autoRenew: true }), tx = w.pay(a.order); later(1);
    await hook(x, { event: "chargeback.initiated", data: by === "reference" ? { tx_ref: a.order } : { transaction_id: tx.id } }); await hook(x, { event: "chargeback.initiated", data: by === "reference" ? { tx_ref: a.order } : { transaction_id: tx.id } });
    expect(await applyOrder(x.env, a.order)).toBe("paid");
    expect((await listed(x)).review_reason).toMatch(/disput/i); expect(x.host().auto_renew).toBe(0); expect(x.db.prepare("SELECT COUNT(*) AS n FROM service_disputes").get()).toEqual({ n: 1 });
    x.asAdmin(); expect((await x.req(`/a/service-orders/${a.order}/sorted`, {})).status).toBe(200); expect((await listed(x)).review_reason).toBeNull();
    await hook(x, { event: "chargeback.initiated", data: by === "reference" ? { tx_ref: a.order } : { transaction_id: tx.id } }); expect((await listed(x)).review_reason).toBeNull(); // the same one again
  });
  it("the card isn't charged while one is open", async () => {
    const { x, w } = await saved(), id = x.orders()[0].id; await recordDispute(x.env, "flutterwave", { reference: id });
    x.db.exec("UPDATE site_hosting SET auto_renew = 1"); x.at("2027-04-22"); await hostingTick(x.env, URL_); expect(w.charges).toHaveLength(0);
  });
});

describe("12. a withdrawal made by the system", () => {
  it("is written in full, once, however often the refund is reported", async () => {
    const x = site(); await x.publish(); x.revoke();
    expect([await withdrawIfUnentitled(x.env, PID, null, "payment refunded"), await withdrawIfUnentitled(x.env, PID, null, "payment refunded")]).toEqual([true, false]);
    expect(x.status()).toBe("unpublished"); expect(x.project().status).toBe("preview_ready");
    expect(x.db.prepare("SELECT user_id FROM publication_jobs WHERE action = 'unpublish'").all()).toEqual([{ user_id: "system" }]);
    expect(x.db.prepare("SELECT actor_id FROM audit_logs WHERE action = 'site.withdrawn'").all()).toEqual([{ actor_id: null }]);
  });
});

describe("13. asking twice for the same name", () => {
  const ask = async (x: X, over: Record<string, unknown> = {}) => (await x.req(`/s/projects/${PID}/domains/buy`, { name: "jinjacakes.com", ...shows(x, 1300, String(over.currency ?? "USD")), contact, agree: true, ...over })).json;
  it("continues the same payment, with the newest details", async () => {
    const x = setup(), a = await ask(x), b = await ask(x, { contact: { ...contact, city: "Kampala" } });
    expect(b).toEqual(a); expect(x.orders()).toHaveLength(1);
    const d = x.db.prepare("SELECT * FROM domains").all() as any[]; expect(d).toHaveLength(1); expect(JSON.parse(d[0].contact_json).city).toBe("Kampala");
    expect(await settle(x, a.order)).toBe("paid");
  });
  it("two windows at once open one page", async () => { const x = setup(), r = await Promise.all([ask(x), ask(x), ask(x)]); expect(new Set(r.map((q) => q.order)).size).toBe(1); expect(x.orders()).toHaveLength(1); });
  it("changing the currency keeps the name, so either page still buys it", async () => {
    const x = setup(); x.db.exec("UPDATE system_settings SET value='3900' WHERE key='ugx_per_usd'"); const a = await ask(x), b = await ask(x, { currency: "UGX" }); expect(b.order).not.toBe(a.order);
    expect(await settle(x, a.order)).toBe("paid"); expect(await settle(x, b.order)).toBe("review"); // both paid: a person returns one
  });
});

describe("14. address checks", () => {
  it("a pile of waiting addresses never stops the live ones being checked", async () => {
    const x = setup(); await bought(x); later(DAY + 1);
    for (let i = 0; i < 30; i++) x.db.prepare("INSERT INTO domains (id,project_id,hostname,kind,status,source,target,created_at,updated_at) VALUES (?,?,?,'custom','pending_dns','owned','target',?,?)").run(`dom_w${i}`, PID, `www.w${i}.test`, Date.now(), Date.now());
    world.net = () => Response.json({ Status: 3 }); await domainTick(x.env, 1);
    expect((x.db.prepare("SELECT checked_at FROM domains WHERE source='purchased'").get() as any).checked_at).toBe(Date.now());
    x.asAdmin(); expect((await x.req("/a/services")).json.health.oldestAddressCheck).toBe(Date.now());
  });
});

describe("15. a registered name that isn't renewed", () => {
  it("stops being the main address at once, opens the site for 30 more days, then stops; renewing brings it back", async () => {
    const x = setup(), { id } = await bought(x), both = async () => [await siteForHost(x.env, "jinjacakes.com"), await siteForHost(x.env, "www.jinjacakes.com")];
    x.at("2028-03-23"); expect(await primaryDomain(x.env, PID)).toBeNull(); expect(await both()).toEqual([{ project_id: PID }, { project_id: PID }]);
    x.at("2028-04-22"); expect(await both()).toEqual([null, null]);
    x.db.prepare("UPDATE domains SET expires_at = ? WHERE id = ?").run(iso("2029-03-22"), id); expect(await both()).toEqual([{ project_id: PID }, { project_id: PID }]); expect(await primaryDomain(x.env, PID)).toBe("www.jinjacakes.com");
  });
});

describe("16. receipts", () => {
  it.each([["USD", /We received \$4\.00 for/], ["UGX", /We received UGX 15,600 \(the \$4\.00 price\) for/]])("say what was really taken in %s", async (currency, says) => {
    const x = setup(); x.db.exec("UPDATE system_settings SET value='3900' WHERE key='ugx_per_usd'"); await settle(x, (await checkout(x, { currency })).order); expect(world.mails[0].text).toMatch(says);
  });
  it("for a name and its renewal too, with the rounding", async () => {
    const x = setup(); x.db.exec("UPDATE system_settings SET value='3851' WHERE key='ugx_per_usd'"); const id = await hold(x, "jinjacakes.com");
    await settle(x, await x.pay(12, { kind: "domain_registration", domainId: id, cents: 1300, currency: "UGX" })); await domainTick(x.env); await domainTick(x.env);
    await settle(x, (await x.req(`/s/projects/${PID}/domains/${id}/renew`, shows(x, 1300, "UGX"))).json.order);
    expect(world.mails.filter((m) => m.subject === "Payment received").map((m) => /UGX [\d,]+/.exec(m.text)?.[0])).toEqual(["UGX 50,100", "UGX 50,100"]);
  });
});

const words = (heroHeading: string) => ({ AI: { run: async () => ({ response: { heroHeading, heroSubheading: "", about: "", serviceDescriptions: [], seoDescription: "" }, usage: { prompt_tokens: 100, completion_tokens: 20 } }) } });
const polish = async (x: ReturnType<typeof site>, request: string) => { const r = await x.req(`/p/${PID}/ai/copy`, { preview: true, request }); return { status: r.status, json: (await r.json()) as any }; };
describe("17. wording requests", () => {
  it("what must not be said is never proposed", async () => {
    for (const request of ["Please do not ever mention free delivery", "Add a heading without promising free delivery"]) { const x = site(words("Free delivery")); await polish(x, request); expect(x.n("design_proposals")).toBe(0); }
  });
  it("a new promise the customer asks for is named, so they can confirm it; nothing is said to be checked", async () => {
    const x = site(words("Free delivery in Jinja")), r = await polish(x, "say we offer free delivery in Jinja"); expect(r.status).toBe(200);
    expect(r.json.note).toContain("we offer free delivery in Jinja"); expect(r.json.explanation).toMatch(/Check/); expect(r.json.explanation).not.toMatch(/facts you gave/);
  });
});

describe("18. a save whose answer was lost", () => {
  it("is recognised when it is sent again; anything else at an old revision is still a conflict", async () => {
    const x = site(), put = async (heading: string, baseRevision: number) => { const doc = structuredClone(x.doc); doc.brand.name = heading; const r = await x.req(`/p/${PID}/draft`, { doc, baseRevision }, "PUT"); return [r.status, ((await r.json()) as any).revision]; };
    expect(await put("First", 1)).toEqual([200, 2]); expect(await put("First", 1)).toEqual([200, 2]); expect(await put("Second", 1)).toEqual([409, undefined]);
    expect(await put("Second", 2)).toEqual([200, 3]); expect(await put("First", 1)).toEqual([409, undefined]); expect(x.project().draft_revision).toBe(3);
  });
});

describe("19. two suggestions at once", () => {
  it("accepting one never deletes another made meanwhile", async () => {
    const x = site(), put = (id: string, base: number) => x.db.prepare("INSERT INTO design_proposals (project_id, id, kind, base_revision, doc_json, note, created_at) VALUES (?, ?, 'copy', ?, ?, 'n', 1) ON CONFLICT(project_id) DO UPDATE SET id = excluded.id, base_revision = excluded.base_revision").run(PID, id, base, JSON.stringify(x.doc));
    put("prop_a", 1); x.db.exec("UPDATE projects SET ai_review_ack_at = 5");
    const real = x.env.DB.batch.bind(x.env.DB); let n = 0; (x.env.DB as any).batch = async (l: never[]) => { const r = await real(l); if (++n === 1) put("prop_b", 2); return r; };
    expect((await x.req(`/p/${PID}/proposal/prop_a/keep`, {})).status).toBe(200);
    expect(x.db.prepare("SELECT id FROM design_proposals").get()).toEqual({ id: "prop_b" }); expect(x.project().ai_review_ack_at).toBeNull();
    expect((await x.req(`/p/${PID}/proposal/prop_a/keep`, {})).status).toBe(404); expect((await x.req(`/p/${PID}/proposal/prop_b/keep`, {})).status).toBe(200); expect(x.n("design_proposals")).toBe(0);
  });
  it("a save that loses the race accepts nothing", async () => {
    const x = site(); x.db.prepare("INSERT INTO design_proposals (project_id, id, kind, base_revision, doc_json, note, created_at) VALUES (?, 'prop_a', 'copy', 1, ?, 'n', 1)").run(PID, JSON.stringify(x.doc)); x.db.exec("UPDATE projects SET ai_review_ack_at = 5");
    const check = before(x.env, async () => x.db.exec("UPDATE projects SET draft_revision = 2")); expect((await x.req(`/p/${PID}/proposal/prop_a/keep`, {})).status).toBe(409); check();
    expect(x.n("design_proposals")).toBe(1); expect(x.project().ai_review_ack_at).toBe(5);
  });
});

describe("20. the bank's confirmation email", () => {
  const challenged = async () => { const { x, w } = await saved(); x.at("2027-04-22"); w.charge = "challenge"; world.mails = []; const asks = () => world.mails.filter((m) => /confirm/i.test(m.subject)); return { x, w, asks }; };
  const mailDown = (down: boolean) => { const f = globalThis.fetch as any; if (down) vi.stubGlobal("fetch", async (u: string, i?: RequestInit) => (u.includes("resend.com") ? new Response("", { status: 503 }) : f(u, i))); return () => vi.stubGlobal("fetch", f); };
  it("is sent by a later run after a failure, once, without charging again", async () => {
    const { x, w, asks } = await challenged(), up = mailDown(true); await hostingTick(x.env, URL_); expect(w.charges).toHaveLength(1); expect(asks()).toHaveLength(0); up();
    for (let i = 0; i < 3; i++) { later(15 * 60_000); await flushNotices(x.env); await hostingTick(x.env, URL_); }
    expect(asks()).toHaveLength(1); expect(w.charges).toHaveLength(1);
    expect(x.db.prepare("SELECT COUNT(*) AS n FROM notices WHERE msg_json IS NOT NULL").get()).toEqual({ n: 0 }); // no address is kept once it is sent
  });
  it("is sent even if we stopped right after the charge", async () => {
    const { x, w, asks } = await challenged(); await hostingTick(x.env, URL_); x.db.exec("DELETE FROM notices WHERE key LIKE 'confirm:%'"); world.mails = [];
    later(15 * 60_000); await hostingTick(x.env, URL_); expect(asks()).toHaveLength(1); expect(w.charges).toHaveLength(1);
  });
  it("any other email that can't be sent for three days is dropped and noted", async () => {
    const x = setup(), up = mailDown(true); await settle(x, (await checkout(x)).order); for (let i = 0; i < 4; i++) { later(DAY); await flushNotices(x.env); } up();
    later(DAY); await flushNotices(x.env); expect(world.mails).toHaveLength(0); expect(x.db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'notice.undelivered'").get()).toEqual({ n: 1 });
  });
});

describe("21. the daily AI limit", () => {
  it("counts both tries of one suggestion, and refuses the next politely", async () => {
    let calls = 0; const x = site({ AI: { run: async () => { calls++; return { response: {}, usage: { prompt_tokens: 10, completion_tokens: 5 } }; } } });
    x.db.exec("INSERT OR REPLACE INTO system_settings(key,value,updated_at) VALUES ('ai_daily_call_budget','2',1)"); await polish(x, ""); expect(calls).toBe(2);
    expect((await polish(x, "")).json.error).toMatch(/very busy today/); expect(calls).toBe(2);
    expect(x.n("generation_jobs")).toBe(1); // the refused one isn't held against the site
  });
});
