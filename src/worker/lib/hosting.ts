import type { AppEnv } from "../env";
import { now } from "../env";
import { addMonths, coverage, DAY, GRACE_DAYS, INCLUDED_MONTHS, KEEP_DAYS, monthlyCents, REMIND_DAYS } from "../../shared/hosting";
import { HOSTING_DEFAULTS, PLANS, type SiteType } from "../../shared/pricing";
import { paymentsMode } from "./dodo";
import { notifyWhileTrue } from "./notices";
import { applyOrder, cardToken, CONFIRM_MS, createOrder, dayOf as day, DISPUTED, hostingActiveFrom, hostingClaim, hostingRecord, settings, STILL_ACTIVE, type HostingRecord } from "./orders";
import { eachPage } from "./pages";
import { serviceProvider } from "./services";

/** Part of the publish transaction: the three included months start once, at the first publication. */
export const startHosting = (env: AppEnv, projectId: string, t: number, versionId: string) =>
  env.DB.prepare("INSERT INTO site_hosting (project_id, started_at, included_until, updated_at) SELECT id, ?, ?, ? FROM projects WHERE id = ? AND is_demo = 0 AND EXISTS (SELECT 1 FROM site_versions WHERE id = ?) ON CONFLICT(project_id) DO NOTHING")
    .bind(t, addMonths(t, INCLUDED_MONTHS), t, projectId, versionId);

export async function monthlyPrice(env: AppEnv, type: SiteType): Promise<number> {
  const s = await settings(env, [`hosting_fee_amount_${type}`]);
  return monthlyCents({ [type]: s[`hosting_fee_amount_${type}`] }, type, HOSTING_DEFAULTS[type]);
}

/** SQL: a payment for this site hasn't been settled. `mode` and the project are bound. */
const UNSETTLED = "EXISTS (SELECT 1 FROM service_orders WHERE project_id = ? AND kind = 'hosting' AND mode = ? AND applied_at IS NULL AND status IN ('created','redirected','review'))";
/** The same, leaving out payment pages: those are the customer's to finish, a card charge is ours. */
const OURS_UNSETTLED = "EXISTS (SELECT 1 FROM service_orders WHERE project_id = ? AND kind = 'hosting' AND mode = ? AND applied_at IS NULL AND (status = 'review' OR (auto = 1 AND status IN ('created','redirected'))))";

interface Due extends HostingRecord { id: string; name: string; site_type: SiteType; owner_id: string; email: string; uname: string }

/** Reminders, renewals on saved cards, and pausing. Does nothing until an admin switches charging on. */
export async function hostingTick(env: AppEnv, siteUrl: string, limit = 200): Promise<void> {
  const activeFrom = await hostingActiveFrom(env);
  if (!activeFrom) return;
  const t = now(), mode = paymentsMode(env), provider = serviceProvider(env);
  // After a switch between test and live, work the dates out again before acting on them.
  for (const r of (await env.DB.prepare("SELECT project_id FROM site_hosting WHERE paid_mode IS NOT NULL AND paid_mode != ? LIMIT 100").bind(mode).all<{ project_id: string }>()).results) await hostingRecord(env, r.project_id);
  const prices = Object.fromEntries(await Promise.all((["personal", "business", "ecommerce"] as const).map(async (k) => [k, await monthlyPrice(env, k)]))) as Record<SiteType, number>;
  // Only sites that end within a month, or have ended, need anything. Paused ones stay a few days longer, in case we stopped before their email.
  const end = "MAX(h.included_until, COALESCE(h.paid_through, 0))";
  const load = async (after: string, size: number) => (await env.DB.prepare(`SELECT h.*, h.project_id AS id, p.name, p.site_type, p.owner_id, u.email, u.name AS uname FROM site_hosting h
      JOIN projects p ON p.id = h.project_id JOIN users u ON u.id = p.owner_id JOIN published_sites ps ON ps.project_id = p.id
      WHERE h.project_id > ? AND ps.status = 'live' AND p.deleted_at IS NULL AND p.is_demo = 0 AND COALESCE(h.paid_mode, ?) = ? AND ${end} < ? AND (h.state != 'paused' OR ${end} > ?)
      ORDER BY h.project_id LIMIT ?`).bind(after, mode, mode, t + 31 * DAY, t - (GRACE_DAYS + 3) * DAY, size).all<Due>()).results;
  await eachPage(env, "hosting_cursor", limit, load, async (h) => {
    const c = coverage(h, t, activeFrom), left = (c.coveredUntil - t) / DAY;
    const price = prices[h.site_type], manage = `${siteUrl}/projects/${h.project_id}/publish`;
    if (c.phase !== h.state) {
      // Only if nothing was paid, given or switched off since we read this site. A site isn't hidden while its money may be on the way.
      const wait = c.phase === "paused" ? ` AND NOT ${OURS_UNSETTLED}` : "";
      const r = await env.DB.prepare(`UPDATE site_hosting SET state = ?, updated_at = ? WHERE project_id = ? AND state = ? AND rev = ? AND ${STILL_ACTIVE}${wait}`)
        .bind(c.phase, t, h.project_id, h.state, h.rev, String(activeFrom), ...(wait ? [h.project_id, mode] : [])).run();
      if (!r.meta.changes) return;
    }
    if (c.phase === "paused") {
      await notifyWhileTrue(env, `paused:${h.project_id}:${c.coveredUntil}`, { to: h.email, subject: `Your website "${h.name}" is paused`, text: `Your ImprintSites subscription ended on ${day(c.coveredUntil)}, so the site is no longer visible to visitors. Everything is saved. Renew to bring it back straight away:\n${manage}\n\nWe keep your content for at least ${KEEP_DAYS} days.\n` });
      return;
    }
    const card = h.auto_renew && provider?.savedCards ? await cardToken(env, h.project_id, provider.id) : null;
    // Never more than the customer agreed to. If the price has gone up since, they are asked first, and pay by hand until they say yes.
    const agreed = !!card && price > 0 && price <= card.agreedCents;
    if (card && price > card.agreedCents) await notifyWhileTrue(env, `price:${h.project_id}:${price}:${card.agreedCents}`, { to: h.email, subject: `The price for "${h.name}" has changed`, text: `Your ImprintSites subscription is now $${(price / 100).toFixed(2)} a month. You agreed to automatic payments of $${(card.agreedCents / 100).toFixed(2)}, so we won't charge your card until you agree to the new price. You can do that, or pay another way, here:\n${manage}\n\nYour site is covered until ${day(c.coveredUntil)}.\n` });
    if (card && agreed && left <= 0) {
      // Never before the period the customer already has is over. Then on day 0, 3, 6, 9 and 12, once each.
      const tryNo = Math.floor(-left);
      if (tryNo < GRACE_DAYS && tryNo % 3 === 0) {
        await createOrder(env, {
          kind: "hosting", projectId: h.project_id, userId: h.owner_id, email: card.email, name: h.uname || h.name, months: 1, cents: price, currency: "USD", description: `ImprintSites subscription, ${h.name}`, returnUrl: manage, siteUrl, card: card.token,
          // Taking money back moves the due date back too. It also switches renewal off, and that moment makes the next charge a new one.
          dedupeKey: `renew:${mode}:${h.project_id}:${c.coveredUntil}:${tryNo}:${h.auto_off_at ?? 0}`, claim: hostingClaim(env, h.project_id, c.coveredUntil), coveredUntil: c.coveredUntil,
          // Still agreed to at this price, still due, not in dispute, nothing else under way, and the bank hasn't already asked them to confirm this month's charge.
          onlyIf: {
            sql: `EXISTS (SELECT 1 FROM site_hosting WHERE project_id = ? AND rev = ? AND auto_renew = 1) AND ${STILL_ACTIVE} AND NOT ${UNSETTLED} AND NOT ${DISPUTED}
              AND EXISTS (SELECT 1 FROM project_cards WHERE project_id = ? AND provider = ? AND mode = ? AND agreed_cents >= ?)
              AND NOT EXISTS (SELECT 1 FROM service_orders WHERE project_id = ? AND kind = 'hosting' AND mode = ? AND covered_until = ? AND auto = 1 AND action_url IS NOT NULL)`,
            args: [h.project_id, h.rev, String(activeFrom), h.project_id, mode, h.project_id, h.project_id, provider!.id, mode, price, h.project_id, mode, c.coveredUntil],
          },
        });
      }
      if (tryNo < 3) return; // no "please pay" email while the card is being charged
    }
    if (c.phase === "grace") {
      await notifyWhileTrue(env, `grace:${h.project_id}:${c.coveredUntil}`, { to: h.email, subject: `Renew "${h.name}" by ${day(c.pausesAt)}`, text: `Your ImprintSites subscription ended on ${day(c.coveredUntil)}. Your site stays online until ${day(c.pausesAt)}. Renew for $${(price / 100).toFixed(2)} a month to keep it online:\n${manage}\n` });
      return;
    }
    const step = [...REMIND_DAYS].reverse().find((d) => left <= d);
    if (step) await notifyWhileTrue(env, `remind:${h.project_id}:${c.coveredUntil}:${step}`, { to: h.email, subject: `"${h.name}" is covered until ${day(c.coveredUntil)}`, text: `Your ${PLANS[h.site_type].shortName.toLowerCase()} site is covered until ${day(c.coveredUntil)}. After that, the ImprintSites subscription is $${(price / 100).toFixed(2)} a month, hosting included.\n\n${agreed ? "It renews on the card you saved. You can switch that off at any time" : "We won't charge you automatically. You can renew now without losing any days"}:\n${manage}\n` });
  });
  await confirmNotices(env, siteUrl, mode);
}

/**
 * The customer's bank wants them to confirm a card charge. Worked out from the charge itself, not from the moment it was
 * made, so a crash or a failed email at that moment can't lose the message. The charge is never repeated.
 */
async function confirmNotices(env: AppEnv, siteUrl: string, mode: string): Promise<void> {
  const rows = await env.DB.prepare(`SELECT o.id, o.project_id, o.amount_cents, o.covered_until, o.created_at, p.name, u.email FROM service_orders o JOIN projects p ON p.id = o.project_id JOIN users u ON u.id = p.owner_id
    WHERE o.kind = 'hosting' AND o.mode = ? AND o.auto = 1 AND o.status = 'redirected' AND o.applied_at IS NULL AND o.action_url IS NOT NULL AND p.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.key = 'confirm:' || o.id) ORDER BY o.created_at LIMIT 100`).bind(mode).all<{ id: string; project_id: string; amount_cents: number; covered_until: number; created_at: number; name: string; email: string }>();
  for (const o of rows.results) {
    // They may have confirmed it already without us hearing. If the payment company can't be asked, the email waits.
    if ((await applyOrder(env, o.id).catch(() => null)) !== "pending") continue;
    await notifyWhileTrue(env, `confirm:${o.id}`, { to: o.email, subject: `Please confirm your payment for "${o.name}"`, text: `Your bank wants you to confirm this month's $${(o.amount_cents / 100).toFixed(2)} ImprintSites subscription payment. Nothing has been taken yet. Open this page and choose "Confirm payment":\n${siteUrl}/projects/${o.project_id}/publish\n\nYour site stays online until ${day(o.covered_until + GRACE_DAYS * DAY)}. If you can't confirm it, you can pay another way on the same page after ${day(o.created_at + CONFIRM_MS)}.\n` });
  }
}
