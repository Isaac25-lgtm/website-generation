import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { generateSiteDoc } from "../../src/shared/generate";
import { PERSONAS } from "../../src/shared/demo";
import { HttpError } from "../../src/worker/env";
import { assets } from "../../src/worker/routes/assets";
import { projects } from "../../src/worker/routes/projects";
import { sites } from "../../src/worker/routes/sites";
import { freshEnv, seedProject } from "../helpers/d1";

// docs/integrity-review-783a4df.md, finding 10: a screenshot shown to us for inspiration is someone else's work.
// It stays between the customer and us.
const PID = "prj_test000001";
const PNG = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
function setup() {
  const x = freshEnv({ PUBLIC_BASE_URL: "https://imprints.test", ASSETS: { fetch: async () => new Response("x") } });
  seedProject(x.db);
  const app = new Hono(); let as: any = { id: "usr_1", email: "a@b.test", name: "T", role: "customer" };
  app.onError((e, c) => c.json({ error: e.message }, (e instanceof HttpError ? e.status : 500) as 400));
  app.use("*", async (c, next) => { c.set("user" as never, as as never); await next(); });
  app.route("/p", projects as never).route("/a", assets as never).route("/", sites as never);
  const get = (path: string, init?: RequestInit) => app.request(path, init, x.env as never, { waitUntil() {}, passThroughOnException() {} } as never);
  const upload = async (purpose?: string) => { const f = new FormData(); f.append("file", new File([PNG], "a.png", { type: "image/png" })); if (purpose) f.append("purpose", purpose); return ((await (await get(`/a/projects/${PID}/assets`, { method: "POST", body: f })).json()) as any).asset; };
  const row = (id: string) => x.db.prepare("SELECT kind, visibility FROM site_assets WHERE id = ?").get(id);
  return { ...x, get, upload, row, visitor: () => { as = null; } };
}

describe("inspiration screenshots", () => {
  it("are private from the moment they are uploaded", async () => {
    const x = setup(), shot = await x.upload("inspiration"), photo = await x.upload();
    expect(x.row(shot.id)).toEqual({ kind: "screenshot", visibility: "private" });
    expect(x.row(photo.id)).toEqual({ kind: "image", visibility: "public" });
    expect((await x.get(`/media/${shot.id}`)).status).toBe(200); // the owner still sees it
    x.visitor(); expect((await x.get(`/media/${shot.id}`)).status).toBe(404); expect((await x.get(`/media/${photo.id}`)).status).toBe(200);
  });
  it("become private even if an older page uploads them the ordinary way", async () => {
    const x = setup(), a = await x.upload();
    const r = await x.get(`/a/projects/${PID}/inspiration/screenshot`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ colors: ["#112233", "#ffffff"], assetId: a.id }) });
    expect(r.status).toBe(200); expect(x.row(a.id)).toMatchObject({ visibility: "private" });
  });
});

describe("the downloaded copy", () => {
  it("contains only the files the pages show, and never a private one", async () => {
    const x = setup(), used = await x.upload(), mentioned = await x.upload(), unused = await x.upload(), shot = await x.upload("inspiration");
    const doc = generateSiteDoc("business", "b-meridian", PERSONAS["b-meridian"].answers);
    doc.brand.logo = { assetId: used.id, alt: "", caption: "" } as never;
    doc.brand.tagline = `Ask about ${mentioned.id}`; // an id in ordinary words isn't a picture
    const hero = doc.pages[0].sections.find((s: any) => s.type === "gallery" || s.data?.image) as any; if (hero?.data?.image) hero.data.image = { assetId: shot.id, alt: "", caption: "" };
    x.db.prepare("UPDATE projects SET draft_json = ? WHERE id = ?").run(JSON.stringify(doc), PID);
    const r = await x.get(`/p/${PID}/export`); expect(r.status).toBe(200);
    const names = Buffer.from(await r.arrayBuffer()).toString("latin1").match(/assets\/ast_[a-z0-9]+\.\w+(?=[^"')]*PNG)|assets\/ast_[a-z0-9]+\.png(?=\x89PNG)/g) ?? [];
    expect(new Set(names)).toEqual(new Set([`assets/${used.id}.png`]));
    for (const a of [mentioned, unused, shot]) expect(names.join()).not.toContain(a.id);
  });
});
