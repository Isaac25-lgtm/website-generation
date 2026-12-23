import type { AppEnv } from "../../env";
import { paymentsMode } from "../dodo";

// Payments for the subscription and for domain names. The build fee stays with Dodo; these go through a second
// provider (Flutterwave, owner 23 Dec 2026), chosen with SERVICE_PROVIDER, so it can be replaced without
// touching the rest.

export interface OrderRequest {
  reference: string; description: string; currency: string; amountMinor: number;
  email: string; name: string; returnUrl: string; siteUrl: string;
}
/** "none": the payment company has no payment under this reference. "pending": it has one, still undecided. */
export type PaymentState = "paid" | "failed" | "pending" | "none" | "refunded";
/** "paid": the money has been sent to the customer. "started": it hasn't yet. "unknown": a person has to look. */
export type RefundState = "started" | "paid" | "failed" | "unknown";
export interface RefundRecord { id: string; paymentId: string; amount: number; state: RefundState; raw: string }
export interface PaymentCheck {
  state: PaymentState; reference: string; currency: string; amountMinor: number; paymentId: string | null;
  card?: { token: string; last4?: string; expiry?: string; email: string };
}
export interface ServiceProvider {
  id: "flutterwave" | "sandbox";
  label: string;
  currencies: readonly string[];
  /** Can we charge a saved card on the renewal date, and stop doing so, ourselves? */
  savedCards: boolean;
  create(env: AppEnv, o: OrderRequest): Promise<{ redirectUrl: string; providerRef: string | null }>;
  /** Read the payment back from the provider. Its answer, never a webhook body, decides what happens. */
  check(env: AppEnv, reference: string, providerRef: string | null): Promise<PaymentCheck>;
  /** Charge a saved card. If the customer's bank wants them to confirm it, returns the page where they do. */
  chargeCard?(env: AppEnv, o: OrderRequest & { token: string }): Promise<{ actionUrl: string | null }>;
  /** Refunds are separate records at the payment company; the payment itself goes on saying "successful". Amounts are in whole currency units. */
  refund?(env: AppEnv, id: string): Promise<RefundRecord | null>;
  refundPage?(env: AppEnv, day: string, page: number): Promise<{ refunds: RefundRecord[]; pages: number }>;
}

const DECIMALS: Record<string, number> = { UGX: 0, RWF: 0, TZS: 0 };
export const toMajor = (minor: number, currency: string) => minor / 10 ** (DECIMALS[currency] ?? 2);
export const toMinor = (major: number, currency: string) => Math.round(major * 10 ** (DECIMALS[currency] ?? 2));

export async function call(url: string, init: RequestInit, what: string): Promise<any> {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000), headers: { accept: "application/json", "content-type": "application/json", ...(init.headers as Record<string, string>) } });
  const j = (await r.json().catch(() => null)) as any;
  if (!r.ok || !j) throw new Error(`${what} failed with HTTP ${r.status}`);
  return j;
}

/** The pretend provider: local development only, whatever else is configured. */
export const sandboxOn = (env: AppEnv) => env.SERVICE_SANDBOX === "1" && String(env.APP_ENV) === "development" && paymentsMode(env) === "test";
