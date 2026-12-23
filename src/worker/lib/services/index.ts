import type { AppEnv } from "../../env";
import { flutterwave, flutterwaveReady } from "./flutterwave";
import { sandboxOn, type ServiceProvider } from "./provider";

export * from "./provider";

/** A pretend provider for local testing. It needs SERVICE_SANDBOX=1, APP_ENV=development and test mode, so it can't run for real. */
export const sandbox: ServiceProvider = {
  id: "sandbox", label: "Test payments", currencies: ["USD", "UGX"], savedCards: true,
  create: async (_env, o) => ({ redirectUrl: `${o.siteUrl}/api/services/sandbox/pay/${o.reference}`, providerRef: `sbx_${o.reference}` }),
  async check(env, reference) {
    const o = await env.DB.prepare("SELECT charge_currency, charge_minor FROM service_orders WHERE id = ?").bind(reference).first<{ charge_currency: string; charge_minor: number }>();
    const said = await env.DB.prepare("SELECT value FROM system_settings WHERE key = ?").bind(`sandbox:${reference}`).first<{ value: string }>();
    const state = said?.value === "paid" ? "paid" : said?.value === "failed" ? "failed" : said?.value === "refunded" ? "refunded" : said?.value === "pending" ? "pending" : "none";
    return { state, reference, currency: o!.charge_currency, amountMinor: o!.charge_minor, paymentId: state === "pending" || state === "none" ? null : `sbxpay_${reference}`, card: { token: "sbx-card", last4: "4242", expiry: "12/30", email: "card@example.test" } };
  },
  async chargeCard(env, o) { await setSandbox(env, o.reference, "paid"); return { actionUrl: null }; },
};
export async function setSandbox(env: AppEnv, reference: string, state: string): Promise<void> {
  await env.DB.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(`sandbox:${reference}`, state, Date.now()).run();
}

export function serviceProvider(env: AppEnv): ServiceProvider | null {
  switch (env.SERVICE_PROVIDER) {
    case "flutterwave": return flutterwaveReady(env) && env.FLUTTERWAVE_WEBHOOK_HASH ? flutterwave : null;
    case "sandbox": return sandboxOn(env) ? sandbox : null;
    default: return null;
  }
}
export function providerById(env: AppEnv, id: string): ServiceProvider | null {
  const p = [flutterwave, sandbox].find((x) => x.id === id) ?? null;
  return (p?.id === "sandbox" && !sandboxOn(env)) || (p?.id === "flutterwave" && !flutterwaveReady(env)) ? null : p;
}
