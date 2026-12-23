import type { AppEnv } from "../env";
import { emailConfigured, sendEmail } from "./email";
import { now } from "../env";

/** Send an email once per key, however often this is called. A failed send is tried again next time. */
export async function notifyOnce(env: AppEnv, key: string, msg: { to: string; subject: string; text: string }): Promise<boolean> {
  if (!emailConfigured(env)) return false;
  const ins = await env.DB.prepare("INSERT INTO notices (key, sent_at) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").bind(key, now()).run();
  if (!ins.meta.changes) return false;
  const r = await sendEmail(env, msg);
  if (!r.sent) await env.DB.prepare("DELETE FROM notices WHERE key = ?").bind(key).run();
  return r.sent;
}
