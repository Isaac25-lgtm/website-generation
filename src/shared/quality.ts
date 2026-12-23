import type { Section, SiteDoc } from "./schema";

// The no-AI-slop rule (owner rule, 24 Nov 2026). Sites built by ImprintSites must read as
// professionally designed, never as generic AI output. This module is the single source of
// truth for what counts as slop. It is enforced:
//   • by tests over every template's CSS and every demo persona's copy;
//   • at runtime on AI copy polish: a suggestion containing slop, or a claim the customer never made
//     (src/shared/facts.ts), is discarded and the customer's own words are kept;
//   • in the editor and before publishing: reviewSite() lists what still reads as generic, unproven or unfinished.

/** Cliché marketing phrases typical of AI-written copy. Matched case-insensitively on word boundaries. */
export const SLOP_PHRASES = [
  "elevate", "elevating", "unleash", "unlock your", "unlock the power", "seamless", "seamlessly", "cutting-edge", "cutting edge",
  "game-changer", "game changer", "revolutionize", "revolutionise", "next-level", "next level", "world-class", "best-in-class",
  "supercharge", "empower", "empowering", "synergy", "leverage", "harness the power", "in today's fast-paced", "fast-paced world",
  "delve", "tapestry", "embark on", "a testament to", "look no further", "to the next level", "transformative",
  "innovative solutions", "state-of-the-art", "unparalleled", "redefine", "redefining", "reimagine", "reimagined", "curated just for you",
  "elevated experience", "crafted with passion", "passionate about excellence", "your one-stop", "one-stop shop", "where innovation meets",
  "meets elegance", "dive into", "immerse yourself", "boundless", "limitless possibilities",
];

const PHRASE_RE = new RegExp(`(^|[^a-z])(${SLOP_PHRASES.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=$|[^a-z])`, "i");

/** Emoji and pictographs: slop in professional site copy. */
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;

/** Returns the first slop problem in a piece of copy, or null when it is clean. */
export function copySlop(text: string): string | null {
  if (!text) return null;
  const m = PHRASE_RE.exec(text);
  if (m) return `cliché phrase “${m[2]}”`;
  if (EMOJI_RE.test(text)) return "emoji";
  if (/!{2,}/.test(text)) return "repeated exclamation marks";
  return null;
}

/** CSS patterns that make a site look AI-generated. */
const CSS_RULES: [RegExp, string][] = [
  [/background-clip\s*:\s*text/i, "gradient text"],
  [/box-shadow\s*:[^;}]*0 0 ([4-9]|\d{2,})px[^;}]*var\(--(primary|accent)\)/i, "neon glow"],
  [/radial-gradient\([^)]*var\(--(primary|accent)\)/i, "glow backdrop"],
  [/linear-gradient\([^;}]*var\(--primary\)[^;}]*var\(--accent\)/i, "two-colour brand gradient"],
];

/** Returns the first slop problem in template CSS, or null. */
export function cssSlop(css: string): string | null {
  for (const [re, label] of CSS_RULES) if (re.test(css)) return label;
  return null;
}

// ───── The finished site: what a careful designer would send back ─────

export interface SiteNote {
  code: "hero" | "action" | "dead-link" | "generic" | "placeholder" | "claim" | "slop" | "repeat" | "duplicate-action" | "alt" | "empty" | "starter";
  message: string; pageId?: string; sectionId?: string;
}

/** Headings that would fit any business unchanged (the swap test). */
const GENERIC_HEADING = /^(?:welcome(?: to (?:our|my) (?:website|site|store|shop|page))?|what we do|kind words|let['’]?s work together|ready when you are|why choose us|why us|get started(?: today)?|our story|about us|about me|quality you can trust|your trusted partner|solutions? for (?:every|your) needs?|we care about you|the best (?:in town|choice))[.!]?$/i;
const PLACEHOLDER = /\blorem ipsum\b|\b(?:john|jane) doe\b|\byour (?:name|business|store|company|text) here\b|^your (?:name|business|store)$|@example\.(?:com|org|net)\b|\bxxx+\b/i;
/** Numbers of people, rankings and urgency: fine when true, damaging when not, so the owner confirms them. */
const PROOF = /\b\d[\d,.]*\s*(?:\+|k\b)?\s*(?:\+\s*)?(?:happy |satisfied |loyal )?(?:clients|customers|projects|reviews|orders|students|members|followers)\b|\b\d+(?:\.\d+)?%|(?:^|\s)(?:#\s?1|no\.? ?1|number one)\b|\btrusted by\b|\baward[- ]winning\b|\bas (?:seen|featured) (?:in|on)\b|\b(?:the )?(?:best|leading|largest|cheapest) (?:in|on)\b/i;
const URGENCY = /\bonly \d+ (?:left|spots?|places|remaining)\b|\b(?:hurry|act now|today only|last chance|limited time)\b/i;

const SKIP_KEYS = new Set(["href", "assetId", "art", "stock", "videoId", "provider", "mode", "collectionHandle", "link", "alt", "caption"]);
function words(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") { if (v.trim()) out.push(v.trim()); }
  else if (Array.isArray(v)) v.forEach((x) => words(x, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (!SKIP_KEYS.has(k)) words(x, out);
  return out;
}
function pictures(v: unknown, out: { assetId?: string; stock?: string; alt?: string }[] = []) {
  if (Array.isArray(v)) v.forEach((x) => pictures(x, out));
  else if (v && typeof v === "object") { const o = v as { assetId?: string; stock?: string }; if (typeof o.assetId === "string" || typeof o.stock === "string") out.push(o); else Object.values(v).forEach((x) => pictures(x, out)); }
  return out;
}

const quote = (x: string) => `“${x.length > 60 ? `${x.slice(0, 57)}…` : x}”`;

/** Advice, never a block: the owner may know better, and a site is never published or changed because of it. */
export function reviewSite(doc: SiteDoc): SiteNote[] {
  const notes: SiteNote[] = [];
  const name = doc.brand.name.trim().toLowerCase();
  const pages = new Map(doc.pages.map((p) => [p.slug, p]));
  const system = new Set(["cart", "checkout", "policies"]);
  const broken = (href: string): boolean => {
    if (!href.startsWith("/") || href.startsWith("//")) return false;
    const [path, anchor] = href.slice(1).split("#");
    const page = pages.get(path.replace(/\/$/, ""));
    if (!page) return !(doc.type === "ecommerce" && system.has(path.split("/")[0]));
    return !!anchor && !page.sections.some((x) => x.id === anchor && !x.hidden);
  };
  const seen = new Map<string, string>();
  let starter: { pageId: string; sectionId: string } | null = null;
  for (const page of doc.pages) {
    const visible = page.sections.filter((x) => !x.hidden);
    const at = (sec?: Section) => ({ pageId: page.id, sectionId: sec?.id });
    if (!visible.length) notes.push({ code: "empty", message: `The ${page.title || "untitled"} page has nothing on it yet.`, ...at() });
    if (page.slug === "") {
      const hero = visible.find((x) => x.kind === "hero");
      if (hero?.kind === "hero") {
        const heading = hero.data.heading.trim().toLowerCase();
        if (!heading || ((heading === name || GENERIC_HEADING.test(heading)) && hero.data.subheading.trim().length < 12)) notes.push({ code: "hero", message: "Your first screen doesn't say what you offer. Add what you do and who or where it's for, such as “Birthday cakes in Jinja”.", ...at(hero) });
        if (!hero.data.primaryCta?.label || !hero.data.primaryCta.href) notes.push({ code: "action", message: "Your first screen has no main button. Choose what a visitor should do first.", ...at(hero) });
      }
    }
    for (const [i, sec] of visible.entries()) {
      const data = sec.data as { heading?: string; cta?: { label: string; href: string }; primaryCta?: { label: string; href: string }; secondaryCta?: { label: string; href: string }; link?: { label: string; href: string } };
      if (data.heading && sec.kind !== "hero" && GENERIC_HEADING.test(data.heading.trim())) notes.push({ code: "generic", message: `The heading ${quote(data.heading)} would fit any website. Use words only you could write.`, ...at(sec) });
      for (const link of [data.cta, data.primaryCta, data.secondaryCta, data.link]) if (link?.label && broken(link.href)) notes.push({ code: "dead-link", message: `The button ${quote(link.label)} leads to a page or section that isn't there.`, ...at(sec) });
      const text = words(sec.data);
      const first = (re: RegExp) => text.find((x) => re.test(x));
      const holder = first(PLACEHOLDER);
      if (holder) notes.push({ code: "placeholder", message: `Replace the sample text ${quote(holder)}.`, ...at(sec) });
      const proof = first(PROOF) ?? first(URGENCY);
      if (proof) notes.push({ code: "claim", message: `Keep ${quote(proof)} only if you can prove it.`, ...at(sec) });
      const slop = text.map((x) => [x, copySlop(x)] as const).find((x) => x[1]);
      if (slop) notes.push({ code: "slop", message: `${quote(slop[0])} uses a ${slop[1]!.replace("cliché phrase", "worn-out phrase")}. Say it in your own words.`, ...at(sec) });
      for (const t of text.filter((x) => x.length > 160)) {
        const where = seen.get(t);
        if (where) notes.push({ code: "repeat", message: `The same text is on ${where === page.title ? `the ${page.title} page twice` : `both the ${where} and ${page.title} pages`}. Shorten one of them.`, ...at(sec) });
        else seen.set(t, page.title);
      }
      const before = visible[i - 1];
      if (sec.kind === "cta" && before?.kind === "hero" && sec.data.cta?.href && sec.data.cta.href === before.data.primaryCta?.href) notes.push({ code: "duplicate-action", message: "This section repeats the button right above it. Remove it, or put something useful between them.", ...at(sec) });
      if (!starter && pictures(sec.data).some((x) => x.stock && !x.assetId)) starter = { pageId: page.id, sectionId: sec.id };
      const undescribed = pictures(sec.data).filter((x) => x.assetId && !x.alt?.trim()).length;
      if (undescribed) notes.push({ code: "alt", message: `${undescribed === 1 ? "A photo has" : `${undescribed} photos have`} no description. People using screen readers and search engines rely on it.`, ...at(sec) });
    }
  }
  if (starter) notes.push({ code: "starter", message: "Your site is using our starter photos. They are free to use, but your own photos will win more trust.", ...(starter as object) });
  return notes;
}
