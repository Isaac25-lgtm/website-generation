import type { AppEnv } from "../env";
import { HttpError, now } from "../env";
import { coverage, DAY, nextPeriod, paidThrough, ugxRate, ugxTotal, type HostingRow, type Period, type Phase } from "../../shared/hosting";
import { audit } from "./auth";
import { b64, fromB64, newId } from "./crypto";
import { paymentsMode } from "./dodo";
import { domainPaid, domainRefunded, domainRenewed } from "./domains";
import { notifyOnce } from "./notices";
import { providerById, serviceProvider, toMajor, toMinor, type PaymentCheck, type RefundRecord, type ServiceProvider } from "./services";

// Orders for the subscription and for domain names. The benefit (more hosting, a domain) is given in the same
// transaction that marks the order applied, so it happens exactly once whatever the provider repeats.
//
// Subscription time is a ledger (hosting_periods). A payment or an admin adds a period, a refund reverses one,
// and the date a site is covered until is always worked out again from the periods that remain.

export interface ServiceOrder {
  id: string; kind: "hosting" | "domain_registration" | "domain_renewal"; project_id: string; user_id: string; domain_id: string | null;
  months: number; amount_cents: number; charge_currency: string; charge_minor: number; provider: string; mode: string;
  provider_ref: string | null; provider_payment_id: string | null; status: string; auto: number; applied_at: number | null; created_at: number;
  covered_until: number | null; save_card: number; redirect_url: string | null; action_url: string | null; review_reason: string | null;
}

export async function settings(env: AppEnv, keys: string[]): Promise<Record<string, string>> {
  const r = await env.DB.prepare(`SELECT key, value FROM system_settings WHERE key IN (${keys.map(() => "?").join(",")})`).bind(...keys).all<{ key: string; value: string }>();
  return Object.fromEntries(r.results.map((x) => [x.key, x.value]));
}

/** SQL: this project's subscription has lapsed (only while charging is switched on). Needs the alias `p`. */
export const PAUSED = `EXISTS (SELECT 1 FROM site_hosting sh, system_settings ss WHERE sh.project_id = p.id AND sh.state = 'paused' AND ss.key = 'hosting_fee_status' AND ss.value = 'active')`;
/** SQL: charging is still on, and was switched on at the moment we think it was. */
export const STILL_ACTIVE = `EXISTS (SELECT 1 FROM system_settings WHERE key = 'hosting_fee_status' AND value = 'active') AND EXISTS (SELECT 1 FROM system_settings WHERE key = 'hosting_active_from' AND value = ?)`;
const OPEN = "applied_at IS NULL AND status IN ('created','redirected','review')";
/** SQL: a bank dispute about a payment for this site is still open. The project is bound. */
export const DISPUTED = "EXISTS (SELECT 1 FROM service_disputes sd JOIN service_orders so ON so.id = sd.order_id WHERE so.project_id = ? AND sd.resolved_at IS NULL)";

/** When charging was switched on, or null while hosting is only announced. */
export async function hostingActiveFrom(env: AppEnv): Promise<number | null> {
  const s = await settings(env, ["hosting_fee_status", "hosting_active_from"]);
  return s.hosting_fee_status === "active" ? Number(s.hosting_active_from) || null : null;
}

/** USD, or Ugandan shillings at the rate an admin set (needed for mobile money). */
export async function chargeAmount(env: AppEnv, cents: number, currency: string): Promise<number> {
  if (currency === "USD") return cents;
  const rate = ugxRate((await settings(env, ["ugx_per_usd"])).ugx_per_usd);
  if (currency !== "UGX" || !rate) throw new HttpError(400, "That currency isn't available. Please pay in US dollars.", "currency");
  return ugxTotal(cents, rate);
}

// ───── Subscription time ─────
export interface HostingRecord extends HostingRow { project_id: string; state: Phase; auto_renew: number; auto_off_at: number | null; rev: number; paid_mode: string | null }

/** SQL: our own change is the one that went in. Every other write in the same transaction depends on it. */
const WON = "EXISTS (SELECT 1 FROM site_hosting WHERE project_id = ? AND last_op = ?)";

interface Change {
  add?: { orderId: string | null; months: number; mode: "test" | "live" | "any" };
  reverse?: string;
  /** More columns of site_hosting to set. */
  set?: { sql: string; args: unknown[] };
  /** Only if this is still true when the change is written. */
  onlyIf?: { sql: string; args: unknown[] };
  with?: (won: { sql: string; args: [string, string] }, t: number, period: { start: number; end: number } | null) => D1PreparedStatement[];
  /** The change turned out to be made already. */
  done?: () => Promise<boolean>;
}
async function changeHosting(env: AppEnv, projectId: string, x: Change): Promise<{ until: number } | null> {
  const mode = paymentsMode(env);
  for (let i = 0; i < 6; i++) {
    const activeFrom = await hostingActiveFrom(env);
    const h = await env.DB.prepare("SELECT * FROM site_hosting WHERE project_id = ?").bind(projectId).first<HostingRecord>();
    if (!h) throw new Error(`No hosting record for ${projectId}`);
    const kept = (await env.DB.prepare("SELECT order_id, months, granted_at, active_from, ends_at FROM hosting_periods WHERE project_id = ? AND reversed_at IS NULL AND mode IN (?, 'any') ORDER BY granted_at, rowid").bind(projectId, mode).all<Period & { order_id: string | null }>()).results
      .filter((p) => !x.reverse || p.order_id !== x.reverse) as Period[];
    const t = now(), op = newId("op");
    let period: { start: number; end: number } | null = null;
    if (x.add) { period = nextPeriod({ ...h, paid_through: paidThrough(h, kept) }, x.add.months, t, activeFrom); kept.push({ months: x.add.months, granted_at: t, active_from: activeFrom, ends_at: period.end }); }
    const end = paidThrough(h, kept), c = coverage({ ...h, paid_through: end }, t, activeFrom);
    // Taking time back never hides a site on the spot; the scheduled job does that, and tells the customer.
    const state = c.phase === "paused" && h.state !== "paused" ? "grace" : c.phase;
    const won = { sql: WON, args: [projectId, op] as [string, string] };
    const [r] = await env.DB.batch([
      env.DB.prepare(`UPDATE site_hosting SET paid_through = ?, state = ?, paid_mode = ?, rev = rev + 1, last_op = ?, updated_at = ?${x.set ? `, ${x.set.sql}` : ""} WHERE project_id = ? AND rev = ?${x.onlyIf ? ` AND ${x.onlyIf.sql}` : ""}`)
        .bind(end, state, mode, op, t, ...(x.set?.args ?? []), projectId, h.rev, ...(x.onlyIf?.args ?? [])),
      ...(x.add ? [env.DB.prepare(`INSERT INTO hosting_periods (id, project_id, order_id, mode, months, granted_at, active_from, starts_at, ends_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${WON}`).bind(newId("per"), projectId, x.add.orderId, x.add.mode, x.add.months, t, activeFrom, period!.start, period!.end, ...won.args)] : []),
      ...(x.reverse ? [env.DB.prepare(`UPDATE hosting_periods SET reversed_at = ? WHERE order_id = ? AND reversed_at IS NULL AND ${WON}`).bind(t, x.reverse, ...won.args)] : []),
      ...(x.with?.(won, t, period) ?? []),
    ]);
    if (r.meta.changes) return { until: c.coveredUntil };
    if (await x.done?.()) return null;
  }
  throw new Error("Hosting record kept changing; will retry");
}

/** The site's subscription. Time paid for in test mode doesn't exist in live mode, and the other way round. */
export async function hostingRecord(env: AppEnv, projectId: string): Promise<HostingRecord | null> {
  const read = () => env.DB.prepare("SELECT * FROM site_hosting WHERE project_id = ?").bind(projectId).first<HostingRecord>();
  const h = await read(), mode = paymentsMode(env);
  if (!h?.paid_mode || h.paid_mode === mode) return h;
  await changeHosting(env, projectId, { set: { sql: "auto_renew = 0", args: [] }, onlyIf: { sql: "paid_mode != ?", args: [mode] }, done: async () => (await read())?.paid_mode === mode });
  return read();
}

/** Free months from an admin. */
export async function grantMonths(env: AppEnv, projectId: string, months: number): Promise<number> {
  return (await changeHosting(env, projectId, { add: { orderId: null, months, mode: "any" } }))!.until;
}

/** Stop automatic charges now, forget the card, and make sure a payment started earlier can't switch them back on. */
export async function stopAutoRenew(env: AppEnv, projectId: string): Promise<void> {
  const t = now();
  await env.DB.batch([
    env.DB.prepare("UPDATE site_hosting SET auto_renew = 0, auto_off_at = ?, rev = rev + 1, updated_at = ? WHERE project_id = ?").bind(t, t, projectId),
    env.DB.prepare("DELETE FROM project_cards WHERE project_id = ?").bind(projectId),
  ]);
}

// ───── Starting a payment ─────
export interface NewOrder {
  kind: ServiceOrder["kind"]; projectId: string; userId: string; email: string; name: string; domainId?: string; months: number; cents: number;
  currency: string; description: string; returnUrl: string; siteUrl: string; card?: string; dedupeKey?: string;
  /** Only one payment under way may hold this at a time. It is let go once the payment is settled, one way or the other. */
  claim?: string; coveredUntil?: number; saveCard?: boolean;
  /** The amount the customer was shown, in the smallest unit of the currency. A different one is never charged. */
  shownMinor?: number;
  /** SQL that must still be true at the moment the order is written. */
  onlyIf?: { sql: string; args: unknown[] };
}
export interface Started { id: string; redirectUrl: string | null; actionUrl?: string | null; paid?: boolean }

export const hostingClaim = (env: AppEnv, projectId: string, coveredUntil: number) => `hosting:${paymentsMode(env)}:${projectId}:${coveredUntil}`;

export async function createOrder(env: AppEnv, o: NewOrder): Promise<Started | null> {
  const provider = serviceProvider(env);
  if (!provider) throw new HttpError(503, "This payment isn't available yet. Nothing has been charged.", "payments_unavailable");
  if (!provider.currencies.includes(o.currency)) throw new HttpError(400, "That currency isn't available. Please pay in US dollars.", "currency");
  const id = newId("svc"), t = now(), minor = await chargeAmount(env, o.cents, o.currency);
  if (o.shownMinor !== undefined && o.shownMinor !== minor) throw priceChanged();
  const ins = await env.DB.prepare(`INSERT INTO service_orders (id, kind, project_id, user_id, domain_id, months, amount_cents, charge_currency, charge_minor, provider, mode, auto, dedupe_key, claim_key, covered_until, save_card, status, created_at, updated_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, ? WHERE ${o.onlyIf?.sql ?? "1 = 1"} ON CONFLICT DO NOTHING`)
    .bind(id, o.kind, o.projectId, o.userId, o.domainId ?? null, o.months, o.cents, o.currency, minor, provider.id, paymentsMode(env), o.card ? 1 : 0, o.dedupeKey ?? null, o.claim ?? null, o.coveredUntil ?? null, o.saveCard ? 1 : 0, t, t, ...(o.onlyIf?.args ?? [])).run();
  if (!ins.meta.changes) return null; // someone else is already on it, or it is no longer wanted
  const req = { reference: id, description: o.description, currency: o.currency, amountMinor: minor, email: o.email, name: o.name, returnUrl: `${o.returnUrl}${o.returnUrl.includes("?") ? "&" : "?"}order=${id}`, siteUrl: o.siteUrl };
  try {
    if (o.card) {
      // The last moment to change one's mind: consent is checked again right before the card is charged.
      const go = await env.DB.prepare("UPDATE service_orders SET status = 'redirected', updated_at = ? WHERE id = ? AND status = 'created' AND EXISTS (SELECT 1 FROM site_hosting WHERE project_id = ? AND auto_renew = 1)").bind(now(), id, o.projectId).run();
      if (!go.meta.changes) { await closeOrder(env, id, "failed"); return null; }
      const { actionUrl } = await provider.chargeCard!(env, { ...req, token: o.card });
      if (actionUrl) await env.DB.prepare("UPDATE service_orders SET action_url = ?, updated_at = ? WHERE id = ?").bind(actionUrl, now(), id).run();
      return { id, redirectUrl: null, actionUrl };
    }
    const r = await provider.create(env, req);
    // If this order was let go while the payment company was still answering, its page must not come back to life.
    const ours = await env.DB.prepare("UPDATE service_orders SET status = 'redirected', provider_ref = ?, redirect_url = ?, updated_at = ? WHERE id = ? AND status = 'created'").bind(r.providerRef, r.redirectUrl, now(), id).run();
    if (!ours.meta.changes) throw new HttpError(409, "This took too long, so nothing was started. Please try again.", "busy");
    return { id, redirectUrl: r.redirectUrl };
  } catch (e) {
    console.log("service order error", id, (e as Error).message);
    // A card charge whose answer was lost may still have gone through: leave it open to be looked up, not repeated.
    if (o.card) return { id, redirectUrl: null };
    if (e instanceof HttpError) throw e;
    await closeOrder(env, id, "failed");
    throw new HttpError(502, "The payment company couldn't start this payment. Nothing has been charged. Please try again shortly.", "provider_error");
  }
}

export const priceChanged = (extra: Record<string, unknown> = {}) => new HttpError(409, "The price has changed since you opened this page. Please check the new amount and try again.", "price_changed", extra);

/** Let go of an unpaid order so another may be started. If it is paid later after all, it is still honoured. */
export async function closeOrder(env: AppEnv, id: string, status: "failed" | "expired"): Promise<boolean> {
  return !!(await env.DB.prepare("UPDATE service_orders SET status = ?, claim_key = NULL, review_ack = COALESCE(review_reason, review_ack), review_reason = NULL, updated_at = ? WHERE id = ? AND applied_at IS NULL").bind(status, now(), id).run()).meta.changes;
}

/**
 * A payment the customer makes on the provider's page. An earlier unfinished one for the same thing is looked up
 * first: if it was paid that is used, if it is the same it is continued, and otherwise it is let go.
 */
export async function startPayment(env: AppEnv, o: NewOrder, again = false): Promise<Started> {
  const read = () => env.DB.prepare(`SELECT * FROM service_orders WHERE project_id = ? AND kind = ? AND domain_id IS ? AND mode = ? AND ${OPEN} ORDER BY created_at DESC`).bind(o.projectId, o.kind, o.domainId ?? null, paymentsMode(env)).all<ServiceOrder>();
  let open = await read();
  // Another window is opening its payment page at this very moment. Wait for that page and use it, rather than making a second one.
  for (let i = 0; open.results.some((x) => !x.auto && x.status === "created" && now() - x.created_at < OPENING_MS); i++) {
    if (i === 5) throw new HttpError(409, "Your payment page is already opening in another window. Please try again in a moment.", "opening");
    await new Promise((ok) => setTimeout(ok, 500));
    open = await read();
  }
  const minor = open.results.length ? await chargeAmount(env, o.cents, o.currency) : 0;
  for (const prev of open.results) {
    let r: Settled;
    try { r = await settleOrder(env, prev.id); } catch { throw new HttpError(503, "We can't reach the payment company to check your last payment. Please try again in a few minutes.", "provider_error"); }
    if (r === "paid") return { id: prev.id, redirectUrl: null, paid: true };
    if (r !== "failed" && (r === "review" || prev.status === "review")) throw new HttpError(409, "We're checking an earlier payment for this and will email you. Please don't pay again.", "in_review");
    if (r !== "pending" && r !== "none") continue;
    // The bank may still say yes to a card charge, even one the customer hasn't confirmed yet. Until that can no longer be
    // done, they are sent back to it: a second page beside it could take the money twice.
    if (prev.auto && prev.action_url && (r === "none" || now() - prev.created_at < CONFIRM_MS)) throw new HttpError(409, `Your bank is waiting for you to confirm this payment. Please use "Confirm payment". If that doesn't work, you can pay another way after ${dayOf(prev.created_at + CONFIRM_MS)}.`, "confirm_first", { confirmUrl: prev.action_url });
    if (prev.auto && !prev.action_url) throw new HttpError(409, "Your saved card is being charged right now, so there's nothing to pay. Please check again in a few minutes.", "card_in_progress");
    if (!prev.auto && prev.redirect_url && prev.status === "redirected" && prev.months === o.months && prev.charge_currency === o.currency && prev.charge_minor === minor && !!prev.save_card === !!o.saveCard && prev.covered_until === (o.coveredUntil ?? null) && now() - prev.created_at < 20 * 3600_000) return { id: prev.id, redirectUrl: prev.redirect_url };
    await closeOrder(env, prev.id, "expired");
  }
  const r = await createOrder(env, o);
  if (!r && !again) return startPayment(env, o, true); // someone was a moment faster: find theirs
  if (!r) throw new HttpError(409, "This was just paid or is being paid in another window. Please refresh the page.", "busy");
  return r;
}

/** How long the customer has to confirm a card charge at their bank. After this it is let go, and they can pay another way. */
export const CONFIRM_MS = 3 * DAY;
export const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** The payment company answers within 15 seconds or not at all; an order still "created" after this was abandoned by a crash. */
const OPENING_MS = 60_000;

// ───── What became of a payment ─────
type Settled = "paid" | "pending" | "none" | "failed" | "review" | "refunded" | "unknown";

export async function applyOrder(env: AppEnv, id: string): Promise<Exclude<Settled, "none">> {
  const r = await settleOrder(env, id);
  return r === "none" ? "pending" : r;
}

async function settleOrder(env: AppEnv, id: string): Promise<Settled> {
  const o = await env.DB.prepare("SELECT * FROM service_orders WHERE id = ?").bind(id).first<ServiceOrder>();
  if (!o || o.mode !== paymentsMode(env)) return "unknown";
  const provider = providerById(env, o.provider);
  if (!provider) return "unknown";
  const c = await provider.check(env, o.id, o.provider_ref);
  if (c.state === "pending" || c.state === "none") return c.state;
  if (c.state === "failed") { await closeOrder(env, id, "failed"); return "failed"; }
  if (c.state === "refunded") return refunded(env, o);
  if (c.reference !== o.id || c.currency !== o.charge_currency || c.amountMinor !== o.charge_minor) {
    const why = `Paid ${c.amountMinor} ${c.currency} for ${c.reference || "no reference"}, expected ${o.charge_minor} ${o.charge_currency}`;
    const r = await env.DB.prepare("UPDATE service_orders SET status = 'review', review_reason = ?, updated_at = ? WHERE id = ? AND applied_at IS NULL AND review_reason IS NOT ? AND review_ack IS NOT ?").bind(why, now(), id, why, why).run();
    if (r.meta.changes) await audit(env, null, "services.amount_mismatch", "service_order", id, { why });
    return "review";
  }
  // Written down before anything is given, so a refund or dispute that arrives during the next steps finds this order.
  if (c.paymentId && !o.provider_payment_id) await env.DB.batch([
    env.DB.prepare("UPDATE service_orders SET provider_payment_id = ?, updated_at = ? WHERE id = ? AND provider_payment_id IS NULL").bind(c.paymentId, now(), id),
    env.DB.prepare("UPDATE service_disputes SET order_id = ? WHERE provider = ? AND mode = ? AND payment_id = ? AND order_id IS NULL").bind(id, o.provider, o.mode, c.paymentId),
  ]);
  // Money already sent back buys nothing, whichever we hear about first.
  const back = c.paymentId ? await refundedSoFar(env, o, c.paymentId) : 0;
  if (back >= o.charge_minor) return refunded(env, { ...o, provider_payment_id: c.paymentId });
  if (o.applied_at) return o.status === "refunded" || o.status === "review" ? o.status : "paid";
  if (o.kind === "hosting") await applyHosting(env, o, c);
  else {
    // A payment can arrive after the name was let go, twice for one renewal, or for a year that has been renewed
    // since. That money bought nothing, so a person must refund it; it is never recorded as simply paid.
    const t = now(), buys = o.kind === "domain_registration" ? "EXISTS (SELECT 1 FROM domains WHERE id = ? AND stage = 'pay')" : "EXISTS (SELECT 1 FROM domains WHERE id = ? AND stage != 'renew' AND expires_at = ?)";
    const args = o.kind === "domain_registration" ? [o.domain_id] : [o.domain_id, o.covered_until];
    const [r] = await env.DB.batch([
      env.DB.prepare(`UPDATE service_orders SET status = CASE WHEN ${buys} THEN 'paid' ELSE 'review' END, review_reason = CASE WHEN ${buys} THEN NULL ELSE ? END, applied_at = ?, claim_key = NULL, provider_payment_id = ?, updated_at = ? WHERE id = ? AND applied_at IS NULL`)
        .bind(...args, ...args, o.kind === "domain_registration" ? "Paid after the name was no longer held for them. Refund, or help them choose another." : "This renewal was already paid. Refund this one.", t, c.paymentId, t, id),
      o.kind === "domain_registration" ? domainPaid(env, o.domain_id!, t, id) : domainRenewed(env, o.domain_id!, t, id),
    ]);
    if (r.meta.changes) await audit(env, o.user_id, (await statusOf(env, id)) === "review" ? "services.paid_for_nothing" : "services.paid", "domain", o.domain_id!, { order: id, kind: o.kind });
  }
  // The refund may have got there first, or the money may have bought nothing.
  const after = await statusOf(env, id);
  if (after === "review" || after === "refunded") return after;
  await receipt(env, o);
  if (back) await flagPartRefund(env, o, back);
  return "paid";
}

const statusOf = async (env: AppEnv, id: string) => (await env.DB.prepare("SELECT status FROM service_orders WHERE id = ?").bind(id).first<{ status: string }>())?.status;
/** SQL: nobody is disputing this payment. The order is bound. */
const UNDISPUTED = "NOT EXISTS (SELECT 1 FROM service_disputes WHERE order_id = ? AND resolved_at IS NULL)";

/**
 * SQL: this order and one that has already been counted were for the same renewal, and were open at the same time. Only
 * one can have been meant. Months bought after an earlier payment had gone through were meant, and always count.
 */
const PAID_TWICE = `EXISTS (SELECT 1 FROM service_orders me JOIN service_orders x ON x.project_id = me.project_id AND x.kind = 'hosting' AND x.mode = me.mode AND x.id != me.id
  AND x.covered_until = me.covered_until AND x.status = 'paid' AND x.applied_at >= me.created_at WHERE me.id = ?)`;

async function applyHosting(env: AppEnv, o: ServiceOrder, c: PaymentCheck): Promise<void> {
  // The customer agreed to automatic charges when starting this payment. It counts now that they have paid, on
  // this card and this site only, unless they switched renewal off in the meantime.
  const token = o.save_card && c.card?.token && env.SESSION_SECRET ? await seal(env, c.card.token) : null;
  const r = await changeHosting(env, o.project_id, {
    add: { orderId: o.id, months: o.months, mode: paymentsMode(env) },
    ...(token ? { set: { sql: `auto_renew = CASE WHEN COALESCE(auto_off_at, 0) < ? AND ${UNDISPUTED} THEN 1 ELSE auto_renew END`, args: [o.created_at, o.id] } } : {}),
    onlyIf: { sql: `EXISTS (SELECT 1 FROM service_orders WHERE id = ? AND applied_at IS NULL) AND NOT ${PAID_TWICE}`, args: [o.id, o.id] },
    with: (won, t, p) => {
      const agreed = `${won.sql} AND EXISTS (SELECT 1 FROM site_hosting WHERE project_id = ? AND COALESCE(auto_off_at, 0) < ?) AND ${UNDISPUTED}`, args = [...won.args, o.project_id, o.created_at, o.id];
      return [
        env.DB.prepare(`UPDATE service_orders SET status = 'paid', review_reason = NULL, claim_key = NULL, applied_at = ?, provider_payment_id = ?, period_start = ?, period_end = ?, updated_at = ? WHERE id = ? AND ${won.sql}`).bind(t, c.paymentId, p!.start, p!.end, t, o.id, ...won.args),
        ...(token ? [
          env.DB.prepare(`INSERT INTO project_cards (project_id, provider, mode, order_id, token_enc, email, last4, expiry, agreed_cents, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${agreed}
            ON CONFLICT(project_id, provider, mode) DO UPDATE SET order_id = excluded.order_id, token_enc = excluded.token_enc, email = excluded.email, last4 = excluded.last4, expiry = excluded.expiry, agreed_cents = excluded.agreed_cents, updated_at = excluded.updated_at`)
            .bind(o.project_id, o.provider, o.mode, o.id, token, c.card!.email, c.card!.last4 ?? null, c.card!.expiry ?? null, o.amount_cents, t, ...args),
          env.DB.prepare(`INSERT INTO consents (id, user_id, project_id, kind, version, created_at, detail_json) SELECT ?, ?, ?, 'auto_renew', '2026-12-23', ?, ? WHERE ${agreed}`).bind(newId("cns"), o.user_id, o.project_id, o.created_at, agreedTo(o.amount_cents), ...args),
        ] : []),
      ];
    },
    done: async () => !!(await env.DB.prepare(`SELECT 1 FROM service_orders WHERE id = ? AND (applied_at IS NOT NULL OR ${PAID_TWICE})`).bind(o.id, o.id).first()),
  });
  if (r) return audit(env, o.user_id, "services.paid", "project", o.project_id, { order: o.id, kind: "hosting", until: r.until });
  // The money is recorded, but it adds no time and changes nothing else: a person returns it.
  const t = now(), twice = await env.DB.prepare(`UPDATE service_orders SET status = 'review', review_reason = ?, claim_key = NULL, applied_at = ?, provider_payment_id = ?, updated_at = ? WHERE id = ? AND applied_at IS NULL AND ${PAID_TWICE}`)
    .bind("A second payment for a renewal that was already paid. It added no time. Refund it, or ask the customer whether they want the extra months.", t, c.paymentId, t, o.id, o.id).run();
  if (twice.meta.changes) {
    await audit(env, o.user_id, "services.paid_twice", "project", o.project_id, { order: o.id });
    const u = await env.DB.prepare("SELECT u.email, p.name FROM users u, projects p WHERE u.id = ? AND p.id = ?").bind(o.user_id, o.project_id).first<{ email: string; name: string }>();
    if (u) await notifyOnce(env, `twice:${o.id}`, { to: u.email, subject: `We received a second payment for "${u.name}"`, text: `We received ${received(o)} for a renewal that was already paid. It hasn't been used. We're looking into it and will contact you, so there's nothing you need to do.\n\nReference: ${o.id}\n` });
  } else if (!(await env.DB.prepare("SELECT 1 FROM service_orders WHERE id = ? AND applied_at IS NOT NULL").bind(o.id).first())) throw new Error("The other payment for this renewal has just changed; will retry");
}

/** What the customer agreed to have charged, kept with the consent. */
export const agreedTo = (cents: number) => JSON.stringify({ amountCents: cents, currency: "USD", interval: "month" });

// ───── Money sent back ─────
/** Mark an order refunded and take back what it gave, in one step. Automatic charges stop too, or the card would simply be charged again. */
async function refunded(env: AppEnv, o: ServiceOrder): Promise<"refunded"> {
  if (o.status === "refunded") return "refunded";
  const mark = (t: number, guard: string, args: unknown[]) => env.DB.prepare(`UPDATE service_orders SET status = 'refunded', claim_key = NULL, review_reason = NULL, provider_payment_id = COALESCE(provider_payment_id, ?), applied_at = COALESCE(applied_at, ?), updated_at = ? WHERE id = ? AND status != 'refunded' AND ${guard}`).bind(o.provider_payment_id, t, t, o.id, ...args);
  let changed = true;
  if (o.kind === "hosting" && o.applied_at && o.status !== "review") {
    changed = !!(await changeHosting(env, o.project_id, {
      reverse: o.id,
      set: { sql: "auto_renew = 0, auto_off_at = ?", args: [now()] },
      onlyIf: { sql: "EXISTS (SELECT 1 FROM service_orders WHERE id = ? AND status != 'refunded')", args: [o.id] },
      with: (won, t) => [mark(t, won.sql, won.args), env.DB.prepare(`DELETE FROM project_cards WHERE project_id = ? AND ${won.sql}`).bind(o.project_id, ...won.args)],
      done: async () => !!(await env.DB.prepare("SELECT 1 FROM service_orders WHERE id = ? AND status = 'refunded'").bind(o.id).first()),
    }));
  } else {
    // An order that was waiting for a person bought nothing, so there is nothing to take back.
    const t = now(), r = await env.DB.batch([mark(t, "applied_at IS ? AND status = ?", [o.applied_at, o.status]), ...(o.kind !== "hosting" && o.applied_at && o.status !== "review" ? [domainRefunded(env, o.domain_id!, t, o.id)] : [])]);
    changed = !!r[0].meta.changes;
    // Something else happened to this order since we read it, such as its payment being applied. Look again before taking anything back.
    if (!changed) {
      const fresh = await env.DB.prepare("SELECT * FROM service_orders WHERE id = ?").bind(o.id).first<ServiceOrder>();
      return fresh ? refunded(env, { ...fresh, provider_payment_id: o.provider_payment_id }) : "refunded";
    }
  }
  if (changed) await audit(env, null, "services.refunded", "service_order", o.id, { kind: o.kind });
  return "refunded";
}

const refundedSoFar = async (env: AppEnv, o: Pick<ServiceOrder, "provider" | "mode" | "charge_currency">, paymentId: string) =>
  toMinor((await env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM service_refunds WHERE provider = ? AND mode = ? AND payment_id = ? AND state = 'paid'").bind(o.provider, o.mode, paymentId).first<{ n: number }>())!.n, o.charge_currency);

/** Something about a paid order that a person has to decide. The customer keeps what they bought until then. */
async function flag(env: AppEnv, id: string, why: string, action: string): Promise<void> {
  const r = await env.DB.prepare("UPDATE service_orders SET review_reason = ?, updated_at = ? WHERE id = ? AND review_reason IS NOT ? AND review_ack IS NOT ?").bind(why, now(), id, why, why).run();
  if (r.meta.changes) await audit(env, null, action, "service_order", id, { why });
}
const flagPartRefund = (env: AppEnv, o: ServiceOrder, back: number) =>
  flag(env, o.id, `Partly refunded: ${toMajor(back, o.charge_currency)} of ${toMajor(o.charge_minor, o.charge_currency)} ${o.charge_currency}. Nothing was taken back from the customer.`, "services.part_refunded");

/** Note a refund exactly as the payment company reports it, and act on it once the money has really been sent. */
export async function recordRefund(env: AppEnv, provider: ServiceProvider, r: RefundRecord): Promise<"refunded" | "part_refunded" | "pending" | "failed" | "ignored"> {
  const mode = paymentsMode(env), t = now();
  if (!r.id || !r.paymentId || !(r.amount > 0)) return "ignored";
  await env.DB.prepare(`INSERT INTO service_refunds (provider, mode, refund_id, payment_id, amount, done, state, raw_status, first_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider, mode, refund_id) DO UPDATE SET amount = excluded.amount, done = excluded.done, state = excluded.state, raw_status = excluded.raw_status, updated_at = excluded.updated_at`)
    .bind(provider.id, mode, r.id, r.paymentId, r.amount, r.state === "paid" ? 1 : 0, r.state, r.raw, t, t).run();
  const o = await env.DB.prepare("SELECT * FROM service_orders WHERE provider = ? AND mode = ? AND provider_payment_id = ?").bind(provider.id, mode, r.paymentId).first<ServiceOrder>();
  if (!o) return "ignored"; // not ours, or its payment hasn't been looked at yet: that step looks here first
  const back = await refundedSoFar(env, o, r.paymentId);
  if (r.state === "paid") {
    if (back >= o.charge_minor) return refunded(env, o);
    await flagPartRefund(env, o, back);
    return "part_refunded";
  }
  if (o.status === "refunded" && back < o.charge_minor) await flag(env, o.id, "The payment company has changed its mind: this payment has not been refunded after all, but what it bought was already taken back. Check their dashboard and put it right with the customer.", "services.refund_undone");
  else if (r.state === "failed") await flag(env, o.id, "A refund of this payment failed. The customer hasn't had their money back and keeps what they bought. Try the refund again.", "services.refund_failed");
  else if (r.state === "unknown") await flag(env, o.id, `The payment company reports a refund in a state we don't know: "${r.raw}". Check their dashboard.`, "services.refund_unclear");
  return r.state === "failed" ? "failed" : "pending";
}

const put = (env: AppEnv, key: string, value: string) => env.DB.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(key, value, now());
/** A refund still not finished after this is a person's job. Their slowest, to cards, take up to 15 days. */
export const REFUND_LATE = 21 * DAY;

/**
 * Refund notifications can be lost, so the payment company's own list is read a few times a day. A long list is read
 * over several runs, from the page we had reached. Refunds that haven't finished are also asked about one by one.
 */
export async function reconcileRefunds(env: AppEnv): Promise<void> {
  const provider = serviceProvider(env), t = now(), mode = paymentsMode(env);
  if (!provider?.refundPage || !provider.refund) return;
  const doneKey = `refunds_checked:${provider.id}:${mode}`, placeKey = `refunds_place:${provider.id}:${mode}`;
  const s = await settings(env, [doneKey, placeKey]), last = Number(s[doneKey] ?? 0);
  if (s[placeKey] || t - last >= 6 * 3600_000) {
    // Normally the last 30 days. If we haven't finished a reading for longer than that, from where the last one began.
    const since = new Date(last ? Math.min(t - 30 * DAY, last - DAY) : t - 30 * DAY).toISOString().slice(0, 10);
    let [from, page] = s[placeKey] ? [s[placeKey].split("|")[0], Number(s[placeKey].split("|")[1])] : [since, 1], before = "";
    for (let n = 0; n < 10; n++) {
      const r = await provider.refundPage(env, from, page), first = r.refunds[0]?.id ?? "";
      for (const x of r.refunds) await recordRefund(env, provider, x);
      // The same page twice would mean they ignore the page number: stop rather than go round for ever.
      if (page >= r.pages || (first && first === before)) { await env.DB.batch([put(env, doneKey, String(t)), env.DB.prepare("DELETE FROM system_settings WHERE key = ?").bind(placeKey)]); break; }
      before = first; page++;
      await put(env, placeKey, `${from}|${page}`).run();
    }
  }
  const open = await env.DB.prepare("SELECT refund_id, payment_id, first_at FROM service_refunds WHERE provider = ? AND mode = ? AND state IN ('started','unknown') AND updated_at < ? ORDER BY updated_at LIMIT 20").bind(provider.id, mode, t - 6 * 3600_000).all<{ refund_id: string; payment_id: string; first_at: number | null }>();
  for (const x of open.results) {
    const r = await provider.refund(env, x.refund_id);
    if (r) await recordRefund(env, provider, r);
    else await env.DB.prepare("UPDATE service_refunds SET updated_at = ? WHERE provider = ? AND mode = ? AND refund_id = ?").bind(t, provider.id, mode, x.refund_id).run();
    if (r && (r.state === "paid" || r.state === "failed")) continue;
    if (t - (x.first_at ?? t) < REFUND_LATE) continue;
    const o = await env.DB.prepare("SELECT id FROM service_orders WHERE provider = ? AND mode = ? AND provider_payment_id = ?").bind(provider.id, mode, x.payment_id).first<{ id: string }>();
    if (o) await flag(env, o.id, "A refund of this payment was started over three weeks ago and still hasn't finished. Ask the payment company.", "services.refund_late");
  }
}

/** A customer's bank is disputing a payment. A person answers it; the card isn't charged again meanwhile. Told twice about the same one, we note it once. */
export async function recordDispute(env: AppEnv, provider: string, by: { id?: string; reference?: string; paymentId?: string }): Promise<boolean> {
  const mode = paymentsMode(env), key = by.id || by.paymentId || by.reference;
  if (!key) return false;
  const o = await env.DB.prepare("SELECT * FROM service_orders WHERE provider = ? AND mode = ? AND (id = ? OR provider_payment_id = ?)").bind(provider, mode, by.reference ?? "", by.paymentId ?? "").first<ServiceOrder>();
  // Kept even when we don't know the payment yet: applying the payment looks here (settleOrder).
  const r = await env.DB.prepare("INSERT INTO service_disputes (id, provider, mode, dispute_key, order_id, payment_id, opened_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(provider, mode, dispute_key) DO UPDATE SET order_id = excluded.order_id WHERE service_disputes.order_id IS NULL AND excluded.order_id IS NOT NULL")
    .bind(newId("dsp"), provider, mode, key, o?.id ?? null, by.paymentId || null, now()).run();
  if (!o) return false;
  if (r.meta.changes) await audit(env, null, "services.disputed", "service_order", o.id, { key });
  if (o.kind === "hosting") await stopAutoRenew(env, o.project_id);
  return true;
}

/** What was really taken, and in shillings also the dollar price it stands for. */
const received = (o: Pick<ServiceOrder, "charge_currency" | "charge_minor" | "amount_cents">) => {
  const usd = `$${(o.amount_cents / 100).toFixed(2)}`;
  return o.charge_currency === "USD" ? usd : `${o.charge_currency} ${toMajor(o.charge_minor, o.charge_currency).toLocaleString("en-US")} (the ${usd} price)`;
};

async function receipt(env: AppEnv, o: ServiceOrder): Promise<void> {
  const u = await env.DB.prepare("SELECT u.email, p.name FROM users u, projects p WHERE u.id = ? AND p.id = ?").bind(o.user_id, o.project_id).first<{ email: string; name: string }>();
  if (!u) return;
  const what = o.kind === "hosting" ? `your ImprintSites subscription (${o.months} month${o.months === 1 ? "" : "s"}, hosting included)` : o.kind === "domain_registration" ? "your new domain name (first year)" : "your domain name renewal (one year)";
  await notifyOnce(env, `receipt:${o.id}`, { to: u.email, subject: "Payment received", text: `Thank you. We received ${received(o)} for ${what}, for "${u.name}".\n\nReference: ${o.id}\n` });
}

// ───── Saved cards: encrypted, and only kept while the customer wants automatic renewal ─────
async function key(env: AppEnv): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`saved-card:${env.SESSION_SECRET}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(env: AppEnv, token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64(iv)}.${b64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(env), new TextEncoder().encode(token))))}`;
}
/** The card this site's owner agreed to have charged for this site, in this payments mode. */
export async function cardToken(env: AppEnv, projectId: string, provider: string): Promise<{ token: string; email: string; agreedCents: number } | null> {
  const r = await env.DB.prepare("SELECT token_enc, email, agreed_cents FROM project_cards WHERE project_id = ? AND provider = ? AND mode = ?").bind(projectId, provider, paymentsMode(env)).first<{ token_enc: string; email: string; agreed_cents: number | null }>();
  if (!r) return null;
  const [iv, data] = r.token_enc.split(".").map((x) => fromB64(x));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource }, await key(env), data as BufferSource).catch(() => null);
  return plain ? { token: new TextDecoder().decode(plain), email: r.email, agreedCents: r.agreed_cents ?? 0 } : null;
}

/** Look up payments whose result never reached us, and close those that led nowhere. */
export async function reconcileOrders(env: AppEnv, limit = 25): Promise<void> {
  const t = now();
  // Closed orders are looked at now and then for two weeks: a payment page can still be paid after we let it go.
  const rows = await env.DB.prepare(`SELECT id, status, auto, action_url, created_at FROM service_orders WHERE mode = ? AND applied_at IS NULL AND (
      (status = 'redirected' AND created_at < ?) OR (status = 'created' AND created_at < ?) OR (status = 'review' AND updated_at < ?) OR (status IN ('expired','failed') AND created_at > ? AND updated_at < ?))
      ORDER BY status IN ('expired','failed'), updated_at LIMIT ?`)
    .bind(paymentsMode(env), t - 3 * 60_000, t - 10 * 60_000, t - 6 * 3600_000, t - 14 * DAY, t - 12 * 3600_000, limit).all<Pick<ServiceOrder, "id" | "status" | "auto" | "action_url" | "created_at">>();
  for (const o of rows.results) {
    try {
      const age = t - o.created_at;
      if (o.status === "created") await closeOrder(env, o.id, "failed"); // we stopped before asking for any money
      else {
        const r = await settleOrder(env, o.id);
        if (o.status === "redirected" && ((r === "none" && age > DAY) || (r === "pending" && age > CONFIRM_MS))) {
          // We asked for this card to be charged. Until the payment company says it failed, it may still go through, even if they
          // know nothing of it yet. So it keeps its claim and is never repeated: a person finds out, and closes it if nothing was taken.
          const why = r === "none" ? "We asked for the card to be charged, but the payment company has no record of it. If their dashboard shows nothing was taken, close this and it will be tried again." : "The card was charged but the payment company never said how it ended. Check their dashboard.";
          if (o.auto && (r === "none" || !o.action_url)) { await env.DB.prepare("UPDATE service_orders SET status = 'review', review_reason = ?, updated_at = ? WHERE id = ? AND status = 'redirected'").bind(why, now(), o.id).run(); await audit(env, null, "services.charge_unanswered", "service_order", o.id, { answer: r }); }
          else await closeOrder(env, o.id, "expired");
        }
      }
    } catch (e) { console.log("order reconcile error", o.id, (e as Error).message); }
    // Checked last, looked at last next time, so one that keeps failing can't hold up the rest.
    await env.DB.prepare("UPDATE service_orders SET updated_at = ? WHERE id = ? AND applied_at IS NULL").bind(now(), o.id).run();
  }
  await reconcileRefunds(env);
}
