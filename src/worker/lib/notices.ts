import type { AppEnv } from "../env";
import { now } from "../env";
import { audit } from "./auth";
import { sha256Hex } from "./crypto";
import { emailConfigured, sendEmail } from "./email";

interface Message { to: string; subject: string; text: string }

/**
 * Send an email about the way things are now ("please confirm", "renew by Friday") once per key. A scheduled job works out
 * on every run whether it is still true, so one that can't be sent is forgotten: the next run writes it afresh, or not at
 * all if the thing has been dealt with. An old copy is never sent.
 */
export async function notifyWhileTrue(env: AppEnv, key: string, msg: Message): Promise<boolean> {
  if (!(await claim(env, key, PASSING))) return false; // sent before, or being sent by another run
  const sent = await deliver(env, key, msg);
  if (!sent) await env.DB.prepare("DELETE FROM notices WHERE key = ? AND msg_json = ?").bind(key, PASSING).run();
  return sent;
}
/** What is kept for such a message instead of its text, until it has been sent. */
const PASSING = '{"passing":true}';

/**
 * Send an email about something that happened, such as a receipt, once per key. The message is written down first, so one
 * that can't be sent now is tried again by flushNotices. It must still be true later: for anything else use notifyWhileTrue.
 */
export const notifyOnce = async (env: AppEnv, key: string, msg: Message): Promise<boolean> => (await claim(env, key, JSON.stringify(msg))) && deliver(env, key, msg);

/** Whoever writes the key down first is the one who sends. */
async function claim(env: AppEnv, key: string, body: string): Promise<boolean> {
  if (!emailConfigured(env)) return false;
  const t = now();
  return !!(await env.DB.prepare("INSERT INTO notices (key, sent_at, first_at, msg_json) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO NOTHING").bind(key, t, t, body).run()).meta.changes;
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
  // We stopped in the middle of sending one of these. The job that sent it decides again whether it is still needed.
  await env.DB.prepare("DELETE FROM notices WHERE msg_json = ? AND sent_at < ?").bind(PASSING, t - RETRY_AFTER).run();
  const rows = await env.DB.prepare("SELECT key, sent_at, first_at, msg_json FROM notices WHERE msg_json IS NOT NULL AND msg_json != ? AND sent_at < ? ORDER BY sent_at LIMIT ?").bind(PASSING, t - RETRY_AFTER, limit).all<{ key: string; sent_at: number; first_at: number; msg_json: string }>();
  for (const n of rows.results) {
    const late = t - n.first_at > GIVE_UP_AFTER;
    // sent_at is the time of the last try; whoever moves it on is the one who sends.
    const mine = await env.DB.prepare(`UPDATE notices SET sent_at = ?${late ? ", msg_json = NULL" : ""} WHERE key = ? AND sent_at = ? AND msg_json IS NOT NULL`).bind(t, n.key, n.sent_at).run();
    if (!mine.meta.changes) continue;
    // Reconnected in the meantime: "no longer connected" would be wrong now.
    if (n.key.startsWith("domain-lost:") && (await env.DB.prepare("SELECT 1 FROM domains WHERE id = ? AND status = 'active'").bind(n.key.split(":")[1]).first())) await env.DB.prepare("UPDATE notices SET msg_json = NULL WHERE key = ?").bind(n.key).run();
    else if (late) await audit(env, null, "notice.undelivered", "notice", n.key);
    else await deliver(env, n.key, JSON.parse(n.msg_json) as Message);
  }
}
