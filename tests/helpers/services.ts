import { afterEach, beforeEach, expect, vi } from "vitest";
import { Hono } from "hono";
import { addMonths, ugxTotal } from "../../src/shared/hosting";
import { HttpError } from "../../src/worker/env";
import { domainTick, startPurchase } from "../../src/worker/lib/domains";
import { applyOrder, createOrder } from "../../src/worker/lib/orders";
import { setSandbox } from "../../src/worker/lib/services";
import { services, serviceHooks } from "../../src/worker/routes/services";
import { admin } from "../../src/worker/routes/admin";
import { freshEnv, seedProject } from "./d1";

// A published site on 22 March 2027, the day its three included months end, with charging switched on.
export const iso = (s: string) => Date.parse(`${s}T09:00:00Z`);
export const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const NOW = iso("2027-03-22");
export const PID = "prj_test000001";
export const world = {
  mails: [] as { to: string[]; subject: string; text: string }[],
  net: (() => new Response("{}", { status: 404 })) as (url: string, init?: RequestInit) => Response | Promise<Response>,
};

export function useServicesWorld() {
  beforeEach(() => {
    world.mails = [];
    world.net = () => new Response("{}", { status: 404 });
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("api.resend.com")) { world.mails.push(JSON.parse(String(init!.body))); return Response.json({ id: "m" }); }
      return world.net(url, init);
    }));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
}

export function setup(extra: Record<string, unknown> = {}, active = true) {
  const x = freshEnv({ APP_ENV: "development", PAYMENTS_MODE: "test", SERVICE_PROVIDER: "sandbox", SERVICE_SANDBOX: "1", DOMAIN_REGISTRAR: "sandbox", DOMAIN_TARGET: "sites.imprints.test", RESEND_API_KEY: "k", EMAIL_FROM: "a@b.test", ...extra });
  seedProject(x.db);
  const start = iso("2026-12-22");
  x.db.exec(`INSERT INTO published_sites (project_id, slug, status, first_published_at, last_published_at) VALUES ('${PID}','prj-1','live',${start},${start});
    INSERT INTO site_hosting (project_id, started_at, included_until, updated_at) VALUES ('${PID}', ${start}, ${addMonths(start, 3)}, ${start});`);
  if (active) x.db.exec(`UPDATE system_settings SET value='active' WHERE key='hosting_fee_status'; INSERT INTO system_settings (key,value,updated_at) VALUES ('hosting_active_from','${iso("2026-12-01")}',1)`);
  const pay = async (months = 1, over: Record<string, unknown> = {}) => (await createOrder(x.env, { kind: "hosting", projectId: PID, userId: "usr_1", email: "usr_1@example.test", name: "T", months, cents: 400 * months, currency: "USD", description: "d", returnUrl: "https://i.test/p", siteUrl: "https://i.test", ...over }))!.id;
  const host = () => x.db.prepare("SELECT * FROM site_hosting").get() as any;
  const orders = () => x.db.prepare("SELECT * FROM service_orders ORDER BY created_at, rowid").all() as any[];
  const at = (d: string) => vi.setSystemTime(iso(d));
  const app = new Hono();
  app.onError((e, c) => (e instanceof HttpError ? c.json({ error: e.message, code: e.code, ...e.extra }, e.status as 400) : c.json({ error: String(e) }, 500)));
  const user = { id: "usr_1", email: "usr_1@example.test", name: "Test", role: "customer", status: "active", isAdmin: false };
  let as: any = user;
  app.use("*", async (c, next) => { c.set("user" as never, as as never); await next(); });
  app.route("/s", services as never).route("/h", serviceHooks as never).route("/a", admin as never);
  const req = async (path: string, body?: unknown, method = body === undefined ? "GET" : "POST", headers: Record<string, string> = {}) => { const r = await app.request(path, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }, x.env as never, { waitUntil() {}, passThroughOnException() {} } as never); return { status: r.status, json: (await r.json()) as any }; };
  return { ...x, pay, host, orders, at, req, asOwner: () => { as = user; }, asAdmin: () => { as = { ...user, role: "admin", isAdmin: true }; }, asOther: () => { as = { ...user, id: "usr_2" }; } };
}

export const URL_ = "https://i.test";
export const FLW = { SERVICE_PROVIDER: "flutterwave", SERVICE_SANDBOX: "", DOMAIN_REGISTRAR: "", FLUTTERWAVE_SECRET_KEY: "FLWSECK_TEST-x", FLUTTERWAVE_WEBHOOK_HASH: "hush" };
export type X = ReturnType<typeof setup>;
export const autos = (x: X) => x.orders().filter((o) => o.auto === 1);
export const settle = async (x: X, id: string, state = "paid") => { await setSandbox(x.env, id, state); return applyOrder(x.env, id); };
/** The amounts the page would show for a price in dollar cents. */
export const shows = (x: X, cents: number, currency = "USD") => {
  const rate = Number((x.db.prepare("SELECT value FROM system_settings WHERE key = 'ugx_per_usd'").get() as any)?.value) || 0;
  return { currency, expectedCents: cents, ...(currency === "UGX" ? { expectedMinor: ugxTotal(cents, rate) || 1 } : {}) };
};
/** Pay by hand at the $4 price, as the page does it. */
export const pay = (x: X, body: Record<string, unknown> = {}, pid = PID) => x.req(`/s/projects/${pid}/hosting/pay`, { months: 1, ...shows(x, 400 * Number(body.months ?? 1), String(body.currency ?? "USD")), ...body });
export const checkout = async (x: X, body: Record<string, unknown> = {}, pid = PID) => (await pay(x, body, pid)).json;
export const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

/** A stand-in Flutterwave that remembers what it was asked. */
export function flutterwaveWorld() {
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
export const hook = (x: X, body: unknown) => x.req("/h/flutterwave", body, "POST", { "verif-hash": "hush" });

export const contact = { name: "Isa Test", email: "isa@example.test", phone: "+256700000000", address: "Plot 1", city: "Jinja", region: "Jinja", postcode: "00000", country: "UG" };
export async function bought(x: X) {
  const id = await startPurchase(x.env, { projectId: PID, name: "jinjacakes.com", contact, costCents: 1046, priceCents: 1300, renewalCents: 1300 });
  await settle(x, await x.pay(12, { kind: "domain_registration", domainId: id, cents: 1300 }));
  await domainTick(x.env); await domainTick(x.env);
  const d = () => x.db.prepare("SELECT * FROM domains WHERE id = ?").get(id) as any;
  expect(d()).toMatchObject({ stage: "done", status: "active" });
  return { id, d };
}
