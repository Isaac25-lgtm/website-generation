import { describe, expect, it, vi } from "vitest";
import { DAY } from "../../src/shared/hosting";
import { hostingTick } from "../../src/worker/lib/hosting";
import { flushNotices, notifyOnce, notifyWhileTrue } from "../../src/worker/lib/notices";
import { applyOrder, reconcileOrders, recordRefund } from "../../src/worker/lib/orders";
import { serviceProvider } from "../../src/worker/lib/services";
import { autos, checkout, FLW, flutterwaveWorld, later, NOW, settle, setup, URL_, useServicesWorld, world, ymd, type X } from "../helpers/services";

// Regression tests for docs/integrity-verification-d8c56dd.md: two payments for one renewal, and an email that is no longer true.
useServicesWorld();

const challenged = async () => {
  vi.setSystemTime(NOW);
  const x = setup(FLW), w = flutterwaveWorld(), a = await checkout(x, { autoRenew: true }); w.pay(a.order); await applyOrder(x.env, a.order);
  x.at("2027-04-22"); w.charge = "challenge"; world.mails = []; const auto = () => autos(x)[0].id as string;
  return { x, w, auto, asks: () => world.mails.filter((m) => /confirm/i.test(m.subject)), says: (s: string) => { w.tx[auto()].status = s; } };
};
/** The bank's page was let go after three days, and the customer opened a payment page instead. */
const both = async (months = 1) => { const c = await challenged(); await hostingTick(c.x.env, URL_); later(3 * DAY + 1); await reconcileOrders(c.x.env); const page = await checkout(c.x, { months }); expect(page.checkoutUrl).toBeTruthy(); return { ...c, page: page.order as string }; };
const until = (x: X) => ymd(x.host().paid_through);
const byStatus = (x: X, s: string) => x.orders().filter((o) => o.status === s).map((o) => o.id);
const mailDown = () => { const f = globalThis.fetch as any; vi.stubGlobal("fetch", async (u: string, i?: RequestInit) => (u.includes("resend.com") ? new Response("", { status: 503 }) : f(u, i))); return () => vi.stubGlobal("fetch", f); };

describe("P1. two payments for the same renewal", () => {
  it("while the bank can still say yes, no second payment page is opened", async () => {
    const { x, w, auto, says } = await challenged(); await hostingTick(x.env, URL_);
    for (const body of [{}, { months: 3 }]) expect((await checkout(x, body)).code).toBe("confirm_first");
    expect(x.orders()).toHaveLength(2); says("successful"); expect((await checkout(x)).paid).toBe(true);
    expect(until(x)).toBe("2027-05-22"); expect(w.charges).toHaveLength(1); expect(byStatus(x, "paid")).toContain(auto());
  });
  it.each(["the page first", "the bank first"])("both succeed after all, %s: one adds its month, the other goes to a person", async (order) => {
    const { x, w, auto, says, page } = await both(), bankFirst = order === "the bank first";
    const bank = async () => { says("successful"); return applyOrder(x.env, auto()); }, manual = async () => { w.pay(page); return applyOrder(x.env, page); };
    expect(await (bankFirst ? bank : manual)()).toBe("paid"); expect(until(x)).toBe("2027-05-22");
    expect(await (bankFirst ? manual : bank)()).toBe("review"); expect(until(x)).toBe("2027-05-22");
    const extra = bankFirst ? page : auto(), o = x.orders().find((r) => r.id === extra);
    expect(o).toMatchObject({ status: "review", claim_key: null, review_reason: expect.stringMatching(/second payment/) }); expect(o.provider_payment_id).toBeTruthy(); expect(o.applied_at).toBeTruthy();
    // Said once, with no receipt for time they didn't get, however often it is looked at.
    for (let i = 0; i < 3; i++) { expect(await applyOrder(x.env, extra)).toBe("review"); later(DAY); await reconcileOrders(x.env); }
    expect(world.mails.filter((m) => /second payment/.test(m.subject))).toHaveLength(1); expect(world.mails.filter((m) => m.text.includes(extra) && m.subject === "Payment received")).toHaveLength(0);
    expect(x.db.prepare("SELECT COUNT(*) AS n FROM hosting_periods").get()).toEqual({ n: 2 }); expect(x.db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'services.paid_twice'").get()).toEqual({ n: 1 });
  });
  it("both reported at the same moment: one month", async () => {
    const { x, w, auto, says, page } = await both(); says("successful"); w.pay(page);
    const r = await Promise.all([applyOrder(x.env, auto()), applyOrder(x.env, page), applyOrder(x.env, auto()), applyOrder(x.env, page)]);
    expect([...new Set(r)].sort()).toEqual(["paid", "review"]); expect(until(x)).toBe("2027-05-22");
  });
  it("two different payment pages, one month and one year", async () => {
    const x = setup(), a = await checkout(x), b = await checkout(x, { months: 12 }); expect(b.order).not.toBe(a.order);
    expect(await settle(x, b.order)).toBe("paid"); expect(await settle(x, a.order)).toBe("review"); expect(until(x)).toBe("2028-03-22");
  });
  it("sending the extra money back leaves the site's time, card and automatic renewal alone", async () => {
    const { x, w, auto, says, page } = await both(); w.pay(page); await applyOrder(x.env, page); says("successful"); await applyOrder(x.env, auto());
    expect(x.host().auto_renew).toBe(1);
    expect(await recordRefund(x.env, serviceProvider(x.env)!, { id: "r", paymentId: String(w.tx[auto()].id), amount: 4, state: "paid", raw: "completed-mpgs" })).toBe("refunded");
    expect(byStatus(x, "refunded")).toEqual([auto()]); expect(until(x)).toBe("2027-05-22"); expect(x.host().auto_renew).toBe(1); expect(x.db.prepare("SELECT COUNT(*) AS n FROM project_cards").get()).toEqual({ n: 1 });
  });
  it("if the counted payment was sent back first, the other one counts", async () => {
    const { x, auto, says, w, page } = await both(); w.pay(page); await applyOrder(x.env, page);
    await recordRefund(x.env, serviceProvider(x.env)!, { id: "r", paymentId: String(w.tx[page].id), amount: 4, state: "paid", raw: "completed-momo" }); expect(until(x)).toBe("2027-04-22");
    says("successful"); expect(await applyOrder(x.env, auto())).toBe("paid"); expect(until(x)).toBe("2027-05-22");
  });
  it("months bought on purpose, one payment after another, all count, also after a refund", async () => {
    const x = setup(), ids: string[] = [];
    for (let i = 0; i < 3; i++) { const r = await checkout(x); ids.push(r.order); expect(await settle(x, r.order)).toBe("paid"); later(1000); }
    expect(until(x)).toBe("2027-06-22"); await settle(x, ids[0], "refunded"); expect(until(x)).toBe("2027-05-22"); later(1000);
    expect(await settle(x, (await checkout(x)).order)).toBe("paid"); expect(until(x)).toBe("2027-06-22");
  });
  it("the administrator sees it and can mark it returned", async () => {
    const { x, w, auto, says, page } = await both(); w.pay(page); await applyOrder(x.env, page); says("successful"); await applyOrder(x.env, auto());
    x.asAdmin(); expect((await x.req("/a/services")).json.orders.find((o: any) => o.id === auto()).review_reason).toMatch(/second payment/);
    expect((await x.req(`/a/service-orders/${auto()}/sorted`, {})).status).toBe(200); expect(byStatus(x, "refunded")).toEqual([auto()]); expect(until(x)).toBe("2027-05-22");
    x.asOwner(); expect((await checkout(x)).checkoutUrl).toBeTruthy(); // it doesn't stand in the way of the next one
  });
});

describe("P2. an email is only sent while it is true", () => {
  it.each([["paid", "successful"], ["refused", "failed"]])("a delayed confirmation request is dropped once the payment is %s", async (_n, state) => {
    for (const heard of [true, false]) { // whether or not we were told before the next run
      const { x, says, auto, asks } = await challenged(), up = mailDown(); await hostingTick(x.env, URL_); up(); says(state); if (heard) await applyOrder(x.env, auto());
      for (let i = 0; i < 3; i++) { later(15 * 60_000); await flushNotices(x.env); await hostingTick(x.env, URL_); }
      expect(asks()).toHaveLength(0);
    }
  });
  it("confirmed before the very first email: it isn't sent either", async () => {
    const { x, w, asks, says } = await challenged(), real = world.net;
    world.net = async (u, i) => { const r = await real(u, i); if (u.endsWith("/tokenized-charges")) says("successful"); return r; };
    await hostingTick(x.env, URL_); expect(asks()).toHaveLength(0); expect(w.charges).toHaveLength(1); expect(until(x)).toBe("2027-05-22");
  });
  it("waits while the payment company can't be asked, then is sent once", async () => {
    const { x, w, asks } = await challenged(), up = mailDown(); await hostingTick(x.env, URL_); up(); w.down = true;
    later(15 * 60_000); await flushNotices(x.env); await hostingTick(x.env, URL_); expect(asks()).toHaveLength(0); w.down = false;
    for (let i = 0; i < 3; i++) { later(15 * 60_000); await flushNotices(x.env); await hostingTick(x.env, URL_); }
    expect(asks()).toHaveLength(1); expect(asks()[0].text).toMatch(/after 25 April 2027/);
  });
  it("let go after three days: no request to confirm it any more", async () => {
    const { x, asks } = await challenged(), up = mailDown(); await hostingTick(x.env, URL_); later(3 * DAY + 1); await reconcileOrders(x.env); up(); await flushNotices(x.env); await hostingTick(x.env, URL_); expect(asks()).toHaveLength(0);
  });
  it("a reminder to renew is dropped once they have", async () => {
    const x = setup(), up = mailDown(); await hostingTick(x.env, URL_); up(); await settle(x, (await checkout(x, { months: 12 })).order); world.mails = [];
    for (let i = 0; i < 3; i++) { later(15 * 60_000); await flushNotices(x.env); await hostingTick(x.env, URL_); } expect(world.mails).toHaveLength(0);
  });
  it("after a crash in the middle of sending, it is written again; a run still sending is left alone; no text is kept", async () => {
    const x = setup(), msg = { to: "a@b.test", subject: "s", text: "t" };
    x.db.prepare("INSERT INTO notices (key, sent_at, first_at, msg_json) VALUES ('k', ?, ?, '{\"passing\":true}')").run(Date.now(), Date.now());
    expect(await notifyWhileTrue(x.env, "k", msg)).toBe(false); await flushNotices(x.env); expect(x.db.prepare("SELECT COUNT(*) AS n FROM notices").get()).toEqual({ n: 1 });
    later(11 * 60_000); await flushNotices(x.env); expect(world.mails).toHaveLength(0); expect(await notifyWhileTrue(x.env, "k", msg)).toBe(true); expect(await notifyWhileTrue(x.env, "k", msg)).toBe(false); expect(world.mails).toHaveLength(1);
  });
  it("what happened stays true: a receipt still arrives late; 'no longer connected' doesn't once it is", async () => {
    const x = setup(), up = mailDown(); await notifyOnce(x.env, "receipt:1", { to: "a@b.test", subject: "Payment received", text: "t" });
    x.db.prepare("INSERT INTO domains (id,project_id,hostname,kind,status,source,target,created_at,updated_at) VALUES ('dom_1','prj_test000001','www.a.test','custom','active','owned','t',1,1)").run();
    await notifyOnce(x.env, "domain-lost:dom_1:5", { to: "a@b.test", subject: "gone", text: "t" }); up(); later(11 * 60_000); await flushNotices(x.env);
    expect(world.mails.map((m) => m.subject)).toEqual(["Payment received"]);
  });
  it("if they did send it and only their answer was lost, a reworded copy counts as sent", async () => {
    const x = setup(); vi.stubGlobal("fetch", async () => Response.json({ name: "invalid_idempotent_request" }, { status: 409 }));
    expect(await notifyWhileTrue(x.env, "k", { to: "a@b.test", subject: "s", text: "t" })).toBe(true);
  });
});
