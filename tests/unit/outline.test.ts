import { describe, expect, it } from "vitest";
import { generateSiteDoc } from "../../src/shared/generate";
import { describeOutline, followOutline, isRobotCheck, measurePage, Outline, outlineOf, type Block, type Measured } from "../../src/shared/outline";
import { recommendTemplates } from "../../src/shared/match";
import { parseSiteDoc } from "../../src/shared/schema";
import { TEMPLATE_MAP } from "../../src/shared/templates";
import { contrastRatio } from "../../src/shared/util";

const b = (o: Partial<Block> = {}): Block => ({ height: 600, words: 80, buttons: 0, columns: 1, items: 0, images: 0, picture: "none", centered: false, bg: "rgb(255, 255, 255)", padding: 80, heading: true, h1: false, form: false, faq: false, quotes: false, prices: 0, team: false, gallery: false, video: false, projects: false, ...o });
const page = (blocks: Block[], header = {}): Measured => ({ header: { sidebar: false, floating: false, logoCentered: false, links: 5, topbar: false, ...header }, radius: 8, blocks });
const example = page([b({ h1: true, picture: "behind", centered: true, words: 20, buttons: 2 }), b({ quotes: true, columns: 3, items: 3 }), b({ picture: "right", images: 1 }), b({ items: 6, columns: 3 }), b({ faq: true }), b({ gallery: true, images: 8, words: 5 }), b({ words: 15, buttons: 1 }), b({ form: true })], { logoCentered: true });
const answers = { businessName: "Mugisha Plumbing", description: "Plumbing repairs in Kampala.", services: [{ title: "Leaks" }, { title: "Heaters" }, { title: "Bathrooms" }], about: "We have fixed pipes since we were apprentices.", testimonials: [{ quote: "Fixed the same day.", name: "Ann" }], faqs: [{ q: "Do you work Sundays?", a: "Yes." }], gallery: [{ assetId: "ast_1", alt: "Pipes", caption: "" }] } as any;
const kinds = (d: any) => d.pages[0].sections.map((x: any) => x.kind);

describe("reading a layout", () => {
  it("names the menu, the opening and the order", () => {
    const o = outlineOf(example, "business")!;
    expect(o).toMatchObject({ header: "centered", hero: { picture: "behind", centered: true } });
    expect(o.sections.map((x) => x.kind)).toEqual(["testimonials", "about", "services", "faq", "gallery", "cta", "contact"]);
    expect(describeOutline(o)).toBe("The name centred above the menu; an opening with words over a full-width picture; then reviews, an introduction, services, questions and answers, a photo gallery, a closing message and a contact form.");
  });
  it("reads a shop as a shop", () => expect(outlineOf(page([b({ h1: true }), b({ items: 4, columns: 4, images: 4, words: 12 }), b({ items: 8, columns: 4, images: 8, prices: 8 })]), "ecommerce")!.sections.map((x) => x.kind)).toEqual(["collections", "products"]));
  it("can carry no words from the example: extra or textual fields are refused", () => {
    const o = outlineOf(example, "business")!;
    expect(Outline.safeParse({ ...o, title: "Their Company" }).success).toBe(false);
    expect(Outline.safeParse({ ...o, sections: [{ ...o.sections[0], heading: "Their words" }] }).success).toBe(false);
    for (const v of Object.values(example.blocks[0])) expect(typeof v === "string" ? /^(?:none|behind|left|right|above|below|rgb.*)$/.test(v) : true).toBe(true);
  });
  it("a headline with an untitled band of pictures under it is one opening", () => {
    const o = outlineOf(page([b({ h1: true, height: 190, words: 18, centered: true }), b({ heading: false, images: 12, words: 60 }), b({ quotes: true })]), "business")!;
    expect(o.hero!.picture).toBe("below"); expect(o.sections.map((x) => x.kind)).toEqual(["testimonials"]);
  });
  it("extra buttons near the top aren't closing messages, and a wall of logos isn't a contact form", () => expect(outlineOf(page([b({ h1: true }), b({ words: 9, buttons: 2 }), b({ quotes: true }), b({ form: true, images: 15, words: 159, items: 15, columns: 5 })]), "business")!.sections.map((x) => x.kind)).toEqual(["testimonials", "services"]));
  it("an empty page gives nothing rather than a guess", () => expect(outlineOf(page([]), "business")).toBeNull());
  it("the measuring code stands alone, as it runs inside another page", () => expect(measurePage.toString()).not.toMatch(/import|require\(|__vite/));
});

describe("sites that check for robots", () => {
  it("are recognised", () => { expect(isRobotCheck("Just a moment...", "")).toBe(true); expect(isRobotCheck("www.shop.com", "Performing security verification. This website uses a security service to protect against malicious bots.")).toBe(true); });
  it("ordinary pages aren't, even ones that mention captchas", () => { expect(isRobotCheck("Nile Repairs", "We repair phones in Kampala.")).toBe(false); expect(isRobotCheck("Blog", `How captchas work. ${"Long article text. ".repeat(120)}`)).toBe(false); });
});

describe("following it", () => {
  const o = outlineOf(example, "business")!, inspiration = { sourceHost: "example.com", tokens: { mode: "light" as const }, brief: { outline: o, recommendedTemplates: ["b-meridian"] } };
  it("puts the customer's own sections in the example's order, with its opening and menu", () => {
    const d = generateSiteDoc("business", "b-meridian", { ...answers, inspiration });
    expect(kinds(d)).toEqual(["hero", "testimonials", "about", "services", "faq", "gallery", "cta", "contact"]);
    expect(d.pages[0].sections[0].variant).toBe("lookbook"); expect(d.theme.headerStyle).toBe("centered"); expect(parseSiteDoc(d).ok).toBe(true);
    const ids = d.pages.flatMap((p) => p.sections.map((x) => x.id)); expect(new Set(ids).size).toBe(ids.length);
  });
  it("never invents a section, and loses nothing the customer wrote", () => {
    const small = generateSiteDoc("business", "b-meridian", { businessName: "Zed", description: "Plumbing repairs in Kampala.", inspiration } as any);
    expect(kinds(small)).toEqual(["hero", "contact"]);
    const text = JSON.stringify(generateSiteDoc("business", "b-meridian", { ...answers, inspiration }));
    for (const x of ["Leaks", "Heaters", "Bathrooms", "since we were apprentices", "Fixed the same day.", "Do you work Sundays?", "ast_1"]) expect(text, x).toContain(x);
  });
  it("only when asked: colours alone, or another template chosen by hand, keep the template's arrangement", () => {
    const plain = kinds(generateSiteDoc("business", "b-meridian", answers));
    expect(kinds(generateSiteDoc("business", "b-meridian", { ...answers, inspiration: { ...inspiration, likes: ["colours"] } }))).toEqual(plain);
    expect(kinds(generateSiteDoc("business", "b-harvest", { ...answers, templateChosen: true, inspiration }))).toEqual(plain);
    expect(kinds(generateSiteDoc("business", "b-meridian", { ...answers, inspiration: { ...inspiration, tokens: undefined } }))).toEqual(plain);
    expect(kinds(generateSiteDoc("business", "b-meridian", { ...answers, inspiration: { ...inspiration, brief: { outline: { header: "<script>" } } } } as any))).toEqual(plain);
  });
  it("an opening with words alone drops our starter photo but keeps the customer's", () => {
    const bare = { ...o, hero: { picture: "none" as const, centered: true } }, image = (a: object) => (followOutline(generateSiteDoc("business", "b-meridian", { ...answers, ...a }), bare).pages[0].sections[0].data as any).image;
    expect(image({})).toBeUndefined(); expect(image({ heroImage: { assetId: "ast_9", alt: "", caption: "" } }).assetId).toBe("ast_9");
  });
  it("templates with the same kind of opening are suggested first", () => {
    const f = { mode: "light" as const, serif: false, mono: false, radius: "md", glass: false, imageHeavy: false, bold: false, minimal: false };
    expect(TEMPLATE_MAP[recommendTemplates("business", { ...f, hero: "fullbleed" }, "s")[0]].variants.hero).toBe("fullbleed");
  });
  it("panels and quiet text follow the example's page colour", () => {
    const c = generateSiteDoc("business", "b-meridian", { ...answers, inspiration: { ...inspiration, tokens: { mode: "dark", bg: "#10243e", text: "#f2f5f9" } } }).theme.colors;
    for (const x of [c.bg, c.surface]) { expect(contrastRatio(c.text, x)).toBeGreaterThanOrEqual(4.5); expect(contrastRatio(c.muted, x)).toBeGreaterThanOrEqual(4.5); }
    expect(contrastRatio(c.bg, c.surface)).toBeLessThan(1.6);
  });
});
