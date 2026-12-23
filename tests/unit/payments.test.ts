import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import { Hono } from "hono";
import { billing, webhooks } from "../../src/worker/routes/billing";
import { reconcileOpenCheckouts, refundState, syncDodoPayment } from "../../src/worker/lib/payments";
import { freshEnv, seedProject } from "../helpers/d1";

// Payment safety: whatever order Dodo's events arrive in, however often, and wherever we crash, a paid site is
// granted exactly once and a refunded one is not. Real routes, real migrations, a stand-in Dodo API.

const SECRET = "test-webhook-secret";
let pay: Record<string, any>;
let checkout: Record<string, any>;
let failNext = 0;

function setup() {
  const x = freshEnv({ PAYMENTS_MODE: "test", DODO_API_KEY: "k", DODO_WEBHOOK_SECRET: SECRET, DODO_PRODUCT_PERSONAL: "prod_p", DODO_PRODUCT_BUSINESS: "prod_b", DODO_PRODUCT_ECOMMERCE: "prod_e" });
  seedProject(x.db);
  const t = Date.now() - 10 * 60_000;
  x.db.prepare("INSERT INTO builder_checkout_sessions (id, project_id, user_id, site_type, amount_cents, currency, provider, mode, provider_session_id, product_id, tax_inclusive, status, created_at, updated_at) VALUES ('chk_1','prj_test000001','usr_1','business',2500,'USD','dodo','test','cks_1','prod_b',0,'redirected',?,?)").run(t, t);
  const app = new Hono().route("/w", webhooks as never);
  const send = (id: string, type: string, data: Record<string, unknown> = { payment_id: "pay_1" }) => {
    const body = JSON.stringify({ type, data }), ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", Buffer.from(SECRET, "base64")).update(`${id}.${ts}.${body}`).digest("base64");
    return app.request("/w/dodo", { method: "POST", headers: { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` }, body }, x.env as never);
  };
  const grants = () => x.db.prepare("SELECT status, payment_id FROM entitlements").all() as any[];
  const payment = () => x.db.prepare("SELECT status, review_reason FROM payments").get() as any;
  return { ...x, send, grants, payment };
}

beforeEach(() => {
  failNext = 0;
  pay = { payment_id: "pay_1", status: "succeeded", total_amount: 2950, tax: 450, currency: "USD", product_cart: [{ product_id: "prod_b", quantity: 1 }], checkout_session_id: "cks_1", metadata: { checkout_id: "chk_1", project_id: "prj_test000001" }, refunds: [], refund_status: null };
  checkout = { payment_id: null, payment_status: null };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (failNext > 0) { failNext--; return new Response("{}", { status: 503 }); }
    if (url.includes("/payments/")) return Response.json(structuredClone(pay));
    if (url.includes("/checkouts/")) return Response.json(checkout);
    return new Response("{}", { status: 404 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

describe("payment confirmations", () => {
  it("grants the site once, however many times and in whatever way it is confirmed", async () => {
    const x = setup();
    const rs = await Promise.all([x.send("e1", "payment.succeeded"), x.send("e2", "payment.succeeded"), syncDodoPayment(x.env, "pay_1")]);
    expect((rs[0] as Response).status).toBe(200);
    expect(await (await x.send("e1", "payment.succeeded")).json()).toMatchObject({ duplicate: true });
    expect(x.grants()).toHaveLength(1);
    expect((x.db.prepare("SELECT status FROM builder_checkout_sessions").get() as any).status).toBe("completed");
  });

  it("a delivery that crashed half way is finished by the provider's next retry", async () => {
    const x = setup();
    x.db.prepare("INSERT INTO webhook_events (id, provider, event_type, received_at, status) VALUES ('e1','dodo','payment.succeeded',?,'received')").run(Date.now() - 5 * 60_000);
    expect((await x.send("e1", "payment.succeeded")).status).toBe(200);
    expect(x.grants()).toHaveLength(1);
  });

  it("while another delivery is still working, it asks for a retry instead of saying 'done'", async () => {
    const x = setup();
    x.db.prepare("INSERT INTO webhook_events (id, provider, event_type, received_at, status) VALUES ('e1','dodo','payment.succeeded',?,'received')").run(Date.now());
    expect((await x.send("e1", "payment.succeeded")).status).toBe(409);
    expect(x.grants()).toHaveLength(0);
  });

  it("a provider outage fails the event, and the retry succeeds", async () => {
    const x = setup();
    failNext = 1;
    expect((await x.send("e1", "payment.succeeded")).status).toBe(500);
    expect((await x.send("e1", "payment.succeeded")).status).toBe(200);
    expect(x.grants()).toHaveLength(1);
  });

  it("a confirmation that never arrives is found by the scheduled check", async () => {
    const x = setup();
    checkout = { payment_id: "pay_1", payment_status: "succeeded" };
    expect(await reconcileOpenCheckouts(x.env)).toBe(1);
    expect(x.grants()).toHaveLength(1);
  });

  it("an abandoned checkout expires; a failed payment grants nothing", async () => {
    const x = setup();
    x.db.prepare("UPDATE builder_checkout_sessions SET created_at = ?").run(Date.now() - 3 * 86400_000);
    await reconcileOpenCheckouts(x.env);
    expect((x.db.prepare("SELECT status FROM builder_checkout_sessions").get() as any).status).toBe("expired");
    const y = setup();
    pay.status = "failed";
    await y.send("e1", "payment.failed");
    expect(y.grants()).toHaveLength(0);
    // A second try on the same checkout that works is still honoured.
    pay.status = "succeeded";
    await y.send("e2", "payment.succeeded");
    expect(y.grants()).toHaveLength(1);
  });

  it("a wrong amount, currency or product is kept for review and never granted", async () => {
    for (const change of [{ total_amount: 3540, tax: 540 }, { currency: "UGX" }, { product_cart: [{ product_id: "prod_p", quantity: 1 }] }]) {
      const x = setup();
      Object.assign(pay, { total_amount: 2950, tax: 450, currency: "USD", product_cart: [{ product_id: "prod_b", quantity: 1 }] }, change);
      expect(await (await x.send("e1", "payment.succeeded")).json()).toMatchObject({ result: "ignored" });
      expect(x.grants()).toHaveLength(0);
      expect(x.payment().review_reason).toContain("expected 2500 USD");
    }
  });
});

// docs/integrity-review-783a4df.md, finding 11.
describe("what was quoted is what counts", () => {
  const held = async (x: ReturnType<typeof setup>) => {
    expect(await (await x.send("e1", "payment.succeeded")).json()).toMatchObject({ result: "ignored" });
    expect(x.grants()).toHaveLength(0); return x.payment().review_reason as string;
  };
  it("a payment that doesn't say what was bought is held for a person", async () => {
    for (const cart of [null, undefined, []]) { pay.product_cart = cart; expect(await held(setup())).toMatch(/product/i); }
  });
  it("a payment from another checkout, or from none, is held", async () => {
    for (const id of ["cks_other", null]) { pay.checkout_session_id = id; expect(await held(setup())).toMatch(/checkout/i); }
  });
  it("changing our product settings after checkout doesn't matter; the quoted product does", async () => {
    const x = setup(); Object.assign(x.env, { DODO_PRODUCT_BUSINESS: "prod_new" });
    await x.send("e1", "payment.succeeded"); expect(x.grants()).toHaveLength(1);
    const y = setup(); Object.assign(y.env, { DODO_PRODUCT_BUSINESS: "prod_new" }); pay.product_cart = [{ product_id: "prod_new", quantity: 1 }];
    await held(y);
  });
  it("tax is counted the way the price was quoted", async () => {
    const cases = [[0, 2950, 450, true], [0, 2500, 0, true], [0, 2500, 450, false], [1, 2500, 381, true], [1, 2500, 0, true], [1, 2950, 450, false]] as const;
    for (const [inclusive, total_amount, tax, ok] of cases) {
      const x = setup(); x.db.prepare("UPDATE builder_checkout_sessions SET tax_inclusive = ?").run(inclusive); Object.assign(pay, { total_amount, tax });
      await x.send("e1", "payment.succeeded"); expect(x.grants().length, JSON.stringify([inclusive, total_amount, tax])).toBe(ok ? 1 : 0);
    }
  });
  it("a checkout from before prices were recorded is held", async () => {
    const x = setup(); x.db.exec("UPDATE builder_checkout_sessions SET product_id = NULL"); await held(x);
  });
  it("another delivery may take over after 60 seconds, not before", async () => {
    for (const [age, status] of [[55_000, 409], [65_000, 200]] as const) {
      const x = setup(); x.db.prepare("INSERT INTO webhook_events (id, provider, event_type, received_at, status) VALUES ('e1','dodo','payment.succeeded',?,'received')").run(Date.now() - age);
      expect((await x.send("e1", "payment.succeeded")).status).toBe(status); expect(x.grants()).toHaveLength(status === 200 ? 1 : 0);
    }
  });
  it("the product and tax rule are stored when checkout opens", async () => {
    const x = setup(); x.db.exec("DELETE FROM builder_checkout_sessions");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("/products/") ? Response.json({ product_id: "prod_b", price: { type: "one_time_price", price: 2500, currency: "USD", tax_inclusive: true } }) : Response.json({ session_id: "cks_9", checkout_url: "https://pay.test/x" }))));
    const app = new Hono(); app.use("*", async (c, next) => { c.set("user" as never, { id: "usr_1", email: "a@b.test", name: "T", role: "customer" } as never); await next(); }); app.route("/b", billing as never);
    expect((await app.request("/b/projects/prj_test000001/checkout", { method: "POST" }, x.env as never)).status).toBe(200);
    expect(x.db.prepare("SELECT product_id, tax_inclusive, provider_session_id FROM builder_checkout_sessions").get()).toEqual({ product_id: "prod_b", tax_inclusive: 1, provider_session_id: "cks_9" });
  });
});

describe("refunds", () => {
  const full = () => { pay.refund_status = "full"; pay.refunds = [{ status: "succeeded", amount: 2950, is_partial: false }]; };
  it("a refund that arrives before its confirmation is not lost", async () => {
    const x = setup();
    full();
    expect((await x.send("r1", "refund.succeeded")).status).toBe(200);
    await x.send("e1", "payment.succeeded");
    expect(x.payment().status).toBe("refunded");
    expect(x.grants()).toHaveLength(0);
  });
  it("a refund after publishing takes the site offline and a stale confirmation can't bring it back", async () => {
    const x = setup();
    await x.send("e1", "payment.succeeded");
    x.db.exec("INSERT INTO published_sites (project_id, slug, status, first_published_at, last_published_at) VALUES ('prj_test000001','prj-1','live',1,1); UPDATE projects SET status='published'");
    full();
    await x.send("r1", "refund.succeeded");
    expect(x.grants()[0].status).toBe("revoked");
    expect((x.db.prepare("SELECT status FROM published_sites").get() as any).status).toBe("unpublished");
    pay.refund_status = null; pay.refunds = []; // an old read that finishes late
    await x.send("e2", "payment.succeeded");
    expect(x.payment().status).toBe("refunded");
    expect(x.grants().filter((g) => g.status === "active")).toHaveLength(0);
  });
  it("a partial refund keeps the site", async () => {
    const x = setup();
    await x.send("e1", "payment.succeeded");
    pay.refund_status = "partial"; pay.refunds = [{ status: "succeeded", amount: 500, is_partial: true }];
    await x.send("r1", "refund.succeeded");
    expect(x.payment().status).toBe("partially_refunded");
    expect(x.grants()[0].status).toBe("active");
  });
  it("reads the refund state from the list when there is no summary", () => {
    const p = (refunds: any[]) => refundState({ ...pay, refund_status: undefined, refunds } as any);
    expect(p([{ status: "pending", amount: 2950 }])).toBe("none");
    expect(p([{ status: "succeeded", amount: 1000, is_partial: true }])).toBe("partial");
    expect(p([{ status: "succeeded", amount: 1950, is_partial: true }, { status: "succeeded", amount: 1000, is_partial: true }])).toBe("full");
  });
});
