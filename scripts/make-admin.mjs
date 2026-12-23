// Make an existing account an administrator (run AFTER signing up on the site), and issue the one-time code that
// connects their authenticator app. Also use it when the phone is lost: the old phone stops working immediately.
// Usage: node scripts/make-admin.mjs you@example.com [--local]
import { execFileSync } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
const email = process.argv[2]?.toLowerCase();
const local = process.argv.includes("--local");
if (!email || !/^[^\s@'"]+@[^\s@'"]+\.[^\s@'"]+$/.test(email)) { console.error("Usage: node scripts/make-admin.mjs you@example.com [--local]"); process.exit(1); }
const letters = "ABCDEFGHJKMNPQRSTVWXYZ23456789";
const code = Array.from({ length: 4 }, () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join("")).join("-");
const hash = createHash("sha256").update(code).digest("hex");
const t = Date.now();
const who = `(SELECT id FROM users WHERE email = '${email}')`;
const sql = [
  `UPDATE users SET role = 'admin' WHERE email = '${email}';`,
  `INSERT INTO admin_second_step (user_id, setup_hash, setup_expires_at, updated_at) SELECT id, '${hash}', ${t + 24 * 3600_000}, ${t} FROM users WHERE email = '${email}'
     ON CONFLICT(user_id) DO UPDATE SET setup_hash = excluded.setup_hash, setup_expires_at = excluded.setup_expires_at, secret_enc = NULL, confirmed_at = NULL, last_step = 0, updated_at = excluded.updated_at;`,
  `UPDATE sessions SET admin_until = NULL WHERE user_id = ${who};`,
].join("\n");
const file = "make-admin.tmp.sql"; // only the code's hash is written, never the code
const wrangler = (...args) => execFileSync("npx", ["wrangler", "d1", "execute", "DB", local ? "--local" : "--remote", "--yes", ...args], { encoding: "utf8", shell: process.platform === "win32", stdio: ["ignore", "pipe", "inherit"] });
try { writeFileSync(file, sql); wrangler("--file", file); } finally { rmSync(file, { force: true }); }
const query = `SELECT email, role FROM users WHERE email = '${email}'`;
const out = wrangler("--json", "--command", process.platform === "win32" ? `"${query}"` : query); // only the Windows shell needs the quotes
const rows = JSON.parse(out.slice(out.indexOf("["))).flatMap((r) => r.results ?? []);
if (!rows.length) { console.log("No account with that email. Sign up on the site first."); process.exit(1); }
console.log(`${rows[0].email} is now an administrator.\n\nSetup code (works once, for 24 hours):\n\n    ${code}\n\nSign in on the site, open Admin and enter it there. Don't share it with anyone.`);
