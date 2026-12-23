import type { Section } from "../schema";
import { esc } from "../util";
import type { SCtx } from "./sections";
import { imageSrc } from "./sections";

// 3D hero sections for personal sites (owner, 28 Nov 2026). The scene itself is drawn in the browser by
// public/vendor/scenes3d.js (our code + three.js, MIT), which the page loads only when it uses one of these
// heroes. A poster image of the scene is always in the HTML, so gallery thumbnails, static exports, browsers
// without WebGL and visitors who prefer reduced motion still see a finished hero.

type Hero = Extract<Section, { kind: "hero" }>;

/**
 * Scene per hero variant, and whether it sits beside the text ("split") or behind it ("full").
 * `images`: the scene shows the site's own photos (a shop's product photos first). `lead: "heading"`: the
 * headline is the big text and the name becomes the small line above it. Business and shop sites always lead
 * with the headline; personal sites lead with the person's name.
 */
export const SCENE_HEROES: Record<string, { scene: string; layout: "split" | "full"; images?: true; lead?: "heading"; photo?: string }> = {
  "s3d-orb": { scene: "orb", layout: "split" },
  "s3d-knot": { scene: "knot", layout: "split" },
  "s3d-rings": { scene: "rings", layout: "split" },
  "s3d-blocks": { scene: "blocks", layout: "split" },
  "s3d-field": { scene: "field", layout: "full" },
  "s3d-gallery": { scene: "gallery", layout: "full", images: true },
  "s3d-terrain": { scene: "terrain", layout: "full" },
  "s3d-glass": { scene: "glass", layout: "full", photo: "dusk" },
  // Batch 2 (29 Nov 2026): personal
  "s3d-iris": { scene: "iris", layout: "split" },
  "s3d-blob": { scene: "blob", layout: "split" },
  "s3d-spiral": { scene: "spiral", layout: "full", images: true },
  "s3d-shelf": { scene: "shelf", layout: "split" },
  "s3d-cloth": { scene: "cloth", layout: "split", images: true },
  "s3d-push": { scene: "push", layout: "split" },
  "s3d-flow": { scene: "flow", layout: "full" },
  "s3d-ribbon": { scene: "ribbon", layout: "split" },
  // Batch 2: business
  "s3d-monolith": { scene: "monolith", layout: "full", lead: "heading", photo: "harbour" },
  "s3d-valley": { scene: "valley", layout: "full", lead: "heading", photo: "lake" },
  "s3d-globe": { scene: "globe", layout: "split", lead: "heading" },
  "s3d-haze": { scene: "haze", layout: "full", lead: "heading", photo: "studio" },
  // Batch 3: online stores (any scene with photos also works for a shop, showing its products)
  "s3d-sphere": { scene: "sphere", layout: "full", images: true },
  "s3d-plinth": { scene: "plinth", layout: "split", images: true },
};

export function isSceneHero(variant: string): boolean {
  return Object.prototype.hasOwnProperty.call(SCENE_HEROES, variant);
}

/** Absolute in static exports (they are opened from another host), relative everywhere else. */
export function platformAsset(s: SCtx, path: string): string {
  return `${s.ctx.mode === "export" ? s.ctx.platformUrl.replace(/\/$/, "") : ""}${path}`;
}

export function sceneHero(s: SCtx, sec: Hero, variant: string, actions: string): string | null {
  if (!isSceneHero(variant)) return null;
  const { scene, layout, images: wantsImages, lead, photo } = SCENE_HEROES[variant];
  const d = sec.data;
  const name = s.doc.brand.name || d.heading;
  let eyebrow = d.eyebrow ? `<span class="eyebrow">${esc(d.eyebrow)}</span>` : "";
  let title = name;
  let line = d.heading && d.heading !== name ? `<p class="sub">${esc(d.heading)}</p>` : d.subheading ? `<p class="sub">${esc(d.subheading)}</p>` : "";
  if (lead === "heading" || s.tpl.type !== "personal") {
    title = d.heading || name;
    eyebrow = `<span class="eyebrow">${esc(name)}</span>`;
    line = d.subheading ? `<p class="sub">${esc(d.subheading)}</p>` : "";
  }
  // Some scenes show the site's own work photos; the ribbon is printed with the hero's small line.
  let images = "";
  if (scene === "ribbon") images = ` data-label="${esc(d.eyebrow || name)}"`;
  // Book covers are typeset from the site's own project titles.
  if (scene === "shelf") images = ` data-label="${esc(name)}" data-titles="${esc(JSON.stringify(bookTitles(s)))}"`;
  if (wantsImages && scene === "cloth" && s.tpl.type === "ecommerce" && d.image) images = ` data-images="${esc(JSON.stringify([imageSrc(s, d.image), ...sceneImageUrls(s)].filter(Boolean).slice(0, 1)))}"`;
  else if (wantsImages) images += ` data-images="${esc(JSON.stringify(sceneImageUrls(s)))}"`;
  if (photo) {
    // These scenes are one large picture: the site's own opening photo, or the first of its other photos.
    // Template previews, and sites with no photo yet, use the large CC0 picture made for the scene.
    const own = s.ctx.mode === "template" || s.ctx.isDemo ? "" : (d.image && s.tpl.type !== "personal" ? imageSrc(s, d.image) : "") || sceneImageUrls(s)[0];
    images = ` data-images="${esc(JSON.stringify([own || platformAsset(s, `/scenes/photo-${photo}.webp`)]))}"`;
  }
  // The photographic poster shows the template's demo content, so only template previews and demo sites use it.
  // A customer's own site gets a neutral, photo-free backdrop instead (also when printing or without WebGL).
  const demoPoster = s.ctx.mode === "template" || !!s.ctx.isDemo;
  const poster = demoPoster ? `<img class="h3d-poster" src="${esc(platformAsset(s, `/scenes/${s.tpl.id}.webp`))}" alt="" width="1200" height="900" fetchpriority="high" decoding="async">` : `<div class="h3d-poster h3d-plain"></div>`;
  return `<section id="${esc(sec.id)}" class="hero ${variant} h3d h3d-${layout}${lead || s.tpl.type !== "personal" ? " h3d-lead" : ""}${photo ? " h3d-photo" : ""}" data-scene="${scene}"${images}>`
    + `<div class="h3d-stage" aria-hidden="true">${poster}<canvas class="h3d-canvas"></canvas></div>`
    + `<div class="wrap h3d-copy">${eyebrow}<h1>${esc(title)}</h1>${line}${actions}</div>`
    + `<button class="h3d-pause" type="button" aria-pressed="false" hidden>Pause motion</button></section>`;
}

/** Up to three visible project titles, for the covers of the books scene. */
function bookTitles(s: SCtx): string[] {
  const doc = s.ctx.sceneSource ?? s.doc;
  return doc.pages.flatMap((p) => p.sections).filter((x) => !x.hidden).flatMap((x) => (x.kind === "projects" ? x.data.items.map((it) => it.title) : [])).filter(Boolean).slice(0, 3);
}

/**
 * Photos for a scene that shows the site's own work: a shop's products first, then gallery and project photos.
 * Only sections the visitor can see count, so a hidden section never leaks into the hero. A gallery card
 * renders a trimmed document, so it may name the full document to draw from (`ctx.sceneSource`).
 */
export function sceneImageUrls(s: SCtx): string[] {
  const doc = s.ctx.sceneSource ?? s.doc;
  const products = (s.ctx.store?.products ?? []).flatMap((p) => p.images.slice(0, 1));
  const visible = doc.pages.flatMap((p) => p.sections).filter((x) => !x.hidden);
  const refs = [...products, ...visible.flatMap((x) => (x.kind === "projects" ? x.data.items.flatMap((it) => it.images) : x.kind === "gallery" ? x.data.images : []))];
  return [...new Set(refs.map((r) => imageSrc(s, r)).filter(Boolean))].slice(0, 8);
}

export const SCENE_HERO_CSS = `
.hero.h3d{position:relative;overflow:hidden;padding:0;min-height:min(92vh,880px);display:grid;align-content:center;isolation:isolate}
.h3d .h3d-stage{position:absolute;inset:0;z-index:0;pointer-events:none}
.h3d .h3d-poster,.h3d .h3d-canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.h3d .h3d-poster{object-fit:cover;transition:opacity .9s ease}
.h3d .h3d-plain{background:radial-gradient(60% 55% at 62% 50%,var(--surface) 0,transparent 100%)}
.h3d-pause{position:absolute;right:1rem;bottom:1rem;z-index:3;font:500 .78rem/1 var(--font-b,inherit);padding:.5rem .8rem;border-radius:999px;border:1px solid var(--text);background:var(--bg);color:var(--text);cursor:pointer;opacity:.82}
.h3d-pause:hover,.h3d-pause:focus-visible{opacity:1}
.h3d-pause:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.h3d .h3d-canvas{opacity:0;transition:opacity .9s ease}
.h3d.is-live .h3d-canvas{opacity:1}
.h3d.is-live .h3d-poster{opacity:0}
.hero.h3d-photo.h3d-full{margin-top:-73px;padding-top:73px;min-height:min(calc(92vh + 73px),953px)} .h3d-photo.h3d-lead .sub{max-width:34ch}
body:has(#main>.h3d-photo:first-child) .site-header:not(.sidebar):not(.floating){background:color-mix(in srgb,var(--bg) 42%,transparent);border-color:transparent}
.h3d .h3d-copy{position:relative;z-index:2;padding-block:clamp(4.5rem,11vw,8rem)}
.h3d .eyebrow{display:inline-block;margin-bottom:1rem}
.h3d h1{font-size:clamp(3rem,7.4vw,6.4rem);line-height:.94;letter-spacing:-.035em;max-width:11ch;margin:0 0 1.1rem}
.h3d .sub{font-size:clamp(1.05rem,1.7vw,1.32rem);line-height:1.5;max-width:32ch;margin:0 0 1.8rem}
.h3d-split .h3d-stage{left:42%}
.h3d-split .h3d-copy>*{max-width:min(30rem,42%)}
.h3d-split .h3d-copy h1{max-width:min(11ch,43%)}
.h3d-lead h1{font-size:clamp(2.4rem,5.2vw,4.6rem);line-height:1.02;letter-spacing:-.03em;max-width:15ch}
.h3d-lead .sub{max-width:40ch}
.h3d-split.h3d-lead .h3d-copy h1{max-width:min(15ch,43%)} @media (min-width:761px){.h3d-split.h3d-lead .h3d-copy .sub{max-width:min(40ch,40%)}}
.h3d-full::after{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;background:var(--bg);-webkit-mask-image:linear-gradient(90deg,#000 0%,rgba(0,0,0,.9) 30%,rgba(0,0,0,.5) 52%,transparent 78%);mask-image:linear-gradient(90deg,#000 0%,rgba(0,0,0,.9) 30%,rgba(0,0,0,.5) 52%,transparent 78%)}
@media (max-width:760px){
  .hero.h3d{display:flex;flex-direction:column;align-items:stretch;min-height:0}
  .h3d .h3d-stage{position:relative;left:0;inset:auto;height:min(52vh,420px);order:-1}
  .h3d .h3d-copy{padding-block:1.5rem 3.5rem}
  .h3d-split .h3d-copy>*,.h3d-split .h3d-copy h1{max-width:none}
  .h3d-full::after{display:none}
  .h3d-full .h3d-stage::after{content:"";position:absolute;inset:auto 0 0;height:40%;background:var(--bg);-webkit-mask-image:linear-gradient(0deg,#000,transparent);mask-image:linear-gradient(0deg,#000,transparent)}
  .h3d h1{font-size:clamp(2.6rem,12vw,3.6rem)}
  .h3d-lead h1{font-size:clamp(2.1rem,9vw,2.9rem)}
  .h3d-split.h3d-lead .h3d-copy h1{max-width:none}
}
@media print{.h3d .h3d-canvas{display:none}.h3d .h3d-poster{opacity:1!important}}
`;
