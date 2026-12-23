import { describe, expect, it } from "vitest";
import { z } from "zod";
import { aiJson } from "../../src/worker/lib/ai";
import { reserveSuggestion, settleSuggestion, suggestionUsage } from "../../src/worker/lib/ai-quota";
import { freshEnv, seedProject } from "../helpers/d1";

const setup = (limit = 20) => {
  const x = freshEnv(); seedProject(x.db);
  x.db.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES ('ai_generations_per_project', ?, 1) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(limit));
  const take = (firstBuild = false) => reserveSuggestion(x.env, { projectId: "prj_test000001", userId: "usr_1", kind: firstBuild ? "ai_copy" : "ai_refine", firstBuild });
  const done = async (ok = true) => { const s = await take(); if (s.ok) await settleSuggestion(x.env, s.id, ok ? "succeeded" : "failed"); return s; };
  return { ...x, take, done };
};

describe("the 20 AI suggestions", () => {
  it("twenty simultaneous requests for the last one get exactly one", async () => {
    const x = setup();
    for (let i = 0; i < 19; i++) await x.done();
    const r = await Promise.all(Array.from({ length: 20 }, () => x.take()));
    expect(r.filter((s) => s.ok)).toHaveLength(1);
  });
  it("a failed attempt hands its suggestion back, but endless failures are stopped", async () => {
    const x = setup(2);
    for (let i = 0; i < 4; i++) expect((await x.done(false)).ok).toBe(true);
    expect(await suggestionUsage(x.env, "prj_test000001")).toEqual({ used: 0, limit: 2 });
    await x.done(); await x.done(false);
    expect(await x.take()).toEqual({ ok: false, reason: "attempts" });
  });
  it("the first build's polish is free once; later rebuilds count", async () => {
    const x = setup(1);
    const a = await x.take(true); expect(a.ok).toBe(true);
    if (a.ok) await settleSuggestion(x.env, a.id, "succeeded");
    expect((await suggestionUsage(x.env, "prj_test000001")).used).toBe(0);
    const b = await x.take(true); if (b.ok) await settleSuggestion(x.env, b.id, "succeeded");
    expect((await suggestionUsage(x.env, "prj_test000001")).used).toBe(1);
    expect(await x.take(true)).toEqual({ ok: false, reason: "limit" });
  });
  it("a call that died stops holding its suggestion", async () => {
    const x = setup(1);
    await x.take();
    expect((await x.take()).ok).toBe(false);
    x.db.prepare("UPDATE generation_jobs SET created_at = ?").run(Date.now() - 10 * 60_000);
    expect((await x.take()).ok).toBe(true);
  });
  it.each([[0, 0], [1, 1], [3, 3]])("the daily limit of %i counts every request to the model, second tries too, and 0 pauses AI", async (limit, sent) => {
    const x = setup(); let calls = 0;
    x.db.prepare("UPDATE system_settings SET value = ? WHERE key = 'ai_daily_call_budget'").run(String(limit));
    Object.assign(x.env, { AI: { run: async () => { calls++; return { response: {}, usage: { prompt_tokens: 10, completion_tokens: 5 } }; } } });
    const ask = () => aiJson(x.env, { system: "s", user: "u", jsonSchema: {}, schema: z.object({ need: z.string() }) });
    for (let i = 0; i < 4; i++) await ask();
    expect(calls).toBe(sent);
    expect(await ask()).toMatchObject({ ok: false, limit: "daily" });
    // A request that wasn't made costs nothing.
    expect(x.db.prepare("SELECT COUNT(*) AS n FROM ai_spend WHERE micros > 0").get()).toEqual({ n: sent });
  });
});
