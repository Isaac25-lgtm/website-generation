import type { StyleAnswers } from "./generate";
import type { SiteType } from "./pricing";

// Small lists shared by the public pages and the builder. Keep this file free of the template registry: the home page loads it.

// ───── "What do you like about it?" The customer picks, and only that is taken from the example. ─────
export const LIKES = [
  { key: "colours", label: "Colours", hint: "its colours and light or dark background" },
  { key: "fonts", label: "Fonts", hint: "its style of lettering" },
  { key: "layout", label: "Layout and flow", hint: "its spacing, shapes and the order things appear in" },
  { key: "pictures", label: "Pictures", hint: "large photos that lead the page" },
  { key: "movement", label: "Movement", hint: "things that move as you scroll" },
] as const;
export type Like = (typeof LIKES)[number]["key"];
export const cleanLikes = (v: unknown): Like[] => (Array.isArray(v) ? LIKES.map((x) => x.key).filter((k) => v.includes(k)) : []);

/** The style tokens the customer asked for. Nothing ticked means "everything", as before. */
export function likedTokens(t: StyleAnswers, likes: readonly Like[]): StyleAnswers {
  if (!likes.length) return t;
  const on = (k: Like) => likes.includes(k), out: StyleAnswers = {};
  const take = (keys: (keyof StyleAnswers)[]) => { for (const k of keys) if (t[k] !== undefined) (out as Record<string, unknown>)[k] = t[k]; };
  if (on("colours")) take(["mode", "primary", "accent", "bg", "surface", "text"]);
  if (on("fonts")) take(["fontHeading", "fontBody", "headingScale"]);
  if (on("layout")) take(["radius", "density"]);
  if (on("movement")) out.animation = "lively";
  return out;
}

// ───── "What should your site do for you?" ─────
export const GOALS = [
  { key: "orders", label: "Take orders" }, { key: "work", label: "Show my work" }, { key: "enquiries", label: "Get enquiries" },
  { key: "bookings", label: "Get bookings" }, { key: "hired", label: "Get hired" },
] as const;
export type GoalKey = (typeof GOALS)[number]["key"];

const WORK = /photo|design|\bart|studio|film|video|architect|interior|joinery|furniture|construct|build|fabricat|creative|illustrat|stylist|engineer|develop|lettering|music|brand|agency|craft/i;
const BOOK = /hotel|lodge|guest|villa|resort|retreat|tour|travel|safari|expedition|salon|spa|clinic|doctor|coach|class|training|restaurant|caf|event|speaker|host|wellness|musician|photograph/i;
const HIRE = /engineer|developer|research|executive|professional|manager|lead|analyst|student|academic|lectur|founder|chief|director|designer|writer|editor|marketer|market|strateg|journalist|data|operator|advisor|freelanc|consultant/i;

/** Which goals a template suits, from its site type and the trades it was designed for. */
export function templateGoals(t: { type: SiteType; industries: readonly string[] }): GoalKey[] {
  if (t.type === "ecommerce") return ["orders"];
  const trades = t.industries.join(" | "), out: GoalKey[] = [];
  if (t.type === "personal" || WORK.test(trades)) out.push("work");
  if (t.type === "business") out.push("enquiries");
  if (BOOK.test(trades)) out.push("bookings");
  if (t.type === "personal" && HIRE.test(trades)) out.push("hired");
  return out;
}
