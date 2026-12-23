import { describe, expect, it, vi } from "vitest";
import { DAY } from "../../src/shared/hosting";
import { hostingTick } from "../../src/worker/lib/hosting";
import { applyOrder, reconcileOrders } from "../../src/worker/lib/orders";
import { domainTick, primaryDomain, renewalNotices, siteForHost, startPurchase } from "../../src/worker/lib/domains";
import { serviceProvider, setSandbox } from "../../src/worker/lib/services";
import { registrar } from "../../src/worker/lib/registrar";
import { seedProject } from "../helpers/d1";
import { iso, NOW, PID, setup, useServicesWorld, world, ymd } from "../helpers/services";

// Regression tests for docs/integrity-review-783a4df.md, findings 1 to 9 and 12, in its order.
// Each was written, and seen to fail, before its fix.
useServicesWorld();

const URL_ = "https://i.test";
const FLW = { SERVICE_PROVIDER: "flutterwave", SERVICE_SANDBOX: "", DOMAIN_REGISTRAR: "", FLUTTERWAVE_SECRET_KEY: "FLWSECK_TEST-x", FLUTTERWAVE_WEBHOOK_HASH: "hush" };
type X = ReturnType<typeof setup>;
const autos = (x: X) => x.orders().filter((o) => o.auto === 1);
const settle = async (x: X, id: string, state = "paid") => { await setSandbox(x.env, id, state); return applyOrder(x.env, id); };
const checkout = async (x: X, body: Record<string, unknown> = {}, pid = PID) => (await x.req(`/s/projects/${pid}/hosting/pay`, { months: 1, ...body })).json;
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

/** A stand-in Flutterwave that remembers what it was asked. */
function flutterwaveWorld() {
  const w = {
    tx: {} as Record<string, any>, refunds: [] as any[], charges: [] as any[], charge: "ok" as "ok" | "challenge" | "lost", down: false, n: 100,
    pay(ref: string, over: Record<string, unknown> = {}) { w.tx[ref] = { id: ++w.n, tx_ref: ref, amount: 4, currency: "USD", status: "successful", card: { token: "flw-t1", last_4digits: "4242", expiry: "12/30" }, customer: { email: "usr_1@example.test" }, ...over }; return w.tx[ref]; },
  };
  world.net = async (url, init) => {
    if (w.down) return new Response("{}", { status: 503 });
    const u = new URL(url), ok = (data: unknown, extra = {}) => Response.json({ status: "success", data, ...extra });
    if (u.pathname.endsWith("/payments")) return ok({ link: `https://checkout.flw.test/${JSON.parse(String(init!.body)).tx_ref}` });
    if (u.pathname.endsWith("/tokenized-charges")) {
      const b = JSON.parse(String(init!.body)); w.charges.push(b);
      if (w.charge === "lost") throw new Error("connection lost");
      if (w.charge === "challenge") { const t = w.pay(b.tx_ref, { status: "pending" }); return ok({ ...t, meta: { authorization: { mode: "redirect", redirect: `https://bank.flw.test/3ds/${b.tx_ref}` } } }); }
      return ok(w.pay(b.tx_ref));
    }
    if (u.pathname.endsWith("/verify_by_reference")) { const t = w.tx[u.searchParams.get("tx_ref")!]; return t ? ok(t) : new Response("{}", { status: 400 }); }
    const one = /\/refunds\/(\d+)$/.exec(u.pathname);
    if (one) { const r = w.refunds.find((x) => x.id === Number(one[1])); return r ? ok(r) : new Response("{}", { status: 404 }); }
    if (u.pathname.endsWith("/refunds")) return ok(w.refunds, { meta: { page_info: { total: w.refunds.length, current_page: 1, total_pages: 1 } } });
    return new Response("{}", { status: 404 });
  };
  return w;
}
const hook = (x: X, body: unknown) => x.req("/h/flutterwave", body, "POST", { "verif-hash": "hush" });

describe("1. one renewal at a time", () => {
  const ready = async () => { const x = setup(); await settle(x, (await checkout(x, { autoRenew: true })).order); expect(x.host().auto_renew).toBe(1); x.at("2027-04-22"); return x; };
  it("doesn't charge the saved card while the customer is paying by hand", async () => {
    const x = await ready();
    await checkout(x); await hostingTick(x.env, URL_);
    expect(autos(x)).toHaveLength(0);
  });
  it("doesn't open a payment page while the card is being charged", async () => {
    const x = await ready();
    await hostingTick(x.env, URL_); expect(autos(x)).toHaveLength(1);
    const r = await checkout(x);
    // The card was charged a moment ago: that payment is found and used instead of asking for another.
    expect(r.checkoutUrl).toBeUndefined();
    expect(x.orders()).toHaveLength(2);
    expect(ymd(x.host().paid_through)).toBe("2027-05-22");
  });
  it("two workers at the same moment charge once, and one that read old dates charges nothing", async () => {
    const x = await ready();
    await Promise.all(Array.from({ length: 5 }, () => hostingTick(x.env, URL_)));
    expect(autos(x)).toHaveLength(1);
    await settle(x, autos(x)[0].id);
    // Stop a worker between reading the site and charging it; the customer pays meanwhile.
    x.at("2027-05-22");
    const real = x.env.DB.prepare.bind(x.env.DB); let hold = true;
    const manual = await checkout(x);
    (x.env.DB as any).prepare = (sql: string) => {
      const s = real(sql) as any;
      if (!hold || !/FROM site_hosting h/.test(sql) || !/^SELECT/i.test(sql.trim())) return s;
      return { ...s, bind: (...a: unknown[]) => { const b = s.bind(...a); return { ...b, all: async () => { const out = await b.all(); if (hold) { hold = false; await settle(x, manual.order); } return out; } }; } };
    };
    await hostingTick(x.env, URL_);
    expect(hold).toBe(false);
    expect(autos(x)).toHaveLength(1);
  });
  it("whichever payment finishes first, a period is paid for once by the card", async () => {
    const x = await ready();
    const manual = (await checkout(x)).order;
    later(4 * DAY); await reconcileOrders(x.env); // the page was abandoned
    await hostingTick(x.env, URL_);
    later(2 * DAY); await hostingTick(x.env, URL_);
    expect(autos(x)).toHaveLength(1);
    await settle(x, autos(x)[0].id); expect(ymd(x.host().paid_through)).toBe("2027-05-22");
    // The customer finishes the old page after all. They get the time they paid for.
    expect(await settle(x, manual)).toBe("paid"); expect(ymd(x.host().paid_through)).toBe("2027-06-22");
  });
  it("an unanswered card charge is never repeated, even after three days, and a late answer still counts", async () => {
    const x = setup(FLW), w = flutterwaveWorld();
    const first = (await checkout(x, { autoRenew: true })).order; w.pay(first); await applyOrder(x.env, first);
    x.at("2027-04-22"); w.charge = "lost"; await hostingTick(x.env, URL_);
    const id = autos(x)[0].id; w.pay(id, { status: "pending" });
    for (let i = 0; i < 16; i++) { later(DAY); await reconcileOrders(x.env); await hostingTick(x.env, URL_); }
    expect(w.charges).toHaveLength(1);
    expect(x.host().state).not.toBe("paused"); // money may be on its way
    w.pay(id); expect((await hook(x, { data: { tx_ref: id } })).json.result).toBe("paid");
    expect(x.orders().filter((o) => o.status === "paid")).toHaveLength(2);
  });
  it("a charge that never reached the payment company is tried again", async () => {
    const x = setup(FLW), w = flutterwaveWorld();
    const first = (await checkout(x, { autoRenew: true })).order; w.pay(first); await applyOrder(x.env, first);
    x.at("2027-04-22"); w.charge = "lost"; await hostingTick(x.env, URL_);
    w.charge = "ok"; later(3 * DAY); await reconcileOrders(x.env); await hostingTick(x.env, URL_);
    expect(w.charges).toHaveLength(2); await reconcileOrders(x.env);
    later(3600_000); await reconcileOrders(x.env);
    expect(ymd(x.host().paid_through)).toBe("2027-05-22");
  });
  it("coming back to an unfinished payment reuses it", async () => {
    const x = setup();
    const a = await checkout(x), b = await checkout(x);
    expect(b).toEqual(a); expect(x.orders()).toHaveLength(1);
    const c = await checkout(x, { months: 3 }); expect(c.order).not.toBe(a.order);
  });
});

describe("2. consent to automatic charges", () => {
  it("an abandoned checkout changes nothing, in either direction", async () => {
    const x = setup();
    await checkout(x, { autoRenew: true }); expect(x.host().auto_renew).toBe(0);
    await settle(x, (await checkout(x, { autoRenew: true })).order); expect(x.host().auto_renew).toBe(1);
    await checkout(x, { months: 3, autoRenew: false }); expect(x.host().auto_renew).toBe(1);
  });
  it("a card agreed for one site is never charged for another", async () => {
    const x = setup(); seedProject(x.db, "prj_test000002");
    x.db.exec("INSERT INTO published_sites (project_id, slug, status, first_published_at, last_published_at) VALUES ('prj_test000002','prj-2','live',1,1)");
    x.db.prepare("INSERT INTO site_hosting (project_id, started_at, included_until, updated_at) VALUES ('prj_test000002', 1, ?, 1)").run(NOW);
    await settle(x, (await checkout(x, { autoRenew: true })).order);
    expect((await x.req("/s/projects/prj_test000002")).json.hosting.card).toBeFalsy();
    expect((await x.req("/s/projects/prj_test000002/hosting/auto-renew", { on: true })).status).toBe(400);
    x.db.exec("UPDATE site_hosting SET auto_renew=1 WHERE project_id='prj_test000002'");
    x.at("2027-03-25"); await hostingTick(x.env, URL_);
    expect(autos(x)).toHaveLength(0);
  });
  it("switching off wins over a payment that finishes later", async () => {
    const x = setup();
    await settle(x, (await checkout(x, { autoRenew: true })).order);
    const next = (await checkout(x, { autoRenew: true })).order;
    later(60_000); await x.req(`/s/projects/${PID}/hosting/auto-renew`, { on: false });
    later(60_000); expect(await settle(x, next)).toBe("paid");
    expect(x.host().auto_renew).toBe(0);
    x.at("2027-05-22"); later(60_000); await hostingTick(x.env, URL_); expect(autos(x)).toHaveLength(0);
  });
  it("a refund also stops automatic charges, so the money isn't taken again", async () => {
    const x = setup(); const id = (await checkout(x, { autoRenew: true })).order;
    await settle(x, id); await settle(x, id, "refunded");
    expect(x.host().auto_renew).toBe(0);
    later(DAY); await hostingTick(x.env, URL_); expect(autos(x)).toHaveLength(0);
  });
});

describe("3. refunds take back only what they paid for", () => {
  it("an old refund leaves a later month alone, however often it is reported", async () => {
    const x = setup();
    const march = await x.pay(); await settle(x, march); expect(ymd(x.host().paid_through)).toBe("2027-04-22");
    x.at("2027-06-01"); const june = await x.pay(); await settle(x, june); expect(ymd(x.host().paid_through)).toBe("2027-07-01");
    for (let i = 0; i < 3; i++) await settle(x, march, "refunded");
    expect(ymd(x.host().paid_through)).toBe("2027-07-01");
    await settle(x, june, "refunded"); expect(x.host().paid_through ?? 0).toBeLessThan(iso("2027-04-23"));
  });
  it("back-to-back periods close up when an earlier one is refunded", async () => {
    const x = setup();
    const a = await x.pay(), b = await x.pay(3); await settle(x, a); await settle(x, b);
    await settle(x, a, "refunded"); expect(ymd(x.host().paid_through)).toBe("2027-06-22");
  });
  it("a crash half way leaves the refund undone, not half done", async () => {
    const x = setup(); const id = await x.pay(); await settle(x, id); await setSandbox(x.env, id, "refunded");
    const real = x.env.DB.batch.bind(x.env.DB);
    (x.env.DB as any).batch = async (list: any[]) => real([...list, x.env.DB.prepare("INSERT INTO no_such_table VALUES (1)")]);
    await expect(applyOrder(x.env, id)).rejects.toThrow();
    expect(x.orders()[0].status).toBe("paid"); expect(ymd(x.host().paid_through)).toBe("2027-04-22");
    (x.env.DB as any).batch = real;
    expect(await applyOrder(x.env, id)).toBe("refunded"); expect(x.host().paid_through ?? 0).toBeLessThanOrEqual(NOW);
  });
  it("free months from an admin survive a refund", async () => {
    const x = setup(); const id = await x.pay(); await settle(x, id);
    x.asAdmin(); expect((await x.req(`/a/projects/${PID}/hosting/extend`, { months: 2, reason: "sorry for the wait" })).status).toBe(200);
    expect(ymd(x.host().paid_through)).toBe("2027-06-22");
    await settle(x, id, "refunded"); expect(ymd(x.host().paid_through)).toBe("2027-05-22");
  });
});

const contact = { name: "Isa Test", email: "isa@example.test", phone: "+256700000000", address: "Plot 1", city: "Jinja", region: "Jinja", postcode: "00000", country: "UG" };
async function bought(x: X) {
  const id = await startPurchase(x.env, { projectId: PID, name: "jinjacakes.com", contact, costCents: 1046, priceCents: 1300, renewalCents: 1300 });
  await settle(x, await x.pay(12, { kind: "domain_registration", domainId: id, cents: 1300 }));
  await domainTick(x.env); await domainTick(x.env);
  const d = () => x.db.prepare("SELECT * FROM domains WHERE id = ?").get(id) as any;
  expect(d()).toMatchObject({ stage: "done", status: "active" });
  return { id, d };
}

describe("4. a domain renewal is bought once", () => {
  it("a second payment for the same year goes to a person, even after the first is finished", async () => {
    const x = setup(), { id, d } = await bought(x);
    const renew = async (currency = "USD") => (await x.req(`/s/projects/${PID}/domains/${id}/renew`, { currency })).json;
    x.db.exec("UPDATE system_settings SET value='3900' WHERE key='ugx_per_usd'");
    const a = await renew(), b = await renew("UGX"); expect(b.order).not.toBe(a.order);
    expect(await settle(x, a.order)).toBe("paid"); expect(d().stage).toBe("renew");
    x.asAdmin(); const done = await Promise.all([x.req(`/a/domains/${id}/renewed`, {}), x.req(`/a/domains/${id}/renewed`, {})]);
    expect(done.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(ymd(d().expires_at)).toBe("2029-03-22");
    expect(await settle(x, b.order)).toBe("review"); expect(d().stage).toBe("done");
    expect(x.db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'admin.domain_renewed'").get()).toEqual({ n: 1 });
  });
  it("the same payment page is reused, and next year can be paid next year", async () => {
    const x = setup(), { id, d } = await bought(x);
    const renew = async () => (await x.req(`/s/projects/${PID}/domains/${id}/renew`, {})).json;
    const a = await renew(); expect((await renew()).order).toBe(a.order);
    await settle(x, a.order); x.asAdmin(); await x.req(`/a/domains/${id}/renewed`, {}); x.asOwner();
    later(300 * DAY); await settle(x, (await renew()).order); expect(d().stage).toBe("renew");
  });
  it("a refunded renewal waits for a person instead of being renewed", async () => {
    const x = setup(), { id, d } = await bought(x);
    const a = (await x.req(`/s/projects/${PID}/domains/${id}/renew`, {})).json.order;
    await settle(x, a); await settle(x, a, "refunded");
    expect(d().last_error).toMatch(/refunded/i);
    x.asAdmin(); expect((await x.req(`/a/domains/${id}/notrenewed`, {})).status).toBe(200);
    expect(d().stage).toBe("done"); expect(ymd(d().expires_at)).toBe("2028-03-22");
  });
});

describe("5. the bank asks the customer to confirm", () => {
  const ready = async () => { const x = setup(FLW), w = flutterwaveWorld(); const id = (await checkout(x, { autoRenew: true })).order; w.pay(id); await applyOrder(x.env, id); x.at("2027-04-22"); w.charge = "challenge"; await hostingTick(x.env, URL_); return { x, w, id: autos(x)[0].id }; };
  it("shows and emails the way to confirm, asks once, and finishes when it is done", async () => {
    const { x, w, id } = await ready();
    expect(world.mails.at(-1)!.subject).toMatch(/confirm/i);
    expect((await x.req(`/s/projects/${PID}`)).json.hosting.confirm).toEqual({ order: id, url: `https://bank.flw.test/3ds/${id}` });
    for (let i = 0; i < 2; i++) { later(DAY); await reconcileOrders(x.env); await hostingTick(x.env, URL_); }
    expect(w.charges).toHaveLength(1);
    w.pay(id); expect((await x.req(`/s/orders/${id}/check`, {})).json.status).toBe("paid");
    expect(ymd(x.host().paid_through)).toBe("2027-05-22");
    expect((await x.req(`/s/projects/${PID}`)).json.hosting.confirm).toBeFalsy();
  });
  it("if they never confirm, it isn't tried again for that month: they are asked to pay instead", async () => {
    const { x, w } = await ready();
    for (let i = 0; i < 12; i++) { later(DAY); await reconcileOrders(x.env); await hostingTick(x.env, URL_); }
    expect(w.charges).toHaveLength(1);
    expect(world.mails.some((m) => m.subject.startsWith("Renew"))).toBe(true);
    expect((await checkout(x)).checkoutUrl).toMatch(/^https:\/\/checkout/);
  });
  it("they can pay another way straight away", async () => {
    const { x } = await ready(); const r = await checkout(x);
    expect(r.checkoutUrl).toMatch(/^https:\/\/checkout/);
  });
});

describe("6. refunds made later at Flutterwave", () => {
  const paid = async () => { const x = setup(FLW), w = flutterwaveWorld(); const id = (await checkout(x)).order; const tx = w.pay(id); await applyOrder(x.env, id); expect(x.host().paid_through).not.toBeNull(); return { x, w, id, tx }; };
  const refund = (w: ReturnType<typeof flutterwaveWorld>, tx: any, amount: number, status = "completed", id = 900) => { const r = { id, transaction_id: tx.id, amount_refunded: amount, status, created_at: new Date().toISOString() }; w.refunds.push(r); return r; };
  it("a notification takes the time back once; an unsigned or false one does nothing", async () => {
    const { x, w, tx } = await paid();
    const body = { id: 900, AmountRefunded: 4, status: "completed", FlwRef: "f", TransactionId: tx.id };
    expect((await x.req("/h/flutterwave", body)).status).toBe(401);
    await hook(x, body); expect(x.orders()[0].status).toBe("paid"); // Flutterwave knows of no such refund
    refund(w, tx, 4); for (let i = 0; i < 3; i++) await hook(x, body);
    expect(x.orders()[0].status).toBe("refunded"); expect(x.host().paid_through ?? 0).toBeLessThanOrEqual(NOW);
  });
  it("a missed notification is found by the scheduled job", async () => {
    const { x, w, tx } = await paid(); refund(w, tx, 4);
    later(DAY); await reconcileOrders(x.env);
    expect(x.orders()[0].status).toBe("refunded");
  });
  it("a refund that is still being processed changes nothing yet", async () => {
    const { x, w, tx } = await paid(); const r = refund(w, tx, 4, "processing");
    later(DAY); await reconcileOrders(x.env); expect(x.orders()[0].status).toBe("paid");
    r.status = "completed-bank-transfer"; later(DAY); await reconcileOrders(x.env); expect(x.orders()[0].status).toBe("refunded");
  });
  it("part of the money back goes to a person; the rest of it later reverses the payment", async () => {
    const { x, w, tx } = await paid(); refund(w, tx, 1.5);
    later(DAY); await reconcileOrders(x.env); later(DAY); await reconcileOrders(x.env);
    expect(x.orders()[0]).toMatchObject({ status: "paid", review_reason: expect.stringMatching(/part/i) });
    expect(x.host().paid_through).not.toBeNull();
    refund(w, tx, 2.5, "completed", 901); later(DAY); await reconcileOrders(x.env);
    expect(x.orders()[0].status).toBe("refunded");
  });
  it("a dispute goes to a person and stops automatic charges", async () => {
    const x = setup(FLW), w = flutterwaveWorld(); const id = (await checkout(x, { autoRenew: true })).order; w.pay(id); await applyOrder(x.env, id);
    await hook(x, { event: "chargeback.initiated", data: { tx_ref: id } });
    expect(x.orders()[0]).toMatchObject({ status: "paid", review_reason: expect.stringMatching(/disput/i) });
    expect(x.host().auto_renew).toBe(0);
    x.asAdmin(); expect((await x.req("/a/services")).json.orders[0].review_reason).toMatch(/disput/i);
  });
  it("once a person has dealt with something, it stays dealt with", async () => {
    const { x, w, id, tx } = await paid(); refund(w, tx, 1.5); later(DAY); await reconcileOrders(x.env);
    x.asAdmin(); expect((await x.req(`/a/service-orders/${id}/sorted`, {})).status).toBe(200);
    later(DAY); await reconcileOrders(x.env); expect(x.orders()[0]).toMatchObject({ status: "paid", review_reason: null });
    x.asOwner(); expect((await x.req(`/a/service-orders/${id}/sorted`, {})).status).toBe(403);
    const wrong = await x.pay(); w.pay(wrong, { amount: 1 }); expect(await applyOrder(x.env, wrong)).toBe("review");
    x.asAdmin(); expect((await x.req(`/a/service-orders/${wrong}/close`, {})).status).toBe(200);
    later(DAY); await reconcileOrders(x.env); expect(x.orders()[1]).toMatchObject({ status: "failed", review_reason: null });
  });
  it("a refund reported before the payment itself gives nothing away", async () => {
    const x = setup(FLW), w = flutterwaveWorld(); const id = (await checkout(x)).order; const tx = w.pay(id); refund(w, tx, 4);
    await hook(x, { id: 900, AmountRefunded: 4, status: "completed", TransactionId: tx.id });
    expect(await applyOrder(x.env, id)).toBe("refunded"); expect(x.host().paid_through).toBeNull();
  });
});

describe("7. test and live never mix", () => {
  it("a key for the other environment is refused before any request", () => {
    for (const [mode, key, ok] of [["live", "FLWSECK_TEST-x", false], ["test", "FLWSECK-x", false], ["live", "FLWSECK-x", true], ["test", "FLWSECK_TEST-x", true]] as const) {
      const x = setup({ ...FLW, PAYMENTS_MODE: mode, FLUTTERWAVE_SECRET_KEY: key }); expect(!!serviceProvider(x.env), `${mode} ${key}`).toBe(ok);
    }
  });
  it("the pretend provider only exists in local development", () => {
    for (const APP_ENV of ["production", "staging", undefined]) expect(serviceProvider(setup({ APP_ENV }).env), String(APP_ENV)).toBeNull();
    expect(serviceProvider(setup().env)?.id).toBe("sandbox");
  });
  it("pretend payments can't buy a real name", () => {
    const x = setup({ DOMAIN_REGISTRAR: "cloudflare", CF_API_TOKEN: "t", CF_ACCOUNT_ID: "a" }); expect(registrar(x.env)).toBeNull();
  });
  it("live mode sees neither the time nor the card from a test payment", async () => {
    const x = setup(FLW), w = flutterwaveWorld(); const id = (await checkout(x, { autoRenew: true })).order; w.pay(id); await applyOrder(x.env, id);
    const live = Object.assign(x.env, { PAYMENTS_MODE: "live", FLUTTERWAVE_SECRET_KEY: "FLWSECK-x" });
    const h = (await x.req(`/s/projects/${PID}`)).json.hosting;
    expect(ymd(h.coveredUntil)).toBe("2027-03-22"); expect(h.card).toBeFalsy(); expect(h.autoRenew).toBe(false);
    x.at("2027-03-26"); await hostingTick(live, URL_); expect(w.charges).toHaveLength(0);
  });
});

describe("8. the scheduled job", () => {
  it("doesn't pause a site renewed, or a service switched off, while it was working", async () => {
    for (const what of ["renewed", "off"]) {
      const x = setup(); await settle(x, await x.pay()); x.at("2027-05-10");
      const manual = await x.pay(), real = x.env.DB.prepare.bind(x.env.DB); let hold = true;
      (x.env.DB as any).prepare = (sql: string) => {
        const s = real(sql) as any;
        if (!hold || !/FROM site_hosting h/.test(sql) || !/^SELECT/i.test(sql.trim())) return s;
        return { ...s, bind: (...a: unknown[]) => { const b = s.bind(...a); return { ...b, all: async () => { const out = await b.all(); if (hold) { hold = false; if (what === "renewed") await settle(x, manual); else x.db.exec("UPDATE system_settings SET value='announced' WHERE key='hosting_fee_status'"); } return out; } }; } };
      };
      await hostingTick(x.env, URL_);
      expect(hold).toBe(false); expect(x.host().state, what).not.toBe("paused");
      expect(world.mails.filter((m) => /is paused/.test(m.subject)), what).toHaveLength(0);
    }
  });
  it("reaches the last of 201 sites that all need attention", async () => {
    const x = setup();
    for (let i = 0; i < 200; i++) {
      const id = `prj_many${String(i).padStart(6, "0")}`; seedProject(x.db, id, "business", `u${i}`);
      x.db.prepare("INSERT INTO published_sites (project_id, slug, status, first_published_at, last_published_at) VALUES (?, ?, 'live', 1, 1)").run(id, id.replace("_", "-"));
      x.db.prepare("INSERT INTO site_hosting (project_id, started_at, included_until, updated_at) VALUES (?, 1, ?, 1)").run(id, NOW - DAY);
    }
    for (let i = 0; i < 3; i++) await hostingTick(x.env, URL_, 100);
    expect(new Set(world.mails.map((m) => m.to[0])).size).toBe(201);
  });
  it("reaches every domain that is due", async () => {
    const x = setup();
    for (let i = 0; i < 7; i++) x.db.prepare("INSERT INTO domains (id, project_id, hostname, kind, status, source, stage, renewal_cents, expires_at, created_at, updated_at) VALUES (?, ?, ?, 'custom', 'active', 'purchased', 'done', 1300, ?, 1, 1)").run(`dom_${i}`, PID, `n${i}.com`, NOW + 10 * DAY);
    for (let i = 0; i < 3; i++) await renewalNotices(x.env, URL_, 3);
    expect(world.mails).toHaveLength(7);
  });
});

describe("9. an address the customer no longer controls", () => {
  const T = "dom-1.sites.imprints.test";
  const dns = (value: string | null, status = 0) => { world.net = (url) => (url.includes("dns-query") ? Response.json({ Status: status, ...(value ? { Answer: [{ type: 5, data: `${value}.` }] } : {}) }) : new Response("{}", { status: 404 })); };
  const owned = () => { const x = setup(); x.db.prepare("INSERT INTO domains (id, project_id, hostname, kind, status, source, target, checked_at, created_at, updated_at) VALUES ('dom_1', ?, 'www.jinjacakes.com', 'custom', 'active', 'owned', ?, ?, ?, ?)").run(PID, T, NOW, NOW - 90 * DAY, NOW); return x; };
  const row = (x: X) => x.db.prepare("SELECT * FROM domains").get() as any;
  it("stops being the site's main address once its record is gone, and tells the customer", async () => {
    const x = owned(); expect(await primaryDomain(x.env, PID)).toBe("www.jinjacakes.com");
    dns("parking.example"); later(DAY + 1); await domainTick(x.env);
    expect(await primaryDomain(x.env, PID)).toBeNull(); // no more redirects there
    for (let i = 0; i < 4; i++) { later(7 * 3600_000); await domainTick(x.env); }
    expect(row(x).status).toBe("pending_dns"); expect(await siteForHost(x.env, "www.jinjacakes.com")).toBeNull();
    expect(world.mails.filter((m) => m.subject.includes("www.jinjacakes.com"))).toHaveLength(1);
    dns(T); later(3600_000); await domainTick(x.env); // proving it again brings it back
    expect(await primaryDomain(x.env, PID)).toBe("www.jinjacakes.com");
  });
  it("a DNS outage changes nothing", async () => {
    const x = owned();
    for (const fault of [() => { world.net = () => new Response("", { status: 502 }); }, () => dns(null, 2)]) { fault(); for (let i = 0; i < 4; i++) { later(DAY + 1); await domainTick(x.env); } }
    expect(row(x).status).toBe("active"); expect(await primaryDomain(x.env, PID)).toBe("www.jinjacakes.com");
  });
  it("one bad answer is forgotten when the next is good", async () => {
    const x = owned(); dns(null); later(DAY + 1); await domainTick(x.env); dns(T); later(7 * 3600_000); await domainTick(x.env);
    expect(row(x)).toMatchObject({ status: "active", fail_count: 0 }); expect(await primaryDomain(x.env, PID)).toBe("www.jinjacakes.com");
  });
  it("a bought name stops being the main address the day it expires", async () => {
    const x = setup(); await bought(x); expect(await primaryDomain(x.env, PID)).toBe("www.jinjacakes.com");
    x.at("2028-03-23"); expect(await primaryDomain(x.env, PID)).toBeNull();
  });
});

describe("12. the shilling rate", () => {
  it("what the admin may save is exactly what can be charged", async () => {
    for (const [rate, ok] of [["999", false], ["999.99", false], ["1000", true], ["1000.01", true], ["19999", true], ["20000", true], ["20001", false]] as const) {
      const x = setup(); x.asAdmin();
      expect((await x.req("/a/settings", { ugx_per_usd: rate }, "PUT")).status, rate).toBe(ok ? 200 : 400);
      x.db.prepare("UPDATE system_settings SET value = ? WHERE key = 'ugx_per_usd'").run(rate);
      x.asOwner();
      expect((await x.req(`/s/projects/${PID}`)).json.hosting.currencies.includes("UGX"), rate).toBe(ok);
      expect((await x.req(`/s/projects/${PID}/hosting/pay`, { months: 1, currency: "UGX" })).status, rate).toBe(ok ? 200 : 400);
    }
  });
});
