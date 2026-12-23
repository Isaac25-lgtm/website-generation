import { Hono } from "hono";
import { z } from "zod";
import type { Ctx, HonoEnv } from "../env";
import { HttpError, baseUrl, now } from "../env";
import { coverage, domainPriceCents, TERMS, ugxRate } from "../../shared/hosting";
import { audit, enforceRate, requireUser } from "../lib/auth";
import { newId, timingSafeEqual } from "../lib/crypto";
import { paymentsMode } from "../lib/dodo";
import { advanceOwned, recheckDomain, connectAvailable, connectDomain, domainTick, getDomain, HOSTNAME, isBareName, removeDomain, startPurchase, type DomainRow } from "../lib/domains";
import { monthlyPrice } from "../lib/hosting";
import { CONFIRM_MS, agreedTo, applyOrder, cardToken, chargeAmount, hostingActiveFrom, hostingClaim, hostingRecord, priceChanged, recordDispute, recordRefund, settings, startPayment, stopAutoRenew, type Started } from "../lib/orders";
import { registrar } from "../lib/registrar";
import { providerById, sandboxOn, serviceProvider, setSandbox } from "../lib/services";
import { ownedProject } from "../lib/site";

// The ImprintSites subscription and customers' own addresses.
export const services = new Hono<HonoEnv>();

const Currency = z.enum(["USD", "UGX"]).default("USD");
/** What the page showed the customer. Nothing else is ever charged. */
const Shown = { expectedCents: z.number().int().positive(), expectedMinor: z.number().int().positive().optional() };
/** The amount shown in the currency they pay in. In shillings it must have been shown in shillings. */
const shown = (b: { currency: string; expectedCents: number; expectedMinor?: number }): number => {
  if (b.currency === "USD") return b.expectedCents;
  if (!b.expectedMinor) throw new HttpError(400, "Please refresh the page to see the amount in shillings.", "price_changed");
  return b.expectedMinor;
};

async function hostingView(c: Ctx, projectId: string, type: "personal" | "business" | "ecommerce") {
  const [h, activeFrom, price, s] = await Promise.all([
    hostingRecord(c.env, projectId),
    hostingActiveFrom(c.env), monthlyPrice(c.env, type), settings(c.env, ["ugx_per_usd"]),
  ]);
  const provider = serviceProvider(c.env);
  const [card, confirm] = provider ? await Promise.all([
    c.env.DB.prepare("SELECT last4, expiry, agreed_cents AS agreedCents FROM project_cards WHERE project_id = ? AND provider = ? AND mode = ?").bind(projectId, provider.id, paymentsMode(c.env)).first<{ last4: string | null; expiry: string | null; agreedCents: number | null }>(),
    c.env.DB.prepare("SELECT id, action_url, created_at FROM service_orders WHERE project_id = ? AND mode = ? AND status = 'redirected' AND applied_at IS NULL AND action_url IS NOT NULL ORDER BY created_at DESC LIMIT 1").bind(projectId, paymentsMode(c.env)).first<{ id: string; action_url: string; created_at: number }>(),
  ]) : [null, null];
  return {
    active: !!activeFrom, monthlyCents: price, terms: TERMS, canPay: !!activeFrom && !!provider && !!h,
    currencies: provider ? ["USD", ...(ugxRate(s.ugx_per_usd) ? ["UGX"] : [])] : [], ugxPerUsd: provider ? ugxRate(s.ugx_per_usd) : null, savedCards: !!provider?.savedCards, card,
    // Agreed to a lower price than today's: nothing is charged until they agree to the new one.
    askAgain: !!h?.auto_renew && !!card && price > (card.agreedCents ?? 0),
    // The customer's bank wants them to approve a renewal.
    confirm: confirm ? { order: confirm.id, url: confirm.action_url, otherWayFrom: confirm.created_at + CONFIRM_MS } : null,
    ...(h ? { startedAt: h.started_at, autoRenew: !!h.auto_renew && !!card, ...coverage(h, now(), activeFrom) } : {}),
  };
}

const domainView = (d: DomainRow) => ({
  id: d.id, hostname: d.hostname, source: d.source, status: d.status, stage: d.stage, target: d.target, problem: d.source === "purchased" ? (d.stage === "failed" ? d.last_error : null) : d.last_error,
  expiresAt: d.expires_at, renewalCents: d.renewal_cents, createdAt: d.created_at,
});

services.get("/projects/:id", async (c) => {
  const u = requireUser(c), p = await ownedProject(c, u, c.req.param("id"));
  const [domains, orders] = await Promise.all([
    c.env.DB.prepare("SELECT * FROM domains WHERE project_id = ? ORDER BY created_at DESC").bind(p.id).all<DomainRow>(),
    c.env.DB.prepare("SELECT id, kind, months, amount_cents, charge_currency, charge_minor, status, period_end, created_at FROM service_orders WHERE project_id = ? ORDER BY created_at DESC LIMIT 20").bind(p.id).all(),
  ]);
  return c.json({ hosting: await hostingView(c, p.id, p.site_type), domains: { connect: connectAvailable(c.env), buy: !!registrar(c.env) && !!serviceProvider(c.env), list: domains.results.map(domainView) }, orders: orders.results, mode: paymentsMode(c.env) });
});

// ───── Subscription ─────
services.post("/projects/:id/hosting/pay", async (c) => {
  const u = requireUser(c), p = await ownedProject(c, u, c.req.param("id"));
  const b = z.object({ months: z.union([z.literal(1), z.literal(3), z.literal(12)]), currency: Currency, autoRenew: z.boolean().default(false), ...Shown }).parse(await c.req.json());
  const activeFrom = await hostingActiveFrom(c.env);
  if (!activeFrom) throw new HttpError(400, "There's nothing to pay yet. Hosting isn't being charged.", "not_active");
  const h = await hostingRecord(c.env, p.id);
  if (!h) throw new HttpError(400, "Publish your site first. Your included months start then.");
  await enforceRate(c.env, `svcpay:${u.id}`, 15, 3600);
  // Agreeing to automatic charges is part of this payment and takes effect only when it is paid (lib/orders).
  // Leaving the box empty changes nothing: switching renewal off has its own button.
  const saveCard = b.autoRenew && b.months === 1 && b.currency === "USD" && !!serviceProvider(c.env)?.savedCards;
  const monthly = await monthlyPrice(c.env, p.site_type), cents = monthly * b.months;
  if (cents !== b.expectedCents) throw priceChanged({ monthlyCents: monthly });
  const until = coverage(h, now(), activeFrom).coveredUntil;
  const r = await startPayment(c.env, {
    kind: "hosting", projectId: p.id, userId: u.id, email: u.email, name: u.name || p.name, months: b.months, cents, currency: b.currency, shownMinor: shown(b), saveCard,
    claim: hostingClaim(c.env, p.id, until), coveredUntil: until, onlyIf: { sql: "EXISTS (SELECT 1 FROM site_hosting WHERE project_id = ? AND rev = ?)", args: [p.id, h.rev] },
    description: `ImprintSites subscription, ${b.months} month${b.months === 1 ? "" : "s"}`, returnUrl: `${baseUrl(c)}/projects/${p.id}/publish`, siteUrl: baseUrl(c),
  });
  return c.json(started(r));
});

/** Either a payment page to go to, or an earlier payment that turned out to be paid. */
const started = (r: Started) => (r.paid ? { order: r.id, paid: true } : { checkoutUrl: r.redirectUrl, order: r.id });

services.post("/projects/:id/hosting/auto-renew", async (c) => {
  const u = requireUser(c), p = await ownedProject(c, u, c.req.param("id"));
  const { on, expectedCents } = z.object({ on: z.boolean(), expectedCents: z.number().int().positive().optional() }).parse(await c.req.json());
  const provider = serviceProvider(c.env);
  if (!on) await stopAutoRenew(c.env, p.id);
  else {
    if (!(provider && (await cardToken(c.env, p.id, provider.id)))) throw new HttpError(400, "Pay for one month with a card first, and tick automatic renewal.");
    // They agree to one amount: the one they were looking at, if it is still the price.
    const price = await monthlyPrice(c.env, p.site_type);
    if (price !== expectedCents) throw priceChanged({ monthlyCents: price });
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE project_cards SET agreed_cents = ?, updated_at = ? WHERE project_id = ? AND provider = ? AND mode = ?").bind(price, now(), p.id, provider.id, paymentsMode(c.env)),
      c.env.DB.prepare("UPDATE site_hosting SET auto_renew = 1, rev = rev + 1, updated_at = ? WHERE project_id = ?").bind(now(), p.id),
      c.env.DB.prepare("INSERT INTO consents (id, user_id, project_id, kind, version, created_at, detail_json) VALUES (?, ?, ?, 'auto_renew', '2026-12-23', ?, ?)").bind(newId("cns"), u.id, p.id, now(), agreedTo(price)),
    ]);
  }
  await audit(c.env, u.id, on ? "services.auto_renew_on" : "services.auto_renew_off", "project", p.id);
  return c.json({ ok: true });
});

/** Back from the payment page: look the order up now instead of waiting for a notification. */
services.post("/orders/:oid/check", async (c) => {
  const u = requireUser(c);
  const o = await c.env.DB.prepare("SELECT id, status, applied_at FROM service_orders WHERE id = ? AND user_id = ?").bind(c.req.param("oid"), u.id).first<{ id: string; status: string; applied_at: number | null }>();
  if (!o) throw new HttpError(404, "Payment not found.");
  if (o.applied_at) return c.json({ status: o.status });
  await enforceRate(c.env, `svccheck:${o.id}`, 30, 300);
  const status = await applyOrder(c.env, o.id).catch(() => "pending" as const);
  if (status === "paid") setUpDomains(c);
  return c.json({ status });
});

/** Start on a bought name straight after payment; the scheduled job finishes anything that takes longer. */
const setUpDomains = (c: Ctx) => c.executionCtx.waitUntil(domainTick(c.env, 5).then(() => domainTick(c.env, 5)).catch((e) => console.log("domain setup error", (e as Error).message)));

// ───── Own address ─────
const cleanHost = (v: string) => v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");

services.post("/projects/:id/domains/connect", async (c) => {
  const u = requireUser(c), p = await ownedProject(c, u, c.req.param("id"));
  const host = cleanHost(z.object({ hostname: z.string().max(300) }).parse(await c.req.json()).hostname);
  if (!HOSTNAME.test(host)) throw new HttpError(400, "Enter an address like www.yourbusiness.com.");
  await enforceRate(c.env, `domain:${u.id}`, 20, 3600);
  // A bare name can't carry the record we need, so connect its www form and explain the rest.
  const d = await connectDomain(c.env, p.id, isBareName(host) ? `www.${host}` : host);
  await audit(c.env, u.id, "domain.connect_started", "domain", d.id, { hostname: d.hostname });
  return c.json({ domain: domainView(d) });
});

services.post("/projects/:id/domains/:did/check", async (c) => {
  const u = requireUser(c), p = await ownedProject(c, u, c.req.param("id"));
  const d = await getDomain(c.env, p.id, c.req.param("did"));
  if (!d) throw new HttpError(404, "Address not found.");
  await enforceRate(c.env, `domaincheck:${p.id}`, 30, 600);
  if (d.source !== "owned") return c.json({ domain: domainView(d) });
  if (d.status !== "active") return c.json({ domain: domainView(await advanceOwned(c.env, d)) });
  await recheckDomain(c.env, d);
  return c.json({ domain: domainView((await getDomain(c.env, p.id, d.id))!) });
});

services.post("/projects/:id/domains/:did/help", async (c) => {
  const u = requireUser(c), p = await ownedProject(c, u, c.req.param("id"));
  const d = await getDomain(c.env, p.id, c.req.param("did"));
  if (!d) throw new HttpError(404, "Address not found.");
  const b = z.object({ registrar: z.string().trim().max(80).default(""), contact: z.string().trim().max(120).default("") }).parse(await c.req.json().catch(() => ({})));
  await enforceRate(c.env, `domainhelp:${u.id}`, 5, 86400, "We already have your request and will be in touch.");
  const t = now();
  await c.env.DB.prepare("INSERT INTO support_tickets (id, user_id, category, name, email, subject, message, status, created_at, updated_at) VALUES (?, ?, 'technical', ?, ?, ?, ?, 'open', ?, ?)")
    .bind(newId("tkt"), u.id, u.name || u.email, u.email, `Connect ${d.hostname} for me`, `Site: ${p.name} (${p.id})\nAddress: ${d.hostname}\nBought from: ${b.registrar || "not sure"}\nContact: ${b.contact || u.email}\n\nRecord needed: CNAME ${d.hostname} -> ${d.target}\n\nNever ask for the customer's password. Use the company's own shared or delegated access, or guide them on a call.`, t, t).run();
  return c.json({ ok: true });
});

services.delete("/projects/:id/domains/:did", async (c) => {
  const u = requireUser(c), p = await ownedProject(c, u, c.req.param("id"));
  const d = await getDomain(c.env, p.id, c.req.param("did"));
  if (!d) throw new HttpError(404, "Address not found.");
  await removeDomain(c.env, d);
  await audit(c.env, u.id, "domain.removed", "domain", d.id, { hostname: d.hostname });
  return c.json({ ok: true });
});

function shop(c: Ctx) {
  const reg = registrar(c.env);
  if (!reg || !serviceProvider(c.env)) throw new HttpError(503, "Buying an address here isn't available yet.", "not_available");
  return reg;
}
async function priced(c: Ctx, offers: Awaited<ReturnType<ReturnType<typeof shop>["check"]>>) {
  const margin = Number((await settings(c.env, ["domain_margin_cents"])).domain_margin_cents) || 0;
  // Premium names and names without a clear dollar price are left out rather than sold at a loss.
  return offers.filter((o) => !o.available || (!o.premium && o.costCents && o.renewalCents)).map((o) => ({
    name: o.name, available: o.available, ...(o.available ? { costCents: o.costCents!, priceCents: domainPriceCents(o.costCents!, margin), renewalCents: domainPriceCents(o.renewalCents!, margin) } : {}),
  }));
}

services.get("/domains/search", async (c) => {
  const u = requireUser(c), reg = shop(c);
  const q = z.string().trim().min(2).max(63).parse(c.req.query("q"));
  await enforceRate(c.env, `domsearch:${u.id}`, 40, 3600);
  const host = cleanHost(q).replace(/^www\./, "");
  const found = HOSTNAME.test(host) && isBareName(host) ? [...(await reg.check(c.env, [host])), ...(await reg.suggest(c.env, host.split(".")[0]))] : await reg.suggest(c.env, q);
  const seen = new Set<string>();
  const list = (await priced(c, found)).filter((o) => !seen.has(o.name) && seen.add(o.name)).map(({ costCents: _c, ...o }) => o);
  return c.json({ results: list.slice(0, 12) });
});

const ContactBody = z.object({
  name: z.string().trim().min(2).max(100), organization: z.string().trim().max(100).default(""), email: z.string().trim().email().max(200),
  phone: z.string().trim().regex(/^\+[0-9][0-9 .-]{6,18}$/, "Enter your phone number with its country code, like +256 700 000000."),
  address: z.string().trim().min(3).max(150), city: z.string().trim().min(2).max(80), region: z.string().trim().min(2).max(80), postcode: z.string().trim().min(2).max(16), country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
});

services.post("/projects/:id/domains/buy", async (c) => {
  const u = requireUser(c), p = await ownedProject(c, u, c.req.param("id")), reg = shop(c);
  const parsed = z.object({ name: z.string().max(100), ...Shown, currency: Currency, contact: ContactBody, agree: z.literal(true, "Please confirm the name is spelled correctly.") }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Please check your details.");
  const b = parsed.data, name = cleanHost(b.name);
  if (!HOSTNAME.test(name) || !isBareName(name)) throw new HttpError(400, "Choose a name from the list.");
  await enforceRate(c.env, `domainbuy:${u.id}`, 10, 3600);
  const [o] = await priced(c, await reg.check(c.env, [name]));
  if (!o?.available) throw new HttpError(409, "That name has just been taken. Please choose another.", "taken");
  if (o.priceCents !== b.expectedCents) throw new HttpError(409, `The price of ${name} is now $${o.priceCents! / 100}. Please check and try again.`, "price_changed", { priceCents: o.priceCents });
  if (shown(b) !== (await chargeAmount(c.env, o.priceCents!, b.currency))) throw priceChanged({ priceCents: o.priceCents });
  // They may already have paid for this name in another window, without us knowing yet.
  const before = await c.env.DB.prepare("SELECT o.id FROM service_orders o JOIN domains d ON d.id = o.domain_id WHERE o.project_id = ? AND o.kind = 'domain_registration' AND o.applied_at IS NULL AND o.status IN ('redirected','review') AND d.hostname = ?").bind(p.id, name).all<{ id: string }>();
  for (const x of before.results) {
    const was = await applyOrder(c.env, x.id).catch(() => { throw new HttpError(503, "We can't reach the payment company to check your last payment. Please try again in a few minutes.", "provider_error"); });
    if (was === "paid") { setUpDomains(c); return c.json({ order: x.id, paid: true }); }
    if (was === "review") throw new HttpError(409, "We're checking an earlier payment for this name and will email you. Please don't pay again.", "in_review");
  }
  const phone = `+${b.contact.phone.replace(/\D/g, "")}`;
  const domainId = await startPurchase(c.env, { projectId: p.id, name, contact: { ...b.contact, phone }, costCents: o.costCents!, priceCents: o.priceCents!, renewalCents: o.renewalCents! });
  const r = await startPayment(c.env, {
    kind: "domain_registration", claim: `domain:${domainId}`, shownMinor: shown(b), onlyIf: { sql: "EXISTS (SELECT 1 FROM domains WHERE id = ? AND stage = 'pay')", args: [domainId] }, projectId: p.id, userId: u.id, email: u.email, name: b.contact.name, domainId, months: 12, cents: o.priceCents!, currency: b.currency,
    description: `${name}, first year`, returnUrl: `${baseUrl(c)}/projects/${p.id}/publish`, siteUrl: baseUrl(c),
  });
  if (r.paid) setUpDomains(c);
  await audit(c.env, u.id, "domain.purchase_started", "domain", domainId, { hostname: name, cents: o.priceCents });
  return c.json(started(r));
});

services.post("/projects/:id/domains/:did/renew", async (c) => {
  const u = requireUser(c), p = await ownedProject(c, u, c.req.param("id"));
  const d = await getDomain(c.env, p.id, c.req.param("did"));
  if (!d || d.source !== "purchased" || !d.expires_at || !d.renewal_cents || d.mode !== paymentsMode(c.env)) throw new HttpError(404, "Address not found.");
  if (d.stage === "renew") throw new HttpError(409, "This renewal is already paid and being processed.");
  const b = z.object({ currency: Currency, ...Shown }).parse(await c.req.json().catch(() => ({})));
  if (b.expectedCents !== d.renewal_cents) throw priceChanged({ priceCents: d.renewal_cents });
  await enforceRate(c.env, `svcpay:${u.id}`, 15, 3600);
  // One payment for each year of a name: the key is the expiry date the customer was shown.
  const r = await startPayment(c.env, { kind: "domain_renewal", claim: `domain:${d.id}:${d.expires_at}`, coveredUntil: d.expires_at, onlyIf: { sql: "EXISTS (SELECT 1 FROM domains WHERE id = ? AND stage != 'renew' AND expires_at = ?)", args: [d.id, d.expires_at] }, projectId: p.id, userId: u.id, email: u.email, name: u.name || p.name, domainId: d.id, months: 12, cents: d.renewal_cents, currency: b.currency, shownMinor: shown(b), description: `${d.hostname}, one more year`, returnUrl: `${baseUrl(c)}/projects/${p.id}/publish`, siteUrl: baseUrl(c) });
  return c.json(started(r));
});

// ───── Pretend payment page: local testing only ─────
services.get("/sandbox/pay/:oid", async (c) => {
  if (!sandboxOn(c.env)) return c.json({ error: "Not found" }, 404);
  const o = await c.env.DB.prepare("SELECT project_id FROM service_orders WHERE id = ?").bind(c.req.param("oid")).first<{ project_id: string }>();
  if (!o) return c.json({ error: "Not found" }, 404);
  await setSandbox(c.env, c.req.param("oid"), c.req.query("result") === "failed" ? "failed" : "paid");
  return c.redirect(`/projects/${o.project_id}/publish?order=${c.req.param("oid")}`);
});

// ───── Flutterwave notifications ─────
export const serviceHooks = new Hono<HonoEnv>();
serviceHooks.post("/flutterwave", async (c) => {
  const secret = c.env.FLUTTERWAVE_WEBHOOK_HASH;
  if (!secret) return c.json({ error: "not configured" }, 503);
  // The header only keeps strangers from triggering lookups; what is paid is always read back from Flutterwave.
  if (!timingSafeEqual(c.req.header("verif-hash") ?? "", secret)) return c.json({ error: "invalid signature" }, 401);
  const raw = await c.req.text();
  if (raw.length > 256_000) return c.json({ error: "too large" }, 413);
  let j: any;
  try { j = JSON.parse(raw); } catch { return c.json({ error: "bad json" }, 400); }
  const provider = providerById(c.env, "flutterwave");
  if (!provider) return c.json({ error: "not configured" }, 503);
  const d = j?.data ?? j ?? {}, event = String(j?.event ?? j?.["event.type"] ?? ""), ref = String(d.tx_ref ?? j?.txRef ?? "");
  try {
    if (/charge-?_?back|dispute/i.test(event)) {
      const known = await recordDispute(c.env, provider.id, { id: d.id === undefined ? undefined : String(d.id), reference: ref, paymentId: String(d.transaction_id ?? d.tx_id ?? "") });
      return c.json({ ok: true, result: known ? "disputed" : "ignored" });
    }
    // Refund notifications have no event name, only the refund. It is read back like everything else.
    if (/refund/i.test(event) || j?.TransactionId !== undefined || d.amount_refunded !== undefined) {
      const refund = /^\d+$/.test(String(d.id ?? "")) ? await provider.refund!(c.env, String(d.id)) : null;
      return c.json({ ok: true, result: refund ? await recordRefund(c.env, provider, refund) : "ignored" });
    }
    if (!/^svc_[a-z0-9]+$/.test(ref)) return c.json({ ok: true, result: "ignored" });
    const result = await applyOrder(c.env, ref);
    if (result === "paid") setUpDomains(c);
    return c.json({ ok: true, result });
  } catch (e) { console.log("flutterwave hook error", ref, (e as Error).message); return c.json({ error: "processing failed" }, 500); }
});
