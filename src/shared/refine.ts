import { z } from "zod";
import { FONT_KEYS, Theme, type SiteDoc } from "./schema";
import { getTemplate } from "./templates";
import { contrastRatio, ensureContrast, mix, readableOn } from "./util";

const NEUTRAL_PAGE = {
  dark: { bg: "#0e1116", surface: "#171b22", text: "#eef1f5", muted: "#9aa3b1" },
  light: { bg: "#ffffff", surface: "#f4f5f7", text: "#14171c", muted: "#5b6472" },
} as const;

/** Page colours for a mode: the template's own palette when it is designed for that mode, otherwise a neutral one. */
export function modeColors(doc: SiteDoc, mode: "light" | "dark") {
  const tpl = getTemplate(doc.templateId, doc.type);
  if (tpl.theme.mode === mode) { const c = tpl.theme.colors; return { bg: c.bg, surface: c.surface, text: c.text, muted: c.muted }; }
  return { ...NEUTRAL_PAGE[mode] };
}

/** Switch a site between light and dark, keeping its brand colours (they are kept readable by the renderer). */
export function switchMode(doc: SiteDoc, mode: "light" | "dark"): SiteDoc {
  if (doc.theme.mode === mode) return doc;
  return { ...doc, theme: { ...doc.theme, mode, colors: { ...doc.theme.colors, ...modeColors(doc, mode) } } };
}

// A refinement is a small, validated, reversible patch to the site's design.
// Produced either by the AI model (JSON mode) or by the deterministic rule engine.

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const HERO_LAYOUTS = ["split", "centered", "editorial", "fullbleed", "terminal", "mosaic", "stacked", "poster", "minimal"] as const;
export const RefinePatch = z.object({
  theme: z.object({
    mode: z.enum(["light", "dark"]).optional(),
    primary: hex.optional(), accent: hex.optional(), bg: hex.optional(), surface: hex.optional(), text: hex.optional(), muted: hex.optional(),
    fontHeading: z.enum(FONT_KEYS).optional(), fontBody: z.enum(FONT_KEYS).optional(),
    radius: Theme.shape.radius.unwrap().optional(), density: Theme.shape.density.unwrap().optional(),
    headingScale: Theme.shape.headingScale.unwrap().optional(), animation: Theme.shape.animation.unwrap().optional(),
    headerStyle: Theme.shape.headerStyle.unwrap().optional(), cardStyle: Theme.shape.cardStyle.unwrap().optional(),
    ornament: Theme.shape.ornament.unwrap().optional(),
  }).default({}),
  heroVariant: z.enum(HERO_LAYOUTS).optional(),
  explanation: z.string().max(400).default(""),
});
export type RefinePatch = z.infer<typeof RefinePatch>;

export function applyPatch(doc: SiteDoc, patch: RefinePatch): SiteDoc {
  const t = patch.theme;
  const c = { ...doc.theme.colors };
  if (t.mode && t.mode !== doc.theme.mode) Object.assign(c, modeColors(doc, t.mode));
  for (const k of ["primary", "accent", "bg", "surface", "text", "muted"] as const) if (t[k]) c[k] = t[k]!;
  const theme = {
    ...doc.theme, colors: c,
    ...(t.mode && { mode: t.mode }), ...(t.fontHeading && { fontHeading: t.fontHeading }), ...(t.fontBody && { fontBody: t.fontBody }),
    ...(t.radius && { radius: t.radius }), ...(t.density && { density: t.density }), ...(t.headingScale && { headingScale: t.headingScale }),
    ...(t.animation && { animation: t.animation }), ...(t.headerStyle && { headerStyle: t.headerStyle }), ...(t.cardStyle && { cardStyle: t.cardStyle }),
    ...(t.ornament && { ornament: t.ornament }),
  };
  const pages = patch.heroVariant
    ? doc.pages.map((p) => ({ ...p, sections: p.sections.map((s) => (s.kind === "hero" ? { ...s, variant: patch.heroVariant! } : s)) }))
    : doc.pages;
  return { ...doc, theme, pages };
}

/**
 * Decoration needs a reason. Glass cards, blobs, grids and lively motion are the default look of generated sites, so an
 * AI suggestion may only use them when the customer asked. What the customer asks for in words is always respected.
 */
export function tasteful(patch: RefinePatch, request: string): RefinePatch {
  const r = request.toLowerCase(), theme = { ...patch.theme };
  if (theme.cardStyle === "glass" && !/glass|frost|transparent|see-through/.test(r)) delete theme.cardStyle;
  if (theme.ornament === "blobs" && !/blob|organic shape/.test(r)) delete theme.ornament;
  if (theme.ornament === "grid" && !/grid|graph paper|blueprint/.test(r)) delete theme.ornament;
  if (!/yellow|lemon|lime|green|olive|butter|khaki/.test(r)) for (const k of ["bg", "surface"] as const) if (theme[k]) theme[k] = cream(theme[k]);
  if (theme.animation === "lively" && !/animat|motion|movement|moving|lively|playful|fun\b/.test(r)) delete theme.animation;
  return { ...patch, theme };
}

/** "Warm" from an AI is often a pale yellow-green page, which looks sickly. Those tints become cream of the same lightness. */
function cream(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), top = Math.max(r, g), tint = top - b;
  if (Math.min(r, g) < 215 || tint < 10 || r - g > tint * 0.3 || g - r > tint * 0.25) return hex;
  const d = Math.min(tint, 16);
  return "#" + [top, top - 0.42 * d, top - d].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

/** The settings an AI design change may touch, as one flat list: what the AI is shown and what it sends back. */
export function currentDesign(doc: SiteDoc) {
  const { colors, ...rest } = doc.theme;
  return { mode: rest.mode, ...colors, fontHeading: rest.fontHeading, fontBody: rest.fontBody, radius: rest.radius, density: rest.density, headingScale: rest.headingScale, animation: rest.animation, headerStyle: rest.headerStyle, cardStyle: rest.cardStyle, ornament: rest.ornament };
}

/** What the AI must answer: the whole design with its changes made. "keep" leaves the first screen's layout alone. */
export const RefineReply = z.object({
  theme: RefinePatch.shape.theme.unwrap(),
  heroVariant: z.preprocess((v) => (v === "keep" ? undefined : v), z.enum(HERO_LAYOUTS).optional()),
});
export type RefineReply = z.infer<typeof RefineReply>;

/** Turn the AI's answer into a patch of real differences: restrained, readable, and described by what it truly changes. */
export function patchFromReply(doc: SiteDoc, reply: RefineReply, request: string): RefinePatch {
  const now = currentDesign(doc) as Record<string, string>;
  const theme = Object.fromEntries(Object.entries(reply.theme).filter(([k, v]) => v !== undefined && v.toLowerCase() !== now[k].toLowerCase())) as RefinePatch["theme"];
  const patch = legible(doc, tasteful({ theme, heroVariant: reply.heroVariant, explanation: "" }, request));
  return { ...patch, explanation: describeChange(doc, applyPatch(doc, patch)) };
}

/** A panel colour just off the page colour, on whichever side keeps the text readable. */
function panelOn(bg: string, text: string): string {
  const near = mix(bg, text, 0.05);
  return contrastRatio(text, near) >= 4.5 ? near : mix(bg, readableOn(text), 0.05);
}

/** Colours chosen by AI must stay readable: light text on dark or dark on light, for body and for quieter text. */
function legible(doc: SiteDoc, patch: RefinePatch): RefinePatch {
  const t = { ...patch.theme };
  if (!t.mode && !t.bg && !t.surface && !t.text && !t.muted) return patch;
  const suits = (bg: string) => (readableOn(bg) === "#ffffff" ? "dark" : "light");
  // Asked for dark but left the page pale (or the reverse): the mode's own page colours are used instead.
  if (t.mode && suits(t.bg ?? modeColors(doc, t.mode).bg) !== t.mode) { delete t.bg; delete t.surface; delete t.text; delete t.muted; }
  else if (t.bg && suits(t.bg) !== doc.theme.mode) t.mode = suits(t.bg);
  const c = applyPatch(doc, { ...patch, theme: t }).theme.colors;
  const text = ensureContrast(c.text, c.bg, readableOn(c.bg), 7);
  const surface = contrastRatio(text, c.surface) < 4.5 || contrastRatio(c.bg, c.surface) > 3 ? panelOn(c.bg, text) : c.surface;
  const quiet = ensureContrast(ensureContrast(c.muted, c.bg, text, 4.5), surface, text, 4.5);
  const muted = contrastRatio(quiet, c.bg) < 4.4 ? text : quiet; // no grey works on a mid-tone page
  for (const [k, v] of Object.entries({ text, surface, muted })) if (v !== c[k as "text"]) t[k as "text"] = v;
  return { ...patch, theme: t };
}

/** One plain sentence about the real difference between two designs, never the AI's own account of it. */
export function describeChange(before: SiteDoc, after: SiteDoc): string {
  const a = before.theme, b = after.theme, said: string[] = [];
  const step = (list: readonly string[], x: string, y: string, more: string, less: string) => { const d = list.indexOf(y) - list.indexOf(x); if (d) said.push(d > 0 ? more : less); };
  if (a.mode !== b.mode) said.push(`a ${b.mode} page`);
  else if (a.colors.bg !== b.colors.bg || a.colors.surface !== b.colors.surface) said.push("a new background colour");
  if (a.colors.primary !== b.colors.primary) said.push("a new main colour");
  if (a.colors.accent !== b.colors.accent) said.push("a new accent colour");
  if (a.mode === b.mode && a.colors.bg === b.colors.bg && (a.colors.text !== b.colors.text || a.colors.muted !== b.colors.muted)) said.push("a new text colour");
  if (a.fontHeading !== b.fontHeading || a.fontBody !== b.fontBody) said.push(a.fontHeading === b.fontHeading ? "a new font for text" : a.fontBody === b.fontBody ? "a new font for headings" : "new fonts");
  step(RADII, a.radius, b.radius, "softer corners", "squarer corners");
  step(["compact", "comfortable", "airy"], a.density, b.density, "more space", "less space");
  step(SCALE, a.headingScale, b.headingScale, "bigger headings", "smaller headings");
  step(["none", "subtle", "lively"], a.animation, b.animation, "more movement", "less movement");
  if (a.headerStyle !== b.headerStyle) said.push("a new menu layout");
  if (a.cardStyle !== b.cardStyle) said.push(`${b.cardStyle === "elevated" ? "raised" : b.cardStyle === "outline" ? "outlined" : b.cardStyle} cards`);
  if (a.ornament !== b.ornament) said.push(b.ornament === "none" ? "no background pattern" : "a background pattern");
  if (JSON.stringify(before.pages) !== JSON.stringify(after.pages)) said.push("a new first-screen layout");
  if (!said.length) return "";
  const list = said.length === 1 ? said[0] : `${said.slice(0, -1).join(", ")} and ${said.at(-1)}`;
  return `${list[0].toUpperCase()}${list.slice(1)}.`;
}

const COLORS: Record<string, string> = {
  blue: "#1f5fd1", navy: "#13305f", green: "#1f8a4c", teal: "#0f8b8d", red: "#c62828", orange: "#e8590c", gold: "#c39a45",
  yellow: "#e0a800", purple: "#6f42c1", violet: "#7454f6", pink: "#d6336c", black: "#111111", brown: "#7a4b2a", coral: "#ff6b5a",
};
/** Page and accent colours for "warmer" and "cooler". The main brand colour is left alone. */
const TONES = {
  warm: { light: { bg: "#fcf7ef", surface: "#f5ebdd", text: "#2b1d14", muted: "#6b574a", accent: "#b5562f" }, dark: { bg: "#17110d", surface: "#221913", text: "#f6ece1", muted: "#b9a596", accent: "#e08a5b" } },
  cool: { light: { bg: "#f6f9fc", surface: "#e9f0f6", text: "#14202b", muted: "#50606e", accent: "#2f6f9f" }, dark: { bg: "#0d141b", surface: "#152029", text: "#e8f0f6", muted: "#97a8b6", accent: "#6fb1dc" } },
} as const;
const SCALE = ["sm", "md", "lg", "xl"] as const;
const RADII = ["none", "sm", "md", "lg", "xl"] as const;

/** Deterministic keyword-based refinement used when AI is unavailable (clearly labelled as rule-based). */
export function ruleRefine(doc: SiteDoc, request: string): RefinePatch {
  const r = request.toLowerCase();
  const t: RefinePatch["theme"] = {};
  const notes: string[] = [];
  const has = (...w: string[]) => w.some((x) => r.includes(x));
  if (has("elegant", "luxury", "classy", "premium", "sophisticated")) {
    Object.assign(t, { fontHeading: "cormorant", density: "airy", radius: "sm", animation: "subtle" });
    notes.push("refined serif headings, more breathing room and subtler corners");
  }
  if (has("modern", "clean", "tech")) { Object.assign(t, { fontHeading: "space-grotesk", fontBody: "inter" }); notes.push("modern grotesque typography"); }
  if (has("playful", "fun", "friendly")) { Object.assign(t, { fontHeading: "outfit", radius: "xl", animation: "lively" }); notes.push("rounder shapes and livelier motion"); }
  if (has("bold", "loud", "striking")) { Object.assign(t, { fontHeading: "archivo-black", headingScale: "xl" }); notes.push("bolder, larger headlines"); }
  if (has("minimal", "simple", "less busy", "cleaner")) { Object.assign(t, { ornament: "none", cardStyle: "flat", animation: "subtle" }); notes.push("removed decoration for a calmer look"); }
  if (has("more space", "spacious", "airy", "breathing", "use more space")) { t.density = "airy"; notes.push("more spacing between sections"); }
  if (has("compact", "tighter", "less space", "denser")) { t.density = "compact"; notes.push("tighter spacing"); }
  const cur = SCALE.indexOf(doc.theme.headingScale);
  if (has("header smaller", "smaller header", "smaller heading", "headings smaller", "smaller title", "smaller text")) { t.headingScale = SCALE[Math.max(0, cur - 1)]; notes.push("smaller headings"); }
  if (has("bigger heading", "larger heading", "bigger title", "header bigger", "bigger header")) { t.headingScale = SCALE[Math.min(3, cur + 1)]; notes.push("larger headings"); }
  if (has("dark mode", "darker", "dark theme", "make it dark")) { t.mode = "dark"; notes.push("dark colour scheme"); }
  if (has("light mode", "lighter", "light theme", "make it light", "brighter")) { t.mode = "light"; notes.push("light colour scheme"); }
  const ri = RADII.indexOf(doc.theme.radius);
  if (has("rounded", "rounder", "soft corners", "softer")) { t.radius = RADII[Math.min(4, ri + 1)]; notes.push("rounder corners"); }
  if (has("sharp", "square", "no rounded")) { t.radius = "none"; notes.push("square corners"); }
  if (has("no animation", "less animation", "static", "no motion")) { t.animation = "none"; notes.push("animations switched off"); }
  if (has("more animation", "animated", "motion")) { if (!has("no animation", "less animation")) { t.animation = "lively"; notes.push("livelier animations"); } }
  if (has("serif")) { t.fontHeading = "playfair"; notes.push("serif headings"); }
  if (has("glass")) { t.cardStyle = "glass"; notes.push("glass-style cards"); }
  if (has("shadow", "elevated", "depth")) { t.cardStyle = "elevated"; notes.push("cards with depth"); }
  for (const [name, val] of Object.entries(COLORS)) {
    if (new RegExp(`\\b${name}\\b`).test(r)) { t.primary = val; notes.push(`${name} as the main colour`); break; }
  }
  const tone = /\bwarm(?:er|th)?\b/.test(r) ? "warm" : /\bcooler\b|\bcool (?:colou?rs?|tones?|shades?)\b/.test(r) ? "cool" : null;
  if (tone) { Object.assign(t, TONES[tone][t.mode ?? doc.theme.mode]); notes.push(`${tone}er page and accent colours`); }
  let heroVariant: RefinePatch["heroVariant"];
  if (has("full screen", "fullscreen", "big image", "full-width image", "full bleed")) { heroVariant = "fullbleed"; notes.push("full-bleed hero image"); }
  else if (has("centered", "centred")) { heroVariant = "centered"; notes.push("centred hero"); }
  else if (has("magazine", "editorial")) { heroVariant = "editorial"; notes.push("editorial hero layout"); }
  return RefinePatch.parse({ theme: t, heroVariant, explanation: notes.length ? `Applied: ${notes.join("; ")}.` : "We couldn't tell what to change. Try words like “more elegant”, “more space”, “smaller headings”, “warmer colours”, “dark mode” or a colour name." });
}
