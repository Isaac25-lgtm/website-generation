import type { SiteType } from "./pricing";

// The ImprintSites subscription: what is included, when it ends and what happens then. Pure date logic,
// used by the Worker and shown by the client.

export const INCLUDED_MONTHS = 3;
export const GRACE_DAYS = 14;
/** Content is kept this long after a site is paused, so the customer can come back. */
export const KEEP_DAYS = 90;
export const REMIND_DAYS = [30, 14, 7] as const;
export const TERMS = [1, 3, 12] as const;
export const DAY = 86400_000;

const lastDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();

/** The same day N calendar months later (UTC), or the last day of a shorter month. */
export function addMonths(ms: number, months: number, day = new Date(ms).getUTCDate()): number {
  const d = new Date(ms);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, lastDay(d)));
  return d.getTime();
}

export interface HostingRow { started_at: number; included_until: number; paid_through: number | null }
export type Phase = "included" | "paid" | "grace" | "paused";
export interface Coverage { phase: Phase; coveredUntil: number; pausesAt: number }

/** `activeFrom`: when charging was switched on. Sites already online then get at least 30 days' notice. */
export function coverage(h: HostingRow, now: number, activeFrom: number | null): Coverage {
  const included = Math.max(h.included_until, activeFrom ? activeFrom + 30 * DAY : 0);
  const coveredUntil = Math.max(included, h.paid_through ?? 0);
  const pausesAt = coveredUntil + GRACE_DAYS * DAY;
  // Until charging is switched on, nothing can lapse.
  const phase: Phase = !activeFrom || now < included ? "included" : now < coveredUntil ? "paid" : now < pausesAt ? "grace" : "paused";
  return { phase, coveredUntil, pausesAt };
}

/** A paid period follows on from the current one. After a pause it starts on the day of payment. */
export function nextPeriod(h: HostingRow, months: number, now: number, activeFrom: number | null): { start: number; end: number } {
  const c = coverage(h, now, activeFrom);
  const start = c.phase === "paused" ? now : c.coveredUntil;
  // A site started on the 31st renews on 28 February, then on 31 March: the shorter month doesn't stick.
  const d = new Date(start), anchor = new Date(h.started_at).getUTCDate();
  const day = d.getUTCDate() === lastDay(d) && anchor > d.getUTCDate() ? anchor : d.getUTCDate();
  return { start, end: addMonths(start, months, day) };
}

/** Shillings per dollar, or null when it isn't set or isn't believable. The admin form and the checkout both use this. */
export function ugxRate(value: string | undefined | null): number | null {
  const n = value?.trim() ? Number(value) : NaN;
  return n >= 1000 && n <= 20000 ? n : null;
}

/** What a dollar price comes to in shillings, rounded up to a whole hundred. The customer is shown this before paying it. */
export const ugxTotal = (cents: number, rate: number): number => Math.ceil(((cents / 100) * rate) / 100) * 100;

/** A name we registered keeps opening the site this long after it expires: it can still be renewed then, and nobody else can take it. */
export const DOMAIN_GRACE_DAYS = 30;

/** Subscription time given to a site by one payment, or free by an admin. */
export interface Period { months: number; granted_at: number; active_from: number | null; ends_at: number }

/**
 * When the paid time ends, from every period that still counts, in the order they were given. Taking one away
 * closes the gap it leaves in time bought back to back, and never touches a later stretch bought after a lapse.
 */
export function paidThrough(h: Omit<HostingRow, "paid_through">, periods: Period[]): number | null {
  let end: number | null = null;
  // A period never grows because an earlier one was refunded.
  for (const p of periods) end = Math.max(end ?? 0, Math.min(p.ends_at, nextPeriod({ ...h, paid_through: end }, p.months, p.granted_at, p.active_from).end));
  return end;
}

export function monthlyCents(amounts: Partial<Record<SiteType, string>>, type: SiteType, fallback: string): number {
  const v = Number(amounts[type] || fallback);
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) : 0;
}

/** Domain price: what the registry charges plus our margin and the payment fee, rounded up to a whole dollar. */
export function domainPriceCents(costCents: number, marginCents: number, feeRate = 0.055): number {
  return Math.ceil((costCents + marginCents) / (1 - feeRate) / 100) * 100;
}
