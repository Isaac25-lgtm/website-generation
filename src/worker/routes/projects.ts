import { Hono } from "hono";
import { z } from "zod";
import { stripOwnerPhotos } from "../../shared/owner-photos";
import type { Ctx, HonoEnv } from "../env";
import { HttpError, baseUrl, now } from "../env";
import { audit, enforceRate, requireUser } from "../lib/auth";
import { newId } from "../lib/crypto";
import { startHosting } from "../lib/hosting";
import { activeEntitlement, draftDoc, loadAssetMeta, loadStore, mayBeSeen, mayPublish, ownedProject, previewToken, RESERVED_SLUGS, saveDraft, uniqueSlug, type ProjectRow } from "../lib/site";
import { aiAvailable, aiJson, CopySuggestion, COPY_JSON_SCHEMA, COPY_SYSTEM, refineSchema, REFINE_SYSTEM } from "../lib/ai";
import { releaseSuggestion, reserveSuggestion, settleSuggestion, SLOT_MESSAGE, suggestionUsage } from "../lib/ai-quota";
import { dodoConfigured, paymentsMode } from "../lib/dodo";
import { generateSiteDoc, switchTemplate, type AnyAnswers } from "../../shared/generate";
import { FONT_KEYS, parseSiteDoc, type SiteDoc } from "../../shared/schema";
import { PLANS, isSiteType } from "../../shared/pricing";
import { getTemplate, TEMPLATE_MAP } from "../../shared/templates";
import { copySlop } from "../../shared/quality";
import { homeAbout, saysForbidden, statedFacts, unsupportedClaim } from "../../shared/facts";
import { applyPatch, currentDesign, patchFromReply, RefinePatch, RefineReply, ruleRefine } from "../../shared/refine";
import { slugify } from "../../shared/util";
import { renderSite } from "../../shared/render";
import { buildZip } from "../lib/zip";
import { getBlob, extFor } from "../lib/storage";

export const projects = new Hono<HonoEnv>();

async function setting(c: Ctx, key: string, fallback: string): Promise<string> {
  const r = await c.env.DB.prepare("SELECT value FROM system_settings WHERE key = ?").bind(key).first<{ value: string }>();
  return r?.value ?? fallback;
}

function summary(p: ProjectRow, extra: Record<string, unknown> = {}) {
  return {
    id: p.id, name: p.name, type: p.site_type, slug: p.slug, templateId: p.template_id, status: p.status,
    revision: p.draft_revision, isDemo: !!p.is_demo, createdAt: p.created_at, updatedAt: p.updated_at,
    price: PLANS[p.site_type].priceCents, ...extra,
  };
}

projects.get("/", async (c) => {
  const u = requireUser(c);
  const rows = await c.env.DB.prepare(
    `SELECT p.*, CASE WHEN ps.status = 'live' AND NOT ${mayBeSeen(c.env)} THEN 'unpublished' ELSE ps.status END AS pub_status, ps.last_published_at, sv.version AS pub_version,
            (SELECT source FROM entitlements e WHERE e.project_id = p.id AND e.status = 'active' ORDER BY created_at DESC LIMIT 1) AS ent_source,
            (SELECT COUNT(*) FROM contact_leads l WHERE l.project_id = p.id AND l.status = 'new') +
            (SELECT COUNT(*) FROM quote_requests q WHERE q.project_id = p.id AND q.status = 'new') AS new_leads,
            (SELECT COUNT(*) FROM orders o WHERE o.project_id = p.id AND o.status = 'pending') AS pending_orders
       FROM projects p
       LEFT JOIN published_sites ps ON ps.project_id = p.id
       LEFT JOIN site_versions sv ON sv.id = ps.current_version_id
      WHERE p.owner_id = ? AND p.deleted_at IS NULL ORDER BY p.updated_at DESC LIMIT 100`,
  ).bind(u.id).all<ProjectRow & { pub_status: string | null; last_published_at: number | null; pub_version: number | null; ent_source: string | null; new_leads: number; pending_orders: number }>();
  return c.json({
    projects: rows.results.map((p) => summary(p, {
      published: p.pub_status === "live", publishedVersion: p.pub_version, lastPublishedAt: p.last_published_at,
      url: p.pub_status === "live" ? `${baseUrl(c)}/s/${p.slug}/` : null, entitlement: p.ent_source, newLeads: p.new_leads, pendingOrders: p.pending_orders,
    })),
  });
});

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

async function slugStatus(c: Ctx, slug: string): Promise<{ available: boolean; reason?: string }> {
  if (!SLUG_RE.test(slug)) return { available: false, reason: "Use 3–40 lowercase letters, numbers and dashes." };
  if (RESERVED_SLUGS.has(slug) || slug.startsWith("demo-")) return { available: false, reason: "That address is reserved." };
  const taken = await c.env.DB.prepare("SELECT 1 FROM projects WHERE slug = ?").bind(slug).first();
  return taken ? { available: false, reason: "That address is already taken." } : { available: true };
}

projects.get("/slug-available", async (c) => {
  const u = requireUser(c);
  await enforceRate(c.env, `slugcheck:${u.id}`, 120, 600);
  const slug = (c.req.query("slug") || "").trim().toLowerCase();
  const st = await slugStatus(c, slug);
  // Offer the nearest free alternative so people are never stuck on a taken name.
  const suggestion = !st.available && /^[a-z0-9-]{3,40}$/.test(slug) ? await uniqueSlug(c.env, slug.replace(/^-+|-+$/g, "").slice(0, 34)) : undefined;
  return c.json({ slug, ...st, suggestion });
});

projects.post("/", async (c) => {
  const u = requireUser(c);
  const body = z.object({ type: z.string(), name: z.string().trim().min(1).max(80), slug: z.string().trim().toLowerCase().max(40).optional(), templateId: z.string().max(40).optional(), answers: z.record(z.string(), z.unknown()).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!body.success || !isSiteType(body.data.type)) throw new HttpError(400, "Choose a website type and name.");
  await enforceRate(c.env, `newproj:${u.id}`, 30, 86400, "You've created many projects today. Please continue with an existing one.");
  const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM projects WHERE owner_id = ? AND deleted_at IS NULL").bind(u.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= 25) throw new HttpError(400, "You've reached the limit of 25 projects. Delete unused drafts to create more.");
  const type = body.data.type;
  const tpl = getTemplate(body.data.templateId, type);
  const id = newId("prj");
  let slug: string;
  if (body.data.slug) {
    const st = await slugStatus(c, body.data.slug);
    if (!st.available) throw new HttpError(409, `Web address not available: ${st.reason}`, "slug_unavailable");
    slug = body.data.slug;
  } else slug = await uniqueSlug(c.env, slugify(body.data.name, 40));
  const t = now();
  const answers = stripOwnerPhotos(body.data.answers ?? {});
  if (JSON.stringify(answers).length > 200_000) throw new HttpError(413, "Your answers are too long.");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO projects (id, owner_id, site_type, name, slug, template_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)").bind(id, u.id, type, body.data.name, slug, tpl.id, t, t),
    c.env.DB.prepare("INSERT INTO project_members (project_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)").bind(id, u.id, t),
    c.env.DB.prepare("INSERT INTO project_intake (project_id, step, data_json, updated_at) VALUES (?, 0, ?, ?)").bind(id, JSON.stringify(answers), t),
  ]);
  return c.json({ id, slug });
});

projects.get("/:id", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const [intake, pub, ent, versions, jobs] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT step, data_json, completed_at, updated_at FROM project_intake WHERE project_id = ?").bind(p.id),
    c.env.DB.prepare("SELECT ps.status, ps.first_published_at, ps.last_published_at, sv.version, sv.id AS version_id FROM published_sites ps LEFT JOIN site_versions sv ON sv.id = ps.current_version_id WHERE ps.project_id = ?").bind(p.id),
    c.env.DB.prepare("SELECT id, source, created_at FROM entitlements WHERE project_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").bind(p.id),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM site_versions WHERE project_id = ?").bind(p.id),
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM generation_jobs WHERE project_id = ? AND kind IN ('ai_copy','ai_refine') AND counted = 1 AND status = 'succeeded'").bind(p.id),
  ]);
  const ir = intake.results[0] as any;
  const pr = pub.results[0] as any;
  const valid = await activeEntitlement(c.env, p.id);
  return c.json({
    project: summary(p, { contentRightsAck: !!p.content_rights_ack_at, aiReviewAck: !!p.ai_review_ack_at }),
    intake: ir ? { step: ir.step, answers: stripOwnerPhotos(JSON.parse(ir.data_json || "{}")), completedAt: ir.completed_at } : { step: 0, answers: {} },
    doc: draftDoc(p),
    publish: pr ? { status: pr.status, version: pr.version, versionId: pr.version_id, firstPublishedAt: pr.first_published_at, lastPublishedAt: pr.last_published_at, url: `${baseUrl(c)}/s/${p.slug}/` } : null,
    entitlement: valid ? { source: valid.source } : (ent.results[0] ? { source: (ent.results[0] as any).source, invalidInThisMode: true } : null),
    versions: (versions.results[0] as any)?.n ?? 0,
    ai: { available: aiAvailable(c.env), used: (jobs.results[0] as any)?.n ?? 0, limit: Number(await setting(c, "ai_generations_per_project", "20")) },
    payments: { configured: dodoConfigured(c.env), mode: paymentsMode(c.env) },
  });
});

projects.patch("/:id", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const body = z.object({ name: z.string().trim().min(1).max(80).optional(), slug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, "Use 3–40 lowercase letters, numbers and dashes.").optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) throw new HttpError(400, body.error.issues[0]?.message || "Invalid input");
  if (body.data.slug && body.data.slug !== p.slug) {
    if (RESERVED_SLUGS.has(body.data.slug) || body.data.slug.startsWith("demo-")) throw new HttpError(400, "That address is reserved. Choose another.");
    const taken = await c.env.DB.prepare("SELECT 1 FROM projects WHERE slug = ? AND id != ?").bind(body.data.slug, p.id).first();
    if (taken) throw new HttpError(409, "That address is already taken.");
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE projects SET slug = ?, updated_at = ? WHERE id = ?").bind(body.data.slug, now(), p.id),
      c.env.DB.prepare("UPDATE published_sites SET slug = ? WHERE project_id = ?").bind(body.data.slug, p.id),
    ]);
  }
  if (body.data.name) await c.env.DB.prepare("UPDATE projects SET name = ?, updated_at = ? WHERE id = ?").bind(body.data.name, now(), p.id).run();
  return c.json({ ok: true });
});

projects.delete("/:id", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  if (p.is_demo) throw new HttpError(400, "Demo projects can't be deleted.");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE projects SET deleted_at = ?, status = 'deleted', slug = slug || '-deleted-' || ? WHERE id = ?").bind(now(), now(), p.id),
    c.env.DB.prepare("UPDATE published_sites SET status = 'unpublished', slug = slug || '-deleted-' || ? WHERE project_id = ?").bind(now(), p.id),
  ]);
  await audit(c.env, u.id, "project.deleted", "project", p.id);
  return c.json({ ok: true });
});

projects.post("/:id/duplicate", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const id = newId("prj");
  const slug = await uniqueSlug(c.env, `${p.slug}-copy`);
  const t = now();
  const intake = await c.env.DB.prepare("SELECT data_json FROM project_intake WHERE project_id = ?").bind(p.id).first<{ data_json: string }>();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO projects (id, owner_id, site_type, name, slug, template_id, status, draft_json, draft_revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)").bind(id, u.id, p.site_type, `${p.name} (copy)`.slice(0, 80), slug, p.template_id, p.draft_json ? "preview_ready" : "draft", p.draft_json ? JSON.stringify(stripOwnerPhotos(JSON.parse(p.draft_json))) : null, t, t),
    c.env.DB.prepare("INSERT INTO project_members (project_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)").bind(id, u.id, t),
    c.env.DB.prepare("INSERT INTO project_intake (project_id, step, data_json, updated_at) VALUES (?, 0, ?, ?)").bind(id, JSON.stringify(stripOwnerPhotos(JSON.parse(intake?.data_json || "{}"))), t),
  ]);
  return c.json({ id });
});

// ───── Intake (wizard autosave) ─────
projects.put("/:id/intake", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const text = await c.req.text();
  if (text.length > 250_000) throw new HttpError(413, "Your answers are too long. Shorten some text and try again.");
  const body = z.object({ step: z.number().int().min(0).max(30), answers: z.record(z.string(), z.unknown()), templateId: z.string().max(40).optional(), contentRightsAck: z.boolean().optional() }).safeParse(JSON.parse(text || "{}"));
  if (!body.success) throw new HttpError(400, "Invalid answers.");
  const stmts = [c.env.DB.prepare("UPDATE project_intake SET step = ?, data_json = ?, updated_at = ? WHERE project_id = ?").bind(body.data.step, JSON.stringify(stripOwnerPhotos(body.data.answers)), now(), p.id)];
  if (body.data.templateId && TEMPLATE_MAP[body.data.templateId]?.type === p.site_type) stmts.push(c.env.DB.prepare("UPDATE projects SET template_id = ?, updated_at = ? WHERE id = ?").bind(body.data.templateId, now(), p.id));
  if (body.data.contentRightsAck) {
    stmts.push(c.env.DB.prepare("UPDATE projects SET content_rights_ack_at = ? WHERE id = ?").bind(now(), p.id));
    stmts.push(c.env.DB.prepare("INSERT INTO consents (id, user_id, project_id, kind, version, created_at) VALUES (?, ?, ?, 'content_rights', '2026-11-20', ?)").bind(newId("cns"), u.id, p.id, now()));
  }
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

// ───── Generation ─────
async function logJob(c: Ctx, projectId: string, userId: string, kind: "deterministic" | "rule_refine", status: string, extra: { provider?: string; error?: string } = {}) {
  await c.env.DB.prepare("INSERT INTO generation_jobs (id, project_id, user_id, kind, status, provider, error, created_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(newId("gen"), projectId, userId, kind, status, extra.provider ?? null, extra.error?.slice(0, 500) ?? null, now(), now()).run();
}

/** An AI result that has not been delivered yet. Call `settle` once the draft is saved (or could not be). */
interface PendingAi { settle: (delivered: boolean) => Promise<void> }

async function polishCopy(c: Ctx, p: ProjectRow, userId: string, doc: SiteDoc, opts: { firstBuild?: boolean; request?: string } = {}): Promise<{ doc: SiteDoc; ai: { used: boolean; error?: string; adds?: string }; pending?: PendingAi }> {
  if (!aiAvailable(c.env)) return { doc, ai: { used: false, error: "AI is not enabled on this platform yet." } };
  const home = doc.pages.find((pg) => pg.slug === "")!;
  const hero = home.sections.find((s) => s.kind === "hero");
  // The home page shows the opening of the About text; the fullest version is what gets polished.
  const about = doc.pages.flatMap((pg) => pg.sections).filter((s) => s.kind === "about").sort((x, y) => y.data.body.length - x.data.body.length)[0];
  const services = doc.pages.flatMap((pg) => pg.sections).find((s) => s.kind === "services" || s.kind === "projects");
  const items: { title: string; description: string }[] = services?.kind === "services" ? services.data.items : services?.kind === "projects" ? services.data.items : [];
  const input = {
    siteType: doc.type, name: doc.brand.name, tagline: doc.brand.tagline,
    heroHeading: hero?.kind === "hero" ? hero.data.heading : "", heroSubheading: hero?.kind === "hero" ? hero.data.subheading : "",
    about: about?.data.body ?? "",
    services: items.map((i) => ({ title: i.title, description: i.description })),
  };
  const request = opts.request ?? "";
  const slot = await reserveSuggestion(c.env, { projectId: p.id, userId, kind: "ai_copy", firstBuild: opts.firstBuild });
  if (!slot.ok) return { doc, ai: { used: false, error: SLOT_MESSAGE[slot.reason] } };
  const r = await aiJson(c.env, { system: COPY_SYSTEM, user: JSON.stringify(request ? { ...input, ownerRequest: request } : input), jsonSchema: COPY_JSON_SCHEMA, schema: CopySuggestion, maxTokens: 1400 });
  if (!r.ok && r.limit) { await releaseSuggestion(c.env, slot.id); return { doc, ai: { used: false, error: SLOT_MESSAGE[r.limit] } }; }
  if (!r.ok) {
    await settleSuggestion(c.env, slot.id, "failed", { model: r.model, error: r.error });
    return { doc, ai: { used: false, error: "The AI service didn't return a valid result, so your original text was kept." } };
  }
  const usage = { model: r.model, inputTokens: r.inputTokens, outputTokens: r.outputTokens };
  // Any suggested field with cliché phrasing, emoji or a claim the customer never made is dropped, keeping their own words.
  // So is anything they asked to leave out. What they ask to add is their claim, not a checked fact: it is named so they can confirm it.
  const site = JSON.stringify(input), stated = statedFacts(request), facts = `${site}. ${stated}`;
  const clean = (x: string) => (copySlop(x) || unsupportedClaim(x, facts) || saysForbidden(x, request) ? "" : x);
  const d = { ...r.data, heroHeading: clean(r.data.heroHeading), heroSubheading: clean(r.data.heroSubheading), about: clean(r.data.about), seoDescription: clean(r.data.seoDescription), serviceDescriptions: r.data.serviceDescriptions.map(clean) };
  const pages = doc.pages.map((pg) => ({
    ...pg,
    sections: pg.sections.map((s) => {
      if (s.kind === "hero" && pg.slug === "" && input.heroHeading && d.heroHeading) return { ...s, aiSuggested: true, data: { ...s.data, heading: d.heroHeading, subheading: input.heroSubheading ? d.heroSubheading || s.data.subheading : s.data.subheading } };
      if (s.kind === "about" && input.about && d.about && s.data.body) return { ...s, aiSuggested: true, data: { ...s.data, body: s.data.body === input.about ? d.about : homeAbout(d.about) } };
      if ((s.kind === "services") && d.serviceDescriptions.length === s.data.items.length) return { ...s, aiSuggested: true, data: { ...s.data, items: s.data.items.map((it, i) => ({ ...it, description: it.description ? d.serviceDescriptions[i] || it.description : it.description })) } };
      if ((s.kind === "projects") && d.serviceDescriptions.length === s.data.items.length) return { ...s, aiSuggested: true, data: { ...s.data, items: s.data.items.map((it, i) => ({ ...it, description: it.description ? d.serviceDescriptions[i] || it.description : it.description })) } };
      return s;
    }),
  }));
  const next = { ...doc, pages, seo: { ...doc.seo, description: d.seoDescription || doc.seo.description } };
  const parsed = parseSiteDoc(next);
  if (!parsed.ok) {
    await settleSuggestion(c.env, slot.id, "failed", { ...usage, error: "rejected by validation" });
    return { doc, ai: { used: false, error: "The AI text didn't pass our checks, so your original text was kept. This didn't use a suggestion." } };
  }
  if (textOf(parsed.doc) === textOf(doc)) {
    await settleSuggestion(c.env, slot.id, "failed", { ...usage, error: "no change" });
    return { doc, ai: { used: false, error: request ? "AI couldn't do that with the facts on your site, so nothing changed. This didn't use a suggestion. To add something new, write it out, for example: say we open on Sundays." : "The AI had no improvements to suggest, so nothing changed. This didn't use a suggestion." } };
  }
  const adds = stated && [d.heroHeading, d.heroSubheading, d.about, d.seoDescription, ...d.serviceDescriptions].some((x) => x && unsupportedClaim(x, site)) ? stated.slice(0, 200) : undefined;
  return { doc: parsed.doc, ai: { used: true, adds }, pending: { settle: (ok) => settleSuggestion(c.env, slot.id, ok ? "succeeded" : "failed", { ...usage, error: ok ? undefined : "draft changed before it could be saved" }) } };
}

/** The document's wording and design, without the "AI suggested" flags, to tell a real change from none. */
const textOf = (doc: SiteDoc) => JSON.stringify(doc, (k, v) => (k === "aiSuggested" ? undefined : v));

/** Save, then count the suggestion. If the save fails (someone else edited first), it isn't counted. */
async function deliver(pending: PendingAi | undefined, save: () => Promise<unknown>): Promise<void> {
  try { await save(); } catch (e) { await pending?.settle(false); throw e; }
  await pending?.settle(true);
}

/** How the customer wants the wording to read, in their own words. Optional. */
const wordingRequest = z.string().trim().max(400).default("").catch("");

projects.post("/:id/generate", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const body = z.object({ useAi: z.boolean().default(false), wording: wordingRequest }).parse(await c.req.json().catch(() => ({})));
  await enforceRate(c.env, `gen:${u.id}`, 40, 3600, "You've generated many times in the last hour. Please wait a little.");
  const intake = await c.env.DB.prepare("SELECT data_json FROM project_intake WHERE project_id = ?").bind(p.id).first<{ data_json: string }>();
  const answers = stripOwnerPhotos(JSON.parse(intake?.data_json || "{}")) as AnyAnswers;
  let doc: SiteDoc;
  try { doc = generateSiteDoc(p.site_type, p.template_id, answers); }
  catch (e) {
    await logJob(c, p.id, u.id, "deterministic", "failed", { error: (e as Error).message });
    throw new HttpError(422, "Some answers couldn't be used. Check the highlighted fields and try again.");
  }
  await logJob(c, p.id, u.id, "deterministic", "succeeded", { provider: "builtin" });
  let ai: { used: boolean; error?: string; adds?: string } = { used: false };
  let pending: PendingAi | undefined;
  if (body.useAi) ({ doc, ai, pending } = await polishCopy(c, p, u.id, doc, { firstBuild: true, request: body.wording }));
  const rev = p.draft_revision + 1;
  await deliver(pending, () => saveDraft(c.env, p.id, doc, rev, u.id, ai.used ? "Generated with AI copy suggestions" : "Generated from your answers", true, { reviewAgain: true }));
  await c.env.DB.prepare("UPDATE project_intake SET completed_at = ? WHERE project_id = ?").bind(now(), p.id).run();
  return c.json({ doc, revision: rev, ai });
});

/** Store a suggested version beside the draft. The customer compares the two and keeps or discards it; nothing changes meanwhile. */
async function propose(c: Ctx, p: ProjectRow, kind: "design" | "copy", doc: SiteDoc, note: string): Promise<{ id: string }> {
  const id = newId("prop"), clean = stripOwnerPhotos(doc);
  await c.env.DB.prepare(`INSERT INTO design_proposals (project_id, id, kind, base_revision, doc_json, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET id = excluded.id, kind = excluded.kind, base_revision = excluded.base_revision, doc_json = excluded.doc_json, note = excluded.note, created_at = excluded.created_at`)
    .bind(p.id, id, kind, p.draft_revision, JSON.stringify(clean), note, now()).run();
  return { id };
}

projects.post("/:id/proposal/:prop/keep", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const r = await c.env.DB.prepare("SELECT kind, base_revision, doc_json, note FROM design_proposals WHERE id = ? AND project_id = ?").bind(c.req.param("prop"), p.id).first<{ kind: string; base_revision: number; doc_json: string; note: string }>();
  if (!r) throw new HttpError(404, "That suggestion is no longer available. Ask for it again.", "not_found");
  if (r.base_revision !== p.draft_revision) throw new HttpError(409, "Your site changed after this suggestion was made, so it can't be used any more. Ask for it again to include your changes.", "conflict");
  const parsed = parseSiteDoc(JSON.parse(r.doc_json));
  if (!parsed.ok) throw new HttpError(422, "That change couldn't be applied safely.");
  const rev = p.draft_revision + 1;
  await saveDraft(c.env, p.id, parsed.doc, rev, u.id, r.note, true, { reviewAgain: r.kind === "copy", accept: c.req.param("prop") });
  return c.json({ doc: parsed.doc, revision: rev });
});

projects.delete("/:id/proposal/:prop", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  await c.env.DB.prepare("DELETE FROM design_proposals WHERE id = ? AND project_id = ?").bind(c.req.param("prop"), p.id).run();
  return c.json({ ok: true });
});

const copyBody = z.object({ preview: z.boolean().default(false).catch(false), request: wordingRequest });

projects.post("/:id/ai/copy", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const doc = draftDoc(p);
  if (!doc) throw new HttpError(400, "Generate your site first.");
  await enforceRate(c.env, `ai:${u.id}`, 30, 3600);
  const body = copyBody.parse(await c.req.json().catch(() => ({})) ?? {});
  const r = await polishCopy(c, p, u.id, doc, { request: body.request });
  if (!r.ai.used) throw new HttpError(503, r.ai.error || "AI unavailable", "ai_unavailable");
  if (body.preview) {
    let proposal = { id: "" };
    await deliver(r.pending, async () => { proposal = await propose(c, p, "copy", r.doc, "AI copy suggestions"); });
    return c.json({ proposal, engine: "ai", explanation: "Suggested wording. Check that everything in it is true.", note: r.ai.adds ? `It adds something you asked for that isn't on your site yet: “${r.ai.adds}”. Keep it only if that's right.` : "", ai: await suggestionUsage(c.env, p.id) });
  }
  const rev = p.draft_revision + 1;
  await deliver(r.pending, () => saveDraft(c.env, p.id, r.doc, rev, u.id, "AI copy suggestions", true, { reviewAgain: true }));
  return c.json({ doc: r.doc, revision: rev });
});

projects.post("/:id/refine", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const doc = draftDoc(p);
  if (!doc) throw new HttpError(400, "Generate your site first.");
  const body = z.object({ request: z.string().trim().min(2).max(400), preferAi: z.boolean().default(true), preview: z.boolean().default(false) }).safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) throw new HttpError(400, "Describe the change you want.");
  await enforceRate(c.env, `refine:${u.id}`, 60, 3600);
  let patch: RefinePatch | null = null;
  let engine: "ai" | "rules" = "rules";
  let note = "";
  let pending: PendingAi | undefined;
  const slot = body.data.preferAi && aiAvailable(c.env) ? await reserveSuggestion(c.env, { projectId: p.id, userId: u.id, kind: "ai_refine" }) : null;
  if (slot && !slot.ok) note = `${SLOT_MESSAGE[slot.reason]} The built-in designer handled this request instead.`;
  if (slot?.ok) {
    const design = currentDesign(doc);
    const r = await aiJson(c.env, { system: REFINE_SYSTEM, user: `Current design: ${JSON.stringify(design)}${doc.inspiration ? `\nThe design they like: ${JSON.stringify(doc.inspiration)}` : ""}\nRequest: ${body.data.request}`, jsonSchema: refineSchema(design, FONT_KEYS), schema: RefineReply, maxTokens: 400, temperature: 0.2 });
    const usage = { model: r.model, inputTokens: r.ok ? r.inputTokens : undefined, outputTokens: r.ok ? r.outputTokens : undefined };
    const wanted = r.ok ? patchFromReply(doc, r.data, body.data.request) : null;
    const tried = wanted ? parseSiteDoc(applyPatch(doc, wanted)) : null;
    if (wanted && tried?.ok && textOf(tried.doc) !== textOf(doc)) {
      patch = wanted; engine = "ai";
      pending = { settle: (ok) => settleSuggestion(c.env, slot.id, ok ? "succeeded" : "failed", { ...usage, error: ok ? undefined : "draft changed before it could be saved" }) };
    } else if (!r.ok && r.limit) {
      await releaseSuggestion(c.env, slot.id);
      note = `${SLOT_MESSAGE[r.limit]} The built-in designer handled this request instead.`;
    } else {
      await settleSuggestion(c.env, slot.id, "failed", { ...usage, error: !r.ok ? r.error : tried?.ok ? "no change" : "rejected by validation" });
      note = "AI couldn't make this change, so the built-in designer handled it. This didn't use a suggestion.";
    }
  }
  if (!patch) { patch = ruleRefine(doc, body.data.request); await logJob(c, p.id, u.id, "rule_refine", "succeeded", { provider: "builtin" }); }
  const next = applyPatch(doc, patch);
  const parsed = parseSiteDoc(next);
  if (!parsed.ok) throw new HttpError(422, "That change couldn't be applied safely.");
  const same = textOf(parsed.doc) === textOf(doc);
  // Asked for something the site already has: say that, rather than "Applied".
  if (same && patch.explanation.startsWith("Applied")) { patch = { ...patch, explanation: "Your design already has this, so there's nothing to change." }; if (note) note = "This didn't use a suggestion."; }
  if (body.data.preview) {
    // Nothing to compare.
    if (same) return c.json({ proposal: null, engine, explanation: patch.explanation, note, ai: await suggestionUsage(c.env, p.id) });
    let proposal = { id: "" };
    await deliver(pending, async () => { proposal = await propose(c, p, "design", parsed.doc, `Refine: ${body.data.request.slice(0, 120)}`); });
    return c.json({ proposal, engine, explanation: patch.explanation, note, ai: await suggestionUsage(c.env, p.id) });
  }
  const rev = p.draft_revision + 1;
  await deliver(pending, () => saveDraft(c.env, p.id, parsed.doc, rev, u.id, `Refine: ${body.data.request.slice(0, 120)}`, true));
  return c.json({ doc: parsed.doc, revision: rev, engine, explanation: patch.explanation, note });
});

// ───── Draft editing ─────
projects.put("/:id/draft", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const text = await c.req.text();
  if (text.length > 600_000) throw new HttpError(413, "This site is too large to save. Remove some content.");
  const body = z.object({ doc: z.unknown(), baseRevision: z.number().int(), checkpoint: z.boolean().default(false), note: z.string().max(160).optional() }).safeParse(JSON.parse(text || "{}"));
  if (!body.success) throw new HttpError(400, "Invalid request.");
  const parsed = parseSiteDoc(body.data.doc);
  if (body.data.baseRevision !== p.draft_revision) {
    // The same save sent again, because our answer to the first one never arrived.
    if (parsed.ok && body.data.baseRevision < p.draft_revision && p.draft_json === JSON.stringify(stripOwnerPhotos(parsed.doc))) return c.json({ ok: true, revision: p.draft_revision });
    throw new HttpError(409, "This site was changed in another tab or by another person. Reload to get the latest version.", "conflict", { revision: p.draft_revision });
  }
  if (!parsed.ok) throw new HttpError(422, `Couldn't save: ${parsed.error}`, "invalid_doc");
  if (parsed.doc.type !== p.site_type) throw new HttpError(422, "Site type can't be changed.");
  if (!TEMPLATE_MAP[parsed.doc.templateId] || TEMPLATE_MAP[parsed.doc.templateId].type !== p.site_type) throw new HttpError(422, "Unknown template.");
  const rev = p.draft_revision + 1;
  await saveDraft(c.env, p.id, parsed.doc, rev, u.id, body.data.note ?? null, body.data.checkpoint);
  return c.json({ ok: true, revision: rev });
});

projects.post("/:id/template", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const body = z.object({ templateId: z.string().max(40) }).parse(await c.req.json().catch(() => ({})));
  const tpl = TEMPLATE_MAP[body.templateId];
  if (!tpl || tpl.type !== p.site_type) throw new HttpError(400, "That template isn't available for this site type.");
  const doc = draftDoc(p);
  const rev = p.draft_revision + 1;
  if (doc) {
    const intake = await c.env.DB.prepare("SELECT data_json FROM project_intake WHERE project_id = ?").bind(p.id).first<{ data_json: string }>();
    const answers = stripOwnerPhotos(JSON.parse(intake?.data_json || "{}")) as AnyAnswers;
    const next = switchTemplate(doc, tpl.id, { ...(answers.inspiration?.tokens ?? {}), ...(answers.style ?? {}) });
    await saveDraft(c.env, p.id, next, rev, u.id, `Template: ${tpl.name}`, true);
    return c.json({ doc: next, revision: rev });
  }
  await c.env.DB.prepare("UPDATE projects SET template_id = ?, updated_at = ? WHERE id = ?").bind(tpl.id, now(), p.id).run();
  return c.json({ ok: true });
});

projects.get("/:id/history", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const r = await c.env.DB.prepare("SELECT id, revision, note, created_at FROM draft_history WHERE project_id = ? ORDER BY created_at DESC LIMIT 50").bind(p.id).all();
  return c.json({ history: r.results });
});

projects.post("/:id/history/:hid/restore", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const h = await c.env.DB.prepare("SELECT doc_json, revision FROM draft_history WHERE id = ? AND project_id = ?").bind(c.req.param("hid"), p.id).first<{ doc_json: string; revision: number }>();
  if (!h) throw new HttpError(404, "Checkpoint not found.");
  const parsed = parseSiteDoc(JSON.parse(h.doc_json));
  if (!parsed.ok) throw new HttpError(422, "That checkpoint can't be restored.");
  const rev = p.draft_revision + 1;
  await saveDraft(c.env, p.id, parsed.doc, rev, u.id, `Restored checkpoint from revision ${h.revision}`, true);
  return c.json({ doc: parsed.doc, revision: rev });
});

projects.post("/:id/preview-link", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const exp = now() + 7 * 24 * 3600_000;
  return c.json({ url: `${baseUrl(c)}/preview/${p.id}/?t=${encodeURIComponent(await previewToken(c.env, p.id, exp))}`, expiresAt: exp });
});

// ───── Publishing ─────
function publishProblems(doc: SiteDoc, p: ProjectRow, storeCount: number): string[] {
  const problems: string[] = [];
  if (!doc.brand.name.trim()) problems.push("Add your site or business name.");
  if (doc.type === "ecommerce") {
    const st = doc.store;
    if (!st || !st.paymentMethods.length) problems.push("Choose at least one way for customers to pay.");
    if (!st || !st.fulfillment.length) problems.push("Add at least one delivery or pickup option.");
    if (!st?.returnsPolicy.trim()) problems.push("Write your returns & refunds policy.");
    if (!st?.shippingPolicy.trim()) problems.push("Write your delivery & shipping policy.");
    if (!st?.privacyNote.trim()) problems.push("Write a short privacy notice for buyers.");
    if (!st?.prohibitedAck) problems.push("Confirm that you will not sell prohibited goods.");
    if (storeCount === 0) problems.push("Add at least one active product.");
  }
  return problems;
}

/** Something changed while we were publishing, so nothing was written. Say what. */
async function refusePublish(c: Ctx, projectId: string): Promise<never> {
  const p = await c.env.DB.prepare("SELECT status, deleted_at FROM projects WHERE id = ?").bind(projectId).first<{ status: string; deleted_at: number | null }>();
  if (!p || p.deleted_at) throw new HttpError(404, "Project not found.", "not_found");
  if (p.status === "suspended") throw new HttpError(403, "This site has been suspended. Contact support.");
  if (!(await activeEntitlement(c.env, projectId))) throw new HttpError(402, "Publishing requires an active purchase.", "payment_required");
  throw new HttpError(409, "Your site was changed in another window while it was being published. Check it, then publish again.", "conflict");
}

projects.post("/:id/publish", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const body = z.object({ contentRightsAck: z.boolean().default(false), aiReviewAck: z.boolean().default(false) }).parse(await c.req.json().catch(() => ({})));
  const doc = draftDoc(p);
  if (!doc) throw new HttpError(400, "Generate your site before publishing.");
  if (p.status === "suspended") throw new HttpError(403, "This site has been suspended. Contact support.");
  const ent = await activeEntitlement(c.env, p.id);
  if (!ent) throw new HttpError(402, `Publishing requires the one-time ${PLANS[p.site_type].shortName} fee.`, "payment_required");
  if (!p.content_rights_ack_at && !body.contentRightsAck) throw new HttpError(400, "Please confirm you have the rights to the content and images on your site.", "rights_ack_required");
  const hasAi = doc.pages.some((pg) => pg.sections.some((s) => s.aiSuggested));
  if (hasAi && !p.ai_review_ack_at && !body.aiReviewAck) throw new HttpError(400, "Please confirm you've reviewed the AI-suggested text for accuracy.", "ai_ack_required");
  const products = doc.type === "ecommerce" ? await c.env.DB.prepare("SELECT COUNT(*) AS n FROM products WHERE project_id = ? AND status = 'active'").bind(p.id).first<{ n: number }>() : { n: 0 };
  const problems = publishProblems(doc, p, products?.n ?? 0);
  if (doc.type === "ecommerce" && doc.store) {
    // Never publish prices in a currency other than the store's; amounts are not converted automatically (audit #1).
    const other = await c.env.DB.prepare("SELECT currency, COUNT(*) AS n FROM products WHERE project_id = ? AND status = 'active' AND currency != ? GROUP BY currency").bind(p.id, doc.store.currency).all<{ currency: string; n: number }>();
    for (const row of other.results) problems.push(`${row.n} product${row.n === 1 ? " is" : "s are"} priced in ${row.currency}, but your store currency is ${doc.store.currency}. Prices aren't converted automatically: update ${row.n === 1 ? "it" : "them"} (or regenerate your site after changing the store currency) before publishing.`);
  }
  if (problems.length) throw new HttpError(422, "A few things are needed before publishing.", "not_ready", { problems });
  const vid = newId("ver");
  const t = now();
  // Paid for, not suspended, and the draft checked above: asked again in the write itself, so a refund or suspension that
  // lands in between wins. Everything after the first statement happens only if that one did.
  const may = mayPublish(c.env, p.id, p.draft_revision), done = "EXISTS (SELECT 1 FROM site_versions WHERE id = ?)";
  const stmts = [
    // The number is taken inside the write, so two publishes at the same moment can't collide on one version.
    c.env.DB.prepare(`INSERT INTO site_versions (id, project_id, version, doc_json, created_by, created_at, note) SELECT ?, ?, (SELECT COALESCE(MAX(version), 0) + 1 FROM site_versions WHERE project_id = ?), ?, ?, ?, ? WHERE ${may.sql}`).bind(vid, p.id, p.id, JSON.stringify(doc), u.id, t, `Published revision ${p.draft_revision}`, ...may.args),
    c.env.DB.prepare(`INSERT INTO published_sites (project_id, slug, current_version_id, status, first_published_at, last_published_at) SELECT id, slug, ?, 'live', ?, ? FROM projects WHERE id = ? AND ${done}
      ON CONFLICT(project_id) DO UPDATE SET current_version_id = excluded.current_version_id, slug = excluded.slug, status = 'live', last_published_at = excluded.last_published_at`).bind(vid, t, t, p.id, vid),
    c.env.DB.prepare(`UPDATE projects SET status = 'published', updated_at = ? WHERE id = ? AND ${done}`).bind(t, p.id, vid),
    startHosting(c.env, p.id, t, vid),
    c.env.DB.prepare("INSERT INTO publication_jobs (id, project_id, user_id, action, version, status, created_at) SELECT ?, ?, ?, 'publish', version, 'succeeded', ? FROM site_versions WHERE id = ?").bind(newId("pub"), p.id, u.id, t, vid),
  ];
  const agree = (column: "content_rights_ack_at" | "ai_review_ack_at", kind: string) => stmts.push(
    c.env.DB.prepare(`UPDATE projects SET ${column} = ? WHERE id = ? AND ${done}`).bind(t, p.id, vid),
    c.env.DB.prepare(`INSERT INTO consents (id, user_id, project_id, kind, version, created_at) SELECT ?, ?, ?, ?, '2026-11-20', ? WHERE ${done}`).bind(newId("cns"), u.id, p.id, kind, t, vid));
  if (body.contentRightsAck && !p.content_rights_ack_at) agree("content_rights_ack_at", "content_rights");
  if (hasAi && body.aiReviewAck) agree("ai_review_ack_at", "ai_review");
  const [wrote] = await c.env.DB.batch(stmts);
  if (!wrote.meta.changes) await refusePublish(c, p.id);
  const version = (await c.env.DB.prepare("SELECT version FROM site_versions WHERE id = ?").bind(vid).first<{ version: number }>())!.version;
  await audit(c.env, u.id, "site.published", "project", p.id, { version, entitlement: ent.source });
  return c.json({ ok: true, version, url: `${baseUrl(c)}/s/${p.slug}/` });
});

projects.post("/:id/unpublish", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  if (p.is_demo) throw new HttpError(400, "Demo sites stay published.");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE published_sites SET status = 'unpublished' WHERE project_id = ? AND status = 'live'").bind(p.id),
    c.env.DB.prepare("UPDATE projects SET status = 'preview_ready', updated_at = ? WHERE id = ? AND status = 'published'").bind(now(), p.id),
    c.env.DB.prepare("INSERT INTO publication_jobs (id, project_id, user_id, action, status, created_at) VALUES (?, ?, ?, 'unpublish', 'succeeded', ?)").bind(newId("pub"), p.id, u.id, now()),
  ]);
  await audit(c.env, u.id, "site.unpublished", "project", p.id);
  return c.json({ ok: true });
});

projects.get("/:id/versions", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const [vers, cur] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id, version, note, created_at FROM site_versions WHERE project_id = ? ORDER BY version DESC LIMIT 50").bind(p.id),
    c.env.DB.prepare("SELECT current_version_id, status FROM published_sites WHERE project_id = ?").bind(p.id),
  ]);
  return c.json({ versions: vers.results, current: (cur.results[0] as any)?.current_version_id ?? null, status: (cur.results[0] as any)?.status ?? null });
});

projects.post("/:id/versions/:vid/rollback", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const v = await c.env.DB.prepare("SELECT id, version FROM site_versions WHERE id = ? AND project_id = ?").bind(c.req.param("vid"), p.id).first<{ id: string; version: number }>();
  if (!v) throw new HttpError(404, "Version not found.");
  if (p.status === "suspended") throw new HttpError(403, "This site has been suspended.");
  if (!(await activeEntitlement(c.env, p.id))) throw new HttpError(402, "Publishing requires an active purchase.", "payment_required");
  // The same rule as publishing: checked in the write, and the rest follows from the record of it.
  const may = mayPublish(c.env, p.id), job = newId("pub"), t = now(), done = "EXISTS (SELECT 1 FROM publication_jobs WHERE id = ?)";
  const [wrote] = await c.env.DB.batch([
    c.env.DB.prepare(`INSERT INTO publication_jobs (id, project_id, user_id, action, version, status, created_at) SELECT ?, ?, ?, 'rollback', ?, 'succeeded', ? WHERE ${may.sql} AND EXISTS (SELECT 1 FROM published_sites WHERE project_id = ?)`).bind(job, p.id, u.id, v.version, t, ...may.args, p.id),
    c.env.DB.prepare(`UPDATE published_sites SET current_version_id = ?, status = 'live', last_published_at = ? WHERE project_id = ? AND ${done}`).bind(v.id, t, p.id, job),
    c.env.DB.prepare(`UPDATE projects SET status = 'published', updated_at = ? WHERE id = ? AND ${done}`).bind(t, p.id, job),
  ]);
  if (!wrote.meta.changes) await refusePublish(c, p.id);
  await audit(c.env, u.id, "site.rollback", "project", p.id, { version: v.version });
  return c.json({ ok: true, version: v.version });
});

// ───── Leads ─────
projects.get("/:id/leads", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const [leads, quotes] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id, name, email, phone, message, page, status, created_at FROM contact_leads WHERE project_id = ? ORDER BY created_at DESC LIMIT 200").bind(p.id),
    c.env.DB.prepare("SELECT id, name, email, phone, service, budget, timeline, details, status, created_at FROM quote_requests WHERE project_id = ? ORDER BY created_at DESC LIMIT 200").bind(p.id),
  ]);
  return c.json({ leads: leads.results, quotes: quotes.results });
});

projects.patch("/:id/leads/:lid", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const body = z.object({ status: z.enum(["new", "read", "archived"]), kind: z.enum(["contact", "quote"]) }).parse(await c.req.json());
  const table = body.kind === "quote" ? "quote_requests" : "contact_leads";
  await c.env.DB.prepare(`UPDATE ${table} SET status = ? WHERE id = ? AND project_id = ?`).bind(body.status, c.req.param("lid"), p.id).run();
  return c.json({ ok: true });
});

/** The files a site refers to: every `assetId`, wherever it sits. The same characters in ordinary text don't count. */
function assetRefs(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) assetRefs(x, out);
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (k === "assetId" && typeof x === "string") out.add(x); else assetRefs(x, out); }
  return out;
}

// ───── Export (static HTML + JSON + assets as a ZIP) ─────
projects.get("/:id/export", async (c) => {
  const u = requireUser(c);
  const p = await ownedProject(c, u, c.req.param("id"));
  const doc = draftDoc(p);
  if (!doc) throw new HttpError(400, "Nothing to export yet.");
  await enforceRate(c.env, `export:${u.id}`, 10, 3600);
  const tpl = getTemplate(doc.templateId, doc.type);
  const all = await c.env.DB.prepare("SELECT id, mime, storage, storage_key FROM site_assets WHERE project_id = ? AND deleted_at IS NULL AND visibility = 'public'").bind(p.id).all<{ id: string; mime: string; storage: string; storage_key: string }>();
  const store = doc.type === "ecommerce" ? await loadStore(c.env, p.id) : undefined;
  // Only public files a page or product names as its picture or document. Inspiration screenshots and unused uploads stay with the account.
  const used = assetRefs([doc, store]);
  const assets = { results: all.results.filter((a) => used.has(a.id)) };
  const extMap = Object.fromEntries(assets.results.map((a) => [a.id, extFor(a.mime)]));
  const ctx = { mode: "export" as const, basePath: "", projectId: p.id, apiBase: baseUrl(c), assetUrl: (id: string) => `/assets/${id}.${extMap[id] ?? "bin"}`, assets: await loadAssetMeta(c.env, p.id), store, platformName: c.env.APP_NAME, platformUrl: baseUrl(c), renderedAt: now() };
  const files: { name: string; data: Uint8Array }[] = [];
  const enc = new TextEncoder();
  for (const page of doc.pages) files.push({ name: page.slug ? `${page.slug}/index.html` : "index.html", data: enc.encode(renderSite(doc, tpl, ctx, page.slug).html) });
  if (store) {
    for (const prod of store.products) files.push({ name: `product/${prod.handle}/index.html`, data: enc.encode(renderSite(doc, tpl, ctx, `product/${prod.handle}`).html) });
    for (const k of ["cart", "checkout", "policies/returns", "policies/shipping", "policies/privacy"]) files.push({ name: `${k}/index.html`, data: enc.encode(renderSite(doc, tpl, ctx, k).html) });
  }
  // Make the copy complete: the built-in photos and the 3D scene travel with it instead of being loaded from us.
  const origin = baseUrl(c), needed = new Set<string>();
  const dec = new TextDecoder();
  for (const f of files) {
    const html = dec.decode(f.data).replace(new RegExp(`${origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(/(?:stock/[a-z0-9-]+\\.webp|vendor/scenes3d\\.js))`, "g"), (_m, path: string) => { needed.add(path); return path; });
    f.data = enc.encode(html);
  }
  for (const path of needed) {
    const r = await c.env.ASSETS.fetch(new Request(new URL(path, c.req.url)));
    if (r.ok) files.push({ name: path.slice(1), data: new Uint8Array(await r.arrayBuffer()) });
  }
  files.push({ name: "site.json", data: enc.encode(JSON.stringify(stripOwnerPhotos(doc), null, 2)) });
  files.push({ name: "README.txt", data: enc.encode(`Static export of "${p.name}" from ${c.env.APP_NAME}.\nUpload these files to the root of any static host. Forms and store checkout keep sending to ${baseUrl(c)} while your project exists there.\nsite.json contains your full site content in structured form.\n`) });
  for (const a of assets.results) {
    const blob = await getBlob(c.env, a.storage, a.storage_key);
    if (!blob) continue;
    const data = blob instanceof ArrayBuffer ? new Uint8Array(blob) : new Uint8Array(await new Response(blob).arrayBuffer());
    files.push({ name: `assets/${a.id}.${extFor(a.mime)}`, data });
  }
  const zip = buildZip(files);
  await audit(c.env, u.id, "project.exported", "project", p.id);
  return new Response(zip, { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${p.slug}-export.zip"`, "cache-control": "no-store" } });
});
