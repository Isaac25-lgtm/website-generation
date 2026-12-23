import { describe, expect, it } from "vitest";
import { TEMPLATES } from "../../src/shared/templates";
import { PERSONAS } from "../../src/shared/demo";
import { generateSiteDoc, type AnyAnswers } from "../../src/shared/generate";
import { saysForbidden, chosenGoal, enquiryFor, mainAction, offerFrom, teaser, statedFacts, unsupportedClaim } from "../../src/shared/facts";
import { reviewSite } from "../../src/shared/quality";
import { applyPatch, currentDesign, patchFromReply, RefinePatch, RefineReply, ruleRefine, switchMode, tasteful } from "../../src/shared/refine";
import { FONT_KEYS } from "../../src/shared/schema";
import { contrastRatio, readableOn } from "../../src/shared/util";
import { renderSite } from "../../src/shared/render";
import { getTemplate } from "../../src/shared/templates";
import type { SiteType } from "../../src/shared/pricing";

// The anti-slop rules as behaviour: specific, truthful, and every section earning its place.

const make = (type: SiteType, a: AnyAnswers, tpl?: string) => generateSiteDoc(type, tpl, a);
const home = (d: ReturnType<typeof make>) => d.pages.find((p) => p.slug === "")!;
const hero = (d: ReturnType<typeof make>) => { const h = home(d).sections.find((s) => s.kind === "hero")!; if (h.kind !== "hero") throw new Error("no hero"); return h.data; };
const text = (v: unknown) => JSON.stringify(v);

describe("the brief's worked example: “I sell birthday cakes in Jinja”", () => {
  const said = { description: "I sell birthday cakes in Jinja." };
  for (const [type, name] of [["ecommerce", { storeName: "Nakato Bakes" }], ["business", { businessName: "Nakato Bakes" }]] as const) {
    it(`${type}: says what is sold and where, and asks for date, servings and flavour`, () => {
      const d = make(type, { ...said, ...name, primaryGoal: "quote" });
      expect(hero(d).heading).toBe("Birthday cakes in Jinja");
      expect(hero(d).subheading).toBe("");
      const all = text(d.pages);
      for (const ask of [/date you need it/, /how many people/, /flavour/]) expect(all).toMatch(ask);
      expect(all).toContain("Tell us about your cake");
      expect(d.seo.title).toBe("Nakato Bakes: Birthday cakes in Jinja");
    });
    it(`${type}: never invents a price, delivery area, flavour, review or response time`, () => {
      const all = text(make(type, { ...said, ...name }));
      expect(all).not.toMatch(/chocolate|vanilla|deliver(?:y|ed) (?:to|within)|within \d|24 hours|reply|get back|years|trusted|testimonial|\$|UGX/i);
    });
  }
});

describe("wording comes from confirmed facts", () => {
  it("turns a plain sentence into an offer, and leaves long or clichéd ones alone", () => {
    expect(offerFrom("We repair phones in Kampala. Walk in any day.")).toEqual({ offer: "We repair phones in Kampala", rest: "Walk in any day." });
    expect(offerFrom("We're selling handmade soap in Gulu").offer).toBe("Handmade soap in Gulu");
    expect(offerFrom("We offer seamless solutions.").offer).toBe("");
    expect(offerFrom("Cakes").offer).toBe("");
    expect(offerFrom(`We sell ${"very ".repeat(30)}long things.`).offer).toBe("");
    expect(offerFrom(undefined).offer).toBe("");
  });
  it("falls back to trade and town, then to the name alone", () => {
    expect(hero(make("business", { businessName: "Acme", industry: "Plumbing", city: "Austin" })).heading).toBe("Plumbing in Austin");
    expect(hero(make("business", { businessName: "Acme" })).heading).toBe("Acme");
    expect(hero(make("business", { businessName: "Acme", tagline: "Pipes, fixed." , description: "Pipes." })).heading).toBe("Pipes, fixed.");
  });
  it("asks each trade for what it really needs", () => {
    expect(enquiryFor("Leak repairs").intro).toMatch(/what needs fixing/);
    expect(enquiryFor("Wedding photography").intro).toMatch(/captured/);
    expect(enquiryFor("Pancakes").heading).toBe("Tell us what you need");
    expect(enquiryFor("", undefined).intro).toMatch(/where, and by when/);
  });
  it("shortens a long story for the home page and keeps it whole on the About page", () => {
    const about = `${"We bake every morning before six. ".repeat(12).trim()}\n\nOur oven is from 1984.`;
    const d = make("business", { businessName: "Acme", about, services: [{ title: "Bread" }] });
    const bodies = d.pages.flatMap((p) => p.sections).filter((s) => s.kind === "about").map((s) => (s.kind === "about" ? s.data.body : ""));
    expect(bodies[0].length).toBeLessThanOrEqual(300); expect(bodies[0]).toMatch(/six\.$/); expect(bodies[1]).toBe(about);
    expect(teaser("Short.")).toBe("Short.");
  });
  it("does not make an About page that only repeats the home page", () => {
    expect(make("business", { businessName: "Acme", about: "We bake bread." }).pages.map((p) => p.slug)).not.toContain("about");
  });
  it("adds no closing prompt to a page too short to need one", () => {
    expect(home(make("personal", { name: "Ada", bio: "I write." })).sections.map((s) => s.kind)).toEqual(["hero", "about"]);
  });
});

describe("what should a visitor do first?", () => {
  const full = { phone: "+256 700 000001", whatsapp: "+256700000001", email: "a@b.test", bookingUrl: "https://b.test/x", address: "Main St", projects: [{ title: "P" }], services: [{ title: "S" }], cvAssetId: "ast_1234567890", about: "x".repeat(400) };
  const goals = { personal: ["contact", "projects", "whatsapp", "call", "cv", "booking"], business: ["form", "call", "whatsapp", "quote", "booking", "work", "visit", "email"], ecommerce: ["shop", "whatsapp", "quote", "call", "visit"] } as const;
  for (const type of ["personal", "business", "ecommerce"] as const) for (const goal of goals[type]) {
    const key = type === "personal" ? "primaryCta" : "primaryGoal";
    it(`${type} / ${goal}: the main button does it, and no button on the site is dead`, () => {
      const a = { ...full, [key]: goal, name: "N", businessName: "N", storeName: "N" } as AnyAnswers;
      expect(mainAction(type, a)).toMatchObject({ goal }); expect(mainAction(type, a).missing).toBeUndefined();
      const d = make(type, a);
      expect(hero(d).primaryCta).toEqual({ label: mainAction(type, a).label, href: mainAction(type, a).href });
      expect(reviewSite(d).filter((n) => ["dead-link", "action"].includes(n.code))).toEqual([]);
    });
    it(`${type} / ${goal}: without the details it needs, it says so and still works`, () => {
      const a = { [key]: goal, name: "N", businessName: "N", storeName: "N" } as AnyAnswers;
      const d = make(type, a);
      expect(chosenGoal(type, a)).toBe(goal);
      expect(reviewSite(d).filter((n) => n.code === "dead-link")).toEqual([]);
      if (["call", "whatsapp", "email", "booking", "visit", "projects", "cv", "work"].includes(goal)) expect(mainAction(type, a).missing).toBeTruthy();
    });
  }
});

describe("every template's finished sample site", () => {
  for (const tpl of TEMPLATES) {
    it(`${tpl.id}: nothing generic, repeated, dead or left as sample text`, () => {
      const d = make(tpl.type, PERSONAS[tpl.id].answers, tpl.id);
      // Sample sites are fictional, so their example.com addresses and their figures are allowed.
      const notes = reviewSite({ ...d, contact: { ...d.contact, email: "" } }).filter((n) => !["claim", "starter"].includes(n.code));
      expect(notes, JSON.stringify(notes)).toEqual([]);
    });
  }
});

describe("the review a careful designer would give", () => {
  const base = () => make("business", { businessName: "Acme", description: "We repair phones in Kampala.", services: [{ title: "Screens" }], about: "We fix phones." });
  const codes = (change: (d: any) => void) => { const d = base(); change(d); return reviewSite(d).map((n) => n.code).filter((c) => c !== "starter"); };
  it("passes a specific, honest site", () => expect(reviewSite(base()).filter((n) => n.code !== "starter")).toEqual([]));
  it("catches each kind of weak content", () => {
    expect(codes((d) => { d.pages[0].sections[0].data.heading = "Welcome to our website"; })).toContain("hero");
    expect(codes((d) => { d.pages[0].sections[0].data.primaryCta = undefined; })).toContain("action");
    expect(codes((d) => { d.pages[0].sections[0].data.primaryCta.href = "/gone"; })).toContain("dead-link");
    expect(codes((d) => { d.pages[0].sections[1].data.heading = "Why choose us"; })).toContain("generic");
    expect(codes((d) => { d.pages[0].sections[1].data.intro = "Lorem ipsum dolor"; })).toContain("placeholder");
    expect(codes((d) => { d.pages[0].sections[1].data.intro = "Trusted by 500+ happy clients"; })).toContain("claim");
    expect(codes((d) => { d.pages[0].sections[1].data.intro = "Hurry, only 3 left"; })).toContain("claim");
    expect(codes((d) => { d.pages[0].sections[1].data.intro = "Elevate your day"; })).toContain("slop");
    expect(codes((d) => { d.pages[0].sections[0].data.image = { assetId: "ast_1234567890", alt: "" }; })).toContain("alt");
    expect(codes((d) => { const t = "We fix phones. ".repeat(20); d.pages[0].sections[1].data.intro = t; d.pages[1].sections[0].data.intro = t; })).toContain("repeat");
  });
  it("ignores hidden sections", () => expect(codes((d) => { d.pages[0].sections[1].data.heading = "Why choose us"; d.pages[0].sections[1].hidden = true; })).toEqual([]));
});

describe("AI wording may only rearrange confirmed facts", () => {
  const src = "We repair phones in Kampala. Open since 2019. Screens from UGX 80,000.";
  it("accepts a plain rewrite", () => {
    expect(unsupportedClaim("Phone repairs in Kampala, open since 2019.", src)).toBeNull();
    expect(unsupportedClaim("Screens replaced from UGX 80,000", src)).toBeNull();
  });
  it("rejects anything the customer never said", () => {
    for (const bad of ["Trusted phone repairs in Kampala", "Fast repairs", "Phone repairs in Kampala and Entebbe", "Open since 2009", "From UGX 8,000", "Over 500 phones repaired", "Dozens of models", "Certified technicians", "Free delivery", "We repair Samsung phones"]) expect(unsupportedClaim(bad, src), bad).toBeTruthy();
  });
  it("does not mistake part of a number for the number", () => expect(unsupportedClaim("80 screens", src)).toBe("80"));
});

describe("facts stated in a wording request", () => {
  it.each([
    ["friendlier, and say we open on Sundays", "we open on Sundays"],
    ["Mention that we started in 2015. Keep it short", "we started in 2015"],
    ["add delivery within Kampala from $2.50 a trip", "delivery within Kampala from $2.50 a trip"],
    ["make it faster to read and more trusted", ""],
    ["don't mention free delivery", ""], ["do not say we are certified", ""], ["never mention prices", ""],
    ["Please do not ever mention free delivery", ""], ["Do not, under any circumstances, say we are licensed", ""],
    ["Add a heading without promising free delivery", "a heading"], ["don't mention prices but say we open on Sundays", "we open on Sundays"],
    ["say we deliver in Jinja, never mention that it is free", "we deliver in Jinja"], ["Say we do not deliver", "we do not deliver"],
    ["", ""],
  ])("%s", (ask, fact) => expect(statedFacts(ask)).toBe(fact));
  it("what the customer says to leave out stays out, even when it is true", () => {
    for (const [ask, text] of [["Please do not ever mention free delivery", "Free delivery in Jinja"], ["never say we are cheap or certified", "Certified bakers"], ["Leave out anything about prices", "See our prices"], ["Add a heading without promising free delivery", "We deliver free"], ["avoid the word artisan", "Artisan bread"]]) expect(saysForbidden(text, ask), ask).toBe(true);
    for (const [ask, text] of [["don't make it long", "We bake long loaves"], ["Please do not ever mention free delivery", "Delivery in Jinja for $2"], ["say we open on Sundays", "Open on Sundays"], ["Say we don't deliver", "We don't deliver"], ["", "Free delivery"]]) expect(saysForbidden(text, ask), ask).toBe(false);
  });
  it("saying what a business doesn't do is no ground for claiming it", () => {
    const src = "We bake bread in Jinja. We don't offer free delivery, but we are open daily. Not only fresh but organic.";
    expect(unsupportedClaim("Free delivery in Jinja", src)).toBe("Free"); expect(unsupportedClaim("We don't offer free delivery", src)).toBeNull(); expect(unsupportedClaim("Organic bread", src)).toBeNull();
    expect(unsupportedClaim("We deliver", `Bread. ${statedFacts("Say we do not deliver")}`)).toBe("deliver");
  });
});

describe("restraint in AI design changes", () => {
  const patch = RefinePatch.parse({ theme: { cardStyle: "glass", ornament: "blobs", animation: "lively", fontHeading: "lora" } });
  it("drops decoration nobody asked for and keeps the rest", () => expect(tasteful(patch, "make it warmer").theme).toEqual({ fontHeading: "lora" }));
  it("respects what the customer asks for", () => expect(tasteful(patch, "frosted glass cards, organic shapes and more movement").theme).toEqual(patch.theme));
  const page = (bg: string, ask: string) => tasteful(RefinePatch.parse({ theme: { bg, surface: bg } }), ask).theme;
  it("a warm page is cream, not yellow-green", () => {
    for (const c of ["#f5f5dc", "#fafad2", "#fffde7", "#f7f7e0"]) {
      const { bg, surface } = page(c, "warmer colours"), [r, g, b] = [1, 3, 5].map((i) => parseInt(bg!.slice(i, i + 2), 16));
      expect(surface).toBe(bg); expect(r - g, c).toBeGreaterThanOrEqual(4); expect(g).toBeGreaterThan(b);
    }
  });
  it("leaves creams, white, cool, mint and dark pages alone, and any yellow or green asked for by name", () => {
    for (const c of ["#faf6f0", "#f5ede3", "#ffffff", "#eef3f8", "#e6f4ea", "#14171c", "#ffd23f"]) expect(page(c, "warmer colours").bg, c).toBe(c);
    expect(page("#fffde7", "a pale yellow background").bg).toBe("#fffde7");
  });
  it("the built-in designer still follows explicit words", () => expect(ruleRefine(make("business", { businessName: "A" }), "glass cards").theme.cardStyle).toBe("glass"));
  it("everything the AI is offered is something we can apply, and unasked-for decoration isn't offered", async () => {
    const { refineSchema } = await import("../../src/worker/lib/ai");
    const d = make("business", { businessName: "A" }), schema = refineSchema(currentDesign(d), FONT_KEYS) as any, now = currentDesign(d);
    expect(JSON.stringify(schema)).not.toMatch(/blobs|glass/);
    for (const v of schema.properties.heroVariant.enum) expect(RefineReply.safeParse({ theme: now, heroVariant: v }).success, v).toBe(true);
    for (const [k, spec] of Object.entries<any>(schema.properties.theme.properties)) for (const v of spec.enum ?? []) expect(RefineReply.safeParse({ theme: { ...now, [k]: v }, heroVariant: "keep" }).success, `${k}=${v}`).toBe(true);
    // A site that already has glass cards can keep them.
    expect(JSON.stringify(refineSchema({ ...now, cardStyle: "glass" }, FONT_KEYS))).toMatch(/glass/);
  });
  it("applies cleanly", () => expect(applyPatch(make("business", { businessName: "A" }), tasteful(patch, "x")).theme.fontHeading).toBe("lora"));
});

describe("reading the AI's design answer", () => {
  const d = make("business", { businessName: "A" }), now = currentDesign(d);
  const answer = (theme: object, heroVariant = "keep", request = "x") => { const p = patchFromReply(d, RefineReply.parse({ theme: { ...now, ...theme }, heroVariant }), request); return { p, after: applyPatch(d, p) }; };
  it("a copy of the current design changes nothing", () => { const { p, after } = answer({}); expect(p.theme).toEqual({}); expect(p.explanation).toBe(""); expect(after).toEqual(d); });
  it("keeps only real differences and describes those, whatever the AI claims", () => {
    const other = now.radius === "xl" ? "none" : "xl";
    const { p } = answer({ radius: other });
    expect(p.theme).toEqual({ radius: other }); expect(p.explanation).toBe(other === "xl" ? "Softer corners." : "Squarer corners.");
  });
  it("pale grey text on a pale page is made readable", () => {
    const c = answer({ mode: "light", bg: "#f2f2f2", surface: "#e5e5e5", text: "#aaaaaa", muted: "#95a5a6" }).after.theme.colors;
    for (const bg of [c.bg, c.surface]) for (const ink of [c.text, c.muted]) expect(contrastRatio(ink, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it("any page colour ends with readable text and a matching light or dark mode", () => {
    const shades = ["#000000", "#2f2f2f", "#777777", "#8a8a8a", "#c0392b", "#ffd700", "#f5f5dc", "#ffffff"];
    for (const mode of ["light", "dark"]) for (const bg of shades) for (const surface of shades) for (const ink of shades) {
      const { theme } = answer({ mode, bg, surface, text: ink, muted: ink }).after, c = theme.colors, at = `${mode} ${bg} ${surface} ${ink}`;
      if (JSON.stringify(theme) === JSON.stringify(d.theme)) continue;
      expect(contrastRatio(c.text, c.bg), at).toBeGreaterThanOrEqual(4.4); expect(contrastRatio(c.text, c.surface), at).toBeGreaterThanOrEqual(4.4);
      expect(contrastRatio(c.muted, c.bg), at).toBeGreaterThanOrEqual(4.4); expect(contrastRatio(c.muted, c.surface), at).toBeGreaterThanOrEqual(4.4);
      expect(readableOn(c.bg) === "#ffffff" ? "dark" : "light", at).toBe(theme.mode);
    }
  });
  it("dark mode with the old pale page still turns dark", () => { const l = switchMode(d, "light"); const p = patchFromReply(l, RefineReply.parse({ theme: { ...currentDesign(l), mode: "dark" }, heroVariant: "keep" }), "dark mode"); const t = applyPatch(l, p).theme; expect(t.mode).toBe("dark"); expect(readableOn(t.colors.bg)).toBe("#ffffff"); });
  it("refuses an answer with no design in it", () => { expect(RefineReply.safeParse({ explanation: "Warmer colours applied" }).success).toBe(false); expect(RefineReply.safeParse({ theme: { bg: "beige" }, heroVariant: "keep" }).success).toBe(false); });
});

describe("the built-in designer understands everyday words", () => {
  const d = switchMode(make("business", { businessName: "A" }), "light");
  it("warmer colours and softer corners", () => {
    const p = ruleRefine({ ...d, theme: { ...d.theme, radius: "none" } }, "warmer colours and softer corners"), t = applyPatch(d, p).theme;
    expect(p.theme.radius).toBe("sm"); expect(t.colors.bg).not.toBe(d.theme.colors.bg); expect(t.colors.primary).toBe(d.theme.colors.primary); expect(p.explanation).toMatch(/warmer/);
  });
  it("cooler colours, in dark as well", () => { const t = applyPatch(d, ruleRefine(d, "dark mode in cooler colours")).theme; expect(t.mode).toBe("dark"); expect(readableOn(t.colors.bg)).toBe("#ffffff"); expect(contrastRatio(t.colors.text, t.colors.bg)).toBeGreaterThan(7); });
  it("ordinary uses of the words are left alone", () => expect(ruleRefine(d, "make it cool").theme).toEqual({}));
});

describe("photo focal point", () => {
  const ctx = { mode: "preview" as const, basePath: "/p", projectId: "p", apiBase: "", assetUrl: (id: string) => `/media/${id}`, platformName: "I", platformUrl: "https://i.test", renderedAt: 0 };
  it("keeps the chosen part of a cropped photo in view", () => {
    const d = make("business", { businessName: "A", heroImage: { assetId: "ast_1234567890", alt: "x", caption: "", focus: "top" } });
    expect(renderSite(d, getTemplate(d.templateId, "business"), ctx, "").html).toContain("object-position:50% 0%");
  });
});
