import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../../src/worker/index";
import { generateSiteDoc } from "../../src/shared/generate";
import { NO_RECENT, recommendTemplates, scoreTemplate, shortlist } from "../../src/shared/match";
import { likedTokens, templateGoals } from "../../src/shared/taste";
import { TEMPLATES } from "../../src/shared/templates";
import { totp } from "../../src/worker/lib/admin-step";
import { aiSpend, costMicros, holdSpend, settleSpend } from "../../src/worker/lib/ai-budget";
import { aiJson, refineSchema } from "../../src/worker/lib/ai";
import { sha256Hex } from "../../src/worker/lib/crypto";
import { currentDesign, RefineReply } from "../../src/shared/refine";
import { FONT_KEYS } from "../../src/shared/schema";
import { freshEnv, seedProject } from "../helpers/d1";

const PID = "prj_test000001";
const doc = () => generateSiteDoc("business", "b-meridian", { businessName: "Acme", description: "We repair phones in Kampala.", services: [{ title: "Screens", description: "Cracked screens replaced." }], about: "We fix phones in Kampala." });

/** The whole Worker with signed-in people: the site's owner, a stranger, and an administrator. */
async function setup(env: Record<string, unknown> = {}) {
  const x = freshEnv({ SESSION_SECRET: "s".repeat(32), PUBLIC_BASE_URL: "https://i.test", ASSETS: { fetch: async () => new Response("app") }, ...env });
  seedProject(x.db, PID, "business");
  x.db.prepare("UPDATE projects SET draft_json = ?, draft_revision = 1 WHERE id = ?").run(JSON.stringify(doc()), PID);
  const add = async (id: string, role: string) => {
    if (id !== "usr_1") x.db.prepare("INSERT INTO users (id, email, name, role, status, email_verified, created_at, updated_at) VALUES (?, ?, 'T', ?, 'active', 1, 1, 1)").run(id, `${id}@t.test`, role);
    x.db.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, 1, ?)").run(await sha256Hex(`token-${id}`), id, Date.now() + 9e9);
  };
  await add("usr_1", "customer"); await add("usr_other", "customer"); await add("usr_admin", "admin");
  const call = async (path: string, as: string | null, body?: unknown, method = body === undefined ? "GET" : "POST") => {
    const r = await worker.fetch(new Request(`https://i.test${path}`, { method, headers: { "x-requested-with": "t", ...(as ? { cookie: `is_session=token-${as}` } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }), x.env, { waitUntil() {}, passThroughOnException() {} } as never);
    const text = await r.text(); let json: any = {}; try { json = JSON.parse(text); } catch { /* a page */ }
    return { status: r.status, text, json };
  };
  const project = () => x.db.prepare("SELECT draft_json, draft_revision FROM projects WHERE id = ?").get(PID) as { draft_json: string; draft_revision: number };
  return { ...x, call, project };
}
afterEach(() => { vi.useRealTimers(); });

const aiSays = (out: unknown, usage: unknown = { prompt_tokens: 100, completion_tokens: 50 }) => { const run = vi.fn(async () => ({ response: JSON.stringify(out), usage })); return { AI: { run }, run }; };

describe("before and after", () => {
  it("shows a suggestion without touching the site, then keeps it", async () => {
    const x = await setup();
    const r = await x.call(`/api/projects/${PID}/refine`, "usr_1", { request: "dark mode", preview: true });
    expect(r.status).toBe(200);
    expect(x.project().draft_revision).toBe(1);
    const before = await x.call(`/preview/${PID}/`, "usr_1"), after = await x.call(`/preview/${PID}/?proposal=${r.json.proposal.id}`, "usr_1");
    expect(before.status).toBe(200); expect(after.status).toBe(200);
    const dark = JSON.parse((x.db.prepare("SELECT doc_json FROM design_proposals").get() as any).doc_json).theme;
    expect(dark.mode).toBe("dark"); expect(after.text).toContain(dark.colors.bg); expect(after.text).not.toBe(before.text);
    const kept = await x.call(`/api/projects/${PID}/proposal/${r.json.proposal.id}/keep`, "usr_1", {});
    expect(kept.json.revision).toBe(2); expect(JSON.parse(x.project().draft_json).theme.mode).toBe("dark");
    expect((await x.call(`/api/projects/${PID}/proposal/${r.json.proposal.id}/keep`, "usr_1", {})).status).toBe(404); // only once
  });
  it("discarding changes nothing", async () => {
    const x = await setup();
    const r = await x.call(`/api/projects/${PID}/refine`, "usr_1", { request: "dark mode", preview: true });
    expect((await x.call(`/api/projects/${PID}/proposal/${r.json.proposal.id}`, "usr_1", undefined, "DELETE")).status).toBe(200);
    expect(JSON.parse(x.project().draft_json)).toEqual(JSON.parse(JSON.stringify(JSON.parse(x.project().draft_json)))); expect(x.project().draft_revision).toBe(1);
    expect((await x.call(`/preview/${PID}/?proposal=${r.json.proposal.id}`, "usr_1")).status).toBe(404);
  });
  it("never overwrites edits made after the suggestion", async () => {
    const x = await setup();
    const r = await x.call(`/api/projects/${PID}/refine`, "usr_1", { request: "dark mode", preview: true });
    x.db.prepare("UPDATE projects SET draft_revision = 2 WHERE id = ?").run(PID);
    expect((await x.call(`/api/projects/${PID}/proposal/${r.json.proposal.id}/keep`, "usr_1", {})).status).toBe(409);
  });
  it("nobody else can see, keep or discard it, even with a share link", async () => {
    const x = await setup();
    const id = (await x.call(`/api/projects/${PID}/refine`, "usr_1", { request: "dark mode", preview: true })).json.proposal.id;
    const share = (await x.call(`/api/projects/${PID}/preview-link`, "usr_1", {})).json.url as string | undefined;
    if (share) { const u = new URL(share); expect((await x.call(`${u.pathname}${u.search}`, null)).status).toBe(200); expect((await x.call(`${u.pathname}${u.search}&proposal=${id}`, null)).status).toBe(404); }
    for (const who of ["usr_other", null]) expect((await x.call(`/preview/${PID}/?proposal=${id}`, who)).status).toBe(404);
    expect((await x.call(`/api/projects/${PID}/proposal/${id}/keep`, "usr_other", {})).status).toBe(404);
    expect((await x.call(`/api/projects/${PID}/proposal/${id}`, "usr_other", undefined, "DELETE")).status).toBe(404);
    expect(x.db.prepare("SELECT COUNT(*) AS n FROM design_proposals").get()).toEqual({ n: 1 });
  });
  it("says so when a request changes nothing", async () => {
    const x = await setup();
    const r = await x.call(`/api/projects/${PID}/refine`, "usr_1", { request: "hmmm", preview: true });
    expect(r.json.proposal).toBeNull(); expect(r.json.explanation).toMatch(/couldn.t tell what/);
  });
  it("counts an AI suggestion that was shown, and reports how many are left", async () => {
    const { AI } = aiSays({ theme: { primary: "#123456", cardStyle: "glass" }, explanation: "Deeper blue." });
    const x = await setup({ AI });
    const r = await x.call(`/api/projects/${PID}/refine`, "usr_1", { request: "deeper blue", preview: true });
    expect(r.json).toMatchObject({ engine: "ai", ai: { used: 1, limit: 20 } });
    const theme = JSON.parse((x.db.prepare("SELECT doc_json FROM design_proposals").get() as any).doc_json).theme;
    expect(theme.colors.primary).toBe("#123456"); expect(theme.cardStyle).not.toBe("glass"); // nobody asked for glass
    expect((await x.call(`/api/projects/${PID}`, "usr_1")).json.ai).toMatchObject({ used: 1, limit: 20 });
  });
  it("describes what really changed, and says so when the site already has it", async () => {
    const now = currentDesign(doc()), { AI } = aiSays({ theme: { ...now, primary: "#7a4b2a" }, heroVariant: "keep", explanation: "I also changed your prices." });
    const x = await setup({ AI });
    expect((await x.call(`/api/projects/${PID}/refine`, "usr_1", { request: "brown", preview: true })).json).toMatchObject({ engine: "ai", explanation: "A new main colour." });
    const z = await setup({ AI: aiSays({ theme: { ...now, density: "airy" }, heroVariant: "keep" }).AI });
    z.db.prepare("UPDATE projects SET draft_json = ? WHERE id = ?").run(JSON.stringify({ ...doc(), theme: { ...doc().theme, density: "airy" } }), PID);
    const r = await z.call(`/api/projects/${PID}/refine`, "usr_1", { request: "more space", preview: true });
    expect(r.json).toMatchObject({ proposal: null, ai: { used: 0 } }); expect(r.json.explanation).toMatch(/already has this/);
  });
  it("polished wording drops invented claims and keeps the customer's words", async () => {
    const { AI } = aiSays({ heroHeading: "Kampala's trusted phone repairs", heroSubheading: "", about: "We fix phones here in Kampala.", serviceDescriptions: ["Cracked screens replaced in 30 minutes."], seoDescription: "" });
    const x = await setup({ AI });
    const r = await x.call(`/api/projects/${PID}/ai/copy`, "usr_1", { preview: true });
    expect(r.status).toBe(200);
    const saved = (x.db.prepare("SELECT doc_json FROM design_proposals").get() as any).doc_json as string;
    expect(saved).not.toMatch(/trusted|30 minutes/); expect(saved).toContain("We repair phones in Kampala"); expect(saved).toContain("We fix phones here in Kampala.");
  });
});

describe("polishing the wording as asked", () => {
  const out = { heroHeading: "Phone repairs in Kampala, open on Sundays", heroSubheading: "", about: "Free screen checks, done fast.", serviceDescriptions: [""], seoDescription: "" };
  const asked = (run: any) => JSON.parse(run.mock.calls[0][1].messages[1].content).ownerRequest;
  const shown = (x: any) => (x.db.prepare("SELECT doc_json FROM design_proposals").get() as any)?.doc_json as string | undefined;
  it("sends the request to the AI and allows a fact the owner states in it, but no other claim", async () => {
    const { AI, run } = aiSays(out), x = await setup({ AI });
    const r = await x.call(`/api/projects/${PID}/ai/copy`, "usr_1", { preview: true, request: "faster to read, and say we open on Sundays" });
    expect(r.status).toBe(200); expect(asked(run)).toBe("faster to read, and say we open on Sundays");
    expect(shown(x)).toContain("open on Sundays"); expect(shown(x)).not.toMatch(/Free screen|done fast/);
  });
  it("an empty box is a general tidy-up, and an unusable one is ignored", async () => {
    for (const request of [undefined, "   ", 7, "x".repeat(401)]) {
      const { AI, run } = aiSays({ ...out, heroHeading: "Phone repairs in Kampala" }), x = await setup({ AI });
      expect((await x.call(`/api/projects/${PID}/ai/copy`, "usr_1", { preview: true, request })).status).toBe(200);
      expect(asked(run)).toBeUndefined();
    }
  });
  it("says how to add a new fact when nothing could be used, and doesn't count it", async () => {
    const { AI } = aiSays({ heroHeading: "Certified phone repairs", heroSubheading: "", about: "", serviceDescriptions: [], seoDescription: "" }), x = await setup({ AI });
    const r = await x.call(`/api/projects/${PID}/ai/copy`, "usr_1", { preview: true, request: "sound more official" });
    expect(r.status).toBe(503); expect(r.json.error).toMatch(/facts on your site.*say we open on Sundays/); expect(shown(x)).toBeUndefined();
    expect((await x.call(`/api/projects/${PID}`, "usr_1")).json.ai).toMatchObject({ used: 0 });
  });
});

describe("the monthly limit on AI spending", () => {
  const small = { source: "suggestion" as const, model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", maxInput: 1_000_000, maxOutput: 0 }; // $0.293
  const limit = (x: { db: any }, usd: string) => x.db.prepare("UPDATE system_settings SET value = ? WHERE key = 'ai_monthly_budget_usd'").run(usd);
  it("starts at $25 a month", async () => expect((await aiSpend((await setup()).env)).limitUsd).toBe(25));
  it("twenty calls at once can't pass it together", async () => {
    const x = await setup(); limit(x, "1");
    const r = await Promise.all(Array.from({ length: 20 }, () => holdSpend(x.env, small)));
    expect(r.filter(Boolean)).toHaveLength(3); // 3 × $0.293 fits in $1, a fourth doesn't
    expect((await aiSpend(x.env)).usd).toBeLessThanOrEqual(1);
  });
  it("shrinks to the real cost when the provider reports it, once only, and keeps the worst case when it doesn't", async () => {
    const x = await setup();
    const a = (await holdSpend(x.env, small))!, b = (await holdSpend(x.env, small))!, c = (await holdSpend(x.env, small))!;
    await settleSpend(x.env, a, { input: 1000, output: 100 }); await settleSpend(x.env, a, { input: 0, output: 0 });
    await settleSpend(x.env, b, {}); await settleSpend(x.env, c, { free: true });
    expect((await aiSpend(x.env)).usd).toBeCloseTo((costMicros(small.model, 1000, 100) + 293_000) / 1e6, 6);
  });
  it("an unknown model is never free", () => expect(costMicros("something-new", 1000, 1000)).toBeGreaterThan(costMicros("deepseek-v4-pro", 1000, 1000)));
  it("a new month starts again", async () => {
    const x = await setup(); limit(x, "0.3");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2027-01-31T12:00:00Z") });
    expect(await holdSpend(x.env, small)).not.toBeNull(); expect(await holdSpend(x.env, small)).toBeNull();
    vi.setSystemTime(Date.parse("2027-02-01T00:01:00Z")); expect(await holdSpend(x.env, small)).not.toBeNull();
  });
  it("at the limit no call is made, no suggestion is used, and the built-in designer steps in", async () => {
    const { AI, run } = aiSays({ theme: { mode: "dark" }, explanation: "x" });
    const x = await setup({ AI }); limit(x, "0");
    const r = await x.call(`/api/projects/${PID}/refine`, "usr_1", { request: "dark mode", preview: true });
    expect(run).not.toHaveBeenCalled();
    expect(r.json).toMatchObject({ engine: "rules", ai: { used: 0 } }); expect(r.json.note).toMatch(/paused for the rest of this month/);
    expect(x.db.prepare("SELECT COUNT(*) AS n FROM generation_jobs WHERE kind = 'ai_refine'").get()).toEqual({ n: 0 });
  });
  it("counts both tries when the first answer was unusable", async () => {
    const { AI, run } = aiSays({ nonsense: true });
    const x = await setup({ AI });
    expect((await aiJson(x.env, { system: "s", user: "u", jsonSchema: refineSchema(currentDesign(doc()), FONT_KEYS), schema: RefineReply })).ok).toBe(false);
    expect(run).toHaveBeenCalledTimes(2);
    expect((await aiSpend(x.env)).usd).toBeCloseTo((2 * costMicros("@cf/meta/llama-3.3-70b-instruct-fp8-fast", 100, 50)) / 1e6, 9);
  });
  it("covers the help assistant too", async () => {
    const x = await setup({ DEEPSEEK_API_KEY: "k" }); limit(x, "0");
    const net = vi.fn(); vi.stubGlobal("fetch", net);
    const r = await x.call("/api/assistant", "usr_1", { messages: [{ role: "user", content: "Hello" }], page: "/" });
    vi.unstubAllGlobals();
    expect(net).not.toHaveBeenCalled(); expect(r).toMatchObject({ status: 503, json: { code: "monthly_limit" } });
    expect(x.db.prepare("SELECT reserved_tokens AS r, used_tokens AS u FROM assistant_usage").get()).toEqual({ r: 0, u: 0 });
  });
});

describe("the administrator's second step", () => {
  const code = async (x: { db: any }, secret: string, shift = 0) => { void x; return totp(secret, Math.floor(Date.now() / 30_000) + shift); };
  const issue = async (x: { db: any }, setupCode = "ABCD-EFGH-JKMN-PQRS", ms = 3600_000) => x.db.prepare("INSERT INTO admin_second_step (user_id, setup_hash, setup_expires_at, updated_at) VALUES ('usr_admin', ?, ?, 1)").run(await sha256Hex(setupCode), Date.now() + ms);
  const enrol = async () => {
    const x = await setup(); await issue(x);
    const s = await x.call("/api/auth/admin-step/setup", "usr_admin", { setupCode: "abcd-efgh-jkmn-pqrs" });
    return { ...x, secret: s.json.secret as string, uri: s.json.uri as string };
  };
  it("computes the codes in RFC 6238", async () => {
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890"
    for (const [t, want] of [[59, "287082"], [1111111109, "081804"], [1234567890, "005924"], [20000000000, "353130"]] as const) expect(await totp(secret, Math.floor(t / 30))).toBe(want);
  });
  it("a password alone opens nothing: no admin pages, no other people's sites", async () => {
    const x = await setup();
    expect((await x.call("/api/admin/overview", "usr_admin")).json.code).toBe("admin_step");
    expect((await x.call(`/preview/${PID}/`, "usr_admin")).status).toBe(404);
    expect((await x.call("/api/auth/me", "usr_admin")).json.user).toMatchObject({ isAdmin: true, adminUnlocked: false });
    expect((await x.call("/api/auth/admin-step/setup", "usr_admin", { setupCode: "WRONG-CODE-HERE" })).status).toBe(400);
  });
  it("the setup code connects a phone, and only a working code switches it on", async () => {
    const x = await enrol();
    expect(x.uri).toMatch(/^otpauth:\/\/totp\/ImprintSites%20AI%3Ausr_admin%40t\.test\?secret=[A-Z2-7]{32}&issuer=/);
    expect((x.db.prepare("SELECT secret_enc FROM admin_second_step").get() as any).secret_enc).not.toContain(x.secret);
    expect((await x.call("/api/auth/admin-step/verify", "usr_admin", { code: "000000" })).status).toBe(400);
    const now = await code(x, x.secret);
    expect((await x.call("/api/auth/admin-step/verify", "usr_admin", { code: `${now.slice(0, 3)} ${now.slice(3)}` })).status).toBe(200);
    expect((await x.call("/api/admin/overview", "usr_admin")).status).toBe(200);
    expect((await x.call("/api/auth/admin-step/setup", "usr_admin", { setupCode: "ABCD-EFGH-JKMN-PQRS" })).status).toBe(400); // used up
  });
  it("a code works once, on one session, for eight hours", async () => {
    const x = await enrol();
    const used = await code(x, x.secret);
    await x.call("/api/auth/admin-step/verify", "usr_admin", { code: used });
    expect((await x.call("/api/auth/admin-step/verify", "usr_admin", { code: used })).status).toBe(400);
    x.db.prepare("INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, 'usr_admin', 1, ?)").run(await sha256Hex("token-second"), Date.now() + 9e9);
    expect((await x.call("/api/admin/overview", "second")).json.code).toBe("admin_step");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 8 * 3600_000 + 1000 });
    expect((await x.call("/api/admin/overview", "usr_admin")).json.code).toBe("admin_step");
  });
  it("guessing is stopped after a few tries", async () => {
    const x = await enrol();
    const r = []; for (let i = 0; i < 8; i++) r.push((await x.call("/api/auth/admin-step/verify", "usr_admin", { code: "111111" })).status);
    expect(r.slice(0, 6).every((s) => s === 400)).toBe(true); expect(r[7]).toBe(429);
    expect((await x.call("/api/auth/admin-step/verify", "usr_admin", { code: await code(x, x.secret) })).status).toBe(429);
  });
  it("an expired setup code is useless, and customers can't reach any of it", async () => {
    const x = await setup(); await issue(x, "ABCD-EFGH-JKMN-PQRS", -1);
    expect((await x.call("/api/auth/admin-step/setup", "usr_admin", { setupCode: "ABCD-EFGH-JKMN-PQRS" })).status).toBe(400);
    for (const p of ["/api/auth/admin-step/setup", "/api/auth/admin-step/verify"]) expect((await x.call(p, "usr_1", { setupCode: "ABCD-EFGH-JKMN-PQRS", code: "123456" })).status).toBe(403);
    expect((await x.call("/api/auth/admin-step", null)).status).toBe(401);
  });
});

describe("taste: likes, goals and variety", () => {
  const all = { mode: "dark" as const, primary: "#111111", fontHeading: "lora", radius: "lg" as const, density: "airy" as const, animation: "subtle" as const, headingScale: "lg" as const };
  it("takes only what the customer liked", () => {
    expect(likedTokens(all, [])).toEqual(all);
    expect(likedTokens(all, ["fonts"])).toEqual({ fontHeading: "lora", headingScale: "lg" });
    expect(likedTokens(all, ["colours", "movement"])).toEqual({ mode: "dark", primary: "#111111", animation: "lively" });
    expect(likedTokens(all, ["pictures"])).toEqual({});
  });
  it("every template has a goal, and every goal has a real choice of templates", () => {
    const n: Record<string, number> = {};
    for (const t of TEMPLATES) { const g = templateGoals(t); expect(g.length, t.id).toBeGreaterThan(0); for (const k of g) n[k] = (n[k] ?? 0) + 1; }
    for (const k of ["orders", "work", "enquiries", "bookings", "hired"]) expect(n[k], k).toBeGreaterThanOrEqual(8);
  });
  it("prefers designs not used lately in the same trade, but never over a better match", () => {
    const rows = [{ id: "a", score: 5, hero: "x" }, { id: "b", score: 5, hero: "y" }, { id: "c", score: 4, hero: "z" }];
    for (const seed of ["1", "2", "3", "4"]) expect(shortlist(rows, seed, 1, { templates: { a: 3 }, heroes: { x: 3 } })[0].id).toBe("b");
    expect(shortlist(rows, "1", 2, { templates: { a: 9, b: 9 }, heroes: {} }).map((r) => r.id).sort()).toEqual(["a", "b"]);
    // Whatever the style, a design is only swapped for one that fits exactly as well.
    let swapped = 0;
    for (const mode of ["light", "dark"] as const) for (const serif of [true, false]) for (const type of ["business", "ecommerce", "personal"] as const) {
      const f = { mode, serif, mono: false, radius: "md", glass: false, imageHeavy: false, bold: false, minimal: true };
      const score = (ids: string[]) => ids.map((id) => scoreTemplate(TEMPLATES.find((t) => t.id === id)!, f));
      const usual = recommendTemplates(type, f, "s", 3, NO_RECENT), next = recommendTemplates(type, f, "s", 3, { templates: Object.fromEntries(usual.map((id) => [id, 5])), heroes: {} });
      expect(score(next)).toEqual(score(usual));
      if (next.join() !== usual.join()) swapped++;
    }
    expect(swapped).toBeGreaterThanOrEqual(8);
  });
  it("learns from sites in the same trade without revealing them", async () => {
    const x = await setup();
    const intake = x.db.prepare("INSERT OR REPLACE INTO project_intake (project_id, step, data_json, updated_at) VALUES (?, 0, ?, 1)");
    intake.run(PID, JSON.stringify({ industry: " Plumbing " }));
    const mk = (id: string, industry: string, tpl: string) => { x.db.prepare("INSERT INTO projects (id, owner_id, site_type, name, slug, template_id, status, draft_json, created_at, updated_at) VALUES (?, 'usr_other', 'business', 'Secret Name', ?, ?, 'draft', '{}', ?, 1)").run(id, id, tpl, Date.now()); intake.run(id, JSON.stringify({ industry })); };
    const ask = async () => (await x.call(`/api/projects/${PID}/inspiration/screenshot`, "usr_1", { colors: ["#101010", "#181818", "#cc5511"], notes: "elegant" })).json;
    const first = await ask();
    mk("prj_other00001", "plumbing", first.brief.recommendedTemplates[0]); mk("prj_other00002", "bakery", first.brief.recommendedTemplates[1]);
    const second = await ask();
    expect(second.brief.recommendedTemplates).not.toEqual(first.brief.recommendedTemplates);
    expect(second.brief.recommendedTemplates).not.toContain(first.brief.recommendedTemplates[0]);
    expect(JSON.stringify(second)).not.toContain("Secret");
  });
});
