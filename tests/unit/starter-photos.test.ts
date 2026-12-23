import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateSiteDoc } from "../../src/shared/generate";
import { reviewSite } from "../../src/shared/quality";
import { renderSite } from "../../src/shared/render";
import { getTemplate, TEMPLATES } from "../../src/shared/templates";
import { starterPhotos, topicFor, TOPICS } from "../../src/shared/starter-photos";

const draw = (doc: any, mode: string, path = "/", products: any[] = []) => renderSite(doc, getTemplate(doc.templateId, doc.type), { mode, basePath: "", projectId: "p", apiBase: "", assetUrl: (id: string) => `/media/${id}`, platformName: "I", platformUrl: "https://i.test", store: { products, collections: [] } } as any, path).html;
const shop = (a: object = {}) => generateSiteDoc("ecommerce", "e-maison", { storeName: "Nakato Bakes", description: "I sell birthday cakes in Jinja", ...a });

describe("starter photos", () => {
  it("every photo exists, is CC0, is described and is never one of the owner's own", () => {
    const credits = readFileSync("public/stock/CREDITS.txt", "utf8");
    for (const t of TOPICS) { expect(t.photos.length, t.key).toBeGreaterThanOrEqual(3); for (const [n, alt] of t.photos) {
      expect(existsSync(`public/stock/${n}.webp`), n).toBe(true); expect(n).not.toMatch(/^(?:owner|pro)-|portrait/); expect(alt.length, n).toBeGreaterThan(9);
      expect(credits.split("\n").find((l) => l.startsWith(`${n}.webp`)), n).toMatch(/CC0/);
    } }
  });
  it.each<[string, string]>([
    ["I sell birthday cakes in Jinja", "bakery"], ["Eight quiet rooms by the lake. A family guest house.", "stay"], ["Wedding photographer", "photography"], ["Wedding flowers and event decor", "flowers"],
    ["House and office cleaning", "cleaning"], ["Plumbing repairs in Kampala", "trades"], ["Phones and accessories", "gadgets"], ["We repair phones in Kampala", "gadgets"], ["Hair salon and nails", "hair"], ["Barber shop", "hair"], ["Nail salon and spa", "beauty"],
    ["Hair braiding in Kampala", "hair"], ["Dental clinic in Ntinda", "dental"], ["A family medical centre", "health"], ["Pharmacy open late", "health"], ["Physiotherapy at home", "health"], ["Car repair garage", "cars"], ["Engine repairs and bodywork", "cars"], ["Brakes and gearbox", "cars"], ["Spare parts for motorcycles", "cars"], ["Car hire with a driver", "cars"],
    ["We build houses across Uganda", "building"], ["Construction company", "building"], ["Roofing and renovations", "building"], ["Electrician for homes", "trades"], ["Welding and metal fabrication", "trades"], ["Solar panels installed", "solar"], ["Poultry farm in Mukono", "farming"], ["Coffee farmers' cooperative", "farming"], ["Honey from our own hives", "farming"],
    ["Veterinary clinic", "pets"], ["Pet shop", "pets"], ["Baptist church in Jinja", "church"], ["Youth ministry", "church"], ["Nursery school", "kids"], ["Children's clinic", "health"], ["Apartment buildings to rent", "property"], ["Crop tops and jeans", "fashion"],
    ["Handmade leather bags", "bags"], ["Land and family law", "professional"], ["Accountants for small firms", "professional"], ["Gorilla trekking and safaris", "travel"], ["Fresh vegetables from our farm", "grocery"],
    ["Maths tutor for secondary school", "learning"], ["Software developer", "software"], ["Civil engineer", "architecture"], ["Personal training at home", "sport"], ["Baby clothes", "kids"], ["Men's suits made to measure", "tailoring"],
    ["Apartments to rent", "property"], ["Sofas and dining tables", "furniture"], ["Italian restaurant", "food"], ["Specialty coffee roasters", "coffee"], ["Soy candles", "fragrance"], ["Silver rings and necklaces", "jewellery"], ["Dresses and shirts", "fashion"],
  ])("%s", (said, key) => expect(topicFor(said)?.key).toBe(key));
  it("an unknown trade gets something neutral, never a wrong trade", () => { expect(topicFor("Something entirely our own")).toBeNull(); expect(starterPhotos("Something entirely our own")[0].stock).toBe("work-pattern"); });
  it("prefers a photo of the very thing they sell", () => { expect(starterPhotos("Handmade soap and skincare")[0].stock).toBe("beauty-soap-bars"); expect(starterPhotos("Cookies baked to order")[0].stock).toBe("food-cookies"); expect(starterPhotos("I sell birthday cakes in Jinja")[0].stock).toBe("food-birthday-cake"); expect(starterPhotos("Wedding cakes")[0].stock).toBe("food-wedding-cake"); expect(starterPhotos("Barber shop")[0].stock).toBe("hair-barber-tools"); expect(starterPhotos("Electrician for homes")[0].stock).toBe("trade-electrician"); });
});

describe("a site with no photos of its own", () => {
  const hero = (d: any) => d.pages[0].sections.find((x: any) => x.kind === "hero").data;
  it("opens with a photo of the trade, and the customer's own always wins", () => {
    expect(hero(shop()).image.stock).toMatch(/^food-/);
    expect(hero(shop({ heroImage: { assetId: "ast_1", alt: "", caption: "" } })).image).toMatchObject({ assetId: "ast_1" });
    expect(draw(shop(), "published")).toMatch(/\/stock\/food-/);
  });
  it("starter photos never sit beside the customer's own pictures, and no template's own look changes", () => {
    expect(JSON.stringify(shop({ about: "We bake at home.", heroImage: { assetId: "ast_1", alt: "", caption: "" } }))).not.toContain('"stock"');
    expect(JSON.stringify(shop({ about: "We bake at home.", gallery: [{ assetId: "ast_2", alt: "", caption: "" }] }))).not.toContain('"stock"');
  });
  it("tells the owner once, and stops when they add their own", () => {
    const notes = (d: any) => reviewSite(d).filter((n) => n.code === "starter").length;
    expect(notes(shop({ about: "We bake at home." }))).toBe(1); expect(notes(shop({ heroImage: { assetId: "ast_1", alt: "Cake", caption: "" } }))).toBe(0);
  });
  it("an empty shop shows labelled examples in its private preview only", () => {
    const html = draw(shop(), "preview");
    expect(html.match(/>Example</g)).toHaveLength(3); expect(html).toContain("Your price"); expect(html).not.toMatch(/\/product\//);
    for (const mode of ["published", "export", "template"]) expect(draw(shop(), mode), mode).not.toMatch(/Your product 1|>Example</);
  });
  it("a real product without a photo is never given someone else's", () => {
    const p = { id: "a", title: "Plain cake", handle: "plain", description: "", priceMinor: 100, compareAtMinor: null, currency: "USD", images: [], tags: [], collections: [], featured: true, productType: "physical", option1Name: null, option2Name: null, maxPerOrder: 5, variants: [], createdAt: 1 };
    const card = /<a class="product-card"[\s\S]*?<\/a>/.exec(draw(shop(), "published", "/shop", [p]))![0];
    expect(card).toContain("Plain cake"); expect(card).not.toContain("/stock/"); expect(card).toContain("data:image/svg+xml");
  });
  it("a person's opening gives the name once and says what they do", () => {
    for (const id of ["deco", "chapters", "centername", "nameplate"]) {
      const d = generateSiteDoc("personal", undefined, { name: "Grace Auma", title: "English teacher", bio: "I teach English to adults." });
      d.pages[0].sections[0].variant = id; const h = /<section[^>]*class="hero[\s\S]*?<\/section>/.exec(draw(d, "published"))![0];
      expect(h.match(/>Grace Auma</g), id).toHaveLength(1); expect(h, id).toContain("I teach English to adults");
      const bare = generateSiteDoc("personal", undefined, { name: "Grace Auma" }); bare.pages[0].sections[0].variant = id;
      expect(/<section[^>]*class="hero[\s\S]*?<\/section>/.exec(draw(bare, "published"))![0].match(/>Grace Auma</g), id).toHaveLength(1);
    }
  });
});

describe("the business's photo is never dropped", () => {
  const said = { businessName: "Stonebridge Builders", storeName: "Stonebridge Builders", description: "We build family houses across central Uganda." };
  const photo = (html: string) => html.replace(/<head[\s\S]*?<\/head>/, "");
  it.each(TEMPLATES.filter((t) => t.type !== "personal").map((t) => [t.id, t.type] as const))("%s", (id, type) => {
    const own = photo(draw(generateSiteDoc(type, id, { ...said, heroImage: { assetId: "asset_own_1" } } as any), "live"));
    expect(own, "their own upload").toContain("/media/asset_own_1");
    const started = generateSiteDoc(type, id, said as any);
    const html = photo(draw(started, "live"));
    expect(html, "a photo of their trade").toMatch(/\/stock\/build-/);
    // The designer's own previews stay exactly as they were.
    expect(draw(started, "template")).not.toContain('class="hero-below"');
  });
});

it("a heading that appears word by word only starts hidden for people who allow motion", () => {
  const html = draw(generateSiteDoc("business", "b-typeintro", { businessName: "Stonebridge", description: "We build family houses." } as any), "live");
  expect(html).toContain("@media(prefers-reduced-motion:no-preference){.hero.typeintro h1 span{opacity:0");
  expect(html).toContain(".hero.typeintro h1 span{display:inline-block}");
});
