import { describe, expect, it } from "vitest";
import { featuresFromNotes, PHOTO_HEROES, recommendTemplates, scoreTemplate, shortlist, type StyleFeatures } from "../../src/shared/match";
import { TEMPLATES } from "../../src/shared/templates";
import { briefFromSampledColors, NO_TASTE } from "../../src/worker/lib/inspiration";

const TYPES = ["personal", "business", "ecommerce"] as const;
const profiles: StyleFeatures[] = [];
const B = [false, true];
for (const mode of ["light", "dark"] as const) for (const font of ["serif", "sans", "mono"]) for (const radius of ["none", "sm", "md", "lg", "xl"])
  for (const glass of B) for (const imageHeavy of B) for (const bold of B) for (const minimal of B) profiles.push({ mode, serif: font === "serif", mono: font === "mono", radius, glass, imageHeavy, bold, minimal });

describe("matching templates to a website's style", () => {
  for (const type of TYPES) it(`${type}: most designs can be suggested, always the best-scoring ones, never repeated`, () => {
    const group = TEMPLATES.filter((t) => t.type === type), seen = new Set<string>();
    const byId = new Map(group.map((t) => [t.id, t]));
    for (const f of profiles) {
      const ids = recommendTemplates(type, f, "");
      expect(new Set(ids).size).toBe(3);
      const best = group.map((t) => scoreTemplate(t, f)).sort((a, b) => b - a).slice(0, 3);
      expect(ids.map((id) => scoreTemplate(byId.get(id)!, f))).toEqual(best);
      ids.forEach((id) => seen.add(id));
    }
    expect(seen.size / group.length).toBeGreaterThan(0.75);
  });
  it("a project always gets the same three; other projects get variety", () => {
    const f = profiles[0];
    expect(recommendTemplates("business", f, "prj_a")).toEqual(recommendTemplates("business", f, "prj_a"));
    expect(new Set(Array.from({ length: 30 }, (_, i) => recommendTemplates("ecommerce", f, `prj_${i}`)[0])).size).toBeGreaterThan(5);
  });
  it("ignores the order templates are listed in, and prefers different openings among equals", () => {
    const rows = [["a", "x"], ["b", "x"], ["c", "x"], ["d", "y"], ["e", "z"]].map(([id, hero]) => ({ id, hero, score: 5 }));
    const picks = shortlist(rows, "s");
    expect(shortlist([...rows].reverse(), "s")).toEqual(picks);
    expect(new Set(picks.map((p) => p.hero)).size).toBe(3);
  });
  it("photo-led openings are real layouts", () => {
    const heroes = new Set(TEMPLATES.map((t) => t.variants.hero));
    for (const h of PHOTO_HEROES) expect(heroes.has(h), h).toBe(true);
  });
  it("the customer's words decide before ranking, including 'not dark'", () => {
    const f: StyleFeatures = { mode: "light", serif: false, mono: false, radius: "md", glass: false, imageHeavy: false, bold: false, minimal: false };
    expect(featuresFromNotes(f, "Dark and elegant, big photos")).toMatchObject({ mode: "dark", serif: true, imageHeavy: true });
    expect(featuresFromNotes(f, "not dark, simple")).toMatchObject({ mode: "light", minimal: true });
    const dark = briefFromSampledColors(["#ffffff", "#eeeeee", "#c0392b"], "business", { ...NO_TASTE, notes: "dark and bold" }, "prj_a").recommendedTemplates;
    expect(dark.every((id) => TEMPLATES.find((t) => t.id === id)!.theme.mode === "dark")).toBe(true);
  });
});
