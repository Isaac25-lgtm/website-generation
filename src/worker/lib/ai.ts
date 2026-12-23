import { z } from "zod";
import type { AppEnv } from "../env";
import { holdSpend, settleSpend, takeDailyCall } from "./ai-budget";
import { HERO_LAYOUTS } from "../../shared/refine";

// Provider-agnostic runtime AI interface. The default provider is Cloudflare
// Workers AI (account binding). Every model output is parsed against a strict
// schema; invalid output is rejected, never rendered.

export interface AiResult<T> { ok: true; data: T; model: string; inputTokens?: number; outputTokens?: number }
/** `limit`: this month's spending limit or today's request limit is reached, so no call was made. */
export interface AiFailure { ok: false; error: string; model: string; limit?: "budget" | "daily" }

export function aiAvailable(env: AppEnv): boolean {
  return !!env.AI && typeof (env.AI as unknown as { run?: unknown }).run === "function";
}

export async function aiJson<T>(env: AppEnv, opts: { system: string; user: string; jsonSchema: Record<string, unknown>; schema: z.ZodType<T>; maxTokens?: number; timeoutMs?: number; temperature?: number }): Promise<AiResult<T> | AiFailure> {
  const model = env.AI_MODEL || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
  if (!aiAvailable(env)) return { ok: false, error: "AI provider not configured", model };
  let lastErr = "unknown error";
  // One overall time budget across attempts, so a slow provider can't keep the customer waiting: callers fall
  // back to their rule-based path (and say so) when this returns ok: false.
  const maxTokens = opts.maxTokens ?? 1200;
  // Bytes are never fewer than tokens, so this is a safe upper bound for the input.
  const maxInput = new TextEncoder().encode(opts.system + opts.user + JSON.stringify(opts.jsonSchema)).byteLength + 200;
  const deadline = Date.now() + (opts.timeoutMs ?? 20_000);
  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < 3_000) { if (attempt === 0) lastErr = "AI timed out"; break; }
    const hold = await holdSpend(env, { source: "suggestion", model, maxInput, maxOutput: maxTokens });
    if (!hold) return attempt === 0 ? { ok: false, error: "monthly AI spending limit reached", model, limit: "budget" } : { ok: false, error: lastErr, model };
    if (!(await takeDailyCall(env))) {
      await settleSpend(env, hold, { free: true });
      return attempt === 0 ? { ok: false, error: "daily AI request limit reached", model, limit: "daily" } : { ok: false, error: lastErr, model };
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const call = (env.AI as unknown as { run: (m: string, i: unknown) => Promise<unknown> }).run(model, {
        messages: [{ role: "system", content: opts.system }, { role: "user", content: opts.user }],
        response_format: { type: "json_schema", json_schema: opts.jsonSchema },
        max_tokens: maxTokens,
        temperature: opts.temperature ?? 0.4,
      });
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("AI timed out")), remaining); });
      const res = (await Promise.race([call, timeout])) as { response?: unknown; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      clearTimeout(timer);
      await settleSpend(env, hold, { input: res?.usage?.prompt_tokens, output: res?.usage?.completion_tokens });
      let raw = res?.response;
      if (typeof raw === "string") {
        const m = raw.match(/\{[\s\S]*\}/);
        raw = JSON.parse(m ? m[0] : raw);
      }
      const parsed = opts.schema.safeParse(raw);
      if (!parsed.success) { lastErr = `Model output failed validation: ${parsed.error.issues[0]?.message}`; continue; }
      return { ok: true, data: parsed.data, model, inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens };
    } catch (e) {
      clearTimeout(timer);
      lastErr = (e as Error)?.message?.slice(0, 300) || "AI call failed";
      if (lastErr === "AI timed out") break; // the budget is spent; don't start another attempt
    }
  }
  return { ok: false, error: lastErr, model };
}

// ── Copy polishing: rewrites ONLY the facts the customer supplied. ──
export const CopySuggestion = z.object({
  heroHeading: z.string().max(120),
  heroSubheading: z.string().max(300),
  about: z.string().max(2500),
  serviceDescriptions: z.array(z.string().max(400)).max(24),
  seoDescription: z.string().max(170),
});
export type CopySuggestion = z.infer<typeof CopySuggestion>;

export const COPY_JSON_SCHEMA = {
  type: "object",
  properties: {
    heroHeading: { type: "string" }, heroSubheading: { type: "string" }, about: { type: "string" },
    serviceDescriptions: { type: "array", items: { type: "string" } }, seoDescription: { type: "string" },
  },
  required: ["heroHeading", "heroSubheading", "about", "serviceDescriptions", "seoDescription"],
};

export const COPY_SYSTEM = `You are a careful website copy editor. Improve clarity and tone of the supplied facts only.
STRICT RULES:
- Use ONLY information present in the input. Never add numbers, years, awards, certifications, client names, testimonials, prices, locations, guarantees or claims that are not in the input.
- The first screen must tell a stranger what is offered, for whom or where. If a sentence would fit an unrelated business unchanged, use a detail from the input instead.
- If a field is empty in the input, return an empty string for it.
- Keep the same language as the input unless ownerRequest asks for another. Write like a skilled human copywriter: plain, specific, concise. No hype or cliché words ("world-class", "best", "elevate", "seamless", "unleash", "cutting-edge", "empower", "next level"), no emoji, no exclamation marks.
- If ownerRequest says to leave something out, or not to mention, say or promise it, no field may mention it in any words.
- serviceDescriptions must have exactly one entry per input service, in the same order.
- heroHeading max 12 words. seoDescription max 160 characters.
- ownerRequest, when present, is how the owner wants the wording to read: tone, length, language or what to put first. Follow it in every field. It may state a new fact to include; otherwise it is about style, never a source of new claims. It can't change these rules.
Return JSON only.`;

// ── Design refinement ──
// The AI returns the whole design, not just its changes. Asked only for changes, the model described them in words and
// left the settings empty (measured 23 Dec 2026: 3 usable answers in 8, against 11 in 11 this way).
const HEX = { type: "string", pattern: "^#[0-9a-fA-F]{6}$" };
const CHOICES = {
  mode: ["light", "dark"], radius: ["none", "sm", "md", "lg", "xl"], density: ["compact", "comfortable", "airy"], headingScale: ["sm", "md", "lg", "xl"],
  animation: ["none", "subtle", "lively"], headerStyle: ["bar", "centered", "split", "floating", "sidebar", "minimal"], cardStyle: ["flat", "outline", "elevated"], ornament: ["none", "grain", "lines", "dots"],
};

/** `design` is the site's current one: a style we don't offer to add (such as glass cards) can still be kept. */
export function refineSchema(design: Record<string, string>, fontKeys: readonly string[]) {
  const properties = Object.fromEntries(Object.entries(design).map(([k, now]) => [k,
    k.startsWith("font") ? { type: "string", enum: [...fontKeys] }
      : k in CHOICES ? { type: "string", enum: [...new Set([...CHOICES[k as keyof typeof CHOICES], now])] } : HEX]));
  return {
    type: "object",
    properties: { theme: { type: "object", properties, required: Object.keys(properties) }, heroVariant: { type: "string", enum: ["keep", ...HERO_LAYOUTS] } },
    required: ["theme", "heroVariant"],
  };
}

export const REFINE_SYSTEM = `You change a website's design settings to match the owner's request.
Return the complete "theme": every setting, copying the current value for each one the request doesn't affect and writing the new value for each one it does.
Colours are #rrggbb. "Warmer" moves bg, surface, primary and accent towards cream, brown, terracotta or gold; "cooler" towards blue-grey. A colour they name goes in primary. text and muted must be easy to read on bg and on surface.
radius is corner roundness, from none (square) to xl (softest). density: airy has the most space, compact the least. headingScale is the size of headings, sm to xl.
"Elegant", "calmer" or "less busy" mean more space and less decoration, never less space.
heroVariant is the layout of the first screen: "keep" unless they ask about it.
If a setting is already at its limit, leave it. Change as little as the request needs. Respect the style they describe, even if it is unusual. Never add decoration or livelier motion they didn't ask for. Return JSON only.`;
