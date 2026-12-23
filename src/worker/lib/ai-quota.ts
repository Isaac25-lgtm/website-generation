import type { AppEnv } from "../env";
import { now } from "../env";
import { rateLimit } from "./auth";
import { newId } from "./crypto";

// The customer's AI suggestions. A slot is reserved in ONE statement before the model is called, so parallel
// requests can never share the last one. Only a delivered, useful suggestion uses a slot: failures and
// suggestions that change nothing hand it back.

const DEAD_MS = 3 * 60_000; // a call that never reported back (the AI time budget is 20 s)
const KINDS = "('ai_copy','ai_refine')";

export type Slot = { ok: true; id: string } | { ok: false; reason: "limit" | "attempts" | "daily" };

async function num(env: AppEnv, key: string, fallback: number): Promise<number> {
  const r = await env.DB.prepare("SELECT value FROM system_settings WHERE key = ?").bind(key).first<{ value: string }>();
  const n = Number(r?.value);
  return r && r.value !== "" && Number.isFinite(n) && n >= 0 ? n : fallback;
}

export async function suggestionUsage(env: AppEnv, projectId: string): Promise<{ used: number; limit: number }> {
  const [limit, r] = await Promise.all([
    num(env, "ai_generations_per_project", 20),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM generation_jobs WHERE project_id = ? AND kind IN ${KINDS} AND counted = 1 AND status = 'succeeded'`).bind(projectId).first<{ n: number }>(),
  ]);
  return { used: r?.n ?? 0, limit };
}

/** `firstBuild`: the polish that comes with the first build is free once; later rebuilds count like any suggestion. */
export async function reserveSuggestion(env: AppEnv, a: { projectId: string; userId: string; kind: "ai_copy" | "ai_refine"; firstBuild?: boolean }): Promise<Slot> {
  const limit = await num(env, "ai_generations_per_project", 20);
  const attempts = limit * 3; // failures don't use a suggestion, but they still cost money
  const t = now(), alive = t - DEAD_MS, id = newId("gen");
  const used = `(SELECT COUNT(*) FROM generation_jobs WHERE project_id = ?1 AND kind IN ${KINDS} AND counted = 1 AND (status = 'succeeded' OR (status = 'running' AND created_at > ?2)))`;
  const freeLeft = a.firstBuild
    ? `NOT EXISTS (SELECT 1 FROM generation_jobs WHERE project_id = ?1 AND counted = 0 AND kind = 'ai_copy' AND (status = 'succeeded' OR (status = 'running' AND created_at > ?2)))`
    : "0";
  const ins = await env.DB.prepare(`INSERT INTO generation_jobs (id, project_id, user_id, kind, status, provider, created_at, counted)
    SELECT ?3, ?1, ?4, ?5, 'running', 'workers-ai', ?6, CASE WHEN ${freeLeft} THEN 0 ELSE 1 END
    WHERE (${freeLeft} OR ${used} < ?7)
      AND (SELECT COUNT(*) FROM generation_jobs WHERE project_id = ?1 AND kind IN ${KINDS}) < ?8`)
    .bind(a.projectId, alive, id, a.userId, a.kind, t, limit, attempts).run();
  if (!ins.meta.changes) return { ok: false, reason: (await suggestionUsage(env, a.projectId)).used >= limit ? "limit" : "attempts" };
  if (!(await rateLimit(env, "ai:service", await num(env, "ai_daily_call_budget", 2000), 86400))) {
    await env.DB.prepare("DELETE FROM generation_jobs WHERE id = ?").bind(id).run();
    return { ok: false, reason: "daily" };
  }
  return { ok: true, id };
}

export async function settleSuggestion(env: AppEnv, id: string, status: "succeeded" | "failed", x: { model?: string; inputTokens?: number; outputTokens?: number; error?: string } = {}): Promise<void> {
  await env.DB.prepare("UPDATE generation_jobs SET status = ?, model = ?, input_tokens = ?, output_tokens = ?, error = ?, finished_at = ? WHERE id = ? AND status = 'running'")
    .bind(status, x.model ?? null, x.inputTokens ?? null, x.outputTokens ?? null, x.error?.slice(0, 500) ?? null, now(), id).run();
}

/** Hand a slot back entirely: no call was made, so it is neither a suggestion nor an attempt. */
export async function releaseSuggestion(env: AppEnv, id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM generation_jobs WHERE id = ? AND status = 'running'").bind(id).run();
}

export const SLOT_MESSAGE: Record<"limit" | "attempts" | "daily" | "budget", string> = {
  budget: "AI suggestions are paused for the rest of this month. You can still edit everything yourself.",
  limit: "You've used all the AI suggestions included with this site. You can still edit everything yourself.",
  attempts: "AI has been tried many times on this site, so it's paused here. You can still edit everything yourself.",
  daily: "AI is very busy today. You can still edit everything yourself, and try AI again tomorrow.",
};
