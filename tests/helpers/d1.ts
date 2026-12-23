import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

// A small stand-in for Cloudflare D1 on in-memory SQLite, with the real migrations applied.
// Like D1, a batch is one transaction, and numbered parameters (?1, ?2) work.
export function d1(db: DatabaseSync) {
  const expand = (sql: string, args: unknown[]): [string, unknown[]] => {
    if (!/\?\d/.test(sql)) return [sql, args];
    const out: unknown[] = [];
    return [sql.replace(/\?(\d+)/g, (_, n) => { out.push(args[Number(n) - 1]); return "?"; }), out];
  };
  const stmt = (sql: string, args: unknown[] = []) => {
    const go = <T>(f: (s: ReturnType<DatabaseSync["prepare"]>, a: never[]) => T) => { const [q, a] = expand(sql, args); return f(db.prepare(q), a as never[]); };
    const exec = () => go((s, a) => (/^\s*select/i.test(sql) ? { results: s.all(...a), meta: { changes: 0 } } : { results: [], meta: { changes: Number(s.run(...a).changes) } }));
    return {
      bind: (...a: unknown[]) => stmt(sql, a),
      first: async <T>() => (go((s, a) => s.get(...a)) as T) ?? null,
      all: async <T>() => ({ results: go((s, a) => s.all(...a)) as T[] }),
      run: async () => exec(),
      exec,
    };
  };
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: { exec: () => unknown }[]) => {
      db.exec("BEGIN");
      try { const out = list.map((s) => s.exec()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}

export function freshEnv(extra: Record<string, unknown> = {}) {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(`migrations/${f}`, "utf8"));
  return { db, env: { DB: d1(db), APP_NAME: "ImprintSites AI", SESSION_SECRET: "test", ...extra } as never as import("../../src/worker/env").AppEnv };
}

export function seedProject(db: DatabaseSync, id = "prj_test000001", type = "business", user = "usr_1") {
  db.prepare("INSERT OR IGNORE INTO users (id, email, name, role, created_at, updated_at) VALUES (?, ?, 'Test', 'customer', 1, 1)").run(user, `${user}@example.test`);
  db.prepare("INSERT INTO projects (id, owner_id, site_type, name, slug, template_id, status, created_at, updated_at) VALUES (?, ?, ?, 'Site', ?, 'b-meridian', 'preview_ready', 1, 1)").run(id, user, type, id.replace("_", "-"));
}
