import type { AppEnv } from "../env";
import { now } from "../env";
import { rateLimit } from "./auth";
import { newId } from "./crypto";

// A monthly dollar limit on everything the platform spends on AI: design and wording suggestions and the help assistant.
// Each call first holds its worst possible cost in ONE statement, so parallel calls can't slip past the limit together.
// When the provider reports the tokens it used, the hold shrinks to the real cost. No report = the hold stays counted.

/** US dollars per million tokens [input, output], read from the providers' price pages on 23 Dec 2026 (highest rate listed). */
const PRICES: Record<string, [number, number]> = {
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": [0.293, 2.253],
  "deepseek-flash": [0.3, 1.2],
  "deepseek-v4-pro": [1.32, 3.96],
};
/** A model we have no price for is counted at a deliberately high rate, never as free. */
const UNKNOWN: [number, number] = [2, 8];

export const DEFAULT_MONTHLY_USD = 25;
export const costMicros = (model: string, input: number, output: number): number => {
  const [i, o] = PRICES[model] ?? UNKNOWN;
  return Math.ceil(input * i + output * o);
};

const month = (t: number) => new Date(t).toISOString().slice(0, 7);

export async function monthlyLimitUsd(env: AppEnv): Promise<number> {
  const r = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'ai_monthly_budget_usd'").first<{ value: string }>();
  const n = Number(r?.value);
  return r && r.value.trim() !== "" && Number.isFinite(n) && n >= 0 ? n : DEFAULT_MONTHLY_USD;
}

export async function aiSpend(env: AppEnv): Promise<{ month: string; usd: number; limitUsd: number }> {
  const m = month(now());
  const [limitUsd, r] = await Promise.all([monthlyLimitUsd(env), env.DB.prepare("SELECT COALESCE(SUM(micros), 0) AS n FROM ai_spend WHERE month = ?").bind(m).first<{ n: number }>()]);
  return { month: m, usd: (r?.n ?? 0) / 1e6, limitUsd };
}

/** One request to the model, out of the day's allowance for suggestions. Counted for every request, so a second try counts too. */
export async function takeDailyCall(env: AppEnv): Promise<boolean> {
  const r = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'ai_daily_call_budget'").first<{ value: string }>();
  const n = Number(r?.value);
  return rateLimit(env, "ai:service", r && r.value !== "" && Number.isFinite(n) && n >= 0 ? n : 2000, 86400);
}

export interface Hold { id: string; model: string }

/** Null means this month's limit would be passed, so the call must not be made. */
export async function holdSpend(env: AppEnv, a: { source: "suggestion" | "assistant"; model: string; maxInput: number; maxOutput: number }): Promise<Hold | null> {
  const t = now(), m = month(t), id = newId("spend"), worst = costMicros(a.model, a.maxInput, a.maxOutput);
  const limit = Math.round((await monthlyLimitUsd(env)) * 1e6);
  const r = await env.DB.prepare(
    `INSERT INTO ai_spend (id, month, source, model, micros, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
     WHERE (SELECT COALESCE(SUM(micros), 0) FROM ai_spend WHERE month = ?2) + ?5 <= ?7`,
  ).bind(id, m, a.source, a.model, worst, t, limit).run();
  return r.meta.changes ? { id, model: a.model } : null;
}

const tokens = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** Call once per hold. Without both token counts the worst case stays counted. `free`: the provider refused the call outright. */
export async function settleSpend(env: AppEnv, hold: Hold, used: { input?: unknown; output?: unknown; free?: boolean }): Promise<void> {
  if (!used.free && !(tokens(used.input) && tokens(used.output))) return;
  const micros = used.free ? 0 : costMicros(hold.model, used.input as number, used.output as number);
  await env.DB.prepare("UPDATE ai_spend SET micros = ?, state = 'settled' WHERE id = ? AND state = 'held'").bind(micros, hold.id).run();
}
