import type { SiteType } from "./pricing";
import { copySlop } from "./quality";
import { whatsappLink } from "./util";

// ────────────────────────────────────────────────────────────────────────────
// Specific, truthful wording built only from what the customer confirmed.
// The swap test: if a sentence would fit an unrelated business unchanged, it is
// rewritten with a confirmed detail or left out. Nothing here invents a price,
// an area, a flavour, a review or a response time.
// ────────────────────────────────────────────────────────────────────────────

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const capital = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

const SELLS = /^(?:i|we|i am|we are|i['’]m|we['’]re)\s+(?:(?:also|mainly|mostly|only)\s+)?(?:sell|offer|provide|supply|do|run|have|own|selling|offering|providing|supplying|running)\s+/i;

/** Splits a description into its offer ("Birthday cakes in Jinja") and whatever the customer said after it. */
export function offerFrom(description: unknown): { offer: string; rest: string } {
  const text = str(description, 4000).replace(/\s+/g, " ");
  const first = /^.*?(?:[.!?](?=\s|$)|$)/.exec(text)?.[0] ?? "";
  const offer = capital(first.replace(/[.!?]+$/, "").replace(SELLS, "").trim());
  if (offer.length < 6 || offer.length > 70 || !/\s/.test(offer) || copySlop(offer)) return { offer: "", rest: text };
  return { offer, rest: text.slice(first.length).trim() };
}

/** The main heading and the line under it, never repeating each other. */
export function heroWords(a: { tagline?: unknown; description?: unknown; industry?: unknown; city?: unknown }, brandName: string): { heading: string; subheading: string } {
  const tagline = str(a.tagline, 160), description = str(a.description, 400);
  if (tagline) return { heading: tagline, subheading: description };
  const { offer, rest } = offerFrom(description);
  if (offer) return { heading: offer, subheading: rest.slice(0, 400) };
  const industry = str(a.industry, 60), city = str(a.city, 60);
  if (industry) return { heading: capital(city && !industry.toLowerCase().includes(city.toLowerCase()) ? `${industry} in ${city}` : industry), subheading: description };
  return { heading: brandName, subheading: description };
}

/** What a useful enquiry needs, by trade. These are questions for the visitor, never claims about the business. */
const ENQUIRY: [RegExp, string, string][] = [
  [/\b(?:cup)?cakes?\b/, "your cake", "the date you need it, how many people it should serve and the flavour you'd like"],
  [/\bcater\w*|\bbuffets?\b/, "your event", "the date, the place and how many guests you expect"],
  [/\bphotograph\w*|\bvideograph\w*|\bfilm\w*/, "your shoot", "the date, the place and what you'd like captured"],
  [/\bweddings?\b|\bevents?\b|\bpart(?:y|ies)\b/, "your event", "the date, the place and how many guests you expect"],
  [/\bplumb\w*|\belectric(?:al|ian|ians)\b|\brepairs?\b|\bhandym[ae]n\b/, "the job", "what needs fixing, where it is and when you'd like a visit"],
  [/\bclean(?:ing|ers?)\b/, "the job", "the kind of place, its size and how often it needs cleaning"],
  [/\bsafaris?\b|\btours?\b|\btravel\b|\btrek\w*/, "your trip", "your dates, how many people are travelling and what you'd like to see"],
  [/\bhotels?\b|\blodges?\b|\bguest ?houses?\b|\bvillas?\b|\bresorts?\b|\bretreats?\b/, "your stay", "your dates and the number of guests"],
  [/\bsalons?\b|\bspas?\b|\bhair\w*|\bbarbers?\b|\bnails\b|\bmassages?\b|\bclinics?\b|\bdent\w+/, "your appointment", "the service you'd like and the days that suit you"],
  [/\btailor\w*|\bbridal\b|\bgowns?\b|\bdressmak\w+/, "your order", "the garment, the date you need it and any measurements you have"],
  [/\bflowers?\b|\bflorists?\b|\bbouquets?\b/, "your flowers", "the date, the occasion and the colours you'd like"],
  [/\bprint(?:ing|ers?)\b|\bsignage\b|\bt-?shirts?\b/, "your order", "the quantity, the sizes and the date you need it"],
  [/\bjoiner\w*|\bcarpent\w*|\bfurniture\b|\bkitchens?\b/, "your piece", "what you'd like made, the size and the finish"],
  [/\bbuild(?:er|ers|ing)\b|\bconstruct\w*|\brenovat\w*|\broof\w*|\barchitect\w*/, "your project", "the site, the size of the work and when you'd like to start"],
  [/\btutor\w*|\blessons?\b|\bclasses\b|\bcoach\w*|\btraining\b/, "your goals", "what you'd like to learn and the days that suit you"],
  [/\bmov(?:ing|ers)\b|\btransport\w*|\bcouriers?\b|\blogistics\b/, "your delivery", "what needs moving, from where to where and on which date"],
  [/\bconsult\w*|\badvis\w*|\baccount(?:ing|ants?)\b|\btax\b|\blaw\w*|\blegal\b|\bfinanc\w*/, "your question", "what you need help with and when you need it done"],
  [/\bsoftware\b|\bwebsites?\b|\bapps?\b|\bdesign\w*|\bagency\b|\bmarketing\b/, "your project", "what you need, your deadline and any examples you like"],
];

export function enquiryFor(...facts: unknown[]): { heading: string; intro: string } {
  for (const f of facts) {
    const text = str(f, 4000).toLowerCase();
    if (!text) continue;
    // The list runs from the most specific trade to the most general, so "wedding photography" is a shoot, not an event.
    for (const [re, noun, ask] of ENQUIRY) if (re.test(text)) return { heading: `Tell us about ${noun}`, intro: `Include ${ask}.` };
  }
  return { heading: "Tell us what you need", intro: "Include what you need, where, and by when." };
}

/** A short opening for the home page; the whole text stays on the About page. */
export function teaser(text: string, max = 300): string {
  const whole = text.trim();
  if (whole.length <= max) return whole;
  const para = whole.split(/\n\s*\n/)[0].trim();
  if (para.length <= max) return para;
  let out = "";
  for (const sentence of para.match(/[^.!?]+[.!?]+(?=\s|$)\s*/g) ?? []) { if ((out + sentence).trim().length > max) break; out += sentence; }
  return out.trim() || `${para.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

/** What the home page shows when an About page carries the whole text: always an opening, never a second copy. */
export const homeAbout = (text: string): string => teaser(text, text.trim().length <= 300 ? 150 : 300);

// ───── "What should a visitor do first?" One question, one answer, used by every main button on the site. ─────
export type Goal = "call" | "whatsapp" | "email" | "form" | "contact" | "quote" | "booking" | "visit" | "work" | "projects" | "cv" | "shop";

export interface GoalFacts {
  primaryGoal?: string; primaryCta?: string; phone?: string; whatsapp?: string; email?: string; bookingUrl?: string; address?: string; mapQuery?: string;
  projects?: { title?: string }[]; services?: { title?: string }[]; gallery?: unknown[]; video?: { url?: string }; cvAssetId?: string; cvAllowDownload?: boolean;
}

export const DEFAULT_GOAL: Record<SiteType, Goal> = { personal: "contact", business: "form", ecommerce: "shop" };
export const chosenGoal = (type: SiteType, a: GoalFacts): Goal => ((type === "personal" ? a.primaryCta : a.primaryGoal) || DEFAULT_GOAL[type]) as Goal;

export interface MainAction { goal: Goal; label: string; href: string; /** What the chosen action still needs before it can work. */ missing?: string }

export function mainAction(type: SiteType, a: GoalFacts): MainAction {
  const goal = chosenGoal(type, a);
  const fallback: Omit<MainAction, "goal"> = type === "ecommerce" ? { label: "Shop now", href: "/shop" } : { label: type === "personal" ? "Get in touch" : "Contact us", href: "/contact" };
  const need = (missing: string): MainAction => ({ goal: DEFAULT_GOAL[type], ...fallback, missing });
  const phone = str(a.phone, 40), booking = str(a.bookingUrl, 600);
  switch (goal) {
    case "call": return phone ? { goal, label: `Call ${phone}`, href: `tel:${phone.replace(/[^+0-9]/g, "")}` } : need("a phone number");
    case "whatsapp": { const href = whatsappLink(a.whatsapp); return href ? { goal, label: type === "ecommerce" ? "Order on WhatsApp" : "Chat on WhatsApp", href } : need("a WhatsApp number"); }
    case "email": return str(a.email, 200) ? { goal, label: "Email us", href: `mailto:${str(a.email, 200)}` } : need("an email address");
    case "booking": return booking ? { goal, label: type === "personal" ? "Book a call" : "Book now", href: booking } : need("a booking link");
    case "quote": return type === "ecommerce" ? { goal, label: "Ask about an order", href: "/contact" } : { goal, label: "Request a quote", href: "/services#quote" };
    case "visit": return str(a.address, 300) || str(a.mapQuery, 300) ? { goal, label: "Find us", href: "/contact" } : need("your address");
    case "projects": return a.projects?.some((p) => str(p?.title, 120)) ? { goal, label: "See my work", href: "/#work" } : need("at least one project");
    case "cv": return a.cvAssetId && a.cvAllowDownload !== false ? { goal, label: "View my CV", href: "/experience" } : need("your CV, with downloads allowed");
    case "work":
      if (a.gallery?.length || str(a.video?.url, 300)) return { goal, label: "See our work", href: "/gallery" };
      return a.services?.some((x) => str(x?.title, 100)) ? { goal, label: "See our services", href: "/services" } : need("photos of your work");
    case "shop": case "form": case "contact": return { goal, ...fallback };
  }
  return { goal: DEFAULT_GOAL[type], ...fallback };
}

// ───── AI wording may only rearrange confirmed facts ─────
const CLAIMS = /\b(?:award\w*|certif\w+|licen[sc]ed|insured|accredited|guarante\w*|trusted|leading|best|finest|renowned|experts?|expertise|experienced|years?|decades?|since|free|fast(?:est)?|quick(?:ly)?|same[- ]day|next[- ]day|24\/7|affordable|cheap(?:est)?|lowest|discounts?|deliver(?:y|ies|ed|s)?|nationwide|worldwide|clients|customers love|organic|handmade|hand-made|homemade|locally sourced|family[- ](?:run|owned)|satisfaction|limited|hurry|today only|number one|no\. ?1)\b/gi;
const COUNTS = /\b(?:two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|fifty|dozens?|hundreds?|thousands?|millions?)\b/gi;
const COMMON = new Set(["the", "and", "for", "with", "from", "our", "your", "you", "are", "all", "that", "this", "when", "where", "what", "how", "who", "not", "out", "into", "its", "can", "will", "get", "see", "new", "one", "every", "each", "made", "make"]);

const TELL = "(?:say|saying|mention|mentioning|add|adding|include|including|state|tell (?:people|visitors|customers|them))";
const FORBID = "(?:don['’]?t|do not|never|not|without|avoid(?:ing)?|stop|leave out|leaving out|remove|drop|skip|instead of|rather than)";
/** Words that only stress an instruction. Without them "do not ever, under any circumstances, mention" reads "do not mention". */
const STRESS = /,?\s*\b(?:under any circumstances?|in any way|at any point|whatever you do|ever|please|at all|anywhere|again)\b,?/gi;
const NEW_PART = new RegExp(`,?\\s+but\\s+|,?\\s+and\\s+(?=(?:also |then |just )?(?:${TELL}|${FORBID})\\b)|,\\s*(?=(?:also |then |just |instead )?(?:${TELL}|${FORBID})\\b)`, "i");

/** A wording request taken apart: new facts the customer states, and things they say must not appear. The rest is about style. */
function readRequest(request: string): { facts: string[]; forbidden: string[] } {
  const facts: string[] = [], forbidden: string[] = [];
  for (const sentence of request.replace(STRESS, " ").split(/[;\n!?]+|\.(?!\d)/)) for (const part of sentence.split(NEW_PART)) {
    const tell = new RegExp(`\\b${TELL}\\b\\s+(?:that\\s+)?`, "i").exec(part), no = new RegExp(`\\b${FORBID}\\b`, "i").exec(part);
    if (no && (!tell || no.index < tell.index)) {
      // "We don't deliver" on its own is information about the business, not an instruction.
      if (!/\b(?:i|we|they|it|you)\s*$/i.test(part.slice(0, no.index))) forbidden.push(part.slice(no.index + no[0].length));
    } else if (tell) {
      const said = part.slice(tell.index + tell[0].length);
      const end = new RegExp(`\\b(?:without|avoiding|leaving out|instead of|rather than)\\b|\\b(?:don['’]?t|do not|never)\\s+${TELL}\\b`, "i").exec(said);
      facts.push((end ? said.slice(0, end.index) : said).trim());
      if (end) forbidden.push(said.slice(end.index + end[0].length));
    }
  }
  return { facts: facts.filter(Boolean), forbidden };
}

/**
 * New facts the customer states while asking for a rewrite ("say we open on Sundays"). Only what follows such a verb
 * counts: "make it faster to read" is about style and must not let the AI claim a fast service, and "add a heading
 * without promising free delivery" states nothing about delivery.
 */
export const statedFacts = (request: string): string => readRequest(request).facts.join(". ");

const stem = (w: string) => { const s = w.toLowerCase().replace(/['’]s$/, "").replace(/(?:ies|ing|es|ed|s|y|e)$/, ""); return s.length > 2 ? s : w.toLowerCase(); };
const FILLER = new Set([...COMMON, "about", "anything", "word", "words", "phrase", "use", "using", "there", "have", "any", "too", "offer", "offering", "promise", "promising", "claim", "claiming", "write", "writing", "talk", "talking", "put", "putting", "say", "saying", "mention", "mentioning", "add", "adding", "include", "including", "state", "tell", "people", "visitors", "customers", "them", "show", "showing", "a", "an", "of", "in", "on", "to", "it", "is", "we", "our", "us", "be"]);

/** True when a text says something the customer asked to leave out ("never mention free delivery"), whether or not it is true. */
export function saysForbidden(text: string, request: string): boolean {
  const low = text.toLowerCase();
  return readRequest(request).forbidden.some((f) => {
    // "Don't make it long" is about style. Naming a thing not to mention, or a promise, is not.
    const about = new RegExp(`\\b(?:${TELL}|use|using|promis\\w*|claim\\w*|offer\\w*|talk\\w*|writ\\w*|put|show\\w*|words?|about)\\b`, "i").test(f) || (f.match(CLAIMS) ?? []).length > 0;
    return about && f.split(/\bor\b|\band\b|[,/]/i).some((one) => {
      const words = (one.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !FILLER.has(w));
      return words.length > 0 && words.every((w) => low.includes(stem(w)));
    });
  });
}

const NOT = "(?:not(?!\\s+(?:only|just)\\b)|never|no|without|cannot|(?:ca|do|does|did|is|are|was|were|wo)n['’]?t)";
const STOPS = '.,;:!?"\\n—–';
/** "We don't offer free delivery" is no ground for claiming free delivery. */
const NEGATED = new RegExp(`\\b${NOT}\\b(?:(?!\\bbut\\b)[^${STOPS}])*`, "gi");
const negatedBefore = new RegExp(`\\b${NOT}\\b(?:(?!\\bbut\\b)[^${STOPS}])*$`, "i");

/** The first claim in `suggested` that the customer's own answers do not support, or null. */
export function unsupportedClaim(suggested: string, source: string): string | null {
  const known = source.toLowerCase();
  const words = new Set(known.match(/[\p{L}\p{N}]+/gu) ?? []);
  for (const n of suggested.match(/\d+(?:[.,]\d+)*/g) ?? []) if (!new RegExp(`(?<![\\d.,])${n.replace(/[.]/g, "\\.")}(?!\\d|[.,]\\d)`).test(source)) return n;
  const positive = known.replace(NEGATED, " ");
  for (const re of [CLAIMS, COUNTS]) for (const m of suggested.matchAll(re)) if (!(negatedBefore.test(suggested.slice(0, m.index)) ? known : positive).includes(m[0].toLowerCase())) return m[0];
  // Names of places, people, brands or awards: a capital letter in the middle of a sentence that the customer never wrote.
  // Skipped for languages that capitalise ordinary nouns.
  const mid = (t: string) => [...t.matchAll(/(?<=[\p{Ll}\p{N},;:&-]\s)\p{Lu}[\p{L}'’-]{2,}/gu)].map((m) => m[0]);
  if (mid(source).length <= (known.match(/\s+/g)?.length ?? 0) * 0.25)
    for (const w of mid(suggested)) { const low = w.toLowerCase().replace(/['’]s$/, ""); if (!COMMON.has(low) && !words.has(low) && !known.includes(low)) return w; }
  return null;
}
