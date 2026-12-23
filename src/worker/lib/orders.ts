import type { AppEnv } from "../env";
import { HttpError, now } from "../env";
import { coverage, DAY, nextPeriod, paidThrough, ugxRate, type HostingRow, type Period, type Phase } from "../../shared/hosting";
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
  return Math.ceil((cents / 100) * rate / 100) * 100;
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
  /** Only one order may hold this at a time; a paid one keeps it. */
  claim?: string; coveredUntil?: number; saveCard?: boolean;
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
  const ins = await env.DB.prepare(`INSERT INTO service_orders (id, kind, project_id, user_id, domain_id, months, amount_cents, charge_currency, charge_minor, provider, mode, auto, dedupe_key, claim_key, covered_until, save_card, status, created_at, updated_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, ? WHERE ${o.onlyIf?.sql ?? "1 = 1"} ON CONFLICT DO NOTHING`)
    .bind(id, o.kind, o.projectId, o.userId, o.domainId ?? null, o.months, o.cents, o.currency, minor, provider.id, paymentsMode(env), o.card ? 1 : 0, o.dedupeKey ?? null, o.claim ?? null, o.coveredUntil ?? null, o.saveCard ? 1 : 0, t, t, ...(o.onlyIf?.args ?? [])).run();
  if (!ins.meta.changes) return null; // someone else is already on it, or it is no longer wanted
  const req = { reference: id, description: o.description, currency: o.currency, amountMinor: minor, email: o.email, name: o.name, returnUrl: `${o.returnUrl}${o.returnUrl.includes("?") ? "&" : "?"}order=${id}`, siteUrl: o.siteUrl };
  try {
    if (o.card) {
      // The last moment to change one's mind: consent is checked again right before the card is charged.
      const go = await env.DB.prepare("UPDATE service_orders SET status = 'redirected', updated_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM site_hosting WHERE project_id = ? AND auto_renew = 1)").bind(now(), id, o.projectId).run();
      if (!go.meta.changes) { await closeOrder(env, id, "failed"); return null; }
      const { actionUrl } = await provider.chargeCard!(env, { ...req, token: o.card });
      if (actionUrl) await env.DB.prepare("UPDATE service_orders SET action_url = ?, updated_at = ? WHERE id = ?").bind(actionUrl, now(), id).run();
      return { id, redirectUrl: null, actionUrl };
    }
    const r = await provider.create(env, req);
    await env.DB.prepare("UPDATE service_orders SET status = 'redirected', provider_ref = ?, redirect_url = ?, updated_at = ? WHERE id = ?").bind(r.providerRef, r.redirectUrl, now(), id).run();
    return { id, redirectUrl: r.redirectUrl };
  } catch (e) {
    console.log("service order error", id, (e as Error).message);
    // A card charge whose answer was lost may still have gone through: leave it open to be looked up, not repeated.
    if (o.card) return { id, redirectUrl: null };
    await closeOrder(env, id, "failed");
    throw new HttpError(502, "The payment company couldn't start this payment. Nothing has been charged. Please try again shortly.", "provider_error");
  }
}

/** Let go of an unpaid order so another may be started. If it is paid later after all, it is still honoured. */
export async function closeOrder(env: AppEnv, id: string, status: "failed" | "expired"): Promise<boolean> {
  return !!(await env.DB.prepare("UPDATE service_orders SET status = ?, claim_key = NULL, review_ack = COALESCE(review_reason, review_ack), review_reason = NULL, updated_at = ? WHERE id = ? AND applied_at IS NULL").bind(status, now(), id).run()).meta.changes;
}

/**
 * A payment the customer makes on the provider's page. An earlier unfinished one for the same thing is looked up
 * first: if it was paid that is used, if it is the same it is continued, and otherwise it is let go.
 */
export async function startPayment(env: AppEnv, o: NewOrder): Promise<Started> {
  const open = await env.DB.prepare(`SELECT * FROM service_orders WHERE project_id = ? AND kind = ? AND domain_id IS ? AND mode = ? AND ${OPEN} ORDER BY created_at DESC`).bind(o.projectId, o.kind, o.domainId ?? null, paymentsMode(env)).all<ServiceOrder>();
  const minor = open.results.length ? await chargeAmount(env, o.cents, o.currency) : 0;
  for (const prev of open.results) {
    let r: Settled;
    try { r = await settleOrder(env, prev.id); } catch { throw new HttpError(503, "We can't reach the payment company to check your last payment. Please try again in a few minutes.", "provider_error"); }
    if (r === "paid") return { id: prev.id, redirectUrl: null, paid: true };
    if (r === "review") throw new HttpError(409, "We're checking an earlier payment for this and will email you. Please don't pay again.", "in_review");
    if (r !== "pending" && r !== "none") continue;
    // The bank may be about to answer. A charge waiting for the customer to confirm takes nothing unless they do.
    if (prev.auto && !prev.action_url) throw new HttpError(409, "Your saved card is being charged right now, so there's nothing to pay. Please check again in a few minutes.", "card_in_progress");
    if (!prev.auto && prev.redirect_url && prev.status === "redirected" && prev.months === o.months && prev.charge_currency === o.currency && prev.charge_minor === minor && !!prev.save_card === !!o.saveCard && prev.covered_until === (o.coveredUntil ?? null) && now() - prev.created_at < 20 * 3600_000) return { id: prev.id, redirectUrl: prev.redirect_url };
    await closeOrder(env, prev.id, "expired");
  }
  const r = await createOrder(env, o);
  if (!r) throw new HttpError(409, "This was just paid or is being paid in another window. Please refresh the page.", "busy");
  return r;
}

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
      env.DB.prepare(`UPDATE service_orders SET status = CASE WHEN ${buys} THEN 'paid' ELSE 'review' END, review_reason = CASE WHEN ${buys} THEN NULL ELSE ? END, applied_at = ?, provider_payment_id = ?, updated_at = ? WHERE id = ? AND applied_at IS NULL`)
        .bind(...args, ...args, o.kind === "domain_registration" ? "Paid after the name was no longer held for them. Refund, or help them choose another." : "This renewal was already paid. Refund this one.", t, c.paymentId, t, id),
      o.kind === "domain_registration" ? domainPaid(env, o.domain_id!, t, id) : domainRenewed(env, o.domain_id!, t, id),
    ]);
    const after = await env.DB.prepare("SELECT status FROM service_orders WHERE id = ?").bind(id).first<{ status: string }>();
    if (r.meta.changes) await audit(env, o.user_id, after?.status === "review" ? "services.paid_for_nothing" : "services.paid", "domain", o.domain_id!, { order: id, kind: o.kind });
    if (after?.status === "review") return "review";
  }
  await receipt(env, o);
  if (back) await flagPartRefund(env, o, back);
  return "paid";
}

async function applyHosting(env: AppEnv, o: ServiceOrder, c: PaymentCheck): Promise<void> {
  // The customer agreed to automatic charges when starting this payment. It counts now that they have paid, on
  // this card and this site only, unless they switched renewal off in the meantime.
  const token = o.save_card && c.card?.token && env.SESSION_SECRET ? await seal(env, c.card.token) : null;
  const r = await changeHosting(env, o.project_id, {
    add: { orderId: o.id, months: o.months, mode: paymentsMode(env) },
    ...(token ? { set: { sql: "auto_renew = CASE WHEN COALESCE(auto_off_at, 0) < ? THEN 1 ELSE auto_renew END", args: [o.created_at] } } : {}),
    onlyIf: { sql: "EXISTS (SELECT 1 FROM service_orders WHERE id = ? AND applied_at IS NULL)", args: [o.id] },
    with: (won, t, p) => {
      const agreed = `${won.sql} AND EXISTS (SELECT 1 FROM site_hosting WHERE project_id = ? AND COALESCE(auto_off_at, 0) < ?)`, args = [...won.args, o.project_id, o.created_at];
      return [
        env.DB.prepare(`UPDATE service_orders SET status = 'paid', review_reason = NULL, applied_at = ?, provider_payment_id = ?, period_start = ?, period_end = ?, updated_at = ? WHERE id = ? AND ${won.sql}`).bind(t, c.paymentId, p!.start, p!.end, t, o.id, ...won.args),
        ...(token ? [
          env.DB.prepare(`INSERT INTO project_cards (project_id, provider, mode, order_id, token_enc, email, last4, expiry, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${agreed}
            ON CONFLICT(project_id, provider, mode) DO UPDATE SET order_id = excluded.order_id, token_enc = excluded.token_enc, email = excluded.email, last4 = excluded.last4, expiry = excluded.expiry, updated_at = excluded.updated_at`)
            .bind(o.project_id, o.provider, o.mode, o.id, token, c.card!.email, c.card!.last4 ?? null, c.card!.expiry ?? null, t, ...args),
          env.DB.prepare(`INSERT INTO consents (id, user_id, project_id, kind, version, created_at) SELECT ?, ?, ?, 'auto_renew', '2026-12-23', ? WHERE ${agreed}`).bind(newId("cns"), o.user_id, o.project_id, o.created_at, ...args),
        ] : []),
      ];
    },
    done: async () => !!(await env.DB.prepare("SELECT 1 FROM service_orders WHERE id = ? AND applied_at IS NOT NULL").bind(o.id).first()),
  });
  if (r) await audit(env, o.user_id, "services.paid", "project", o.project_id, { order: o.id, kind: "hosting", until: r.until });
}

// ───── Money sent back ─────
/** Mark an order refunded and take back what it gave, in one step. Automatic charges stop too, or the card would simply be charged again. */
async function refunded(env: AppEnv, o: ServiceOrder): Promise<"refunded"> {
  if (o.status === "refunded") return "refunded";
  const mark = (t: number, guard = "1 = 1", args: unknown[] = []) => env.DB.prepare(`UPDATE service_orders SET status = 'refunded', claim_key = NULL, review_reason = NULL, provider_payment_id = COALESCE(provider_payment_id, ?), applied_at = COALESCE(applied_at, ?), updated_at = ? WHERE id = ? AND status != 'refunded' AND ${guard}`).bind(o.provider_payment_id, t, t, o.id, ...args);
  let changed = true;
  if (o.kind === "hosting" && o.applied_at) {
    changed = !!(await changeHosting(env, o.project_id, {
      reverse: o.id,
      set: { sql: "auto_renew = 0, auto_off_at = ?", args: [now()] },
      onlyIf: { sql: "EXISTS (SELECT 1 FROM service_orders WHERE id = ? AND status != 'refunded')", args: [o.id] },
      with: (won, t) => [mark(t, won.sql, won.args), env.DB.prepare(`DELETE FROM project_cards WHERE project_id = ? AND ${won.sql}`).bind(o.project_id, ...won.args)],
      done: async () => !!(await env.DB.prepare("SELECT 1 FROM service_orders WHERE id = ? AND status = 'refunded'").bind(o.id).first()),
    }));
  } else {
    // An order that was waiting for a person bought no domain, so there is nothing to take back.
    const t = now(), r = await env.DB.batch([mark(t), ...(o.kind !== "hosting" && o.applied_at && o.status !== "review" ? [domainRefunded(env, o.domain_id!, t)] : [])]);
    changed = !!r[0].meta.changes;
  }
  if (changed) await audit(env, null, "services.refunded", "service_order", o.id, { kind: o.kind });
  return "refunded";
}

const refundedSoFar = async (env: AppEnv, o: Pick<ServiceOrder, "provider" | "mode" | "charge_currency">, paymentId: string) =>
  toMinor((await env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS n FROM service_refunds WHERE provider = ? AND mode = ? AND payment_id = ? AND done = 1").bind(o.provider, o.mode, paymentId).first<{ n: number }>())!.n, o.charge_currency);

/** Something about a paid order that a person has to decide. The customer keeps what they bought until then. */
async function flag(env: AppEnv, id: string, why: string, action: string): Promise<void> {
  const r = await env.DB.prepare("UPDATE service_orders SET review_reason = ?, updated_at = ? WHERE id = ? AND status != 'refunded' AND review_reason IS NOT ? AND review_ack IS NOT ?").bind(why, now(), id, why, why).run();
  if (r.meta.changes) await audit(env, null, action, "service_order", id, { why });
}
const flagPartRefund = (env: AppEnv, o: ServiceOrder, back: number) =>
  flag(env, o.id, `Partly refunded: ${toMajor(back, o.charge_currency)} of ${toMajor(o.charge_minor, o.charge_currency)} ${o.charge_currency}. Nothing was taken back from the customer.`, "services.part_refunded");

/** Note a refund exactly as the payment company reports it, and act on it once it is final. */
export async function recordRefund(env: AppEnv, provider: ServiceProvider, r: RefundRecord): Promise<"refunded" | "part_refunded" | "pending" | "ignored"> {
  const mode = paymentsMode(env);
  if (!r.id || !r.paymentId || !(r.amount > 0)) return "ignored";
  await env.DB.prepare("INSERT INTO service_refunds (provider, mode, refund_id, payment_id, amount, done, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(provider, mode, refund_id) DO UPDATE SET amount = excluded.amount, done = excluded.done, updated_at = excluded.updated_at")
    .bind(provider.id, mode, r.id, r.paymentId, r.amount, r.done ? 1 : 0, now()).run();
  if (!r.done) return "pending";
  const o = await env.DB.prepare("SELECT * FROM service_orders WHERE provider = ? AND mode = ? AND provider_payment_id = ?").bind(provider.id, mode, r.paymentId).first<ServiceOrder>();
  if (!o) return "ignored"; // not ours, or its payment hasn't been applied yet: that step looks here first
  const back = await refundedSoFar(env, o, r.paymentId);
  if (back >= o.charge_minor) return refunded(env, o);
  await flagPartRefund(env, o, back);
  return "part_refunded";
}

/** Refund notifications can be lost, so the payment company's own list is read a few times a day. */
export async function reconcileRefunds(env: AppEnv): Promise<void> {
  const provider = serviceProvider(env), t = now();
  if (!provider?.refundsSince) return;
  const key = `refunds_checked:${provider.id}:${paymentsMode(env)}`;
  if (t - Number((await settings(env, [key]))[key] ?? 0) < 6 * 3600_000) return;
  for (const r of await provider.refundsSince(env, new Date(t - 30 * DAY).toISOString().slice(0, 10))) await recordRefund(env, provider, r);
  await env.DB.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(key, String(t), t).run();
}

/** A customer's bank is disputing a payment. A person answers it; the card isn't charged again meanwhile. */
export async function recordDispute(env: AppEnv, provider: string, by: { reference?: string; paymentId?: string }): Promise<boolean> {
  const o = await env.DB.prepare("SELECT * FROM service_orders WHERE provider = ? AND mode = ? AND (id = ? OR provider_payment_id = ?)").bind(provider, paymentsMode(env), by.reference ?? "", by.paymentId ?? "").first<ServiceOrder>();
  if (!o) return false;
  await flag(env, o.id, "The customer's bank is disputing this payment. Answer it in the payment company's dashboard.", "services.disputed");
  if (o.kind === "hosting") await stopAutoRenew(env, o.project_id);
  return true;
}

async function receipt(env: AppEnv, o: ServiceOrder): Promise<void> {
  const u = await env.DB.prepare("SELECT u.email, p.name FROM users u, projects p WHERE u.id = ? AND p.id = ?").bind(o.user_id, o.project_id).first<{ email: string; name: string }>();
  if (!u) return;
  const what = o.kind === "hosting" ? `your ImprintSites subscription (${o.months} month${o.months === 1 ? "" : "s"}, hosting included)` : o.kind === "domain_registration" ? "your new domain name (first year)" : "your domain name renewal (one year)";
  await notifyOnce(env, `receipt:${o.id}`, { to: u.email, subject: "Payment received", text: `Thank you. We received $${(o.amount_cents / 100).toFixed(2)} for ${what}, for "${u.name}".\n\nReference: ${o.id}\n` });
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
export async function cardToken(env: AppEnv, projectId: string, provider: string): Promise<{ token: string; email: string } | null> {
  const r = await env.DB.prepare("SELECT token_enc, email FROM project_cards WHERE project_id = ? AND provider = ? AND mode = ?").bind(projectId, provider, paymentsMode(env)).first<{ token_enc: string; email: string }>();
  if (!r) return null;
  const [iv, data] = r.token_enc.split(".").map((x) => fromB64(x));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource }, await key(env), data as BufferSource).catch(() => null);
  return plain ? { token: new TextDecoder().decode(plain), email: r.email } : null;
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
        if (o.status === "redirected" && ((r === "none" && age > DAY) || (r === "pending" && age > 3 * DAY))) {
          // A charge the bank never answered may still go through. It is never repeated; a person finds out.
          if (r === "pending" && o.auto && !o.action_url) await env.DB.prepare("UPDATE service_orders SET status = 'review', review_reason = 'The card was charged but the payment company never said how it ended. Check their dashboard.', updated_at = ? WHERE id = ? AND status = 'redirected'").bind(now(), o.id).run();
          else await closeOrder(env, o.id, o.auto && r === "none" ? "failed" : "expired");
        }
      }
    } catch (e) { console.log("order reconcile error", o.id, (e as Error).message); }
    // Checked last, looked at last next time, so one that keeps failing can't hold up the rest.
    await env.DB.prepare("UPDATE service_orders SET updated_at = ? WHERE id = ? AND applied_at IS NULL").bind(now(), o.id).run();
  }
  await reconcileRefunds(env);
}
