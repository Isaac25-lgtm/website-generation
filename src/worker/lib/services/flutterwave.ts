import type { AppEnv } from "../../env";
import { call, toMajor, toMinor, type PaymentCheck, type ServiceProvider } from "./provider";

// Flutterwave v3. A card the customer agrees to save is charged by us on the renewal date, so we decide when,
// and stopping is simply not charging it again.

const API = "https://api.flutterwave.com/v3";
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
    const none: PaymentCheck = { state: "pending", reference, currency: "", amountMinor: 0, paymentId: null };
    if (r.status === 400 || r.status === 404) return none; // nothing has been paid against this reference yet
    if (!r.ok) throw new Error(`Flutterwave status failed with HTTP ${r.status}`);
    const d = ((await r.json()) as any)?.data;
    if (!d) return none;
    const currency = String(d.currency || "").toUpperCase();
    return {
      state: d.status === "successful" ? "paid" : d.status === "failed" ? "failed" : "pending",
      reference: String(d.tx_ref), currency, amountMinor: toMinor(Number(d.amount), currency), paymentId: String(d.id),
      ...(d.card?.token ? { card: { token: String(d.card.token), last4: d.card.last_4digits, expiry: d.card.expiry, email: String(d.customer?.email ?? "") } } : {}),
    };
  },
  async chargeCard(env, o) {
    const [first, ...rest] = o.name.trim().split(/\s+/);
    await call(`${API}/tokenized-charges`, {
      method: "POST", headers: auth(env),
      body: JSON.stringify({ token: o.token, email: o.email, currency: o.currency, country: "UG", amount: toMajor(o.amountMinor, o.currency), tx_ref: o.reference, redirect_url: o.returnUrl, narration: o.description.slice(0, 100), first_name: first, last_name: rest.join(" ") }),
    }, "Flutterwave renewal");
  },
};
