import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { TEMPLATES, TEMPLATE_MAP } from "../../src/shared/templates";
import { PERSONAS, demoProductViews } from "../../src/shared/demo";
import { generateSiteDoc } from "../../src/shared/generate";
import { renderSite } from "../../src/shared/render";
import { parseSiteDoc } from "../../src/shared/schema";

function ctxFor(projectId: string, store?: ReturnType<typeof demoProductViews>) {
  return { mode: "template" as const, basePath: "/s/x", projectId, apiBase: "", assetUrl: (id: string) => `/media/${id}`, store, platformName: "ImprintSites AI", platformUrl: "https://example.test", renderedAt: 0 };
}

describe("templates", () => {
  it("ships at least 18 templates, 6 per site type, unique ids", () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(18);
    for (const t of ["personal", "business", "ecommerce"]) expect(TEMPLATES.filter((x) => x.type === t).length).toBeGreaterThanOrEqual(6);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });

  for (const tpl of TEMPLATES) {
    it(`renders every page of ${tpl.id} with its sample content`, () => {
      const persona = PERSONAS[tpl.id];
      expect(persona, `persona for ${tpl.id}`).toBeTruthy();
      const doc = generateSiteDoc(tpl.type, tpl.id, persona.answers);
      expect(parseSiteDoc(doc).ok).toBe(true);
      const store = tpl.type === "ecommerce" ? demoProductViews(persona, doc.store!.currency) : undefined;
      const paths = doc.pages.map((p) => p.slug);
      if (store) paths.push(`product/${store.products[0].handle}`, "cart", "checkout", "policies/returns");
      for (const path of paths) {
        const r = renderSite(doc, tpl, ctxFor("p1", store), path);
        expect(r.status, `${tpl.id} /${path}`).toBe(200);
        expect(r.html).not.toMatch(/undefined|NaN|\[object Object\]/);
        expect(r.html).toContain("<h1");
        expect(r.html).toContain('lang="en"');
      }
      const nf = renderSite(doc, tpl, ctxFor("p1", store), "does-not-exist");
      expect(nf.status).toBe(404);
    });
  }
});

describe("security of rendered output", () => {
  it("escapes user content and drops dangerous links", () => {
    const doc = generateSiteDoc("business", "b-meridian", {
      businessName: `<script>alert(1)</script>`, tagline: `"><img src=x onerror=alert(1)>`,
      services: [{ title: "x", description: "</style><script>bad()</script>" }],
      socials: [{ network: "evil", url: "javascript:alert(1)" }], bookingUrl: "javascript:alert(2)", primaryGoal: "booking",
    });
    const html = renderSite(doc, TEMPLATE_MAP["b-meridian"], ctxFor("p1"), "").html;
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("<img src=x onerror");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("</style><script>bad");
    // only the platform runtime + config scripts exist
    expect(html.match(/<script/g)!.length).toBe(2);
  });

  it("never invents testimonials or hours when none supplied", () => {
    const doc = generateSiteDoc("business", "b-localpro", { businessName: "Acme" });
    const kinds = doc.pages.flatMap((p) => p.sections.map((s) => s.kind));
    expect(kinds).not.toContain("testimonials");
    expect(kinds).not.toContain("hours");
    expect(kinds).not.toContain("team");
  });
});

describe("page headings", () => {
  it("never repeats the page title as the first section heading", () => {
    const doc = generateSiteDoc("business", "b-savanna", PERSONAS["b-savanna"].answers);
    const html = renderSite(doc, TEMPLATE_MAP["b-savanna"], ctxFor("p1"), "services").html;
    expect(html.match(/>Services<\/h[12]>/g)?.length).toBe(1);
    expect(html.match(/<h1/g)?.length).toBe(1);
  });
  it("renders platform stock photos with a safe path and alt text", () => {
    const doc = generateSiteDoc("business", "b-savanna", PERSONAS["b-savanna"].answers);
    const html = renderSite(doc, TEMPLATE_MAP["b-savanna"], ctxFor("p1"), "").html;
    expect(html).toContain('src="/stock/safari-hero.webp"');
    expect(html).toContain('alt="A traveller watching elephants from a safari vehicle"');
  });
});

describe("floating WhatsApp button", () => {
  const live = (doc: any, tplId: string) => renderSite(doc, TEMPLATE_MAP[tplId], { ...ctxFor("p1", tplId.startsWith("e-") ? demoProductViews(PERSONAS[tplId], doc.store!.currency) : undefined), mode: "published" as const }, "").html;
  const biz = (extra: Record<string, unknown>) => generateSiteDoc("business", "b-meridian", { ...PERSONAS["b-meridian"].answers, whatsapp: "+15125550142", ...extra });
  it("is off unless the owner ticks it, and on (with a label) when ticked", () => {
    expect(live(biz({}), "b-meridian")).not.toContain('class="wa-float');
    const html = live(biz({ whatsappFloat: true }), "b-meridian");
    expect(html).toContain('class="wa-float"');
    expect(html).toContain('href="https://wa.me/15125550142"');
    expect(html).toMatch(/class="wa-float"[^>]*aria-label="Chat on WhatsApp">[\s\S]*?<span>WhatsApp<\/span><\/a>/);
  });
  it("needs a valid number", () => {
    expect(live(biz({ whatsappFloat: true, whatsapp: "123" }), "b-meridian")).not.toContain('class="wa-float');
  });
  it("can be added to an online store too", () => {
    const tpl = TEMPLATES.find((t) => t.type === "ecommerce")!;
    const doc = generateSiteDoc("ecommerce", tpl.id, { ...PERSONAS[tpl.id].answers, whatsapp: "+447700900123", whatsappFloat: true });
    expect(live(doc, tpl.id)).toContain('class="wa-float"');
  });
  it("keeps the original behaviour for sites made before the option existed", () => {
    const doc = biz({}); delete (doc.contact as any).whatsappFloat;
    expect(parseSiteDoc(doc).ok).toBe(true);
    expect(live(doc, "b-meridian")).toContain('class="wa-float"');
  });
});

describe("logo", () => {
  const logo = { assetId: "ast_logo1", alt: "" };
  const page = (extra: Record<string, unknown>) => renderSite(generateSiteDoc("business", "b-meridian", { ...PERSONAS["b-meridian"].answers, logo, ...extra }), TEMPLATE_MAP["b-meridian"], ctxFor("p1"), "").html;
  it("shows the logo next to the name and as the browser-tab icon", () => {
    const html = page({});
    expect(html).toContain('<link rel="icon" href="/media/ast_logo1">');
    expect(html).toMatch(/<a class="brand" [^>]*>[\s\S]*?\/media\/ast_logo1[\s\S]*?<span>[^<]+<\/span><\/a>/);
  });
  it("can show the logo alone, keeping the name for screen readers", () => {
    const html = page({ logoOnly: true });
    expect(html).toMatch(/<a class="brand logo-only" [^>]*>[\s\S]*?<span class="sr-only">[^<]+<\/span><\/a>/);
  });
  it("ignores 'logo only' when there is no logo", () => {
    const html = renderSite(generateSiteDoc("business", "b-meridian", { ...PERSONAS["b-meridian"].answers, logo: undefined, logoOnly: true }), TEMPLATE_MAP["b-meridian"], ctxFor("p1"), "").html;
    expect(html).not.toContain(`class="brand logo-only"`);
    expect(html).not.toContain('rel="icon"');
  });
  it("personal sites can have a logo too", () => {
    const doc = generateSiteDoc("personal", "p-folio", { ...PERSONAS["p-folio"].answers, logo });
    expect(doc.brand.logo?.assetId).toBe("ast_logo1");
  });
});

describe("3D hero templates", () => {
  const SCENE_IDS = TEMPLATES.filter((t) => t.styles.includes("3d")).map((t) => t.id);
  const page = (id: string, extra: Record<string, unknown> = {}) => {
    const tpl = TEMPLATE_MAP[id];
    const doc = generateSiteDoc(tpl.type, tpl.id, PERSONAS[id].answers);
    const store = tpl.type === "ecommerce" ? demoProductViews(PERSONAS[id], doc.store!.currency) : undefined;
    return renderSite(doc, tpl, { ...ctxFor("p1", store), ...extra } as any, "").html;
  };

  it("ships 16 personal, 4 business and 6 store 3D templates, with a free one of each type", () => {
    const of = (type: string) => SCENE_IDS.filter((id) => TEMPLATE_MAP[id].type === type);
    expect(of("personal").length).toBe(16);
    expect(of("business").length).toBe(4);
    expect(of("ecommerce").length).toBe(6);
    for (const type of ["personal", "business", "ecommerce"]) expect(of(type).some((id) => TEMPLATE_MAP[id].tier === "public")).toBe(true);
  });

  it("store 3D heroes show the shop's own product photos and lead with the headline", () => {
    const html = page("e3d-sphere");
    expect(html).toContain('class="hero s3d-sphere h3d h3d-full h3d-lead"');
    expect(html).toMatch(/<span class="eyebrow">Lowtide Audio<\/span><h1>Speakers and headphones, made to last\.<\/h1>/);
    const urls = JSON.parse(html.match(/data-images="([^"]*)"/)![1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    expect(urls.length).toBeGreaterThanOrEqual(4);
  });

  it("a live gallery card runs only the 3D script; a plain thumbnail runs nothing", () => {
    const card = page("p3d-loop", { staticMode: true, sceneLive: true });
    expect(card.match(/<script/g)?.length).toBe(1);
    expect(card).toContain("/vendor/scenes3d.js");
    expect(card).not.toContain('id="is-cfg"');
    expect(page("p3d-loop", { staticMode: true })).not.toContain("<script");
    expect(page("b-meridian", { staticMode: true, sceneLive: true })).not.toContain("<script");
  });

  it("business 3D heroes lead with the headline and keep the company name above it", () => {
    const html = page("b3d-spire");
    expect(html).toContain('class="hero s3d-monolith h3d h3d-full h3d-lead h3d-photo"');
    expect(html).toMatch(/<span class="eyebrow">Northquay Developments<\/span><h1>Homes on the water, built to stay\.<\/h1>/);
  });

  it("photo scenes get the site's photos and the ribbon gets its label", () => {
    for (const id of ["p3d-helix", "p3d-sway", "p3d-prism"]) expect(page(id), id).toMatch(/data-images="\[&quot;/);
    expect(page("p3d-ribbon")).toContain('data-label="Strategist and speaker · Mexico City"');
  });

  for (const id of SCENE_IDS) {
    it(`${id}: hero has a poster that exists, a canvas and the scene script`, () => {
      const html = page(id);
      expect(html).toMatch(/<section [^>]*class="hero s3d-[a-z]+ h3d h3d-(split|full)( h3d-lead)?( h3d-photo)?" data-scene="[a-z]+"/);
      expect(html).toContain(`src="/scenes/${id}.webp"`);
      expect(existsSync(`public/scenes/${id}.webp`)).toBe(true);
      expect(html).toContain('<canvas class="h3d-canvas"></canvas>');
      expect(html.match(/\/vendor\/scenes3d\.js/g)?.length).toBe(1);
    });
  }

  it("static thumbnails keep the poster but never load the 3D script", () => {
    const html = page("p3d-orbit", { staticMode: true });
    expect(html).toContain('src="/scenes/p3d-orbit.webp"');
    expect(html).not.toContain("scenes3d.js");
  });

  it("exports load the script from the platform's absolute URL and carry no demo poster", () => {
    const html = page("p3d-loop", { mode: "export" });
    expect(html).toContain('src="https://example.test/vendor/scenes3d.js"');
    expect(html).not.toContain("/scenes/p3d-loop.webp");
  });

  it("the carousel scene is given the site's own photos", () => {
    const m = page("p3d-carousel").match(/data-images="([^"]*)"/);
    expect(m).toBeTruthy();
    const urls = JSON.parse(m![1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    expect(urls.length).toBeGreaterThan(2);
  });

  it("templates without a 3D hero never load the 3D script or its CSS", () => {
    for (const id of ["b-meridian", "p-folio", ...TEMPLATES.filter((t) => !t.styles.includes("3d")).slice(0, 20).map((t) => t.id)]) {
      if (!TEMPLATE_MAP[id]) continue;
      const html = page(id);
      expect(html, id).not.toContain("scenes3d.js");
      expect(html, id).not.toContain(".h3d-stage");
    }
  });
});


describe("audit 3231a9e fixes: 3D heroes on customer sites", () => {
  const build = (id: string) => {
    const tpl = TEMPLATE_MAP[id];
    const doc = generateSiteDoc(tpl.type, tpl.id, PERSONAS[id].answers);
    const store = tpl.type === "ecommerce" ? demoProductViews(PERSONAS[id], doc.store!.currency) : undefined;
    return { tpl, doc, store };
  };
  const render = (id: string, mutate: (doc: any) => void = () => {}, extra: Record<string, unknown> = {}, path = "") => {
    const { tpl, doc, store } = build(id);
    mutate(doc);
    return renderSite(doc, tpl, { ...ctxFor("p1", store), ...extra } as any, path).html;
  };
  const images = (html: string): string[] => {
    const m = html.match(/data-images="([^"]*)"/);
    return m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&")) : [];
  };
  const photoOf = (doc: any, kind: string) => {
    for (const page of doc.pages) for (const sec of page.sections) {
      if (sec.kind === kind && kind === "gallery" && sec.data.images.length) return { sec, stock: sec.data.images[0].stock as string };
      if (sec.kind === kind && kind === "projects" && sec.data.items.length) return { sec, stock: sec.data.items[0].images[0].stock as string };
    }
    throw new Error(`no ${kind} section`);
  };

  it("a hidden gallery or projects section never reaches the hero's photos, on any page", () => {
    for (const kind of ["gallery", "projects"]) {
      let hiddenStock = "";
      const visible = images(render("p3d-helix"));
      const html = render("p3d-helix", (doc) => { const f = photoOf(doc, kind); f.sec.hidden = true; hiddenStock = f.stock; });
      expect(visible.some((u) => u.includes(`/stock/${hiddenStock}.webp`)), `${kind} visible`).toBe(true);
      expect(images(html).some((u) => u.includes(`/stock/${hiddenStock}.webp`)), `${kind} hidden`).toBe(false);
    }
  });

  it("customer sites never show the template's demo poster; previews and demo sites do", () => {
    for (const id of ["p3d-carousel", "e3d-turntable", "b3d-spire"]) {
      for (const mode of ["published", "preview", "export"] as const) {
        const html = render(id, () => {}, { mode });
        expect(html, `${id} ${mode}`).not.toContain("/scenes/");
        expect(html, `${id} ${mode}`).toContain('class="h3d-poster h3d-plain"');
      }
      expect(render(id)).toContain(`/scenes/${id}.webp`);
      expect(render(id, () => {}, { mode: "published", isDemo: true })).toContain(`/scenes/${id}.webp`);
    }
  });

  it("every 3D hero has a pause button, hidden until the scene starts", () => {
    expect(render("p3d-orbit")).toContain('<button class="h3d-pause" type="button" aria-pressed="false" hidden>Pause motion</button>');
  });

  it("the 3D engine ships only on a route that renders a visible 3D hero", () => {
    expect(render("p3d-orbit")).toContain("/vendor/scenes3d.js");
    const contact = render("p3d-orbit", () => {}, {}, "contact");
    expect(contact).not.toContain("scenes3d.js");
    expect(contact).not.toContain(".h3d-stage");
    const hiddenHero = render("p3d-orbit", (doc) => { doc.pages[0].sections[0].hidden = true; });
    expect(hiddenHero).not.toContain("scenes3d.js");
    const shopProduct = render("e3d-sphere", () => {}, {}, `product/${build("e3d-sphere").store!.products[0].handle}`);
    expect(shopProduct).not.toContain("scenes3d.js");
    expect(render("e3d-sphere", () => {}, {}, "cart")).not.toContain("scenes3d.js");
    expect(render("e3d-sphere", () => {}, {}, "checkout")).not.toContain("scenes3d.js");
    expect(render("p3d-orbit", () => {}, {}, "does-not-exist")).not.toContain("scenes3d.js");
  });

  it("a signed-out gallery card is the hero only, yet its photo scene still gets the demo photos", () => {
    for (const id of ["p3d-carousel", "p3d-helix", "p3d-shelf", "p3d-sway", "b3d-compass"]) {
      const { tpl, doc, store } = build(id);
      const card = { ...doc, pages: doc.pages.map((p) => ({ ...p, sections: p.slug === "" ? p.sections.slice(0, 1) : [] })) };
      const html = renderSite(card, tpl, { ...ctxFor("p1", store), staticMode: true, sceneLive: true, cardOnly: true, sceneSource: doc } as any, "").html;
      expect(html.match(/<section /g)?.length, id).toBe(1);
      expect(html, id).not.toContain("<footer");
      expect(html, id).not.toMatch(/mailto:|tel:/);
      expect(html, id).not.toContain('id="is-cfg"');
      if (tpl.variants.hero && ["s3d-gallery", "s3d-spiral", "s3d-cloth"].includes(tpl.variants.hero)) expect(images(html).length, id).toBeGreaterThan(0);
    }
  });
});
