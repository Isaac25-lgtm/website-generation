import type { AppEnv } from "../env";
import { HttpError, now } from "../env";
import { nextPeriod, type HostingRow } from "../../shared/hosting";
import type { SiteType } from "../../shared/pricing";
import { audit } from "./auth";
import { b64, fromB64, newId } from "./crypto";
import { paymentsMode } from "./dodo";
import { domainPaid, domainRefunded, domainRenewed } from "./domains";
import { notifyOnce } from "./notices";
import { providerById, serviceProvider, type PaymentCheck } from "./services";

// Orders for the subscription and for domain names. The benefit (more hosting, a domain) is given in the same
// transaction that marks the order applied, so it happens exactly once whatever the provider repeats.

export interface ServiceOrder {
  id: string; kind: "hosting" | "domain_registration" | "domain_renewal"; project_id: string; user_id: string; domain_id: string | null;
  months: number; amount_cents: number; charge_currency: string; charge_minor: number; provider: string; mode: string;
  provider_ref: string | null; status: string; auto: number; applied_at: number | null; period_start: number | null; period_end: number | null; created_at: number;
}

export async function settings(env: AppEnv, keys: string[]): Promise<Record<string, string>> {
  const r = await env.DB.prepare(`SELECT key, value FROM system_settings WHERE key IN (${keys.map(() => "?").join(",")})`).bind(...keys).all<{ key: string; value: string }>();
  return Object.fromEntries(r.results.map((x) => [x.key, x.value]));
}

/** SQL: this project's subscription has lapsed (only while charging is switched on). Needs the alias `p`. */
export const PAUSED = `EXISTS (SELECT 1 FROM site_hosting sh, system_settings ss WHERE sh.project_id = p.id AND sh.state = 'paused' AND ss.key = 'hosting_fee_status' AND ss.value = 'active')`;

/** When charging was switched on, or null while hosting is only announced. */
export async function hostingActiveFrom(env: AppEnv): Promise<number | null> {
  const s = await settings(env, ["hosting_fee_status", "hosting_active_from"]);
  return s.hosting_fee_status === "active" ? Number(s.hosting_active_from) || null : null;
}

/** USD, or Ugandan shillings at the rate an admin set (needed for mobile money). */
export async function chargeAmount(env: AppEnv, cents: number, currency: string): Promise<number> {
  if (currency === "USD") return cents;
  const rate = Number((await settings(env, ["ugx_per_usd"])).ugx_per_usd);
  if (currency !== "UGX" || !(rate > 1000 && rate < 20000)) throw new HttpError(400, "That currency isn't available. Please pay in US dollars.", "currency");
  return Math.ceil((cents / 100) * rate / 100) * 100;
}

export interface NewOrder {
  kind: ServiceOrder["kind"]; projectId: string; userId: string; email: string; name: string; domainId?: string; months: number; cents: number;
  currency: string; description: string; returnUrl: string; siteUrl: string; card?: string; dedupeKey?: string;
}

export async function createOrder(env: AppEnv, o: NewOrder): Promise<{ id: string; redirectUrl: string | null } | null> {
  const provider = serviceProvider(env);
  if (!provider) throw new HttpError(503, "This payment isn't available yet. Nothing has been charged.", "payments_unavailable");
  if (!provider.currencies.includes(o.currency)) throw new HttpError(400, "That currency isn't available. Please pay in US dollars.", "currency");
  const id = newId("svc"), t = now(), minor = await chargeAmount(env, o.cents, o.currency);
  const ins = await env.DB.prepare(`INSERT INTO service_orders (id, kind, project_id, user_id, domain_id, months, amount_cents, charge_currency, charge_minor, provider, mode, auto, dedupe_key, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, ?) ON CONFLICT(dedupe_key) DO NOTHING`)
    .bind(id, o.kind, o.projectId, o.userId, o.domainId ?? null, o.months, o.cents, o.currency, minor, provider.id, paymentsMode(env), o.card ? 1 : 0, o.dedupeKey ?? null, t, t).run();
  if (!ins.meta.changes) return null; // this renewal attempt was already made
  const req = { reference: id, description: o.description, currency: o.currency, amountMinor: minor, email: o.email, name: o.name, returnUrl: `${o.returnUrl}${o.returnUrl.includes("?") ? "&" : "?"}order=${id}`, siteUrl: o.siteUrl };
  try {
    if (o.card) {
      await env.DB.prepare("UPDATE service_orders SET status = 'redirected', updated_at = ? WHERE id = ?").bind(now(), id).run();
      await provider.chargeCard!(env, { ...req, token: o.card });
      return { id, redirectUrl: null };
    }
    const r = await provider.create(env, req);
    await env.DB.prepare("UPDATE service_orders SET status = 'redirected', provider_ref = ?, updated_at = ? WHERE id = ?").bind(r.providerRef, now(), id).run();
    return { id, redirectUrl: r.redirectUrl };
  } catch (e) {
    console.log("service order error", id, (e as Error).message);
    // A card charge whose answer was lost may still have gone through: leave it open to be looked up, not repeated.
    if (o.card) return { id, redirectUrl: null };
    await env.DB.prepare("UPDATE service_orders SET status = 'failed', updated_at = ? WHERE id = ?").bind(now(), id).run();
    throw new HttpError(502, "The payment company couldn't start this payment. Nothing has been charged. Please try again shortly.", "provider_error");
  }
}

export async function applyOrder(env: AppEnv, id: string): Promise<"paid" | "pending" | "failed" | "review" | "refunded" | "unknown"> {
  const o = await env.DB.prepare("SELECT * FROM service_orders WHERE id = ?").bind(id).first<ServiceOrder>();
  if (!o || o.mode !== paymentsMode(env)) return "unknown";
  const provider = providerById(env, o.provider);
  if (!provider) return "unknown";
  const c = await provider.check(env, o.id, o.provider_ref);
  const t = now();
  if (c.state === "pending") return "pending";
  if (c.state === "failed") {
    await env.DB.prepare("UPDATE service_orders SET status = 'failed', updated_at = ? WHERE id = ? AND applied_at IS NULL").bind(t, id).run();
    return "failed";
  }
  if (c.state === "refunded") return refunded(env, o, t);
  if (c.reference !== o.id || c.currency !== o.charge_currency || c.amountMinor !== o.charge_minor) {
    const why = `Paid ${c.amountMinor} ${c.currency} for ${c.reference || "no reference"}, expected ${o.charge_minor} ${o.charge_currency}`;
    const r = await env.DB.prepare("UPDATE service_orders SET status = 'review', review_reason = ?, updated_at = ? WHERE id = ? AND applied_at IS NULL AND status != 'review'").bind(why, t, id).run();
    if (r.meta.changes) await audit(env, null, "services.amount_mismatch", "service_order", id, { why });
    return "review";
  }
  if (o.applied_at) return o.status === "refunded" || o.status === "review" ? o.status : "paid";
  if (o.kind === "hosting") await applyHosting(env, o, c);
  else {
    // A payment can arrive after the name was let go, or twice for one renewal. That money bought nothing yet,
    // so a person must refund it or sort it out; it is never recorded as simply paid.
    const wanted = o.kind === "domain_registration" ? "stage = 'pay'" : "stage != 'renew'";
    const [r] = await env.DB.batch([
      env.DB.prepare(`UPDATE service_orders SET status = CASE WHEN EXISTS (SELECT 1 FROM domains WHERE id = ?1 AND ${wanted}) THEN 'paid' ELSE 'review' END,
          review_reason = CASE WHEN EXISTS (SELECT 1 FROM domains WHERE id = ?1 AND ${wanted}) THEN NULL ELSE ?2 END, applied_at = ?3, provider_payment_id = ?4, updated_at = ?3 WHERE id = ?5 AND applied_at IS NULL`)
        .bind(o.domain_id, o.kind === "domain_registration" ? "Paid after the name was no longer held for them. Refund, or help them choose another." : "This renewal was already paid. Refund this one.", t, c.paymentId, id),
      o.kind === "domain_registration" ? domainPaid(env, o.domain_id!, t, id) : domainRenewed(env, o.domain_id!, t, id),
    ]);
    const after = await env.DB.prepare("SELECT status FROM service_orders WHERE id = ?").bind(id).first<{ status: string }>();
    if (r.meta.changes) await audit(env, o.user_id, after?.status === "review" ? "services.paid_for_nothing" : "services.paid", "domain", o.domain_id!, { order: id, kind: o.kind });
    if (after?.status === "review") return "review";
  }
  await receipt(env, o);
  return "paid";
}

async function applyHosting(env: AppEnv, o: ServiceOrder, c: PaymentCheck): Promise<void> {
  const activeFrom = await hostingActiveFrom(env);
  for (let i = 0; i < 5; i++) {
    const h = await env.DB.prepare("SELECT started_at, included_until, paid_through FROM site_hosting WHERE project_id = ?").bind(o.project_id).first<HostingRow>();
    if (!h) throw new Error(`No hosting record for ${o.project_id}`);
    const t = now(), p = nextPeriod(h, o.months, t, activeFrom);
    // Both writes or neither, and only if nobody extended this site since we read it.
    const [, done] = await env.DB.batch([
      env.DB.prepare("UPDATE site_hosting SET paid_through = ?, state = 'paid', updated_at = ? WHERE project_id = ? AND paid_through IS ? AND EXISTS (SELECT 1 FROM service_orders WHERE id = ? AND applied_at IS NULL)")
        .bind(p.end, t, o.project_id, h.paid_through, o.id),
      env.DB.prepare("UPDATE service_orders SET status = 'paid', applied_at = ?, provider_payment_id = ?, period_start = ?, period_end = ?, updated_at = ? WHERE id = ? AND applied_at IS NULL AND changes() = 1")
        .bind(t, c.paymentId, p.start, p.end, t, o.id),
    ]);
    if (done.meta.changes) {
      await saveCard(env, o, c);
      await audit(env, o.user_id, "services.paid", "project", o.project_id, { order: o.id, kind: "hosting", until: p.end });
      return;
    }
    const again = await env.DB.prepare("SELECT applied_at FROM service_orders WHERE id = ?").bind(o.id).first<{ applied_at: number | null }>();
    if (again?.applied_at) return;
  }
  throw new Error("Hosting record kept changing; will retry");
}

async function refunded(env: AppEnv, o: ServiceOrder, t: number): Promise<"refunded"> {
  const r = await env.DB.prepare("UPDATE service_orders SET status = 'refunded', applied_at = COALESCE(applied_at, ?), updated_at = ? WHERE id = ? AND status != 'refunded'").bind(t, t, o.id).run();
  if (!r.meta.changes) return "refunded";
  if (o.kind === "hosting" && o.applied_at) {
    // Take back only this order's time, keeping any other period the customer paid for.
    await env.DB.prepare("UPDATE site_hosting SET paid_through = CASE WHEN paid_through = ?1 THEN ?2 ELSE paid_through - (?1 - ?2) END, updated_at = ?3 WHERE project_id = ?4 AND paid_through IS NOT NULL")
      .bind(o.period_end, o.period_start, t, o.project_id).run();
  }
  if (o.kind !== "hosting" && o.status !== "review") await domainRefunded(env, o.domain_id!, t);
  await audit(env, null, "services.refunded", "service_order", o.id, { kind: o.kind });
  return "refunded";
}

async function receipt(env: AppEnv, o: ServiceOrder): Promise<void> {
  const u = await env.DB.prepare("SELECT u.email, p.name FROM users u, projects p WHERE u.id = ? AND p.id = ?").bind(o.user_id, o.project_id).first<{ email: string; name: string }>();
  if (!u) return;
  const what = o.kind === "hosting" ? `your ImprintSites subscription (${o.months} month${o.months === 1 ? "" : "s"}, hosting included)` : o.kind === "domain_registration" ? "your new domain name (first year)" : "your domain name renewal (one year)";
  await notifyOnce(env, `receipt:${o.id}`, { to: u.email, subject: "Payment received", text: `Thank you. We received $${(o.amount_cents / 100).toFixed(2)} for ${what}, for "${u.name}".\n\nReference: ${o.id}\n` });
}

// ── Saved cards: encrypted, and only kept while the customer wants automatic renewal ──
async function key(env: AppEnv): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`saved-card:${env.SESSION_SECRET}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function saveCard(env: AppEnv, o: ServiceOrder, c: PaymentCheck): Promise<void> {
  if (!c.card || !env.SESSION_SECRET) return;
  const h = await env.DB.prepare("SELECT auto_renew FROM site_hosting WHERE project_id = ?").bind(o.project_id).first<{ auto_renew: number }>();
  if (!h?.auto_renew) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(env), new TextEncoder().encode(c.card.token)));
  await env.DB.prepare(`INSERT INTO saved_cards (user_id, provider, token_enc, email, last4, expiry, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, provider) DO UPDATE SET token_enc = excluded.token_enc, email = excluded.email, last4 = excluded.last4, expiry = excluded.expiry, updated_at = excluded.updated_at`)
    .bind(o.user_id, o.provider, `${b64(iv)}.${b64(enc)}`, c.card.email, c.card.last4 ?? null, c.card.expiry ?? null, now()).run();
}
export async function cardToken(env: AppEnv, userId: string, provider: string): Promise<{ token: string; email: string } | null> {
  const r = await env.DB.prepare("SELECT token_enc, email FROM saved_cards WHERE user_id = ? AND provider = ?").bind(userId, provider).first<{ token_enc: string; email: string }>();
  if (!r) return null;
  const [iv, data] = r.token_enc.split(".").map((x) => fromB64(x));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource }, await key(env), data as BufferSource).catch(() => null);
  return plain ? { token: new TextDecoder().decode(plain), email: r.email } : null;
}

/** Look up payments whose result never reached us, and close those abandoned at the payment page. */
export async function reconcileOrders(env: AppEnv, limit = 25): Promise<void> {
  const t = now();
  const open = await env.DB.prepare("SELECT id, created_at FROM service_orders WHERE status = 'redirected' AND mode = ? AND created_at < ? ORDER BY updated_at LIMIT ?").bind(paymentsMode(env), t - 3 * 60_000, limit).all<{ id: string; created_at: number }>();
  for (const o of open.results) {
    try {
      const r = await applyOrder(env, o.id);
      if (r === "pending" && t - o.created_at > 3 * 86400_000) await env.DB.prepare("UPDATE service_orders SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'redirected'").bind(now(), o.id).run();
    } catch (e) { console.log("order reconcile error", o.id, (e as Error).message); }
    await env.DB.prepare("UPDATE service_orders SET updated_at = ? WHERE id = ? AND status = 'redirected'").bind(now(), o.id).run();
  }
}

export type HostingAmounts = Partial<Record<SiteType, string>>;
