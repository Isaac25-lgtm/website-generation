import type { AppEnv } from "../env";
import { now } from "../env";
import { addMonths, coverage, DAY, GRACE_DAYS, INCLUDED_MONTHS, KEEP_DAYS, monthlyCents, REMIND_DAYS, type HostingRow, type Phase } from "../../shared/hosting";
import { HOSTING_DEFAULTS, PLANS, type SiteType } from "../../shared/pricing";
import { notifyOnce } from "./notices";
import { cardToken, createOrder, hostingActiveFrom, settings } from "./orders";
import { serviceProvider } from "./services";

/** Part of the publish transaction: the three included months start once, at the first publication. */
export const startHosting = (env: AppEnv, projectId: string, t: number) =>
  env.DB.prepare("INSERT INTO site_hosting (project_id, started_at, included_until, updated_at) SELECT id, ?, ?, ? FROM projects WHERE id = ? AND is_demo = 0 ON CONFLICT(project_id) DO NOTHING")
    .bind(t, addMonths(t, INCLUDED_MONTHS), t, projectId);

export async function monthlyPrice(env: AppEnv, type: SiteType): Promise<number> {
  const s = await settings(env, [`hosting_fee_amount_${type}`]);
  return monthlyCents({ [type]: s[`hosting_fee_amount_${type}`] }, type, HOSTING_DEFAULTS[type]);
}

const day = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

interface Due extends HostingRow { project_id: string; state: Phase; auto_renew: number; name: string; site_type: SiteType; owner_id: string; email: string; uname: string }

/** Reminders, renewals on saved cards, and pausing. Does nothing until an admin switches charging on. */
export async function hostingTick(env: AppEnv, siteUrl: string, limit = 200): Promise<void> {
  const activeFrom = await hostingActiveFrom(env);
  if (!activeFrom) return;
  const t = now();
  // Only sites that end within a month, or have ended, need anything.
  const rows = await env.DB.prepare(`SELECT h.*, p.name, p.site_type, p.owner_id, u.email, u.name AS uname FROM site_hosting h
      JOIN projects p ON p.id = h.project_id JOIN users u ON u.id = p.owner_id JOIN published_sites ps ON ps.project_id = p.id
      WHERE ps.status = 'live' AND p.deleted_at IS NULL AND p.is_demo = 0 AND h.state != 'paused' AND MAX(h.included_until, COALESCE(h.paid_through, 0)) < ?
      ORDER BY MAX(h.included_until, COALESCE(h.paid_through, 0)) LIMIT ?`).bind(t + 31 * DAY, limit).all<Due>();
  const provider = serviceProvider(env);
  for (const h of rows.results) {
    try {
      const c = coverage(h, t, activeFrom), left = (c.coveredUntil - t) / DAY;
      const price = await monthlyPrice(env, h.site_type), manage = `${siteUrl}/projects/${h.project_id}/publish`;
      if (c.phase !== h.state) await env.DB.prepare("UPDATE site_hosting SET state = ?, updated_at = ? WHERE project_id = ? AND state = ?").bind(c.phase, t, h.project_id, h.state).run();
      if (c.phase === "paused") {
        await notifyOnce(env, `paused:${h.project_id}:${c.coveredUntil}`, { to: h.email, subject: `Your website "${h.name}" is paused`, text: `Your ImprintSites subscription ended on ${day(c.coveredUntil)}, so the site is no longer visible to visitors. Everything is saved. Renew to bring it back straight away:\n${manage}\n\nWe keep your content for at least ${KEEP_DAYS} days.\n` });
        continue;
      }
      if (h.auto_renew && provider?.savedCards && left <= 0) {
        // Never before the period the customer already has is over. Then on day 0, 3, 6, 9 and 12, once each.
        const card = await cardToken(env, h.owner_id, provider.id), tryNo = Math.floor(-left);
        // While an earlier charge is still unanswered, asking again could take the money twice.
        const open = await env.DB.prepare("SELECT 1 FROM service_orders WHERE project_id = ? AND kind = 'hosting' AND auto = 1 AND status IN ('created','redirected','review')").bind(h.project_id).first();
        if (card && !open && tryNo < GRACE_DAYS && tryNo % 3 === 0) {
          await createOrder(env, { kind: "hosting", projectId: h.project_id, userId: h.owner_id, email: card.email, name: h.uname || h.name, months: 1, cents: price, currency: "USD", description: `ImprintSites subscription, ${h.name}`, returnUrl: manage, siteUrl, card: card.token, dedupeKey: `renew:${h.project_id}:${c.coveredUntil}:${tryNo}` });
        }
        if (card && tryNo < 3) continue; // no "please pay" email while the card is being charged
      }
      if (c.phase === "grace") {
        await notifyOnce(env, `grace:${h.project_id}:${c.coveredUntil}`, { to: h.email, subject: `Renew "${h.name}" by ${day(c.pausesAt)}`, text: `Your ImprintSites subscription ended on ${day(c.coveredUntil)}. Your site stays online until ${day(c.pausesAt)}. Renew for $${(price / 100).toFixed(2)} a month to keep it online:\n${manage}\n` });
        continue;
      }
      const step = [...REMIND_DAYS].reverse().find((d) => left <= d);
      if (step) await notifyOnce(env, `remind:${h.project_id}:${c.coveredUntil}:${step}`, { to: h.email, subject: `"${h.name}" is covered until ${day(c.coveredUntil)}`, text: `Your ${PLANS[h.site_type].shortName.toLowerCase()} site is covered until ${day(c.coveredUntil)}. After that, the ImprintSites subscription is $${(price / 100).toFixed(2)} a month, hosting included.\n\n${h.auto_renew ? "It renews on the card you saved. You can switch that off at any time" : "We won't charge you automatically. You can renew now without losing any days"}:\n${manage}\n` });
    } catch (e) { console.log("hosting step error", h.project_id, (e as Error).message); }
  }
}
