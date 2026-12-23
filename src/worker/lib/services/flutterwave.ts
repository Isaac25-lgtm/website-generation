import type { AppEnv } from "../../env";
import { paymentsMode } from "../dodo";
import { call, toMajor, toMinor, type PaymentCheck, type RefundRecord, type RefundState, type ServiceProvider } from "./provider";

// Flutterwave v3. A card the customer agrees to save is charged by us on the renewal date, so we decide when,
// and stopping is simply not charging it again.

const API = "https://api.flutterwave.com/v3";
/** Flutterwave uses one address for test and live; only the key differs. A key for the other one is never used. */
export const flutterwaveReady = (env: AppEnv) => (env.FLUTTERWAVE_SECRET_KEY ?? "").startsWith(paymentsMode(env) === "live" ? "FLWSECK-" : "FLWSECK_TEST-");
/**
 * Flutterwave's refund statuses, from their refunds guide (read 23 Dec 2026). A bare "completed" only means the refund
 * was started; the money has been sent when the status also says how. Any other word goes to a person.
 */
export function refundState(status: unknown, meta?: unknown): RefundState {
  const s = String(status ?? "").toLowerCase().trim(), m = typeof meta === "string" ? meta : JSON.stringify(meta ?? "");
  if (/fail|reject|cancel|revers/.test(s) || /"disburse_status"\s*:\s*"failed"/i.test(m)) return "failed";
  if (/^completed-?(?:bank-transfer|momo|mpgs|preauth|offline)$/.test(s)) return "paid";
  if (/^(?:completed|new|processing|pending(?:-.+)?)$/.test(s)) return "started";
  return "unknown";
}
const refundOf = (r: any): RefundRecord => ({ id: String(r.id), paymentId: String(r.transaction_id ?? r.tx_id ?? ""), amount: Number(r.amount_refunded), state: refundState(r.status, r.meta), raw: String(r.status ?? "").slice(0, 60) });
const auth = (env: AppEnv) => ({ authorization: `Bearer ${env.FLUTTERWAVE_SECRET_KEY}` });

export const flutterwave: ServiceProvider = {
  id: "flutterwave", label: "Flutterwave", currencies: ["USD", "UGX"], savedCards: true,
  async create(env, o) {
    const j = await call(`${API}/payments`, {
      method: "POST", headers: auth(env),
      body: JSON.stringify({ tx_ref: o.reference, amount: toMajor(o.amountMinor, o.currency), currency: o.currency, redirect_url: o.returnUrl, customer: { email: o.email, name: o.name }, customizations: { title: "ImprintSites AI", description: o.description } }),
    }, "Flutterwave order");
    if (j.status !== "success" || !j.data?.link) throw new Error("Flutterwave order was refused");
    return { redirectUrl: j.data.link, providerRef: null };
  },
  async check(env, reference) {
    const r = await fetch(`${API}/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`, { headers: { accept: "application/json", ...auth(env) }, signal: AbortSignal.timeout(15000) });
    const none: PaymentCheck = { state: "none", reference, currency: "", amountMinor: 0, paymentId: null };
    // They know of no payment under this reference, now. That isn't proof there never will be one: see reconcileOrders.
    if (r.status === 400 || r.status === 404) return none;
    if (!r.ok) throw new Error(`Flutterwave status failed with HTTP ${r.status}`);
    const d = ((await r.json().catch(() => null)) as any)?.data;
    if (!d?.id || !d.status) throw new Error("Flutterwave's answer about this payment made no sense");
    const currency = String(d.currency || "").toUpperCase();
    return {
      state: d.status === "successful" ? "paid" : d.status === "failed" ? "failed" : "pending",
      reference: String(d.tx_ref), currency, amountMinor: toMinor(Number(d.amount), currency), paymentId: String(d.id),
      ...(d.card?.token ? { card: { token: String(d.card.token), last4: d.card.last_4digits, expiry: d.card.expiry, email: String(d.customer?.email ?? "") } } : {}),
    };
  },
  async chargeCard(env, o) {
    const [first, ...rest] = o.name.trim().split(/\s+/);
    const j = await call(`${API}/tokenized-charges`, {
      method: "POST", headers: auth(env),
      body: JSON.stringify({ token: o.token, email: o.email, currency: o.currency, country: "UG", amount: toMajor(o.amountMinor, o.currency), tx_ref: o.reference, redirect_url: o.returnUrl, narration: o.description.slice(0, 100), first_name: first, last_name: rest.join(" ") }),
    }, "Flutterwave renewal");
    const link = String(j.data?.meta?.authorization?.redirect ?? j.meta?.authorization?.redirect ?? "");
    return { actionUrl: j.data?.status !== "successful" && /^https:\/\//.test(link) ? link : null };
  },
  async refund(env, id) {
    const r = await fetch(`${API}/refunds/${encodeURIComponent(id)}`, { headers: { accept: "application/json", ...auth(env) }, signal: AbortSignal.timeout(15000) });
    if (r.status === 400 || r.status === 404) return null;
    if (!r.ok) throw new Error(`Flutterwave refund failed with HTTP ${r.status}`);
    const d = ((await r.json()) as any)?.data;
    return d ? refundOf(d) : null;
  },
  async refundPage(env, day, page) {
    const j = await call(`${API}/refunds?from=${day}&page=${page}`, { headers: auth(env) }, "Flutterwave refunds");
    return { refunds: (j.data ?? []).map(refundOf), pages: Number(j.meta?.page_info?.total_pages ?? 1) || 1 };
  },
};
