import { describe, expect, it } from "vitest";
import worker from "../../src/worker/index";
import { generateSiteDoc } from "../../src/shared/generate";
import { PERSONAS } from "../../src/shared/demo";
import { freshEnv, seedProject } from "../helpers/d1";

// The whole Worker, as reached through a customer's own address.
const PID = "prj_test000001";
function setup(type = "business", tpl = "b-meridian") {
  const x = freshEnv({ PUBLIC_BASE_URL: "https://imprints.test", ASSETS: { fetch: async (r: Request) => new Response(`BUILDER ${new URL(r.url).pathname}`) } });
  seedProject(x.db, PID, type);
  const doc = generateSiteDoc(type as never, tpl, PERSONAS[tpl].answers);
  x.db.prepare("INSERT INTO site_versions (id, project_id, version, doc_json, created_at) VALUES ('ver_1', ?, 1, ?, 1)").run(PID, JSON.stringify(doc));
  x.db.exec(`INSERT INTO entitlements (id, project_id, user_id, site_type, source, status, created_at) VALUES ('ent_1','${PID}','usr_1','${type}','payment_live','active',1);`);
  x.db.exec(`INSERT INTO published_sites (project_id, slug, current_version_id, status, first_published_at, last_published_at) VALUES ('${PID}','jinja-cakes','ver_1','live',1,1);
    INSERT INTO domains (id, project_id, hostname, kind, status, source, created_at, updated_at) VALUES ('dom_1','${PID}','www.jinjacakes.com','custom','active','owned',1,1);`);
  const get = async (url: string, init?: RequestInit) => { const r = await worker.fetch(new Request(url, init), x.env, { waitUntil() {}, passThroughOnException() {} } as never); return { status: r.status, headers: r.headers, text: await r.text() }; };
  return { ...x, doc, get };
}

describe("a customer's own address", () => {
  it("shows their site at the root, with links that stay on their address", async () => {
    const x = setup();
    const home = await x.get("https://www.jinjacakes.com/");
    expect(home.status).toBe(200);
    expect(home.text).toContain(x.doc.brand.name);
    expect(home.text).not.toContain("/s/jinja-cakes");
    expect(home.text).toContain('<link rel="canonical" href="https://www.jinjacakes.com/">');
    const about = x.doc.pages.find((p) => p.slug)!;
    expect(home.text).toContain(`href="/${about.slug}"`);
    expect((await x.get(`https://www.jinjacakes.com/${about.slug}`)).status).toBe(200);
    expect((await x.get("https://www.jinjacakes.com/nothing-here")).status).toBe(404);
    expect((await x.get("https://www.jinjacakes.com/sitemap.xml")).text).toContain(`https://www.jinjacakes.com/${about.slug}`);
  });
  it("never exposes the builder, sign-in or private APIs", async () => {
    const x = setup();
    for (const path of ["/api/config", "/api/auth/me", "/api/projects", "/api/admin/overview", "/dashboard", "/login", "/preview/prj_x/", "/s/demo-store/", "/healthz", "/assets/index.js"]) {
      const r = await x.get(`https://www.jinjacakes.com${path}`);
      expect(r.text, path).not.toContain("BUILDER");
      expect(r.status, path).toBe(404);
    }
    expect((await x.get("https://www.jinjacakes.com/api/auth/login", { method: "POST", body: "{}" })).status).toBe(404);
    // Forms reach the public API (rejected here only for their content).
    expect((await x.get(`https://www.jinjacakes.com/api/public/sites/${PID}/leads`, { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "x" }, body: "{}" })).status).toBe(400);
  });
  it("the free address forwards to it; unknown hosts show nothing; the builder still works", async () => {
    const x = setup();
    const r = await x.get("https://imprints.test/s/jinja-cakes/contact");
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://www.jinjacakes.com/contact");
    expect((await x.get("https://stranger.example/")).status).toBe(404);
    expect((await x.get("https://imprints.test/pricing")).text).toBe("BUILDER /pricing");
    expect((await x.get("https://imprints.test/api/config")).text).toContain('"prices"');
    expect((await x.get("https://imprints.test/api/nope")).status).toBe(404);
  });
  it("a store works end to end on its own address", async () => {
    const x = setup("ecommerce", "e-couture");
    const r = await x.get("https://www.jinjacakes.com/shop");
    expect(r.status).toBe(200);
    expect(r.text).toContain('href="/cart"');
  });
  it("a lapsed subscription hides the site and its forms, only while charging is on", async () => {
    const x = setup();
    x.db.exec(`INSERT INTO site_hosting (project_id, started_at, included_until, state, updated_at) VALUES ('${PID}',1,1,'paused',1)`);
    expect((await x.get("https://www.jinjacakes.com/")).status).toBe(200);
    x.db.exec("UPDATE system_settings SET value='active' WHERE key='hosting_fee_status'");
    for (const u of ["https://www.jinjacakes.com/", "https://imprints.test/s/jinja-cakes/"]) { const r = await x.get(u); expect(r.status).toBe(404); expect(r.text).toContain("This website is paused."); }
    expect((await x.get(`https://www.jinjacakes.com/api/public/sites/${PID}/leads`, { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "x" }, body: JSON.stringify({ kind: "contact", name: "A", message: "hello there", email: "a@b.co", elapsed: 9000 }) })).status).toBe(404);
  });
});
