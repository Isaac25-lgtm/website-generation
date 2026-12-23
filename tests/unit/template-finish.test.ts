import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PERSONAS, demoProductViews } from "../../src/shared/demo";
import { generateSiteDoc } from "../../src/shared/generate";
import { renderSite } from "../../src/shared/render";
import { fullRows } from "../../src/shared/render/store";
import { TEMPLATES, getTemplate } from "../../src/shared/templates";

const page = (type: any, id: string, answers: object) => renderSite(generateSiteDoc(type, id, answers as any, { starters: false }), getTemplate(id, type), { mode: "template", basePath: "", projectId: "p", apiBase: "", assetUrl: (x: string) => x, platformName: "I", platformUrl: "https://i.test", store: { products: [], collections: [] } } as any, "/").html;
const preview = (id: string) => page(getTemplate(id).type, id, PERSONAS[id].answers);

describe("template finish", () => {
  it("a dark veil sits over a photo, never under it, so white headings stay readable", () => {
    const css = preview("b-skyline");
    expect(css).toMatch(/\.hero\.skyline \.bgimg\{[^}]*z-index:0\}/);
    expect(css).toMatch(/\.hero\.skyline::after\{[^}]*z-index:1;/);
  });
  it("two projects or two services share the whole row", () => {
    const two = page("personal", "p-levels", { name: "Ada Obi", bio: "Designer.", projects: [{ title: "One" }, { title: "Two" }] });
    expect(two).toContain('class="grid two"');
    expect(page("personal", "p-levels", { name: "Ada Obi", bio: "Designer.", projects: [{ title: "One" }, { title: "Two" }, { title: "Three" }] })).not.toContain('class="grid two"');
  });
  it("a short About is set large beside its heading, a long one keeps its columns", () => {
    expect(page("personal", "p-boarding", { name: "Ada Obi", bio: "I design calm software." })).toContain("columns brief");
    expect(page("personal", "p-boarding", { name: "Ada Obi", bio: "I design calm software for busy people. ".repeat(20) })).not.toContain("columns brief");
  });
  it.each([{}, { location: "Kampala" }, { location: "Kampala", title: "Designer", skills: "Brand, Web" }, { projects: [{ title: "One" }, { title: "Two" }] }])("the tile grid ends in a full row %#", (extra) => {
    const html = page("personal", "p-bento", { name: "Ada Obi", bio: "Designer.", ...extra });
    const grid = html.slice(html.indexOf('<div class="bgrid">'), html.indexOf("Start a conversation"));
    const tiles = (grid.match(/class="b /g) ?? []).length; // the opening tile covers two cells and the picture four
    expect((tiles + 1 + 3 + Number(grid.match(/--span:(\d)/)![1]) - 1) % 4).toBe(0);
  });
  it("neighbouring portfolios don't all show the same three pictures", () => {
    const sets = TEMPLATES.filter((t) => t.type === "personal").map((t) => ((PERSONAS[t.id].answers as any).projects ?? []).map((p: any) => p.images?.[0]?.stock).filter(Boolean).join()).filter(Boolean);
    const most = Math.max(...Object.values(sets.reduce<Record<string, number>>((n, s) => ({ ...n, [s]: (n[s] ?? 0) + 1 }), {})));
    expect(most).toBeLessThanOrEqual(12);
  });
  it("every template has its gallery picture, and every 3D one its still", () => {
    const missing = TEMPLATES.flatMap((t) => [`public/thumbs/${t.id}.webp`, ...(t.styles.includes("3d") ? [`public/scenes/${t.id}.webp`] : [])]).filter((f) => !existsSync(f));
    expect(missing).toEqual([]);
    expect(readdirSync("public/thumbs").length).toBe(TEMPLATES.length);
  });
  it("every picture inside a 3D opening is credited", () => {
    const credits = readFileSync("public/scenes/CREDITS.txt", "utf8");
    for (const f of readdirSync("public/scenes").filter((x) => /^(photo|earth)-/.test(x))) expect(credits, f).toContain(f);
  });
  it.each([[1, "row-1"], [2, "row-2"], [3, "row-3"], [4, "row-4"], [5, "row-5"], [6, "row-3"], [7, "row-mix mix-1"], [8, "row-4"], [11, "row-mix mix-1"], [13, "row-mix mix-3"], [14, "row-mix mix-2"]])("%i featured products end in a full row", (n, shape) => {
    const doc = generateSiteDoc("ecommerce", "e-drape", PERSONAS["e-drape"].answers as any, { starters: false }), all = demoProductViews(PERSONAS["e-drape"], doc.store!.currency);
    for (const p of doc.pages) for (const s of p.sections) if (s.kind === "products") s.data.limit = 48;
    const products = Array.from({ length: n }, (_, i) => ({ ...all.products[i % all.products.length], id: `p${i}`, handle: `p${i}`, featured: true }));
    const html = renderSite(doc, getTemplate("e-drape", "ecommerce"), { mode: "template", basePath: "", projectId: "p", apiBase: "", assetUrl: (x: string) => x, platformName: "I", platformUrl: "https://i.test", nonce: "", store: { products, collections: all.collections } } as any, "").html;
    expect(html).toMatch(new RegExp(`class="grid products-tall ${shape}[ "]`));
  });
  it("any number of featured products fills its last row on a computer and a tablet", () => {
    for (let n = 1; n <= 48; n++) {
      const c = fullRows("featured", "", n).trim().split(" "), equal = c.map((x) => /^row-([1-5])$/.exec(x)?.[1]).find(Boolean), mix = c.map((x) => /^mix-([1-3])$/.exec(x)?.[1]).find(Boolean);
      const wide = equal ? n % Number(equal) : (n - 3 * Number(mix)) % 4;
      expect(wide, `${n} wide`).toBe(0); if (mix) expect(n - 3 * Number(mix), `${n}`).toBeGreaterThanOrEqual(0);
      if (n > 2) { expect(c, String(n)).toContain("rows"); expect(c.includes("row-odd"), String(n)).toBe(n % 2 === 1); } // three across, then twos
    }
    for (let n = 1; n <= 48; n++) { // large cards: threes, or three over twos
      const c = fullRows("featured", "large", n).trim().split(" "); expect(c.includes("row-duo") ? (n % 2 ? n - 3 : n) % 2 : n === 1 ? 0 : n % 3, `${n} large`).toBe(0);
    }
    expect(fullRows("all", "", 11)).toBe("");
  });
  it("the big-name shops don't repeat the opening's products in the row below", () => {
    for (const t of TEMPLATES.filter((x) => x.variants.hero === "wordgrid")) {
      const doc = generateSiteDoc("ecommerce", t.id, PERSONAS[t.id].answers as any, { starters: false }), store = demoProductViews(PERSONAS[t.id], doc.store!.currency);
      const html = renderSite(doc, t, { mode: "template", basePath: "", projectId: "p", apiBase: "", assetUrl: (x: string) => x, platformName: "I", platformUrl: "https://i.test", nonce: "", store } as any, "").html;
      const links = (part: string) => [...part.matchAll(/href="([^"]*\/product\/[^"]*)"/g)].map((m) => m[1]);
      const at = html.indexOf('class="sec products'), top = links(html.slice(html.indexOf('class="wg-items'), at)), below = links(html.slice(at, html.indexOf("</section>", at)));
      expect(top.length, t.id).toBeGreaterThan(0); expect(top.filter((x) => below.includes(x)), t.id).toEqual([]);
    }
  });
  it("a customer's pictures fill the new work layouts, and missing ones never break them", () => {
    for (const id of ["p-behind", "p-avatar", "p-chat", "p-desk", "p-editorial"]) {
      const html = page("personal", id, { name: "Ada Obi", bio: "Designer.", projects: [{ title: "One", images: [{ stock: "photo-lake-louise", alt: "", caption: "" }] }, { title: "Two" }, { title: "Three" }] });
      expect(html, id).toContain("photo-lake-louise.webp"); for (const x of ["One", "Two", "Three"]) expect(html, id).toContain(`>${x}</h3>`);
    }
  });
  it("one piece of work is shown large, and the smaller ones end in a full row", () => {
    const work = (n: number) => page("personal", "p-behind", { name: "Ada Obi", bio: "Designer.", projects: Array.from({ length: n }, (_, i) => ({ title: `Piece ${i + 1}` })) });
    expect(page("personal", "p-avatar", { name: "Ada Obi", bio: "Designer.", projects: [{ title: "Only one" }] })).toContain('class="pj-lead"');
    expect(work(4)).toContain('class="pj-rest odd"'); expect(work(5)).toContain('class="pj-rest even"'); expect(work(2)).toContain('class="pj-rest n1"');
  });
  it("the picture row leaves the About picture for the About section", () => {
    const html = preview("b-agency"), strip = html.slice(html.indexOf('class="strip'), html.indexOf("</section>", html.indexOf('class="strip')));
    expect(strip).toMatch(/\.webp/); expect(strip).not.toContain("biz-glass");
  });
});
