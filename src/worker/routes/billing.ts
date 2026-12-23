import { Hono } from "hono";
import type { HonoEnv } from "../env";
import { HttpError, baseUrl, now } from "../env";
import { audit, enforceRate, rateLimit, requireUser } from "../lib/auth";
import { newId, sha256Hex } from "../lib/crypto";
import { activeEntitlement, ownedProject } from "../lib/site";
import { createCheckout, dodoConfigured, getProduct, paymentsMode, productIdFor, productPriceMatches, verifyWebhook } from "../lib/dodo";
import { claimEvent, finishEvent, reconcileCheckout, syncDodoPayment } from "../lib/payments";
import { PLANS, priceFor, type SiteType } from "../../shared/pricing";

export const billing = new Hono<HonoEnv>();

billing.get("/status", (c) => c.json({
  provider: "dodo", configured: dodoConfigured(c.env), mode: paymentsMode(c.env),
  message: dodoConfigured(c.env)
    ? paymentsMode(c.env) === "test" ? "Payments are in TEST mode: use Dodo test cards only. No real money is charged." : "Live payments are enabled."
    : "Online payment is not available yet. You can build and preview your site for free; publishing unlocks once checkout opens.",
}));

billing.post("/projects/:id/checkout", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  if (await activeEntitlement(c.env, p.id)) throw new HttpError(409, "This site is already paid for. You can publish it.", "already_paid");
  if (!dodoConfigured(c.env)) throw new HttpError(503, "Online payment isn't available yet. Your draft is saved; you'll be able to pay and publish as soon as checkout opens.", "payments_unavailable");
  await enforceRate(c.env, `checkout:${u.id}`, 10, 3600);
  const type = p.site_type as SiteType;
  const amount = priceFor(type); // server-side, never from the client
  // Never send a customer to pay a different price than the one we show: the provider's product must match.
  const productId = productIdFor(c.env, type)!;
  let product;
  try { product = await getProduct(c.env, productId); } catch (e) {
    console.log("product check error", (e as Error).message);
    throw new HttpError(503, "Online payment is temporarily unavailable. Your draft is saved; please try again shortly.", "payments_unavailable");
  }
  if (!productPriceMatches(product, amount)) {
    await audit(c.env, u.id, "billing.product_price_mismatch", "project", p.id, { type, expected: amount, provider: product.price ?? null });
    throw new HttpError(503, "Online payment is temporarily unavailable while we update our prices. Your draft is saved.", "payments_unavailable");
  }
  const sid = newId("chk");
  const t = now();
  await c.env.DB.prepare("INSERT INTO builder_checkout_sessions (id, project_id, user_id, site_type, amount_cents, currency, provider, mode, product_id, tax_inclusive, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'USD', 'dodo', ?, ?, ?, 'created', ?, ?)")
    .bind(sid, p.id, u.id, type, amount, paymentsMode(c.env), productId, product.price?.tax_inclusive ? 1 : 0, t, t).run();
  try {
    const session = await createCheckout(c.env, {
      productId, email: u.email, name: u.name,
      returnUrl: `${baseUrl(c)}/projects/${p.id}/publish?checkout=${sid}`,
      metadata: { checkout_id: sid, project_id: p.id, user_id: u.id, site_type: type },
    });
    await c.env.DB.prepare("UPDATE builder_checkout_sessions SET provider_session_id = ?, status = 'redirected', updated_at = ? WHERE id = ?").bind(session.sessionId, now(), sid).run();
    return c.json({ checkoutUrl: session.checkoutUrl, mode: paymentsMode(c.env) });
  } catch (e) {
    await c.env.DB.prepare("UPDATE builder_checkout_sessions SET status = 'failed', updated_at = ? WHERE id = ?").bind(now(), sid).run();
    console.log("checkout error", (e as Error).message);
    throw new HttpError(502, "The payment provider couldn't start checkout. Please try again shortly.");
  }
});

billing.get("/projects/:id/payments", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  // Back from checkout and still waiting: ask the provider directly instead of waiting for its webhook.
  const open = await c.env.DB.prepare("SELECT id, provider_session_id, created_at FROM builder_checkout_sessions WHERE project_id = ? AND provider = 'dodo' AND status = 'redirected' ORDER BY created_at DESC LIMIT 1").bind(p.id).first<{ id: string; provider_session_id: string | null; created_at: number }>();
  if (open && dodoConfigured(c.env) && (await rateLimit(c.env, `reconcile:${open.id}`, 1, 10))) {
    try { await reconcileCheckout(c.env, open); } catch (e) { console.log("reconcile error", open.id, (e as Error).message); }
  }
  const [pay, ents, sessions] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT provider, mode, amount_cents, currency, status, review_reason IS NOT NULL AS in_review, created_at FROM payments WHERE project_id = ? ORDER BY created_at DESC").bind(p.id),
    c.env.DB.prepare("SELECT source, status, reason, created_at, revoked_at FROM entitlements WHERE project_id = ? ORDER BY created_at DESC").bind(p.id),
    c.env.DB.prepare("SELECT id, status, mode, created_at FROM builder_checkout_sessions WHERE project_id = ? ORDER BY created_at DESC LIMIT 10").bind(p.id),
  ]);
  return c.json({ payments: pay.results, entitlements: ents.results, checkouts: sessions.results, price: PLANS[p.site_type].priceCents });
});

// ───── Webhook (Standard Webhooks signature, idempotent by webhook-id) ─────
export const webhooks = new Hono<HonoEnv>();

webhooks.post("/dodo", async (c) => {
  if (!c.env.DODO_WEBHOOK_SECRET || !c.env.DODO_API_KEY) return c.json({ error: "not configured" }, 503);
  const raw = await c.req.text();
  if (raw.length > 256_000) return c.json({ error: "too large" }, 413);
  const headers = { id: c.req.header("webhook-id") ?? null, timestamp: c.req.header("webhook-timestamp") ?? null, signature: c.req.header("webhook-signature") ?? null };
  if (!(await verifyWebhook(c.env.DODO_WEBHOOK_SECRET, headers, raw))) {
    console.log("dodo webhook: bad signature");
    return c.json({ error: "invalid signature" }, 401);
  }
  const eventId = headers.id!;
  let evt: { type?: string; data?: Record<string, any> };
  try { evt = JSON.parse(raw); } catch { return c.json({ error: "bad json" }, 400); }
  const type = String(evt.type || "");
  const claim = await claimEvent(c.env, "dodo", eventId, type, await sha256Hex(raw));
  if (claim === "done") return c.json({ ok: true, duplicate: true });
  // Another delivery is being handled right now. Ask for a retry instead of saying "done", in case it crashes.
  if (claim === "busy") return c.json({ error: "in progress" }, 409);
  try {
    const result = await processEvent(c.env, type, evt.data ?? {});
    await finishEvent(c.env, eventId, result);
    return c.json({ ok: true, result });
  } catch (e) {
    await finishEvent(c.env, eventId, "failed", String((e as Error).message));
    return c.json({ error: "processing failed" }, 500); // provider retries
  }
});

async function processEvent(env: HonoEnv["Bindings"], type: string, data: Record<string, any>): Promise<"processed" | "ignored"> {
  const paymentId = String(data.payment_id || "");
  if (!paymentId) return "ignored";
  // The event body is never trusted for money, and events can arrive late or out of order: payment and refund
  // events both read the payment back from the provider and apply its current state.
  if (type.startsWith("payment.") || type.startsWith("refund.")) return syncDodoPayment(env, paymentId);
  if (type.startsWith("dispute.")) {
    await audit(env, null, "billing.dispute", "payment", paymentId, { type, amount: data.amount ?? null });
    return "processed";
  }
  return "ignored";
}
