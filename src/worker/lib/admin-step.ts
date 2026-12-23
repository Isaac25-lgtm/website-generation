import type { AppEnv } from "../env";
import { HttpError, now } from "../env";
import { b64, fromB64, sha256Hex, timingSafeEqual } from "./crypto";

// Second step for administrators: a six-digit code from an authenticator app (RFC 6238: SHA-1, 30 seconds).
// Setting it up needs a one-time setup code that only `scripts/make-admin.mjs` can issue, so a stolen password alone
// can never enrol a phone. A lost phone is replaced the same way: run the script again.

export const ADMIN_HOURS = 8;
const STEP = 30;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}
function fromBase32(text: string): Uint8Array {
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of text) { value = (value << 5) | ALPHABET.indexOf(ch); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}

export async function totp(secret: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", fromBase32(secret) as BufferSource, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setUint32(0, Math.floor(step / 2 ** 32)); counter.setUint32(4, step >>> 0);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter.buffer));
  const at = mac[19] & 15;
  return String((((mac[at] & 127) << 24) | (mac[at + 1] << 16) | (mac[at + 2] << 8) | mac[at + 3]) % 1_000_000).padStart(6, "0");
}

async function sealKey(env: AppEnv): Promise<CryptoKey> {
  if (!env.SESSION_SECRET) throw new HttpError(503, "Administrator sign-in needs SESSION_SECRET to be set.", "not_configured");
  const raw = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`admin-step:${env.SESSION_SECRET}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(env: AppEnv, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await sealKey(env), new TextEncoder().encode(text)))}`;
}
async function open(env: AppEnv, sealed: string): Promise<string> {
  const [iv, data] = sealed.split(".").map(fromB64);
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource }, await sealKey(env), data as BufferSource)); }
  catch { throw new HttpError(409, "Your authenticator needs setting up again. Run the make-admin script for a new setup code.", "admin_setup"); }
}

interface Row { setup_hash: string | null; setup_expires_at: number | null; secret_enc: string | null; confirmed_at: number | null; last_step: number }
const row = (env: AppEnv, userId: string) => env.DB.prepare("SELECT setup_hash, setup_expires_at, secret_enc, confirmed_at, last_step FROM admin_second_step WHERE user_id = ?").bind(userId).first<Row>();

export async function adminStepState(env: AppEnv, userId: string): Promise<"ready" | "setup"> {
  return (await row(env, userId))?.confirmed_at ? "ready" : "setup";
}

/** Exchange the one-time setup code for a new authenticator secret. Nothing is switched on until a code from the app works. */
export async function beginSetup(env: AppEnv, user: { id: string; email: string }, code: string): Promise<{ secret: string; uri: string }> {
  const r = await row(env, user.id), hash = await sha256Hex(code.trim().toUpperCase());
  if (!r?.setup_hash || !r.setup_expires_at || r.setup_expires_at < now() || !timingSafeEqual(hash, r.setup_hash)) throw new HttpError(400, "That setup code is wrong or has expired. Run the make-admin script for a new one.", "bad_setup_code");
  const secret = base32(crypto.getRandomValues(new Uint8Array(20)));
  await env.DB.prepare("UPDATE admin_second_step SET secret_enc = ?, confirmed_at = NULL, last_step = 0, updated_at = ? WHERE user_id = ? AND setup_hash = ?").bind(await seal(env, secret), now(), user.id, r.setup_hash).run();
  return { secret, uri: `otpauth://totp/${encodeURIComponent(`ImprintSites AI:${user.email}`)}?secret=${secret}&issuer=${encodeURIComponent("ImprintSites AI")}` };
}

/** Checks a code and opens admin access on this one session for a working day. Each code works once. */
export async function passStep(env: AppEnv, userId: string, sessionId: string, code: string): Promise<boolean> {
  const r = await row(env, userId);
  if (!r?.secret_enc) return false;
  if (!r.confirmed_at && (!r.setup_expires_at || r.setup_expires_at < now())) return false;
  const secret = await open(env, r.secret_enc), t = now(), current = Math.floor(t / 1000 / STEP);
  let matched = 0;
  for (const step of [current - 1, current, current + 1]) if (step > r.last_step && timingSafeEqual(await totp(secret, step), code)) matched = step;
  if (!matched) return false;
  const [won] = await env.DB.batch([
    env.DB.prepare("UPDATE admin_second_step SET last_step = ?1, confirmed_at = COALESCE(confirmed_at, ?2), setup_hash = NULL, setup_expires_at = NULL, updated_at = ?2 WHERE user_id = ?3 AND last_step < ?1 AND secret_enc = ?4").bind(matched, t, userId, r.secret_enc),
    env.DB.prepare("UPDATE sessions SET admin_until = ? WHERE id = ? AND user_id = ? AND changes() = 1").bind(t + ADMIN_HOURS * 3600_000, sessionId, userId),
  ]);
  return !!won.meta.changes;
}
