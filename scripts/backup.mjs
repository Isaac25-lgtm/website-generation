// Back up the production database and prove the copy can be restored.
//   node scripts/backup.mjs            download, restore into a scratch database, compare every table
//   node scripts/backup.mjs --check F  only check an existing backup file
// Backups hold customers' personal data: they stay in backups/ (never committed). Keep a copy somewhere safe.
// Cloudflare also keeps its own history of the database (D1 Time Travel) for quick recovery of recent mistakes.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const DB = "imprintsites-db";
const wrangler = (...a) => execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...a], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
const only = process.argv.indexOf("--check");
const file = only > 0 ? process.argv[only + 1] : `backups/${DB}-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.sql`;
if (only < 0) { mkdirSync("backups", { recursive: true }); console.log("Downloading…"); wrangler("d1", "export", DB, "--remote", "--output", file); }

const db = new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys = OFF");
db.exec(readFileSync(file, "utf8"));
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all().map((r) => r.name);
if (!tables.includes("users") || !tables.includes("projects")) throw new Error("This doesn't look like an ImprintSites backup");
const bad = db.prepare("PRAGMA integrity_check").all();
if (bad[0]?.integrity_check !== "ok") throw new Error(`Damaged: ${JSON.stringify(bad)}`);
const orphans = db.prepare("PRAGMA foreign_key_check").all();
const count = (t) => db.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get().n;
console.log(`${file}: ${(statSync(file).size / 1e6).toFixed(1)} MB, ${tables.length} tables, integrity ok, ${orphans.length} broken links between tables`);
if (only < 0) {
  const live = JSON.parse(wrangler("d1", "execute", DB, "--remote", "--json", "--command", tables.map((t) => `SELECT '${t}' AS t, COUNT(*) AS n FROM "${t}"`).join(";")));
  // Activity while the copy was made can add rows; a table with fewer rows than the copy is never expected.
  const diff = live.flatMap((r) => r.results).filter((r) => r.n !== count(r.t)).map((r) => `${r.t}: copy ${count(r.t)}, live ${r.n}`);
  console.log(diff.length ? `Differences (rows added while copying are normal):\n  ${diff.join("\n  ")}` : "Every table has the same number of rows as the live database.");
}
