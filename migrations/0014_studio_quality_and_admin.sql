-- AI spending ledger, before/after design proposals and a second step for administrator sign-in.
-- Additive only: the previous release runs unchanged on this schema.

-- One row per AI call. 'held' counts at its worst case until the real token counts are known, so an interrupted
-- call can never hide spending. Amounts are millionths of a US dollar.
CREATE TABLE ai_spend (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  source TEXT NOT NULL,
  model TEXT NOT NULL,
  micros INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'held' CHECK (state IN ('held', 'settled')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_ai_spend_month ON ai_spend(month);
INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('ai_monthly_budget_usd', '25', 0);

-- A suggested design the customer is comparing with their current one. Nothing changes until they keep it.
CREATE TABLE design_proposals (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  id TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('design', 'copy')),
  base_revision INTEGER NOT NULL,
  doc_json TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Administrator second step (an authenticator app). The secret is encrypted; the setup code is stored as a hash.
CREATE TABLE admin_second_step (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  setup_hash TEXT,
  setup_expires_at INTEGER,
  secret_enc TEXT,
  confirmed_at INTEGER,
  last_step INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
ALTER TABLE sessions ADD COLUMN admin_until INTEGER;
