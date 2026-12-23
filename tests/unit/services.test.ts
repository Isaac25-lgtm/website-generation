import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { addMonths, coverage, DAY, domainPriceCents, nextPeriod } from "../../src/shared/hosting";
import { HttpError } from "../../src/worker/env";
import { hostingTick } from "../../src/worker/lib/hosting";
import { applyOrder, cardToken, createOrder } from "../../src/worker/lib/orders";
import { advanceOwned, connectDomain, domainTick, isBareName, isPlatformHost, renewalNotices, siteForHost, startPurchase } from "../../src/worker/lib/domains";
import { setSandbox } from "../../src/worker/lib/services";
import { flutterwave } from "../../src/worker/lib/services/flutterwave";
import { services, serviceHooks } from "../../src/worker/routes/services";
import { admin } from "../../src/worker/routes/admin";
import { TEMPLATE_COUNT } from "../../src/shared/pricing";
import { TEMPLATES } from "../../src/shared/templates";
import { freshEnv, seedProject } from "../helpers/d1";

const iso = (s: string) => Date.parse(`${s}T09:00:00Z`);
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const NOW = iso("2027-03-22");
let mails: { to: string[]; subject: string; text: string }[] = [];
let net: (url: string, init?: RequestInit) => Response | Promise<Response>;

beforeEach(() => {
  mails = [];
  net = () => new Response("{}", { status: 404 });
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("api.resend.com")) { mails.push(JSON.parse(String(init!.body))); return Response.json({ id: "m" }); }
    return net(url, init);
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function setup(extra: Record<string, unknown> = {}, active = true) {
  const x = freshEnv({ PAYMENTS_MODE: "test", SERVICE_PROVIDER: "sandbox", SERVICE_SANDBOX: "1", DOMAIN_REGISTRAR: "sandbox", DOMAIN_TARGET: "sites.imprints.test", RESEND_API_KEY: "k", EMAIL_FROM: "a@b.test", ...extra });
  seedProject(x.db);
  const start = iso("2026-12-22");
  x.db.exec(`INSERT INTO published_sites (project_id, slug, status, first_published_at, last_published_at) VALUES ('prj_test000001','prj-1','live',${start},${start});
    INSERT INTO site_hosting (project_id, started_at, included_until, updated_at) VALUES ('prj_test000001', ${start}, ${addMonths(start, 3)}, ${start});`);
  if (active) x.db.exec(`UPDATE system_settings SET value='active' WHERE key='hosting_fee_status'; INSERT INTO system_settings (key,value,updated_at) VALUES ('hosting_active_from','${iso("2026-12-01")}',1)`);
  const pay = async (months = 1, over: Record<string, unknown> = {}) => (await createOrder(x.env, { kind: "hosting", projectId: "prj_test000001", userId: "usr_1", email: "usr_1@example.test", name: "T", months, cents: 400 * months, currency: "USD", description: "d", returnUrl: "https://i.test/p", siteUrl: "https://i.test", ...over }))!.id;
  const host = () => x.db.prepare("SELECT * FROM site_hosting").get() as any;
  const at = (d: string) => vi.setSystemTime(iso(d));
  const app = new Hono();
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code, ...e.extra }, e.status as 400) : c.json({ error: String(e) }, 500)));
  const user = { id: "usr_1", email: "usr_1@example.test", name: "Test", role: "customer", status: "active", isAdmin: false };
  let as: any = user;
  app.use("*", async (c, next) => { c.set("user" as never, as as never); await next(); });
  app.route("/s", services as never).route("/h", serviceHooks as never).route("/a", admin as never);
  const req = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") => { const r = await app.request(path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, x.env as never, { waitUntil() {}, passThroughOnException() {} } as never); return { status: r.status, json: (await r.json()) as any }; };
  return { ...x, pay, host, at, req, asAdmin: () => { as = { ...user, role: "admin", isAdmin: true }; }, asOther: () => { as = { ...user, id: "usr_2" }; } };
}

describe("subscription dates", () => {
  it("three calendar months, clamped to shorter months", () => {
    for (const [a, b] of [["2026-12-22", "2027-03-22"], ["2026-11-30", "2027-02-28"], ["2027-11-30", "2028-02-29"], ["2027-01-31", "2027-04-30"]]) expect(ymd(addMonths(iso(a), 3))).toBe(b);
  });
  it("a site from the 31st goes back to the 31st after a short month", () => {
    const h = { started_at: iso("2027-10-31"), included_until: iso("2028-01-31"), paid_through: null as number | null };
    const seen = [];
    for (let i = 0; i < 3; i++) { h.paid_through = nextPeriod(h, 1, iso("2028-01-31"), 1).end; seen.push(ymd(h.paid_through)); }
    expect(seen).toEqual(["2028-02-29", "2028-03-31", "2028-04-30"]);
  });
  it("nothing lapses until charging is on, and then sites get 30 days' notice", () => {
    const h = { started_at: 1, included_until: iso("2026-01-01"), paid_through: null };
    expect(coverage(h, NOW, null).phase).toBe("included");
    expect(coverage(h, NOW, NOW)).toMatchObject({ phase: "included", coveredUntil: NOW + 30 * DAY });
    expect(coverage(h, NOW + 31 * DAY, NOW).phase).toBe("grace");
    expect(coverage(h, NOW + 45 * DAY, NOW).phase).toBe("paused");
  });
  it("marketing pages state the real number of templates", () => expect(TEMPLATE_COUNT).toBe(TEMPLATES.length));
});

describe("paying for the subscription", () => {
  it("twenty notifications for one payment add one month, after the time already covered", async () => {
    const x = setup(); x.at("2027-03-01");
    const id = await x.pay();
    expect(await applyOrder(x.env, id)).toBe("pending");
    await setSandbox(x.env, id, "paid");
    await Promise.all(Array.from({ length: 20 }, () => applyOrder(x.env, id)));
    expect(ymd(x.host().paid_through)).toBe("2027-04-22");
    expect(mails.filter((m) => m.subject === "Payment received")).toHaveLength(1);
  });
  it("two different payments at the same moment both count", async () => {
    const x = setup();
    const a = await x.pay(), b = await x.pay(3);
    await setSandbox(x.env, a, "paid"); await setSandbox(x.env, b, "paid");
    await Promise.all([applyOrder(x.env, a), applyOrder(x.env, b)]);
    expect(ymd(x.host().paid_through)).toBe("2027-07-22");
  });
  it("a refund takes back only its own time", async () => {
    const x = setup();
    const a = await x.pay(), b = await x.pay(3);
    for (const id of [a, b]) { await setSandbox(x.env, id, "paid"); await applyOrder(x.env, id); }
    await setSandbox(x.env, b, "refunded"); await applyOrder(x.env, b); await applyOrder(x.env, b);
    expect(ymd(x.host().paid_through)).toBe("2027-04-22");
  });
  it("a payment that doesn't match its order is held for review", async () => {
    const x = setup();
    const id = await x.pay(); await setSandbox(x.env, id, "paid");
    x.db.prepare("UPDATE service_orders SET provider='flutterwave'").run();
    net = () => Response.json({ data: { id: 1, tx_ref: id, amount: 1, currency: "UGX", status: "successful" } });
    expect(await applyOrder(x.env, id)).toBe("review");
    expect(x.host().paid_through).toBeNull();
  });
  it("shillings use the admin's rate, and aren't offered without one", async () => {
    const x = setup();
    await expect(x.pay(1, { currency: "UGX" })).rejects.toThrow(/isn't available/);
    x.db.exec("UPDATE system_settings SET value='3850' WHERE key='ugx_per_usd'");
    const id = await x.pay(1, { currency: "UGX" });
    expect((x.db.prepare("SELECT charge_minor FROM service_orders WHERE id=?").get(id) as any).charge_minor).toBe(15400);
  });
});

describe("reminders, pausing and coming back", () => {
  it("reminds once at each step, waits 14 days, pauses, and renewing brings the site straight back", async () => {
    const x = setup();
    const run = async (d: string) => { x.at(d); await hostingTick(x.env, "https://i.test"); await hostingTick(x.env, "https://i.test"); };
    await run("2027-02-01"); expect(mails).toHaveLength(0);
    for (const d of ["2027-02-21", "2027-03-09", "2027-03-16"]) await run(d);
    expect(mails).toHaveLength(3);
    expect(mails[0].text).toContain("won't charge you automatically");
    await run("2027-03-23"); expect(x.host().state).toBe("grace");
    await run("2027-04-04"); expect(x.host().state).toBe("grace");
    await run("2027-04-06"); expect(x.host().state).toBe("paused");
    expect(mails.map((m) => m.subject).slice(3)).toEqual([expect.stringContaining("Renew"), expect.stringContaining("paused")]);
    const id = await x.pay(); await setSandbox(x.env, id, "paid"); await applyOrder(x.env, id);
    expect(x.host().state).toBe("paid");
    expect(ymd(x.host().paid_through)).toBe("2027-05-06"); // a month from the day of payment, not from the lapse
  });
  it("does nothing at all while charging is off", async () => {
    const x = setup({}, false); x.at("2028-01-01");
    await hostingTick(x.env, "https://i.test");
    expect(mails).toHaveLength(0); expect(x.host().state).toBe("included");
  });
  it("a saved card is charged only with consent, only once the period is over, and once per period", async () => {
    const x = setup(); x.at("2027-03-01");
    let id = await x.pay(); await setSandbox(x.env, id, "paid"); await applyOrder(x.env, id);
    expect(await cardToken(x.env, "usr_1", "sandbox")).toBeNull(); // no consent, no card kept
    x.db.exec("UPDATE site_hosting SET auto_renew=1");
    id = await x.pay(); await setSandbox(x.env, id, "paid"); await applyOrder(x.env, id);
    expect((await cardToken(x.env, "usr_1", "sandbox"))?.token).toBe("sbx-card");
    expect((x.db.prepare("SELECT token_enc FROM saved_cards").get() as any).token_enc).not.toContain("sbx-card");
    const autos = () => x.db.prepare("SELECT id FROM service_orders WHERE auto=1").all() as any[];
    x.at("2027-05-22"); vi.setSystemTime(iso("2027-05-22") - 60_000); await hostingTick(x.env, "https://i.test");
    expect(autos()).toHaveLength(0);
    vi.setSystemTime(iso("2027-05-22") + 60_000);
    await Promise.all([hostingTick(x.env, "https://i.test"), hostingTick(x.env, "https://i.test")]);
    expect(autos()).toHaveLength(1);
    await applyOrder(x.env, autos()[0].id); await hostingTick(x.env, "https://i.test");
    expect(ymd(x.host().paid_through)).toBe("2027-06-22"); expect(autos()).toHaveLength(1);
    await x.req("/s/projects/prj_test000001/hosting/auto-renew", { on: false });
    expect(await cardToken(x.env, "usr_1", "sandbox")).toBeNull();
  });
});

describe("money that must not be taken or lost", () => {
  it("a card isn't charged again while the last charge is unanswered", async () => {
    const x = setup();
    x.db.exec("UPDATE site_hosting SET auto_renew=1");
    const id = await x.pay(); await setSandbox(x.env, id, "paid"); await applyOrder(x.env, id); // saves the card, covered to 22 April
    const autos = () => x.db.prepare("SELECT COUNT(*) AS n FROM service_orders WHERE auto=1").get() as any;
    x.at("2027-04-23"); await hostingTick(x.env, "https://i.test"); expect(autos().n).toBe(0); // day 1 is not a charging day
    x.at("2027-04-25"); await hostingTick(x.env, "https://i.test"); expect(autos().n).toBe(1);
    x.at("2027-04-28"); await hostingTick(x.env, "https://i.test"); expect(autos().n).toBe(1);
    x.db.exec("UPDATE service_orders SET status='failed' WHERE auto=1");
    await hostingTick(x.env, "https://i.test"); expect(autos().n).toBe(2);
  });
  it("paying for a name that was let go, or twice for one renewal, goes to a person", async () => {
    const x = setup();
    const contact = { name: "Isa Test", email: "isa@example.test", phone: "+256700000000", address: "Plot 1", city: "Jinja", region: "Jinja", postcode: "00000", country: "UG" };
    const hold = () => startPurchase(x.env, { projectId: "prj_test000001", name: "jinjacakes.com", contact, costCents: 1046, priceCents: 1300, renewalCents: 1300 });
    const order = (kind: string, domainId: string) => x.pay(12, { kind, domainId, cents: 1300 });
    const row = (id: string) => x.db.prepare("SELECT status, review_reason FROM service_orders WHERE id = ?").get(id) as any;
    const settle = async (id: string) => { await setSandbox(x.env, id, "paid"); return applyOrder(x.env, id); };
    const first = await order("domain_registration", await hold());
    const kept = await hold(), second = await order("domain_registration", kept); // started again: the first hold is gone
    expect(await settle(first)).toBe("review"); expect(await applyOrder(x.env, first)).toBe("review");
    expect(row(first).review_reason).toMatch(/no longer held/);
    expect(await settle(second)).toBe("paid");
    await domainTick(x.env); await domainTick(x.env);
    const [a, b] = [await order("domain_renewal", kept), await order("domain_renewal", kept)];
    expect(await settle(a)).toBe("paid"); expect(await settle(b)).toBe("review");
    expect(x.db.prepare("SELECT stage, last_error FROM domains WHERE id = ?").get(kept)).toMatchObject({ stage: "renew", last_error: null });
  });
});

describe("switching charging on", () => {
  it("gives sites paused earlier the new notice period too", async () => {
    const x = setup({}, false); x.asAdmin();
    x.db.exec("UPDATE site_hosting SET state='paused'");
    await x.req("/a/settings", { hosting_fee_status: "active" }, "PUT");
    expect(x.host().state).toBe("included");
    x.db.exec("UPDATE site_hosting SET state='paused'");
    await x.req("/a/settings", { hosting_fee_status: "active" }, "PUT"); // saving again changes nothing
    expect(x.host().state).toBe("paused");
  });
  it("is refused without a payment provider or email", async () => {
    for (const [extra, why] of [[{ SERVICE_PROVIDER: "" }, /payment provider/], [{ RESEND_API_KEY: "" }, /email/]] as const) {
      const x = setup(extra, false); x.asAdmin();
      const r = await x.req("/a/settings", { hosting_fee_status: "active" }, "PUT");
      expect(r.status).toBe(400); expect(r.json.error).toMatch(why);
    }
    const x = setup({}, false); x.asAdmin();
    expect((await x.req("/a/settings", { hosting_fee_status: "active" }, "PUT")).status).toBe(200);
    const from = () => (x.db.prepare("SELECT value FROM system_settings WHERE key='hosting_active_from'").get() as any).value;
    const first = from(); vi.setSystemTime(NOW + DAY);
    await x.req("/a/settings", { hosting_fee_status: "active" }, "PUT"); // saving again doesn't restart the clock
    expect(from()).toBe(first);
  });
  it("customers can't pay before it's on, or for someone else's site", async () => {
    const x = setup({}, false);
    expect((await x.req("/s/projects/prj_test000001/hosting/pay", { months: 1 })).json.code).toBe("not_active");
    x.asOther();
    expect((await x.req("/s/projects/prj_test000001")).status).toBe(404);
    expect((await x.req("/a/services")).status).toBe(403);
  });
});

describe("Flutterwave", () => {
  it("only notifications with our secret cause a lookup, and the answer comes from Flutterwave", async () => {
    const x = setup({ SERVICE_PROVIDER: "flutterwave", FLUTTERWAVE_SECRET_KEY: "FLWSECK_TEST-x", FLUTTERWAVE_WEBHOOK_HASH: "hush" });
    const calls: string[] = [];
    net = async (url) => { calls.push(url); return url.endsWith("/payments") ? Response.json({ status: "success", data: { link: "https://pay.test/x" } }) : new Response("{}", { status: 404 }); };
    const id = await x.pay();
    const send = (hash: string) => new Hono().route("/h", serviceHooks as never).request("/h/flutterwave", { method: "POST", headers: { "verif-hash": hash }, body: JSON.stringify({ data: { tx_ref: id, status: "successful", amount: 4, currency: "USD" } }) }, x.env as never, { waitUntil() {}, passThroughOnException() {} } as never);
    expect((await send("wrong")).status).toBe(401);
    expect(await (await send("hush")).json()).toMatchObject({ result: "pending" }); // says paid, but Flutterwave doesn't
    expect(x.host().paid_through).toBeNull();
    net = () => Response.json({ data: { id: 77, tx_ref: id, amount: 4, currency: "USD", status: "successful" } });
    expect(await (await send("hush")).json()).toMatchObject({ result: "paid" });
    expect(x.host().paid_through).not.toBeNull();
    expect(calls.every((u) => u.startsWith("https://api.flutterwave.com/v3/"))).toBe(true);
  });
  it("sends whole shillings and dollar decimals", async () => {
    const bodies: any[] = [];
    net = (_u, init) => { bodies.push(JSON.parse(String(init!.body))); return Response.json({ status: "success", data: { link: "l" } }); };
    const o = { reference: "r", description: "d", email: "e", name: "n", returnUrl: "u", siteUrl: "s" };
    await flutterwave.create({} as never, { ...o, currency: "UGX", amountMinor: 15400 }); await flutterwave.create({} as never, { ...o, currency: "USD", amountMinor: 1250 });
    expect(bodies.map((b) => b.amount)).toEqual([15400, 12.5]);
  });
});

describe("own address: one the customer already has", () => {
  const dns = (value: string | null) => { net = (url) => (url.includes("dns-query") ? Response.json({ Status: 0, ...(value ? { Answer: [{ type: 5, data: `${value}.` }] } : {}) }) : new Response("{}", { status: 404 })); };
  it("goes live only when the record carries this site's own value", async () => {
    const x = setup();
    const d = await connectDomain(x.env, "prj_test000001", "www.jinjacakes.com");
    dns(null); expect((await advanceOwned(x.env, d)).status).toBe("pending_dns");
    dns("somewhere.else"); expect((await advanceOwned(x.env, d)).last_error).toContain("somewhere.else");
    dns(d.target); expect((await advanceOwned(x.env, d)).status).toBe("active");
    expect(await siteForHost(x.env, "www.jinjacakes.com")).toEqual({ project_id: "prj_test000001" });
    expect(await siteForHost(x.env, "jinjacakes.com")).toBeNull();
    seedProject(x.db, "prj_test000002");
    await expect(connectDomain(x.env, "prj_test000002", "www.jinjacakes.com")).rejects.toThrow(/already connected/);
  });
  it("someone who never proves a name can't keep its owner out", async () => {
    const x = setup(); seedProject(x.db, "prj_test000002");
    await connectDomain(x.env, "prj_test000002", "www.jinjacakes.com");
    await expect(connectDomain(x.env, "prj_test000001", "www.jinjacakes.com")).rejects.toThrow();
    vi.setSystemTime(NOW + 8 * DAY);
    expect((await connectDomain(x.env, "prj_test000001", "www.jinjacakes.com")).project_id).toBe("prj_test000001");
  });
  it("tells our own hosts from customers', and bare names from www", async () => {
    const env = { PUBLIC_BASE_URL: "https://imprints.test", DOMAIN_TARGET: "sites.imprints.test", SERVICE_SANDBOX: "1", PAYMENTS_MODE: "test" } as never;
    for (const [h, own] of [["imprints.test", true], ["x.workers.dev", true], ["localhost", true], ["www.jinjacakes.com", false], ["workers.dev.evil.com", false]] as const) expect(isPlatformHost(env, h), h).toBe(own);
    for (const [h, bare] of [["a.com", true], ["a.co.ug", true], ["www.a.co.ug", false], ["www.a.com", false]] as const) expect(isBareName(h), h).toBe(bare);
    await expect(connectDomain(env, "prj_test000001", "evil.sites.imprints.test")).rejects.toThrow(/belongs to ImprintSites/);
  });
});

describe("own address: bought for the customer", () => {
  const contact = { name: "Isa Test", email: "isa@example.test", phone: "+256 700 000000", address: "Plot 1", city: "Jinja", region: "Jinja", postcode: "00000", country: "UG" };
  it("search, pay, register, connect: nothing is bought before payment, and it answers with and without www", async () => {
    const x = setup();
    const found = (await x.req("/s/domains/search?q=Jinja%20Cakes")).json.results;
    expect(found[0]).toEqual({ name: "jinjacakes.com", available: true, priceCents: domainPriceCents(1046, 150), renewalCents: domainPriceCents(1046, 150) });
    const body = { name: "jinjacakes.com", expectedCents: found[0].priceCents, contact, agree: true };
    expect((await x.req("/s/projects/prj_test000001/domains/buy", { ...body, agree: false })).status).toBe(400);
    expect((await x.req("/s/projects/prj_test000001/domains/buy", { ...body, expectedCents: 100 })).json.code).toBe("price_changed");
    const { order } = (await x.req("/s/projects/prj_test000001/domains/buy", body)).json;
    await domainTick(x.env);
    const d = () => x.db.prepare("SELECT * FROM domains").get() as any;
    expect(d()).toMatchObject({ stage: "pay", expires_at: null });
    await setSandbox(x.env, order, "paid"); await applyOrder(x.env, order); await applyOrder(x.env, order);
    await domainTick(x.env); await domainTick(x.env);
    expect(d()).toMatchObject({ stage: "done", status: "active" });
    expect(ymd(d().expires_at)).toBe("2028-03-22");
    for (const h of ["jinjacakes.com", "www.jinjacakes.com"]) expect(await siteForHost(x.env, h)).toEqual({ project_id: "prj_test000001" });
    expect(mails.some((m) => m.subject === "jinjacakes.com is yours")).toBe(true);
    // A year later: reminded once per step, paid, renewed by a person.
    x.at("2028-02-20"); await renewalNotices(x.env, "https://i.test"); await renewalNotices(x.env, "https://i.test");
    expect(mails.filter((m) => m.subject.startsWith("Renew jinjacakes.com"))).toHaveLength(1);
    const again = (await x.req(`/s/projects/prj_test000001/domains/${d().id}/renew`, {})).json.order;
    await setSandbox(x.env, again, "paid"); await applyOrder(x.env, again);
    expect(d().stage).toBe("renew");
    x.asAdmin(); await x.req(`/a/domains/${d().id}/renewed`, {});
    expect(ymd(d().expires_at)).toBe("2029-03-22");
  });

  it("with the real registrar: registration is requested once even if the answer is lost", async () => {
    const x = setup({ SERVICE_SANDBOX: "", SERVICE_PROVIDER: "", DOMAIN_REGISTRAR: "cloudflare", CF_API_TOKEN: "t", CF_ACCOUNT_ID: "acc" });
    const id = await startPurchase(x.env, { projectId: "prj_test000001", name: "jinjacakes.com", contact, costCents: 1046, priceCents: 1300, renewalCents: 1300 });
    x.db.exec("UPDATE domains SET stage='register'");
    let posts = 0, state: any = null;
    net = (url, init) => {
      if (url.endsWith("/domain-check")) return Response.json({ success: true, result: { domains: [{ name: "jinjacakes.com", registrable: true, tier: "standard", pricing: { currency: "USD", registration_cost: "10.46", renewal_cost: "10.46" } }] } });
      if (url.endsWith("/registrations") && init?.method === "POST") { posts++; throw new Error("connection lost"); }
      if (url.includes("/registration-status")) return state ? Response.json({ success: true, result: state }) : Response.json({ success: false, errors: [{ message: "not found" }] }, { status: 404 });
      if (url.includes("/zones?")) return Response.json({ success: true, result: [{ id: "zone1" }] });
      if (url.includes("/workers/domains")) return Response.json({ success: true, result: {} });
      return new Response("{}", { status: 404 });
    };
    for (let i = 0; i < 4; i++) await domainTick(x.env);
    const d = () => x.db.prepare("SELECT * FROM domains WHERE id = ?").get(id) as any;
    expect(posts).toBe(1);
    expect(d()).toMatchObject({ stage: "registering", last_error: "Needs a person" });
    state = { state: "succeeded" };
    await domainTick(x.env); await domainTick(x.env);
    expect(posts).toBe(1);
    expect(d()).toMatchObject({ stage: "done", status: "active", zone_id: "zone1" });
  });

  it("a name taken after payment is not bought, and says so", async () => {
    const x = setup();
    await startPurchase(x.env, { projectId: "prj_test000001", name: "takenname.com", contact, costCents: 1046, priceCents: 1300, renewalCents: 1300 });
    x.db.exec("UPDATE domains SET stage='register'");
    await domainTick(x.env);
    expect(x.db.prepare("SELECT stage, status FROM domains").get()).toMatchObject({ stage: "failed", status: "failed" });
  });
  it("the price always covers the registry, our margin and the payment fee", () => {
    for (const cost of [500, 1046, 1181, 2999, 6000]) { const p = domainPriceCents(cost, 150); expect(p % 100).toBe(0); expect(p * (1 - 0.055)).toBeGreaterThanOrEqual(cost + 150); }
  });
});
