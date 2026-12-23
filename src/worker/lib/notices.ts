import type { AppEnv } from "../env";
import { now } from "../env";
import { audit } from "./auth";
import { sha256Hex } from "./crypto";
import { emailConfigured, sendEmail } from "./email";

interface Message { to: string; subject: string; text: string }

/**
 * Send an email once per key, however often this is called. The message is written down first, so one that can't be
 * sent now is tried again by flushNotices, whatever has happened to the thing it is about.
 */
export async function notifyOnce(env: AppEnv, key: string, msg: Message): Promise<boolean> {
  if (!emailConfigured(env)) return false;
  const t = now();
  const ins = await env.DB.prepare("INSERT INTO notices (key, sent_at, first_at, msg_json) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO NOTHING").bind(key, t, t, JSON.stringify(msg)).run();
  return ins.meta.changes ? deliver(env, key, msg) : false;
}

async function deliver(env: AppEnv, key: string, msg: Message): Promise<boolean> {
  // The same key at the email company too: if they did send it and only their answer was lost, they won't send it twice.
  const r = await sendEmail(env, msg, await sha256Hex(`notice:${key}`));
  if (r.sent) await env.DB.prepare("UPDATE notices SET msg_json = NULL WHERE key = ?").bind(key).run();
  return r.sent;
}

const RETRY_AFTER = 10 * 60_000, GIVE_UP_AFTER = 3 * 86400_000;

/** Try again what couldn't be sent. After three days a message is out of date: it is dropped and noted for a person. */
export async function flushNotices(env: AppEnv, limit = 40): Promise<void> {
  if (!emailConfigured(env)) return;
  const t = now();
  const rows = await env.DB.prepare("SELECT key, sent_at, first_at, msg_json FROM notices WHERE msg_json IS NOT NULL AND sent_at < ? ORDER BY sent_at LIMIT ?").bind(t - RETRY_AFTER, limit).all<{ key: string; sent_at: number; first_at: number; msg_json: string }>();
  for (const n of rows.results) {
    const late = t - n.first_at > GIVE_UP_AFTER;
    // sent_at is the time of the last try; whoever moves it on is the one who sends.
    const mine = await env.DB.prepare(`UPDATE notices SET sent_at = ?${late ? ", msg_json = NULL" : ""} WHERE key = ? AND sent_at = ? AND msg_json IS NOT NULL`).bind(t, n.key, n.sent_at).run();
    if (!mine.meta.changes) continue;
    if (late) await audit(env, null, "notice.undelivered", "notice", n.key);
    else await deliver(env, n.key, JSON.parse(n.msg_json) as Message);
  }
}
