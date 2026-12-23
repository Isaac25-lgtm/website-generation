import type { AppEnv } from "../env";
import { now } from "../env";

/**
 * Work through a long list over several scheduled runs, a page at a time. Our place is saved before a page is
 * worked on, so nothing at the front of the list can keep the rest waiting, even if it stops the job.
 */
export async function eachPage<T extends { id: string }>(env: AppEnv, key: string, limit: number, load: (after: string, size: number) => Promise<T[]>, work: (row: T) => Promise<void>, size = 25): Promise<void> {
  let after = (await env.DB.prepare("SELECT value FROM system_settings WHERE key = ?").bind(key).first<{ value: string }>())?.value ?? "";
  for (let left = limit; left > 0;) {
    const n = Math.min(size, left), rows = await load(after, n);
    after = rows.length === n ? rows[n - 1].id : "";
    await env.DB.prepare("INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(key, after, now()).run();
    for (const row of rows) { try { await work(row); } catch (e) { console.log(key, "step error", row.id, (e as Error).message); } }
    if (!after) return;
    left -= n;
  }
}
