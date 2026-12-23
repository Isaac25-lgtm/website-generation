import { z } from "zod";
import type { StyleFeatures } from "./match";
import type { SiteType } from "./pricing";
import type { Page, Section, SiteDoc, Theme } from "./schema";
import { isStarter } from "./starter-photos";

// Following the layout of a website the customer likes. The example is measured, never copied: what leaves the page is
// numbers and yes/no answers (`Block`), so none of its words, pictures, logo or code can reach a customer's site.

// ───── 1. Measuring: runs inside the example's own page, in a real browser ─────
export interface Block {
  height: number; words: number; buttons: number; columns: number; items: number;
  images: number; picture: "none" | "behind" | "left" | "right" | "above" | "below"; centered: boolean; bg: string; padding: number;
  heading: boolean; h1: boolean; form: boolean; faq: boolean; quotes: boolean; prices: number; team: boolean; gallery: boolean; video: boolean; projects: boolean;
}
export interface Measured { header: { sidebar: boolean; floating: boolean; logoCentered: boolean; links: number; topbar: boolean }; radius: number; blocks: Block[] }

/** Self-contained on purpose: it is sent to the remote browser as source, so it can't use anything outside itself. */
export function measurePage(): Measured {
  const g = globalThis as any, doc = g.document, W = g.innerWidth, H = g.innerHeight;
  const css = (el: any) => g.getComputedStyle(el);
  const box = (el: any) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top + g.scrollY, w: r.width, h: r.height }; };
  const shown = (el: any) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = css(el); return s.visibility !== "hidden" && s.display !== "none"; };
  const all = (el: any, q: string): any[] => (Array.from(el.querySelectorAll(q)) as any[]).filter(shown);
  // Some builders wrap sections in boxes that take no space themselves; look straight through those.
  const inside = (el: any): any[] => (Array.from(el.children) as any[]).flatMap((k) => (css(k).display === "contents" ? inside(k) : [k]));
  const clear = (c: string) => !c || c === "transparent" || /,\s*0\)$/.test(c);

  const bars = all(doc, "header, [role=banner], nav, aside").filter((el) => all(el, "a").length >= 2);
  const side = bars.find((el) => { const b = box(el); return b.w < W * 0.3 && b.h > H * 0.7 && b.x < W * 0.1; });
  const top = bars.filter((el) => { const b = box(el); return b.y < 160 && b.h < 260 && b.w > W * 0.4; }).sort((a, b) => box(b).h - box(a).h)[0];
  const logo = top && ((all(top, "a img, a svg, img, svg").find((x) => box(x).w >= 24) ?? all(top, "a")[0]) as any), lb = logo && box(logo), tb = top && box(top);
  const header = {
    sidebar: !!side && !top,
    floating: !!tb && tb.w < W * 0.96 && parseFloat(css(top).borderRadius) > 6,
    logoCentered: !!lb && Math.abs(lb.x + lb.w / 2 - W / 2) < W * 0.08,
    links: top || side ? all(top || side, "a").length : 0,
    topbar: !!tb && tb.y >= 24 && tb.y < 90 && css(top).position !== "fixed" && tb.w > W * 0.96,
  };

  // Walk down through wrappers until each piece is one band of the page.
  const bands: any[] = [];
  const cut = (el: any, depth: number) => {
    if (bands.length >= 24 || !shown(el) || el === top || el === side) return;
    if (/^(?:HEADER|FOOTER|NAV|SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName) && !el.querySelector("h1")) return;
    const b = box(el); if (b.w < W * 0.55 || b.h < 60) return;
    const kids = inside(el).filter((k) => shown(k) && box(k).w >= W * 0.55 && box(k).h >= 60 && !["absolute", "fixed"].includes(css(k).position));
    const covered = kids.reduce((n, k) => n + box(k).h, 0);
    const wrapper = kids.length === 1 && covered > b.h * 0.9 && !/^SECTION$/.test(el.tagName) && clear(css(el).backgroundColor);
    if (depth < 9 && (el === doc.body || wrapper || (kids.length >= 2 && covered > b.h * 0.7 && b.h > H * 1.4))) kids.forEach((k) => cut(k, depth + 1));
    else bands.push(el);
  };
  cut(doc.body, 0);

  const blocks = bands.map((el): Block => {
    const b = box(el), text = String(el.innerText || ""), head = all(el, "h1, h2, h3")[0];
    const said = String(head?.innerText || "").toLowerCase(), hb = head ? box(head) : { x: b.x + b.w * 0.25, y: b.y, w: b.w * 0.5, h: 40 };
    const pics = (all(el, "img, video, picture, canvas, iframe").concat([el], all(el, "div, figure, a, span").filter((x) => /url\(/.test(css(x).backgroundImage)).slice(0, 40)))
      .filter((x) => (x === el ? /url\(/.test(css(el).backgroundImage) : true)).map(box).filter((p) => p.w >= 90 && p.h >= 70);
    const big = pics.slice().sort((p, q) => q.w * q.h - p.w * p.h)[0];
    let picture: Block["picture"] = "none";
    if (big && big.w * big.h > b.w * Math.min(b.h, H) * 0.1) {
      const cx = big.x + big.w / 2, cy = big.y + big.h / 2, hx = hb.x + hb.w / 2;
      const over = big.x <= hb.x + 4 && big.x + big.w >= hb.x + Math.min(hb.w, 200) && big.y <= hb.y + 4 && big.y + big.h >= hb.y + hb.h - 4;
      picture = over && big.w > b.w * 0.6 ? "behind" : big.y > hb.y + hb.h - 8 && big.w > b.w * 0.55 ? "below" : big.y + big.h < hb.y + 8 ? "above" : cx > hx ? "right" : cy >= 0 ? "left" : "none";
    }
    let columns = 1, items = 0;
    for (const parent of [el].concat(all(el, "div, ul, ol, section, main"))) {
      const kids = inside(parent).filter((k) => shown(k) && !/^(?:P|H\d|BR|HR|SPAN)$/.test(k.tagName)).map(box).filter((k) => k.w >= 90 && k.h >= 50);
      if (kids.length < 2 || kids.length < items) continue;
      const first = kids[0], row = kids.filter((k) => Math.abs(k.y - first.y) < 12 && Math.abs(k.w - first.w) < first.w * 0.15);
      const same = kids.filter((k) => Math.abs(k.w - first.w) < first.w * 0.15);
      if (same.length >= 3 || (row.length === 2 && same.length === kids.length)) { if (same.length > items) { items = same.length; columns = Math.max(1, row.length); } }
    }
    let bg = "", up = el; while (up && !bg) { const c = css(up).backgroundColor; if (!clear(c)) bg = c; up = up.parentElement; }
    const st = css(el), align = head ? css(head).textAlign : "";
    const folds = all(el, "details, [aria-expanded]").length;
    return {
      height: Math.round(b.h), words: text.split(/\s+/).filter(Boolean).length, buttons: all(el, "a[class*=btn], a[class*=button], button, [role=button]").length, columns, items,
      images: pics.length, picture, centered: align === "center" || (Math.abs(hb.x + hb.w / 2 - W / 2) < W * 0.04 && hb.w < W * 0.8), bg,
      padding: Math.round((parseFloat(st.paddingTop) + parseFloat(st.paddingBottom)) / 2) || 0,
      heading: !!head, h1: !!el.querySelector("h1"), form: all(el, "textarea").length > 0 || all(el, "input:not([type]), input[type=text], input[type=email], input[type=tel]").length >= 2,
      faq: /\bfaqs?\b|questions/.test(said) || (folds >= 3 && folds >= items * 0.6), quotes: all(el, "blockquote, q").length > 0 || /testimonial|reviews?\b|(?:clients?|customers?|people|they) (?:say|think|love)/.test(said),
      prices: (text.match(/(?:[$€£¥]|\b(?:USD|EUR|GBP|UGX|KES|TZS|RWF|NGN|ZAR|GHS|INR)\b)\s?\d|\d\s?(?:€|\/-)/g) || []).length,
      team: /\bteam\b|\bpeople\b(?! say)|who we are/.test(said), gallery: /gallery|instagram|photos|moments/.test(said), video: all(el, "video, iframe[src*=youtube], iframe[src*=vimeo]").length > 0,
      projects: /\bwork\b|projects?|portfolio|case stud/.test(said),
    };
  });
  // Buttons show a site's corner style best; square photos would drown them out.
  const round = (els: any[]) => els.map((x) => Math.min(parseFloat(css(x).borderRadius) || 0, box(x).h / 2)).sort((a, b) => a - b);
  const filled = all(doc, "a, button").filter((x) => { const b = box(x), c = css(x); return b.w >= 60 && b.h >= 28 && b.h <= 90 && (!clear(c.backgroundColor) || parseFloat(c.borderTopWidth) > 0); });
  const radii = round(filled.length ? filled : all(doc, "[class*=card], img"));
  return { header, radius: radii.length ? radii[Math.floor(radii.length / 2)] : -1, blocks };
}

/** Scroll to the end and back: many sites only draw a section once it comes into view. */
export async function revealPage(): Promise<void> {
  const g = globalThis as any, step = g.innerHeight * 0.8, wait = (ms: number) => new Promise((r) => g.setTimeout(r, ms));
  for (let y = 0, i = 0; y < g.document.documentElement.scrollHeight && i < 16; y += step, i++) { g.scrollTo(0, y); await wait(110); }
  g.scrollTo(0, 0); await wait(350);
}

/** A page that is really a "prove you're not a robot" check. We don't try to pass it, and must never mistake it for the design. */
export const isRobotCheck = (title: string, text: string): boolean =>
  text.length < 1500 && /just a moment|security verification|verify(?:ing)? (?:that )?you(?:'re| are)? (?:not a robot|human)|are you (?:a )?(?:human|robot)|access denied|attention required|enable javascript and cookies|unusual traffic|captcha/i.test(`${title} ${text}`);

// ───── 2. The outline: what kind of band each one is ─────
const KINDS = ["services", "projects", "about", "products", "collections", "gallery", "testimonials", "team", "faq", "contact", "video", "cta"] as const;
export type OutlineKind = (typeof KINDS)[number];
export const KIND_WORDS: Record<OutlineKind, string> = {
  services: "services", projects: "your work", about: "an introduction", products: "products", collections: "categories", gallery: "a photo gallery", testimonials: "reviews",
  team: "your team", faq: "questions and answers", contact: "a contact form", video: "a video", cta: "a closing message",
};
export const Outline = z.object({
  header: z.enum(["bar", "centered", "split", "floating", "sidebar", "minimal"]),
  hero: z.object({ picture: z.enum(["none", "behind", "left", "right", "above", "below"]), centered: z.boolean() }).strict().nullable(),
  density: z.enum(["compact", "comfortable", "airy"]),
  sections: z.array(z.object({ kind: z.enum(KINDS), columns: z.number().int().min(1).max(8), picture: z.boolean(), prices: z.boolean() }).strict()).max(24),
}).strict();
export type Outline = z.infer<typeof Outline>;

function kindOf(b: Block, type: SiteType): OutlineKind | null {
  if (b.form && b.words < 200 && b.images < 4) return "contact";
  if (b.faq) return "faq";
  if (b.quotes) return "testimonials";
  if (b.prices >= 3 && b.images >= 3 && type === "ecommerce") return "products";
  if (b.team && b.items >= 2) return "team";
  if (b.gallery && b.images >= 3) return "gallery";
  if (b.projects && b.items >= 2) return type === "ecommerce" ? "collections" : "projects";
  if (b.images >= 4 && b.words < b.images * 6) return type === "ecommerce" ? "collections" : "gallery";
  if (b.items >= 3) return type === "ecommerce" ? (b.images >= 3 ? "collections" : null) : type === "personal" ? "projects" : "services";
  if (b.video && b.words < 60) return "video";
  if (b.words < 60 && b.buttons >= 1 && !["left", "right"].includes(b.picture)) return "cta";
  return b.words >= 12 ? "about" : null;
}

export function outlineOf(m: Measured, type: SiteType): Outline | null {
  if (!m.blocks.length) return null;
  const first = m.blocks.findIndex((b) => b.h1), at = first >= 0 && first <= 2 ? first : 0, hero = { ...m.blocks[at] };
  // A short headline with an untitled band of pictures right under it is one opening, not two sections.
  const next = m.blocks[at + 1], joined = !!next && hero.picture === "none" && hero.height < 480 && next.images > 0 && (next.heading ? next.picture === "behind" && next.words < 25 : next.words < next.images * 12);
  if (joined) hero.picture = "below";
  const after = m.blocks.slice(at + (joined ? 2 : 1));
  const pads = after.map((b) => b.padding).filter((p) => p > 0).sort((a, b) => a - b), pad = pads[Math.floor(pads.length / 2)] ?? 80;
  const sections: Outline["sections"] = [];
  for (const b of after) {
    const kind = kindOf(b, type);
    // Two bands of the same kind in a row read as one.
    if (kind && sections.at(-1)?.kind !== kind) sections.push({ kind, columns: Math.min(8, Math.max(1, b.columns)), picture: b.picture !== "none", prices: b.prices >= 3 });
  }
  // A closing message belongs at the end; repeats of it higher up are only extra buttons.
  const end = sections.at(-1);
  const kept = sections.filter((x) => x.kind !== "cta" || x === end || (x === sections.at(-2) && end?.kind === "contact"));
  const h = m.header;
  return {
    header: h.sidebar ? "sidebar" : h.floating ? "floating" : h.logoCentered ? "centered" : h.topbar ? "split" : h.links > 0 && h.links <= 3 ? "minimal" : "bar",
    hero: { picture: hero.picture, centered: hero.centered }, density: pad >= 104 ? "airy" : pad <= 48 ? "compact" : "comfortable", sections: kept,
  };
}

// ───── 3. Following it, with the customer's own content ─────
const HERO: Record<NonNullable<Outline["hero"]>["picture"], [left: string, centered: string]> = {
  behind: ["fullbleed", "lookbook"], right: ["split", "split"], left: ["panel", "panel"], below: ["room", "centered"], above: ["stacked", "centered"], none: ["statement", "statement"],
};
export const heroFor = (o: Outline): string => (o.hero ? HERO[o.hero.picture][o.hero.centered ? 1 : 0] : "");

export function outlineFeatures(o: Outline | null | undefined): Pick<StyleFeatures, "hero" | "header"> {
  return o ? { hero: heroFor(o), header: o.header } : {};
}

function variantFor(sec: Section, o: Outline): string {
  const band = o.sections.find((x) => x.kind === sec.kind);
  if (sec.kind === "hero") return heroFor(o);
  if (!band) return "";
  switch (sec.kind) {
    case "services": return band.columns >= 2 ? "grid" : band.prices ? "menu" : "list";
    case "projects": return band.columns >= 2 ? "cards" : "alternating";
    case "about": return band.picture ? "split" : "columns";
    case "testimonials": return band.columns >= 2 ? "cards" : "big";
    case "gallery": return "grid";
    case "products": return band.columns >= 4 ? "compact" : band.columns === 2 ? "large" : "grid";
    case "collections": return band.picture ? "tiles" : "chips";
    default: return "";
  }
}

/** The example shows these on its first page; ours keeps the content we have for them on another page. */
const BORROW: readonly OutlineKind[] = ["gallery", "team", "faq", "contact", "video"];

/** Arrange the home page in the example's order. Nothing is added that the customer hasn't given us, and nothing of theirs is lost. */
export function followOutline(doc: SiteDoc, o: Outline): SiteDoc {
  const home = doc.pages.find((p) => p.slug === "");
  if (!home) return doc;
  const kinds = o.sections.map((x) => x.kind as string);
  let pages: Page[] = doc.pages;
  const extra: Section[] = [];
  for (const kind of BORROW) {
    if (!kinds.includes(kind) || home.sections.some((x) => x.kind === kind)) continue;
    const page = pages.find((p) => p.slug !== "" && p.sections.some((x) => x.kind === kind)), found = page?.sections.find((x) => x.kind === kind);
    if (!page || !found) continue;
    if (found.kind === "gallery") extra.push({ ...found, id: `${found.id}-h`, data: { ...found.data, images: found.data.images.slice(0, 8) } });
    else if (kind !== "contact" && page.sections.length > 1) { extra.push(found); pages = pages.map((p) => (p === page ? { ...p, sections: p.sections.filter((x) => x !== found) } : p)); }
    else extra.push({ ...found, id: `${found.id}-h` });
  }
  const leads = (x: Section) => x.kind === "banner" || x.kind === "hero";
  // An example that opens with words alone doesn't get our starter photo in its first screen. The customer's own picture stays.
  const lead = home.sections.filter(leads).map((x) => (x.kind === "hero" && o.hero?.picture === "none" && isStarter(x.data.image) ? { ...x, data: { ...x.data, image: undefined } } : x));
  const rest = [...home.sections.filter((x) => !leads(x)), ...extra];
  // A section the example doesn't have stays just after the one it followed.
  let last = -1;
  const place = new Map(rest.map((x) => { const i = kinds.indexOf(x.kind); if (i >= 0) last = i; else last += 0.01; return [x, x.kind === "cta" && i < 0 ? 99 : i >= 0 ? i : last] as const; }));
  const sections = [...lead, ...rest.sort((a, b) => place.get(a)! - place.get(b)!)].map((x) => { const v = variantFor(x, o); return v ? ({ ...x, variant: v } as Section) : x; });
  return { ...doc, theme: { ...doc.theme, headerStyle: o.header as Theme["headerStyle"], density: o.density }, pages: pages.map((p) => (p.slug === "" ? { ...p, sections } : p)) };
}

/** What the customer can supply for a closer match: the example shows these, and only they have the content. */
export const toSupply = (o: Outline): OutlineKind[] => [...new Set(o.sections.map((x) => x.kind))].filter((k) => ["projects", "gallery", "testimonials", "team", "faq", "video"].includes(k));

/** The arrangement in plain words, for the design brief. */
export function describeOutline(o: Outline): string {
  const menu = { bar: "a simple menu bar", centered: "the name centred above the menu", split: "contact details above the menu", floating: "a floating menu bar", sidebar: "the menu down the side", minimal: "a very short menu" }[o.header];
  const pic = o.hero ? { none: "words alone", behind: "words over a full-width picture", left: "a picture beside the words, on the left", right: "a picture beside the words, on the right", above: "a picture above the words", below: "a wide picture under the words" }[o.hero.picture] : "your opening";
  const parts = o.sections.map((x) => KIND_WORDS[x.kind]);
  return `${menu[0].toUpperCase()}${menu.slice(1)}; an opening with ${pic}${parts.length ? `; then ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`}` : ""}.`;
}

export function hexOf(rgb: string): string | null {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(rgb);
  return m ? `#${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, "0")).join("")}` : /^#[0-9a-f]{6}$/i.test(rgb) ? rgb.toLowerCase() : null;
}
