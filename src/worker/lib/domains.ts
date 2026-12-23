import type { AppEnv } from "../env";
import { HttpError, now } from "../env";
import { addMonths, DAY, DOMAIN_GRACE_DAYS } from "../../shared/hosting";
import { audit } from "./auth";
import { newId } from "./crypto";
import { paymentsMode } from "./dodo";
import { notifyOnce, notifyWhileTrue } from "./notices";
import { eachPage } from "./pages";
import { cf, registrar, type Contact } from "./registrar";
import { sandboxOn } from "./services";

// Customers' own addresses. Two ways in:
//  owned:     the customer adds ONE record (a CNAME) where they bought the name. Its value is unique to their
//             site, so the record itself proves the name is theirs and which site it belongs to.
//  purchased: we register the name for them after payment and connect it; they do nothing.
// Every step is safe to repeat, and runs from the scheduled job until the address is live.

export interface DomainRow {
  id: string; project_id: string; hostname: string; status: string; source: "owned" | "purchased"; stage: string | null; target: string | null;
  contact_json: string | null; price_cents: number | null; cost_cents: number | null; renewal_cents: number | null; expires_at: number | null;
  mode: string | null; registrar: string | null; hold_reason: string | null; external_id: string | null; zone_id: string | null; last_error: string | null; checked_at: number | null; fail_count: number; lost_at: number | null; created_at: number;
}

export const HOSTNAME = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const TWO_PART = /\.(?:co|or|ac|go|ne|com|org|net|sc|web|biz)\.[a-z]{2}$/;
/** jinjacakes.com and jinjacakes.co.ug are bare names; www.jinjacakes.com is not. */
export const isBareName = (host: string) => host.split(".").length === (TWO_PART.test(host) ? 3 : 2);

export const connectAvailable = (env: AppEnv) => !!env.DOMAIN_TARGET && ((!!env.CF_API_TOKEN && !!env.CF_ZONE_ID) || sandboxOn(env));

/** Hosts that serve the builder itself. Everything else is a customer's address. */
export function isPlatformHost(env: AppEnv, host: string): boolean {
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".workers.dev")) return true;
  const own = [env.PUBLIC_BASE_URL ? new URL(env.PUBLIC_BASE_URL).hostname : "", ...(env.PLATFORM_HOSTS ?? "").split(",").map((h) => h.trim())];
  return own.includes(host);
}

export async function siteForHost(env: AppEnv, host: string): Promise<{ project_id: string } | null> {
  const bare = host.replace(/^www\./, "");
  // A name we registered answers with and without www; a connected one only at the exact address. A registered name that
  // wasn't renewed goes on answering for the days it can still be saved, then stops until it is.
  return env.DB.prepare(`SELECT project_id FROM domains WHERE status = 'active' AND (hostname = ?1 OR (hostname = ?2 AND source = 'purchased'))
    AND (source = 'owned' OR (mode = ?3 AND expires_at > ?4)) ORDER BY hostname = ?1 DESC LIMIT 1`).bind(host, bare, paymentsMode(env), now() - DOMAIN_GRACE_DAYS * DAY).first<{ project_id: string }>();
}
/**
 * Where the free address forwards visitors to. Only somewhere we are sure is still the customer's: an address that
 * failed its last check, or a bought name past its expiry, could now belong to anyone. The free address shows the site itself then.
 */
export async function primaryDomain(env: AppEnv, projectId: string): Promise<string | null> {
  const r = await env.DB.prepare("SELECT hostname, source FROM domains WHERE project_id = ? AND status = 'active' AND fail_count = 0 AND (source = 'owned' OR (mode = ? AND expires_at > ?)) ORDER BY source = 'purchased' DESC, created_at LIMIT 1").bind(projectId, paymentsMode(env), now()).first<{ hostname: string; source: string }>();
  return r ? (r.source === "purchased" ? `www.${r.hostname}` : r.hostname) : null;
}

const UNPROVEN_FOR = 7 * DAY;

export async function connectDomain(env: AppEnv, projectId: string, hostname: string): Promise<DomainRow> {
  if (!connectAvailable(env)) throw new HttpError(503, "Connecting your own address isn't available yet.", "not_available");
  const own = env.DOMAIN_TARGET!.split(".").slice(-2).join(".");
  if (isPlatformHost(env, hostname) || hostname === own || hostname.endsWith(`.${own}`)) throw new HttpError(400, "That address belongs to ImprintSites. Enter your own.");
  const t = now(), id = newId("dom"), target = `${id.replace("_", "-")}.${env.DOMAIN_TARGET}`;
  // Someone who typed a name but never proved it can't keep the real owner out.
  await env.DB.prepare("DELETE FROM domains WHERE hostname = ? AND source = 'owned' AND status != 'active' AND (status = 'not_available' OR project_id = ? OR created_at < ?)").bind(hostname, projectId, t - UNPROVEN_FOR).run();
  const ins = await env.DB.prepare("INSERT INTO domains (id, project_id, hostname, kind, status, source, target, created_at, updated_at) VALUES (?, ?, ?, 'custom', 'pending_dns', 'owned', ?, ?, ?) ON CONFLICT(hostname) DO NOTHING").bind(id, projectId, hostname, target, t, t).run();
  if (!ins.meta.changes) throw new HttpError(409, "That address is already connected to a site. If it's yours, contact support and we'll sort it out.", "taken");
  return (await getDomain(env, projectId, id))!;
}

export const getDomain = (env: AppEnv, projectId: string, id: string) => env.DB.prepare("SELECT * FROM domains WHERE id = ? AND project_id = ?").bind(id, projectId).first<DomainRow>();

async function set(env: AppEnv, id: string, x: Partial<DomainRow>): Promise<void> {
  const keys = Object.keys(x) as (keyof DomainRow)[];
  await env.DB.prepare(`UPDATE domains SET ${keys.map((k) => `${k} = ?`).join(", ")}, checked_at = ?, updated_at = ? WHERE id = ?`).bind(...keys.map((k) => x[k] ?? null), now(), now(), id).run();
}

/** What the name's CNAME record says right now, from public DNS. */
export async function lookupCname(host: string): Promise<string[]> {
  const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=CNAME`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`DNS lookup failed with HTTP ${r.status}`);
  const j = (await r.json()) as { Status?: number; Answer?: { type: number; data: string }[] };
  // 0 is an answer and 3 means "no such name". Anything else is the name's DNS having trouble, which proves nothing.
  if (j.Status !== undefined && j.Status !== 0 && j.Status !== 3) throw new Error(`DNS lookup of ${host} is failing (${j.Status})`);
  return (j.Answer ?? []).filter((a) => a.type === 5).map((a) => a.data.toLowerCase().replace(/\.$/, ""));
}

/** Move a connected address one step on: record found → certificate requested → live. */
export async function advanceOwned(env: AppEnv, d: DomainRow): Promise<DomainRow> {
  const found = await lookupCname(d.hostname);
  if (!found.includes(d.target!)) {
    await set(env, d.id, { last_error: found.length ? `The record points to ${found[0]} instead.` : "We can't see the record yet. New records can take up to an hour to appear." });
    return { ...d, ...(await getDomain(env, d.project_id, d.id))! };
  }
  if (sandboxOn(env)) { await set(env, d.id, LIVE); return (await getDomain(env, d.project_id, d.id))!; }
  if (!d.external_id) {
    const h = await cf(env, "POST", `/zones/${env.CF_ZONE_ID}/custom_hostnames`, { hostname: d.hostname, ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } } }).catch(async (e) => {
      // Asked before and lost the answer: use the one that exists.
      const list = await cf(env, "GET", `/zones/${env.CF_ZONE_ID}/custom_hostnames?hostname=${encodeURIComponent(d.hostname)}`);
      if (list?.[0]) return list[0];
      throw e;
    });
    await set(env, d.id, { external_id: h.id, status: "pending_tls", last_error: null });
    return (await getDomain(env, d.project_id, d.id))!;
  }
  const h = await cf(env, "GET", `/zones/${env.CF_ZONE_ID}/custom_hostnames/${d.external_id}`).catch((e) => { if (e.status === 404) return null; throw e; });
  // Removed at Cloudflare since: ask for it again on the next run.
  if (!h) { await set(env, d.id, { external_id: null, status: "pending_dns" }); return (await getDomain(env, d.project_id, d.id))!; }
  const live = h.status === "active" && h.ssl?.status === "active";
  await set(env, d.id, live ? LIVE : { status: "pending_tls", last_error: h.ssl?.validation_errors?.[0]?.message ?? null });
  return (await getDomain(env, d.project_id, d.id))!;
}

const LIVE = { status: "active", last_error: null, fail_count: 0, lost_at: null } as const;
/** This many bad answers in a row, hours apart, mean an address is gone for good and not just being edited. */
const LOST_AFTER = 3;

/** Is a live address still pointing at this site? Throws when we can't tell. */
async function problemWith(env: AppEnv, d: DomainRow): Promise<string | null> {
  if (d.source === "owned") {
    const found = await lookupCname(d.hostname);
    if (!found.includes(d.target!)) return found.length ? `The record now points to ${found[0]}.` : "The record that connects this address is gone.";
    if (sandboxOn(env) || !d.external_id) return null;
    const h = await cf(env, "GET", `/zones/${env.CF_ZONE_ID}/custom_hostnames/${d.external_id}`).catch((e) => { if (e.status === 404) return null; throw e; });
    return h?.status === "active" ? null : "The connection for this address has stopped working.";
  }
  if (sandboxOn(env) || !d.zone_id) return null;
  const z = await cf(env, "GET", `/zones/${d.zone_id}`).catch((e) => { if (e.status === 404 || e.status === 403) return null; throw e; });
  return z && !["moved", "deleted", "deactivated"].includes(z.status) ? null : "The name is no longer in our Cloudflare account.";
}

/**
 * Check an address that is already live. The first bad answer stops visitors being forwarded to it. After a few in a
 * row a connected address has to be proved again, like a new one; a bought name is a person's job.
 */
export async function recheckDomain(env: AppEnv, d: DomainRow): Promise<void> {
  const problem = await problemWith(env, d), t = now();
  if (!problem) { await env.DB.prepare("UPDATE domains SET fail_count = 0, last_error = CASE WHEN fail_count > 0 THEN NULL ELSE last_error END, checked_at = ? WHERE id = ? AND status = 'active'").bind(t, d.id).run(); return; }
  const n = d.fail_count + 1, lost = n >= LOST_AFTER;
  const r = await env.DB.prepare(`UPDATE domains SET fail_count = ?, last_error = ?, checked_at = ?, updated_at = ?${lost && d.source === "owned" ? ", status = 'pending_dns', lost_at = " + t : ""} WHERE id = ? AND status = 'active' AND fail_count = ?`)
    .bind(lost && d.source === "owned" ? 0 : n, lost && d.source === "purchased" ? "Needs a person" : problem, t, t, d.id, d.fail_count).run();
  if (!r.meta.changes || n !== LOST_AFTER) return;
  await audit(env, null, "domain.lost", "domain", d.id, { hostname: d.hostname, problem });
  if (d.source !== "owned") return;
  const u = await env.DB.prepare("SELECT u.email FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.id = ?").bind(d.project_id).first<{ email: string }>();
  if (u) await notifyOnce(env, `domain-lost:${d.id}:${t}`, { to: u.email, subject: `${d.hostname} is no longer connected to your website`, text: `${problem} Your website is still online at its free address.\n\nTo use ${d.hostname} again, open your site's Publish page and add the record shown there. We'll reconnect it by ourselves.\n` });
}

export async function removeDomain(env: AppEnv, d: DomainRow): Promise<void> {
  if (d.source === "purchased") throw new HttpError(400, "This name is registered to you. Contact support to move it to another company.");
  if (d.external_id && !sandboxOn(env)) await cf(env, "DELETE", `/zones/${env.CF_ZONE_ID}/custom_hostnames/${d.external_id}`).catch((e) => { if (e.status !== 404) throw e; });
  await env.DB.prepare("DELETE FROM domains WHERE id = ?").bind(d.id).run();
}

// ───── Buying a name ─────

/**
 * Hold the name for this site while the customer pays. Nothing is registered before payment is confirmed. Asking again
 * for a name already on hold keeps the same hold, so its unfinished payment is continued instead of a second one started.
 */
export async function startPurchase(env: AppEnv, a: { projectId: string; name: string; contact: Contact; costCents: number; priceCents: number; renewalCents: number }): Promise<string> {
  const t = now(), id = newId("dom"), mode = paymentsMode(env), reg = registrar(env)!.id;
  // Any earlier payment page keeps its own price: domainPaid puts back what was really paid.
  const reuse = async () => (await env.DB.prepare("UPDATE domains SET contact_json = ?, cost_cents = ?, price_cents = ?, renewal_cents = ?, updated_at = ? WHERE hostname = ? AND project_id = ? AND source = 'purchased' AND stage = 'pay' AND mode = ? AND registrar = ? RETURNING id")
    .bind(JSON.stringify(a.contact), a.costCents, a.priceCents, a.renewalCents, t, a.name, a.projectId, mode, reg).first<{ id: string }>())?.id;
  const held = await reuse();
  if (held) return held;
  // A name that expired well over a month ago and is for sale again is nobody's.
  await env.DB.prepare(`DELETE FROM domains WHERE hostname = ? AND ((status != 'active' AND (
      (source = 'owned' AND (status = 'not_available' OR project_id = ? OR created_at < ?)) OR (source = 'purchased' AND stage = 'pay' AND (project_id = ? OR updated_at < ?)))) OR (source = 'purchased' AND stage != 'renew' AND expires_at < ?))`)
    .bind(a.name, a.projectId, t - UNPROVEN_FOR, a.projectId, t - 3600_000, t - 45 * DAY).run();
  const ins = await env.DB.prepare(`INSERT INTO domains (id, project_id, hostname, kind, status, source, stage, mode, registrar, contact_json, cost_cents, price_cents, renewal_cents, created_at, updated_at)
    VALUES (?, ?, ?, 'custom', 'requested', 'purchased', 'pay', ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(hostname) DO NOTHING`)
    .bind(id, a.projectId, a.name, mode, reg, JSON.stringify(a.contact), a.costCents, a.priceCents, a.renewalCents, t, t).run();
  if (!ins.meta.changes) {
    const mine = await reuse(); // their other window was a moment faster
    if (mine) return mine;
    throw new HttpError(409, "Someone else is buying that name right now. Try another, or check again in an hour.", "taken");
  }
  return id;
}

// Statements used by lib/orders inside the payment's own transaction.
const PAID_NOW = "AND EXISTS (SELECT 1 FROM service_orders WHERE id = ? AND status = 'paid' AND applied_at = ?)";
export const domainPaid = (env: AppEnv, id: string, t: number, order: string) => env.DB.prepare(`UPDATE domains SET stage = 'register', price_cents = (SELECT amount_cents FROM service_orders WHERE id = ?), updated_at = ? WHERE id = ? AND stage = 'pay' ${PAID_NOW}`).bind(order, t, id, order, t);
export const domainRenewed = (env: AppEnv, id: string, t: number, order: string) => env.DB.prepare(`UPDATE domains SET stage = 'renew', updated_at = ? WHERE id = ? AND stage != 'renew' ${PAID_NOW}`).bind(t, id, order, t);
/**
 * Not bought yet: stop. Once the registry has been asked, the name can't be handed back, so a person decides what happens
 * to it. That hold stays on the name, whatever the registry answers later, until the person lifts it.
 */
export const domainRefunded = (env: AppEnv, id: string, t: number, order: string) =>
  env.DB.prepare(`UPDATE domains SET status = CASE WHEN stage IN ('pay','register') THEN 'failed' ELSE status END, last_error = CASE WHEN stage = 'renew' THEN 'Payment refunded: check with the customer before renewing' ELSE 'Payment refunded' END,
    hold_reason = CASE WHEN stage IN ('pay','register') THEN hold_reason ELSE 'The payment for this was refunded. Decide what happens to the name.' END,
    stage = CASE WHEN stage IN ('pay','register') THEN 'failed' ELSE stage END, updated_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM service_orders WHERE id = ? AND status = 'refunded' AND updated_at = ?)`).bind(t, id, order, t);

/** SQL: this name's own payment, made in this mode, still stands: not refunded, no refund under way, not in dispute. The mode is bound. */
const PAID_AND_KEPT = `EXISTS (SELECT 1 FROM service_orders o WHERE o.domain_id = domains.id AND o.kind = 'domain_registration' AND o.status = 'paid' AND o.mode = ?
  AND NOT EXISTS (SELECT 1 FROM service_refunds r WHERE r.provider = o.provider AND r.mode = o.mode AND r.payment_id = o.provider_payment_id AND r.state != 'failed')
  AND NOT EXISTS (SELECT 1 FROM service_disputes s WHERE s.order_id = o.id AND s.resolved_at IS NULL))`;

async function fail(env: AppEnv, d: DomainRow, why: string): Promise<void> {
  const r = await env.DB.prepare("UPDATE domains SET stage = 'failed', status = 'failed', last_error = ?, checked_at = ?, updated_at = ? WHERE id = ? AND stage = ?").bind(why, now(), now(), d.id, d.stage).run();
  if (!r.meta.changes) return; // it has moved on since we read it
  await audit(env, null, "domain.purchase_failed", "domain", d.id, { hostname: d.hostname, why });
}

/** Register → set up → live. Registration costs money, so it is asked for once and then only looked up. */
export async function advancePurchase(env: AppEnv, d: DomainRow): Promise<void> {
  const reg = registrar(env);
  if (!reg) throw new Error("No registrar configured");
  // A name ordered with test money, or from another registrar, is never passed on to this one.
  if (d.mode !== paymentsMode(env) || d.registrar !== reg.id) throw new Error(`Ordered in ${d.mode} mode from ${d.registrar}; not touched`);
  if (d.stage === "register") {
    const [o] = await reg.check(env, [d.hostname]);
    if (!o?.available) return fail(env, d, "The name was taken before it could be registered.");
    if ((o.costCents ?? Infinity) > d.price_cents!) return fail(env, d, "The registry's price went up above what was paid.");
    // The point of no return. Checked and claimed in one step: a refund that came in while we were asking stops it here.
    // If we crash after this, the next run looks the registration up instead of repeating it.
    const claim = await env.DB.prepare(`UPDATE domains SET stage = 'registering', updated_at = ? WHERE id = ? AND stage = 'register' AND ${PAID_AND_KEPT}`).bind(now(), d.id, d.mode).run();
    if (!claim.meta.changes) {
      if (await env.DB.prepare("SELECT 1 FROM service_orders o WHERE o.domain_id = ? AND o.kind = 'domain_registration' AND o.status = 'refunded' AND NOT EXISTS (SELECT 1 FROM service_orders k WHERE k.domain_id = o.domain_id AND k.kind = o.kind AND k.status = 'paid')").bind(d.id).first()) return fail(env, d, "Payment refunded");
      const held = await env.DB.prepare("UPDATE domains SET hold_reason = 'Not registered: its payment is being refunded or disputed, or can''t be found.', checked_at = ?, updated_at = ? WHERE id = ? AND stage = 'register' AND hold_reason IS NULL").bind(now(), now(), d.id).run();
      if (held.meta.changes) await audit(env, null, "domain.needs_attention", "domain", d.id, { hostname: d.hostname, state: "payment" });
      return;
    }
    d = { ...d, stage: "registering" };
    const state = await reg.register(env, d.hostname, JSON.parse(d.contact_json!) as Contact);
    if (state === "done") await registered(env, d);
    else if (state === "failed") await fail(env, d, "The registry refused the registration.");
    return;
  }
  if (d.stage === "registering") {
    const state = await reg.status(env, d.hostname);
    if (state === "done") await registered(env, d);
    else if (state === "failed") await fail(env, d, "The registry refused the registration.");
    else if (state === "none" || state === "attention") {
      // Never retried automatically: a person checks whether it was bought before anything is paid again.
      if (d.last_error !== "Needs a person") await audit(env, null, "domain.needs_attention", "domain", d.id, { hostname: d.hostname, state });
      await set(env, d.id, { last_error: "Needs a person" });
    } else await set(env, d.id, { last_error: null });
    return;
  }
  if (d.stage === "attach") {
    if (!sandboxOn(env)) {
      let zone = d.zone_id;
      if (!zone) {
        const found = await cf(env, "GET", `/zones?name=${encodeURIComponent(d.hostname)}&account.id=${env.CF_ACCOUNT_ID}`);
        zone = found?.[0]?.id ?? (await cf(env, "POST", "/zones", { name: d.hostname, account: { id: env.CF_ACCOUNT_ID }, type: "full" })).id;
        await set(env, d.id, { zone_id: zone });
      }
      for (const host of [d.hostname, `www.${d.hostname}`]) await cf(env, "PUT", `/accounts/${env.CF_ACCOUNT_ID}/workers/domains`, { hostname: host, service: "imprintsites", zone_id: zone, zone_name: d.hostname, enabled: true, previews_enabled: false });
    }
    await set(env, d.id, { stage: "done", status: "active", last_error: null });
    const u = await env.DB.prepare("SELECT u.email FROM projects p JOIN users u ON u.id = p.owner_id WHERE p.id = ?").bind(d.project_id).first<{ email: string }>();
    if (u) await notifyOnce(env, `domain-live:${d.id}`, { to: u.email, subject: `${d.hostname} is yours`, text: `Your website is now at https://www.${d.hostname}\n\nThe name is registered to you until ${new Date(d.expires_at!).toISOString().slice(0, 10)}. The registry may email you a link to confirm your address: please click it, or the name can be paused.\n` });
  }
}

async function registered(env: AppEnv, d: DomainRow): Promise<void> {
  const r = await env.DB.prepare("UPDATE domains SET stage = 'attach', expires_at = ?, last_error = NULL, checked_at = ?, updated_at = ? WHERE id = ? AND stage = 'registering'").bind(addMonths(now(), 12), now(), now(), d.id).run();
  if (!r.meta.changes) return;
  await audit(env, null, "domain.registered", "domain", d.id, { hostname: d.hostname });
}

export async function domainTick(env: AppEnv, limit = 20): Promise<void> {
  const t = now(), mode = paymentsMode(env), some = Math.ceil(limit / 3);
  // Each kind of work has its own share of every run, longest-waiting first, so a pile of one can't hold up the others.
  const [bought, waiting, live] = await env.DB.batch<DomainRow>([
    // Names on hold for a person are still looked up at the registry, but nothing more is bought or connected for them.
    env.DB.prepare("SELECT * FROM domains WHERE source = 'purchased' AND mode = ? AND (stage = 'registering' OR (stage IN ('register','attach') AND hold_reason IS NULL)) ORDER BY COALESCE(checked_at, 0) LIMIT ?").bind(mode, some),
    env.DB.prepare("SELECT * FROM domains WHERE source = 'owned' AND status IN ('pending_dns','pending_tls') AND COALESCE(lost_at, created_at) > ? ORDER BY COALESCE(checked_at, 0) LIMIT ?").bind(t - 30 * DAY, some),
    env.DB.prepare("SELECT * FROM domains WHERE status = 'active' AND (source = 'owned' OR (stage = 'done' AND mode = ?)) AND COALESCE(checked_at, 0) < CASE WHEN fail_count > 0 THEN ? ELSE ? END ORDER BY COALESCE(checked_at, 0) LIMIT ?").bind(mode, t - 6 * 3600_000, t - DAY, Math.ceil(limit / 2)),
  ]);
  for (const d of [...bought.results, ...waiting.results, ...live.results]) {
    try { if (d.status === "active" && d.stage !== "attach") await recheckDomain(env, d); else if (d.source === "purchased") await advancePurchase(env, d); else if (connectAvailable(env)) await advanceOwned(env, d); }
    catch (e) { console.log("domain step error", d.id, (e as Error).message); await env.DB.prepare("UPDATE domains SET checked_at = ? WHERE id = ?").bind(now(), d.id).run(); }
  }
}

/** Yearly reminders for names we registered. The name is renewed once the customer has paid. */
export async function renewalNotices(env: AppEnv, siteUrl: string, limit = 100): Promise<void> {
  const t = now();
  const load = async (after: string, size: number) => (await env.DB.prepare(`SELECT d.*, u.email FROM domains d JOIN projects p ON p.id = d.project_id JOIN users u ON u.id = p.owner_id
    WHERE d.id > ? AND d.source = 'purchased' AND d.mode = ? AND d.status = 'active' AND d.stage != 'renew' AND d.expires_at < ? AND d.expires_at > ? ORDER BY d.id LIMIT ?`).bind(after, paymentsMode(env), t + 46 * DAY, t - DOMAIN_GRACE_DAYS * DAY, size).all<DomainRow & { email: string }>()).results;
  await eachPage(env, "renewals_cursor", limit, load, async (d) => {
    const left = (d.expires_at! - t) / DAY, step = [1, 7, 14, 30, 45].find((n) => left <= n);
    if (!step || !d.renewal_cents) return;
    const when = new Date(d.expires_at!).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    await notifyWhileTrue(env, `domain:${d.id}:${d.expires_at}:${step}`, { to: d.email, subject: `Renew ${d.hostname} by ${when}`, text: `Your address ${d.hostname} is paid until ${when}. If it isn't renewed, your website and any email on it will stop working, and someone else could take the name.\n\nRenew for $${(d.renewal_cents / 100).toFixed(2)} for one more year:\n${siteUrl}/projects/${d.project_id}/publish\n` });
  });
}
