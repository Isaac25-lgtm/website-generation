// Release gate for the build output (run by `npm run deploy`, after `npm run build`).
// The Cloudflare Vite plugin copies .dev.vars into dist/ so `vite preview` works locally. A release must
// never carry development values, so this removes every env file from dist/ and then fails if any value
// from the local .dev.vars (8+ characters) still appears in any built file.
// Usage: node scripts/release-check.mjs [distDir]
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const dist = process.argv[2] || "dist";
if (!existsSync(dist)) { console.error(`release-check: ${dist}/ not found; run npm run build first`); process.exit(1); }

const ENV_FILE = /^(\.dev\.vars|\.env)(\..*)?$/;
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (ENV_FILE.test(name)) { rmSync(p); console.log(`release-check: removed ${p}`); }
    else files.push(p);
  }
};
walk(dist);

// APP_ENV=development is an ordinary word that the site's own text uses, not a secret.
const secrets = existsSync(".dev.vars")
  ? readFileSync(".dev.vars", "utf8").split(/\r?\n/).filter((l) => !/^\s*APP_ENV\s*=\s*["']?development["']?\s*$/.test(l)).map((l) => l.replace(/^\s*[\w.-]+\s*=\s*/, "").replace(/^["']|["']$/g, "").trim()).filter((v) => v.length >= 8 && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(v))
  : [];
const leaks = [];
for (const f of files) {
  const text = readFileSync(f).toString("latin1");
  for (const v of secrets) if (text.includes(v)) leaks.push(f);
}
if (leaks.length) { console.error(`release-check: development values found in ${[...new Set(leaks)].join(", ")}`); process.exit(1); }
console.log(`release-check: ok (${files.length} files, ${secrets.length} local values checked, no env files)`);
