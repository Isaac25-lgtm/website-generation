import type { TemplateDef } from "./templates";

// How each personal and business template continues below its opening (owner, 23 Dec 2026: "go through every template, we need
// perfection"). Every template gets its own mix of work (or services) layout, About style and closing, so no two read as the
// same site with a different top. `strip` adds a row of the site's own pictures to openings that are only text.
type Finish = [projects: string, about: string, cta: string, strip?: string];

const FINISH: Record<string, Finish> = {
  "p-airy": ["rows", "statement", "line", "pano"], "p-avatar": ["staggered", "columns", "line"], "p-badge": ["overlay", "statement", "full"], "p-behind": ["feature", "statement", "full"],
  "p-bento": ["rail", "statement", "line"], "p-blog": ["index", "columns", "line", "pano"], "p-boarding": ["feature", "columns", "full"], "p-calm": ["overlay", "statement", "line"],
  "p-centeravatar": ["staggered", "statement", "band"], "p-champion": ["overlay", "statement", "full"], "p-chat": ["overlay", "columns", "band"], "p-cinema": ["alternating", "statement", "line"],
  "p-clients": ["staggered", "statement", "full"], "p-column": ["rows", "columns", "line"], "p-contour": ["feature", "statement", "full"], "p-creator": ["rows", "columns", "band"],
  "p-dashboard": ["staggered", "statement", "line"], "p-datelist": ["overlay", "statement", "line", "trio"], "p-deco": ["feature", "statement", "full"], "p-desk": ["rail", "statement", "full"],
  "p-desktop": ["staggered", "columns", "band"], "p-editorial": ["rows", "statement", "line"], "p-essay": ["index", "statement", "line"], "p-faintgrid": ["staggered", "statement", "line", "trio"],
  "p-founder": ["rows", "statement", "line", "pano"], "p-fruit": ["rail", "statement", "full"], "p-fullbleed": ["overlay", "statement", "line"], "p-globe": ["staggered", "statement", "full"],
  "p-growth": ["alternating", "statement", "full"], "p-hello": ["rows", "statement", "band", "edge"], "p-hotspots": ["overlay", "statement", "line"], "p-iconline": ["feature", "statement", "line"],
  "p-initials": ["staggered", "statement", "full"], "p-island": ["rail", "statement", "band"], "p-keynote": ["feature", "statement", "full"], "p-levels": ["cards", "statement", "band"],
  "p-lockscreen": ["rail", "statement", "full"], "p-maker": ["rows", "statement", "line", "trio"], "p-mockups": ["feature", "columns", "band"], "p-monogram": ["staggered", "statement", "line"],
  "p-note": ["overlay", "statement", "line"], "p-ohhi": ["staggered", "statement", "full"], "p-outline": ["rows", "statement", "full"], "p-photogrid": ["rows", "statement", "line"],
  "p-planet": ["rail", "statement", "band"], "p-podcast": ["rows", "statement", "full"], "p-poem": ["overlay", "statement", "line"], "p-portrait": ["staggered", "statement", "line"],
  "p-profile": ["rows", "columns", "band"], "p-prologue": ["feature", "statement", "full"], "p-quietnav": ["rows", "statement", "line", "pano"], "p-resume": ["rows", "columns", "band"],
  "p-retro": ["cards", "columns", "band"], "p-roles": ["overlay", "statement", "full"], "p-scatter": ["rows", "statement", "line"], "p-services": ["rows", "statement", "line"],
  "p-shapes": ["alternating", "statement", "line"], "p-sidebar": ["rows", "columns", "line"], "p-slides": ["alternating", "statement", "line"], "p-splitname": ["alternating", "statement", "line"],
  "p-stickies": ["feature", "columns", "band"], "p-storyteller": ["staggered", "statement", "full"], "p-swiss": ["rows", "statement", "line", "pano"], "p-ticker": ["overlay", "statement", "full"],
  "p-tiles": ["feature", "statement", "full"], "p-tripane": ["staggered", "statement", "band"], "p-triple": ["overlay", "statement", "full"], "p-twotone": ["rows", "statement", "line", "edge"],
  "p-uppercase": ["rail", "statement", "line"], "p-violet": ["rows", "statement", "full", "edge"], "p-warmbento": ["feature", "statement", "full"], "p-weight": ["staggered", "statement", "line"],
  "p-wordmark": ["rows", "statement", "line", "pano"],
  "p3d-orbit": ["staggered", "statement", "line"], "p3d-loop": ["overlay", "statement", "full"], "p3d-gyro": ["feature", "statement", "full"], "p3d-tide": ["rows", "statement", "line"],
  "p3d-carousel": ["overlay", "statement", "line"], "p3d-blocks": ["rail", "statement", "full"], "p3d-contour": ["rows", "statement", "line"], "p3d-prism": ["feature", "statement", "full"],
  "p3d-iris": ["staggered", "statement", "full"], "p3d-mercury": ["overlay", "statement", "line"], "p3d-helix": ["rows", "statement", "line"], "p3d-shelf": ["staggered", "statement", "band"],
  "p3d-sway": ["feature", "statement", "line"], "p3d-nudge": ["rail", "statement", "full"], "p3d-current": ["rows", "statement", "full"], "p3d-ribbon": ["feature", "statement", "full"],
  "p-chapters": ["rows", "columns", "line"], "p-gazette": ["feature", "columns", "line"], "p-landscape": ["feature", "statement", "line"], "p-aura": ["staggered", "statement", "band"],
  "p-library": ["rows", "columns", "line"], "p-scholar": ["rows", "columns", "line"], "p-executive": ["rows", "columns", "line"], "p-laureate": ["feature", "columns", "band"],
};

/** Business templates: services layout, closing, and a row of pictures for text-only openings. Their About keeps its photo. */
const BUSINESS: Record<string, [services: string, cta: string, strip?: string]> = {
  "b-aerial": ["feature", "line"], "b-agency": ["numbered", "line", "pano"], "b-alliance": ["staggered", "band"], "b-alpine": ["overlay", "line"], "b-atelier": ["rows", "line"], "b-bigword": ["staggered", "line", "pano"],
  "b-blackgrid": ["rows", "line"], "b-blueprint": ["feature", "full"], "b-care": ["rows", "band"], "b-catalogue": ["overlay", "band"], "b-coast": ["overlay", "line"], "b-colorword": ["overlay", "full"], "b-consult": ["rows", "band", "pano"], "b-contractor": ["feature", "band"],
  "b-dark3d": ["feature", "full"], "b-devices": ["rail", "band"], "b-earth": ["overlay", "full"], "b-editorial": ["feature", "line"], "b-event": ["rows", "full"], "b-expedition": ["overlay", "line", "pano"], "b-founder": ["rows", "line"],
  "b-friendly": ["rail", "full"], "b-grid": ["rows", "line", "trio"], "b-headline": ["rows", "line"], "b-huge": ["overlay", "full"], "b-index": ["staggered", "line", "trio"], "b-kode": ["feature", "full"], "b-leather": ["staggered", "line"], "b-localpro": ["feature", "band"],
  "b-marquee": ["rail", "line"], "b-objects": ["rows", "line"], "b-orbit": ["feature", "line"], "b-packshot": ["rows", "full"], "b-phantom": ["staggered", "full"], "b-pixel": ["rows", "line", "pano"], "b-poster": ["overlay", "full"],
  "b-pulse": ["overlay", "band"], "b-ragged": ["overlay", "full"], "b-report": ["rows", "line"], "b-retreat": ["grid", "line"], "b-savanna": ["overlay", "band"], "b-silhouette": ["rows", "line"], "b-technical": ["feature", "line"],
  "b-trionn": ["staggered", "full"], "b-twotone": ["rows", "line", "edge"], "b-typeintro": ["feature", "line", "edge"], "b-typing": ["rows", "line", "pano"], "b-unseen": ["overlay", "line"], "b-venture": ["rail", "line"],
};

export function finishTemplate(t: TemplateDef): TemplateDef {
  const b = BUSINESS[t.id];
  if (b) return { ...t, variants: { ...t.variants, services: b[0], cta: b[1], ...(b[2] ? { strip: b[2] } : {}) } };
  const f = FINISH[t.id];
  return f ? { ...t, variants: { ...t.variants, projects: f[0], about: f[1], cta: f[2], ...(f[3] ? { strip: f[3] } : {}) } } : t;
}
