import type { AppEnv } from "../env";
import type { SiteType } from "../../shared/pricing";
import { fromB64, hmac, b64, timingSafeEqual } from "./crypto";

// Dodo Payments adapter for the platform's OWN service (website creation fees).
// Customer storefront revenue never flows through this account.
// Docs: POST {base}/checkouts, GET {base}/payments/{id}, Standard Webhooks signatures.

export function paymentsMode(env: AppEnv): "test" | "live" {
  return String(env.PAYMENTS_MODE) === "live" ? "live" : "test";
}

export function dodoBase(env: AppEnv): string {
  return paymentsMode(env) === "live" ? "https://live.dodopayments.com" : "https://test.dodopayments.com";
}

export function productIdFor(env: AppEnv, type: SiteType): string | undefined {
  return { personal: env.DODO_PRODUCT_PERSONAL, business: env.DODO_PRODUCT_BUSINESS, ecommerce: env.DODO_PRODUCT_ECOMMERCE }[type];
}

export function dodoConfigured(env: AppEnv): boolean {
  return !!(env.DODO_API_KEY && env.DODO_WEBHOOK_SECRET && env.DODO_PRODUCT_PERSONAL && env.DODO_PRODUCT_BUSINESS && env.DODO_PRODUCT_ECOMMERCE);
}

export async function createCheckout(env: AppEnv, input: { productId: string; email: string; name: string; returnUrl: string; metadata: Record<string, string> }): Promise<{ sessionId: string; checkoutUrl: string }> {
  const r = await fetch(`${dodoBase(env)}/checkouts`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.DODO_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      product_cart: [{ product_id: input.productId, quantity: 1 }],
      customer: { email: input.email, name: input.name || input.email },
      return_url: input.returnUrl,
      // Prices are quoted in US dollars, so charge in US dollars even if local-currency pricing is switched on.
      billing_currency: "USD",
      metadata: input.metadata,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Dodo checkout failed with HTTP ${r.status}`);
  const j = (await r.json()) as { session_id?: string; checkout_url?: string | null };
  if (!j.session_id || !j.checkout_url) throw new Error("Dodo checkout response missing session_id/checkout_url");
  return { sessionId: j.session_id, checkoutUrl: j.checkout_url };
}

export interface DodoPayment {
  payment_id: string; status: string; total_amount: number; currency: string;
  /** Tax included in total_amount, in the smallest currency unit (null when none was charged). */
  tax?: number | null;
  product_cart?: { product_id: string; quantity: number }[] | null;
  metadata?: Record<string, unknown>; checkout_session_id?: string | null;
  refund_status?: "partial" | "full" | null;
  refunds?: { status?: string; amount?: number | null; is_partial?: boolean }[] | null;
}

export async function getCheckout(env: AppEnv, sessionId: string): Promise<{ payment_id?: string | null; payment_status?: string | null }> {
  const r = await fetch(`${dodoBase(env)}/checkouts/${encodeURIComponent(sessionId)}`, {
    headers: { authorization: `Bearer ${env.DODO_API_KEY}` }, signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Dodo get checkout failed with HTTP ${r.status}`);
  return (await r.json()) as { payment_id?: string | null; payment_status?: string | null };
}

export interface DodoProduct {
  product_id: string;
  price?: { type?: string; price?: number; currency?: string; tax_inclusive?: boolean | null; pay_what_you_want?: boolean; discount_bps?: number | null; purchasing_power_parity?: boolean } | null;
}

export async function getProduct(env: AppEnv, productId: string): Promise<DodoProduct> {
  const r = await fetch(`${dodoBase(env)}/products/${encodeURIComponent(productId)}`, {
    headers: { authorization: `Bearer ${env.DODO_API_KEY}` }, signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Dodo get product failed with HTTP ${r.status}`);
  return (await r.json()) as DodoProduct;
}

/** The provider's product must be a one-time USD price of exactly our locked amount before checkout may open. */
export function productPriceMatches(product: DodoProduct, expectedCents: number): boolean {
  const p = product.price;
  // Anything that could change what the customer pays (discounts, regional or pay-what-you-want pricing) must be off.
  return !!p && String(p.currency).toUpperCase() === "USD" && Number(p.price) === expectedCents && (p.type === undefined || p.type === "one_time_price")
    && !p.pay_what_you_want && !p.discount_bps && !p.purchasing_power_parity;
}

export interface Quote { amountCents: number; productId: string | null; checkoutId: string | null; taxInclusive: boolean }

/**
 * Why a payment can't be matched to what the customer was quoted, or null when it matches: our checkout, the product
 * it was opened for (once), US dollars, and the quoted price with or without tax, as the price was set up. Everything
 * is compared with what was stored when the checkout opened. Whatever isn't stated is a question for a person, not a yes.
 */
export function quoteProblem(pay: DodoPayment, q: Quote): string | null {
  const paid = `Paid ${pay.total_amount} ${pay.currency} (tax ${pay.tax ?? 0}), expected ${q.amountCents} USD ${q.taxInclusive ? "including" : "before"} tax`;
  if (!q.productId || pay.product_cart?.length !== 1 || pay.product_cart[0].product_id !== q.productId || Number(pay.product_cart[0].quantity) !== 1) return `Not clearly the quoted product. ${paid}`;
  if (!q.checkoutId || pay.checkout_session_id !== q.checkoutId) return `Not clearly from our checkout. ${paid}`;
  if (String(pay.currency).toUpperCase() !== "USD") return paid;
  const total = Number(pay.total_amount), tax = Number(pay.tax ?? 0);
  return Number.isFinite(total) && Number.isFinite(tax) && tax >= 0 && (q.taxInclusive ? total : total - tax) === q.amountCents ? null : paid;
}

export async function getPayment(env: AppEnv, paymentId: string): Promise<DodoPayment> {
  const r = await fetch(`${dodoBase(env)}/payments/${encodeURIComponent(paymentId)}`, {
    headers: { authorization: `Bearer ${env.DODO_API_KEY}` }, signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`Dodo get payment failed with HTTP ${r.status}`);
  return (await r.json()) as DodoPayment;
}

/**
 * Standard Webhooks verification: HMAC-SHA256 over "{id}.{timestamp}.{body}",
 * key = base64-decoded secret (after stripping "whsec_"); header may carry several "v1,<sig>" entries.
 */
export async function verifyWebhook(secret: string, headers: { id: string | null; timestamp: string | null; signature: string | null }, rawBody: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): Promise<boolean> {
  const { id, timestamp, signature } = headers;
  if (!id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > toleranceSec) return false;
  const key = fromB64(secret.startsWith("whsec_") ? secret.slice(6) : secret);
  const expected = b64(await hmac(key, `${id}.${timestamp}.${rawBody}`));
  return signature.split(" ").some((part) => {
    const [ver, sig] = part.split(",");
    return ver === "v1" && !!sig && timingSafeEqual(sig, expected);
  });
}
