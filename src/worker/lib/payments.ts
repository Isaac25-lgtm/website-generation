import type { AppEnv } from "../env";
import { now } from "../env";
import { audit } from "./auth";
import { newId } from "./crypto";
import { dodoConfigured, getCheckout, getPayment, paymentMatchesQuote, paymentsMode, productIdFor, type DodoPayment } from "./dodo";
import { withdrawIfUnentitled } from "./site";

// Builder payments. Providers deliver events late, twice, or out of order, so an event is only ever a hint:
// the payment is read back from the provider and its CURRENT state is applied. Applying the same state again,
// or an older one, changes nothing.

export type PaymentOutcome = "processed" | "ignored";

const STATUS: Record<string, string> = { succeeded: "succeeded", failed: "failed", cancelled: "cancelled" };

/** Full, partial or no refund, from the provider's own summary (falling back to the refund list). */
export function refundState(pay: DodoPayment): "none" | "partial" | "full" {
  if (pay.refund_status === "full" || pay.refund_status === "partial") return pay.refund_status;
  const done = (pay.refunds ?? []).filter((r) => r.status === "succeeded");
  if (!done.length) return "none";
  if (done.some((r) => r.is_partial === false)) return "full";
  return done.reduce((sum, r) => sum + Number(r.amount ?? 0), 0) >= Number(pay.total_amount) ? "full" : "partial";
}

export async function syncDodoPayment(env: AppEnv, paymentId: string): Promise<PaymentOutcome> {
  const mode = paymentsMode(env);
  const pay = await getPayment(env, paymentId);
  const meta = (pay.metadata ?? {}) as Record<string, string>;
  const sess = await env.DB.prepare("SELECT * FROM builder_checkout_sessions WHERE id = ?").bind(String(meta.checkout_id || "")).first<any>();
  if (!sess || sess.provider !== "dodo" || sess.project_id !== meta.project_id || sess.mode !== mode) return "ignored";

  const refund = refundState(pay);
  const status = refund === "full" ? "refunded" : refund === "partial" ? "partially_refunded" : STATUS[pay.status] ?? "processing";
  const paid = pay.status === "succeeded";
  const problem = paid && !paymentMatchesQuote(pay, Number(sess.amount_cents), productIdFor(env, sess.site_type));
  const review = problem ? `Paid ${pay.total_amount} ${pay.currency} (tax ${pay.tax ?? 0}), expected ${sess.amount_cents} USD before tax` : null;
  const t = now();

  // A refunded payment never goes back to "succeeded", whatever order the reads finish in.
  await env.DB.prepare(`INSERT INTO payments (id, provider, provider_payment_id, mode, checkout_session_id, project_id, user_id, amount_cents, currency, status, raw_status, review_reason, created_at, updated_at)
    VALUES (?, 'dodo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(provider, provider_payment_id) DO UPDATE SET
      status = CASE WHEN payments.status = 'refunded' THEN 'refunded'
                    WHEN payments.status = 'partially_refunded' AND excluded.status != 'refunded' THEN 'partially_refunded'
                    ELSE excluded.status END,
      raw_status = excluded.raw_status, review_reason = excluded.review_reason, updated_at = excluded.updated_at`)
    .bind(newId("pay"), paymentId, mode, sess.id, sess.project_id, sess.user_id, pay.total_amount, pay.currency, status, pay.status, review, t, t).run();
  const row = await env.DB.prepare("SELECT id, status FROM payments WHERE provider = 'dodo' AND provider_payment_id = ?").bind(paymentId).first<{ id: string; status: string }>();

  if (row!.status === "refunded") {
    const [revoked] = await env.DB.batch([
      env.DB.prepare("UPDATE entitlements SET status = 'revoked', revoked_at = ? WHERE payment_id = ? AND status = 'active'").bind(t, row!.id),
      env.DB.prepare("UPDATE builder_checkout_sessions SET status = 'completed', updated_at = ? WHERE id = ? AND status != 'completed'").bind(t, sess.id),
    ]);
    if (revoked.meta.changes) await audit(env, null, "billing.refunded", "project", sess.project_id, { paymentId });
    // Same rule as an admin revoke: offline only if nothing valid for the current payments mode remains.
    await withdrawIfUnentitled(env, sess.project_id, null, "payment refunded");
    return "processed";
  }
  if (!paid) {
    if (status === "failed" || status === "cancelled") await env.DB.prepare("UPDATE builder_checkout_sessions SET status = 'failed', updated_at = ? WHERE id = ? AND status != 'completed'").bind(t, sess.id).run();
    return "processed";
  }
  if (problem) {
    await audit(env, null, "billing.amount_mismatch", "payment", paymentId, { expected: sess.amount_cents, got: pay.total_amount, tax: pay.tax ?? null, currency: pay.currency, cart: pay.product_cart ?? null });
    return "ignored"; // kept for manual review, never granted
  }
  const [granted] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO entitlements (id, project_id, user_id, site_type, source, payment_id, status, created_at)
      SELECT ?, ?, ?, ?, ?, id, 'active', ? FROM payments WHERE id = ? AND status IN ('succeeded','partially_refunded')
      ON CONFLICT DO NOTHING`)
      .bind(newId("ent"), sess.project_id, sess.user_id, sess.site_type, mode === "live" ? "payment_live" : "payment_test", t, row!.id),
    env.DB.prepare("UPDATE builder_checkout_sessions SET status = 'completed', updated_at = ? WHERE id = ?").bind(t, sess.id),
  ]);
  if (granted.meta.changes) await audit(env, sess.user_id, "billing.entitlement_granted", "project", sess.project_id, { paymentId, mode });
  return "processed";
}

const OPEN_FOR = 48 * 3600_000;

/** Ask the provider how one open checkout ended, so a lost webhook never leaves a paying customer without access. */
export async function reconcileCheckout(env: AppEnv, sess: { id: string; provider_session_id: string | null; created_at: number }): Promise<void> {
  if (!sess.provider_session_id) return;
  const co = await getCheckout(env, sess.provider_session_id);
  if (co.payment_id) { await syncDodoPayment(env, co.payment_id); return; }
  if (now() - sess.created_at > OPEN_FOR) await env.DB.prepare("UPDATE builder_checkout_sessions SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'redirected'").bind(now(), sess.id).run();
}

export async function reconcileOpenCheckouts(env: AppEnv, limit = 25): Promise<number> {
  if (!dodoConfigured(env)) return 0;
  const t = now();
  const open = await env.DB.prepare(`SELECT id, provider_session_id, created_at FROM builder_checkout_sessions
    WHERE provider = 'dodo' AND mode = ? AND status = 'redirected' AND created_at < ? AND created_at > ? ORDER BY updated_at LIMIT ?`)
    .bind(paymentsMode(env), t - 5 * 60_000, t - 14 * 86400_000, limit).all<{ id: string; provider_session_id: string | null; created_at: number }>();
  let failed = 0;
  for (const s of open.results) {
    try { await reconcileCheckout(env, s); } catch (e) { failed++; console.log("reconcile error", s.id, (e as Error).message); }
    // Oldest-checked first next time, so one broken session can't block the rest.
    await env.DB.prepare("UPDATE builder_checkout_sessions SET updated_at = ? WHERE id = ? AND status = 'redirected'").bind(now(), s.id).run();
  }
  return open.results.length - failed;
}

// ───── Webhook event claims ─────
/** A crashed handler leaves an event "received"; after this long another delivery may take it over. */
const CLAIM_MS = 60_000;

export async function claimEvent(env: AppEnv, provider: string, id: string, type: string, digest: string): Promise<"claimed" | "done" | "busy"> {
  const t = now();
  const ins = await env.DB.prepare("INSERT INTO webhook_events (id, provider, event_type, received_at, status, payload_digest) VALUES (?, ?, ?, ?, 'received', ?) ON CONFLICT(id) DO NOTHING")
    .bind(id, provider, type.slice(0, 60), t, digest).run();
  if (ins.meta.changes) return "claimed";
  const again = await env.DB.prepare("UPDATE webhook_events SET status = 'received', received_at = ?, error = NULL WHERE id = ? AND (status = 'failed' OR (status = 'received' AND received_at < ?))")
    .bind(t, id, t - CLAIM_MS).run();
  if (again.meta.changes) return "claimed";
  const prev = await env.DB.prepare("SELECT status FROM webhook_events WHERE id = ?").bind(id).first<{ status: string }>();
  return prev?.status === "received" ? "busy" : "done";
}

export async function finishEvent(env: AppEnv, id: string, status: PaymentOutcome | "failed", error: string | null = null): Promise<void> {
  await env.DB.prepare("UPDATE webhook_events SET status = ?, processed_at = ?, error = ? WHERE id = ?").bind(status, status === "failed" ? null : now(), error?.slice(0, 300) ?? null, id).run();
}
