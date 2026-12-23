import { afterEach, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import { addMonths } from "../../src/shared/hosting";
import { HttpError } from "../../src/worker/env";
import { createOrder } from "../../src/worker/lib/orders";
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
