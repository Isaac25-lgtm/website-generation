-- ImprintSites subscription (hosting included) and customers' own domain names (owner, 23 Dec 2026).
-- Every plan includes three calendar months from first publication. Nothing is charged, reminded or paused
-- until an admin sets hosting_fee_status to 'active', which needs a payment provider and email.

CREATE TABLE site_hosting (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,            -- first successful publication; never reset
  included_until INTEGER NOT NULL,
  paid_through INTEGER,
  state TEXT NOT NULL DEFAULT 'included' CHECK (state IN ('included','paid','grace','paused')),
  auto_renew INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
INSERT INTO site_hosting (project_id, started_at, included_until, updated_at)
  SELECT ps.project_id, ps.first_published_at, CAST(strftime('%s', ps.first_published_at / 1000, 'unixepoch', '+3 months') AS INTEGER) * 1000, ps.first_published_at
  FROM published_sites ps JOIN projects p ON p.id = ps.project_id WHERE p.is_demo = 0;

-- Payments for the subscription and for domain names, separate from the one-time build fee.
CREATE TABLE service_orders (
  id TEXT PRIMARY KEY,                    -- also the reference sent to the provider
  kind TEXT NOT NULL CHECK (kind IN ('hosting','domain_registration','domain_renewal')),
  project_id TEXT NOT NULL REFERENCES projects(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  domain_id TEXT,
  months INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),   -- the price in USD
  charge_currency TEXT NOT NULL,
  charge_minor INTEGER NOT NULL CHECK (charge_minor > 0),   -- what is actually charged, in the smallest unit
  provider TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test','live')),
  provider_ref TEXT,
  provider_payment_id TEXT,
  auto INTEGER NOT NULL DEFAULT 0,        -- charged to a saved card on renewal
  dedupe_key TEXT UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('created','redirected','paid','failed','expired','refunded','review')),
  review_reason TEXT,
  period_start INTEGER,
  period_end INTEGER,
  applied_at INTEGER,                     -- set once, in the same transaction as the benefit
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX idx_service_payment ON service_orders(provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;
CREATE INDEX idx_service_project ON service_orders(project_id, created_at DESC);
CREATE INDEX idx_service_open ON service_orders(status, updated_at);

-- A card the customer agreed to be charged on renewal. The provider's token, never the card number.
CREATE TABLE saved_cards (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  token_enc TEXT NOT NULL,
  email TEXT NOT NULL,
  last4 TEXT,
  expiry TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, provider)
);

-- Emails that must be sent once (reminders, receipts).
CREATE TABLE notices (key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL);

ALTER TABLE domains ADD COLUMN source TEXT NOT NULL DEFAULT 'owned';   -- owned | purchased
ALTER TABLE domains ADD COLUMN target TEXT;                            -- the CNAME value that proves this site's claim
ALTER TABLE domains ADD COLUMN stage TEXT;                             -- purchase: pay | register | registering | dns | attach | done | failed
ALTER TABLE domains ADD COLUMN registrar TEXT;
ALTER TABLE domains ADD COLUMN contact_json TEXT;                      -- the registrant, needed by the registry
ALTER TABLE domains ADD COLUMN price_cents INTEGER;
ALTER TABLE domains ADD COLUMN cost_cents INTEGER;
ALTER TABLE domains ADD COLUMN renewal_cents INTEGER;
ALTER TABLE domains ADD COLUMN expires_at INTEGER;
ALTER TABLE domains ADD COLUMN external_id TEXT;                       -- Cloudflare custom hostname id
ALTER TABLE domains ADD COLUMN zone_id TEXT;
ALTER TABLE domains ADD COLUMN last_error TEXT;
ALTER TABLE domains ADD COLUMN checked_at INTEGER;
CREATE INDEX idx_domains_project ON domains(project_id);
CREATE INDEX idx_domains_work ON domains(status, checked_at);

INSERT INTO system_settings (key, value, updated_at) VALUES
  ('domain_margin_cents', '150', 1798000000000),
  ('ugx_per_usd', '', 1798000000000)
ON CONFLICT(key) DO NOTHING;
