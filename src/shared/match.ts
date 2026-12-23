import type { SiteType } from "./pricing";
import type { Like } from "./taste";
import { TEMPLATES } from "./templates";

// Choosing templates that suit a reference website's style. Many templates score the same, so ties are varied
// with a seed that belongs to the project: the same project always sees the same three, different projects see
// different ones, and the three prefer different opening layouts. A lower score never beats a higher one.

export interface StyleFeatures {
  mode: "light" | "dark"; serif: boolean; mono: boolean; radius: string;
  glass: boolean; imageHeavy: boolean; bold: boolean; minimal: boolean;
  /** The example's opening and menu, when it could be measured. */
  hero?: string; header?: string;
}

/** One list for both the reference site and our templates, so the two sides can never disagree. */
export const SERIF_FONTS: ReadonlySet<string> = new Set(["fraunces", "playfair", "cormorant", "lora", "libre-baskerville", "dm-serif", "instrument-serif", "bodoni-moda", "newsreader", "libre-caslon"]);
/** Opening layouts built around large photographs. */
export const PHOTO_HEROES: ReadonlySet<string> = new Set(["fullbleed", "editorial", "mosaic", "lookbook", "room", "sunlit", "action", "tablescape", "workbench", "cinema", "champion", "fullportrait", "skyline", "canal", "photogrid", "slides", "s3d-spiral", "s3d-gallery", "s3d-cloth"]);
const HEAVY_FONTS = new Set(["archivo-black", "syne", "archivo", "unbounded"]);
const MONO_FONTS = new Set(["jetbrains-mono", "space-mono"]);

export function scoreTemplate(t: (typeof TEMPLATES)[number], f: StyleFeatures): number {
  const font = t.theme.fontHeading;
  let s = 0;
  if (t.theme.mode === f.mode) s += 3;
  if (SERIF_FONTS.has(font) === f.serif) s += 2;
  if (t.theme.radius === f.radius) s += 1;
  if (f.glass && t.theme.cardStyle === "glass") s += 2;
  if (f.imageHeavy && PHOTO_HEROES.has(t.variants.hero ?? "")) s += 2;
  if (f.mono && MONO_FONTS.has(font)) s += 3;
  if (f.bold && HEAVY_FONTS.has(font)) s += 2;
  if (f.minimal && t.theme.ornament === "none") s += 1;
  if (f.hero && t.variants.hero === f.hero) s += 3;
  if (f.header && t.theme.headerStyle === f.header) s += 1;
  return s;
}

export interface Candidate { id: string; score: number; hero: string }

function hash(text: string): number {
  let v = 2166136261;
  for (let i = 0; i < text.length; i++) v = Math.imul(v ^ text.charCodeAt(i), 16777619);
  return v >>> 0;
}

/** How often each template and each opening layout was used lately by similar sites. Counts only: no names, no content. */
export interface Recent { templates: Record<string, number>; heroes: Record<string, number> }
export const NO_RECENT: Recent = { templates: {}, heroes: {} };

/** `recent` only reorders templates that fit equally well, so sites in one trade don't all look alike. It never outranks a better fit. */
export function shortlist(rows: readonly Candidate[], seed: string, count = 3, recent: Recent = NO_RECENT): Candidate[] {
  const worn = (r: Candidate) => (recent.templates[r.id] ?? 0) * 2 + (recent.heroes[r.hero] ?? 0);
  const sorted = [...rows].sort((a, b) => b.score - a.score);
  const picks: Candidate[] = [], used = new Set<string>(), heroes = new Set<string>();
  for (const { score } of sorted.slice(0, count)) {
    const [choice] = sorted.filter((r) => r.score === score && !used.has(r.id)).sort((a, b) =>
      Number(heroes.has(a.hero)) - Number(heroes.has(b.hero)) || worn(a) - worn(b) || hash(`${seed}|${a.id}`) - hash(`${seed}|${b.id}`) || (a.id < b.id ? -1 : 1));
    picks.push(choice); used.add(choice.id); heroes.add(choice.hero);
  }
  return picks;
}

export function recommendTemplates(type: SiteType, f: StyleFeatures, seed: string, count = 3, recent: Recent = NO_RECENT): string[] {
  const rows = TEMPLATES.filter((t) => t.type === type).map((t) => ({ id: t.id, score: scoreTemplate(t, f), hero: t.variants.hero ?? "" }));
  return shortlist(rows, `${seed}|${JSON.stringify(f)}`, count, recent).map((r) => r.id);
}

/** What the customer wrote about the style they want outranks what a colour sample suggests. */
export function featuresFromNotes(f: StyleFeatures, notes: string): StyleFeatures {
  const has = (re: RegExp) => re.test(` ${notes.toLowerCase()} `) && !new RegExp(`\\b(?:not|no|without)\\s+(?:too\\s+|very\\s+)?(?:${re.source})`).test(notes.toLowerCase());
  const out = { ...f };
  if (has(/\bdark\b|\bblack background\b/)) out.mode = "dark";
  else if (has(/\blight\b|\bwhite\b|\bbright\b/)) out.mode = "light";
  if (has(/\belegant\b|\bluxur\w*|\bclassic\b|\bserif\b|\beditorial\b/)) out.serif = true;
  else if (has(/\bmodern\b|\btech\w*|\bsans\b/)) out.serif = false;
  if (has(/\bbold\b|\bstrong\b|\bloud\b/)) out.bold = true;
  if (has(/\bminimal\w*|\bclean\b|\bsimple\b|\bwhite space\b/)) out.minimal = true;
  if (has(/\bphoto\w*|\bpictures?\b|\bimages?\b/)) out.imageHeavy = true;
  if (has(/\bplayful\b|\bfriendly\b|\brounded\b|\bsoft\b/)) out.radius = "lg";
  return out;
}

/** What the customer liked decides which features matter when templates are ranked. */
export function featuresFromLikes(f: StyleFeatures, likes: readonly Like[]): StyleFeatures {
  return likes.includes("pictures") ? { ...f, imageHeavy: true, minimal: false } : f;
}
