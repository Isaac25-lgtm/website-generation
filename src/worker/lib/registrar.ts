import type { AppEnv } from "../env";
import { paymentsMode } from "./dodo";
import { sandboxOn } from "./services";

// Where domain names are bought. One small interface, so a reseller can be added without changing the flow.

export interface Offer { name: string; available: boolean; costCents?: number; renewalCents?: number; premium?: boolean }
export interface Contact { name: string; organization?: string; email: string; phone: string; address: string; city: string; region: string; postcode: string; country: string }
export type RegistrationState = "done" | "working" | "failed" | "none" | "attention";
export interface Registrar {
  id: "cloudflare" | "sandbox";
  /** Registered names land in our Cloudflare account, so their DNS is ready to manage. */
  suggest(env: AppEnv, words: string): Promise<Offer[]>;
  check(env: AppEnv, names: string[]): Promise<Offer[]>;
  register(env: AppEnv, name: string, contact: Contact): Promise<RegistrationState>;
  status(env: AppEnv, name: string): Promise<RegistrationState>;
}

export async function cf(env: AppEnv, method: string, path: string, body?: unknown): Promise<any> {
  const r = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method, headers: { authorization: `Bearer ${env.CF_API_TOKEN}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20000),
  });
  const j = (await r.json().catch(() => null)) as any;
  if (!r.ok || !j?.success) {
    const e = new Error(`Cloudflare ${method} ${path.split("?")[0]}: ${j?.errors?.[0]?.message ?? `HTTP ${r.status}`}`) as Error & { status?: number };
    e.status = r.status;
    throw e;
  }
  return j.result;
}

const cents = (v: unknown) => (v === undefined || v === null || v === "" ? undefined : Math.round(Number(v) * 100));
const offer = (d: any): Offer => ({
  name: String(d.name), available: !!d.registrable, premium: d.tier === "premium",
  // Only dollar prices can be compared with ours; anything else is treated as not on sale here.
  ...(d.pricing?.currency === "USD" ? { costCents: cents(d.pricing.registration_cost), renewalCents: cents(d.pricing.renewal_cost) } : {}),
});
const STATES: Record<string, RegistrationState> = { succeeded: "done", in_progress: "working", failed: "failed", blocked: "failed", action_required: "attention" };

const cloudflare: Registrar = {
  id: "cloudflare",
  suggest: async (env, words) => ((await cf(env, "GET", `/accounts/${env.CF_ACCOUNT_ID}/registrar/domain-search?q=${encodeURIComponent(words)}&limit=10`)).domains ?? []).map(offer),
  check: async (env, names) => ((await cf(env, "POST", `/accounts/${env.CF_ACCOUNT_ID}/registrar/domain-check`, { domains: names.slice(0, 20) })).domains ?? []).map(offer),
  async register(env, name, c) {
    const r = await cf(env, "POST", `/accounts/${env.CF_ACCOUNT_ID}/registrar/registrations`, {
      domain_name: name,
      contacts: { registrant: { email: c.email, phone: c.phone, postal_info: { name: c.name, ...(c.organization ? { organization: c.organization } : {}), address: { street: c.address, city: c.city, state: c.region, postal_code: c.postcode, country_code: c.country } } } },
    });
    return STATES[r?.state] ?? "working";
  },
  async status(env, name) {
    try { return STATES[(await cf(env, "GET", `/accounts/${env.CF_ACCOUNT_ID}/registrar/registrations/${name}/registration-status`))?.state] ?? "working"; }
    catch (e) { if ((e as { status?: number }).status === 404) return "none"; throw e; }
  },
};

const sandbox: Registrar = {
  id: "sandbox",
  suggest: async (env, words) => { const w = words.toLowerCase().replace(/[^a-z0-9]+/g, ""); return sandbox.check(env, [`${w}.com`, `${w}.net`, `${w}shop.com`]); },
  check: async (_env, names) => names.map((name) => ({ name, available: !name.startsWith("taken"), costCents: 1046, renewalCents: 1046 })),
  register: async () => "done",
  status: async (env, name) => ((await env.DB.prepare("SELECT expires_at FROM domains WHERE hostname = ?").bind(name).first<{ expires_at: number | null }>())?.expires_at ? "done" : "none"),
};

export function registrar(env: AppEnv): Registrar | null {
  // Names cost real money, so they are only sold for real payments.
  if (env.DOMAIN_REGISTRAR === "cloudflare") return env.CF_API_TOKEN && env.CF_ACCOUNT_ID && paymentsMode(env) === "live" ? cloudflare : null;
  if (env.DOMAIN_REGISTRAR === "sandbox") return sandboxOn(env) ? sandbox : null;
  return null;
}
