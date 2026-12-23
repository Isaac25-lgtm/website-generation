-- Fixes for the audit of 783a4df (docs/integrity-review-783a4df.md). Only adds; the previous release still runs on it.

-- One payment at a time for a subscription period or a domain year: whoever holds the key may charge for it.
ALTER TABLE service_orders ADD COLUMN claim_key TEXT;
CREATE UNIQUE INDEX idx_service_claim ON service_orders(claim_key) WHERE claim_key IS NOT NULL;
ALTER TABLE service_orders ADD COLUMN covered_until INTEGER;                    -- what the price was quoted against: the end of the covered time, or the domain's expiry
ALTER TABLE service_orders ADD COLUMN save_card INTEGER NOT NULL DEFAULT 0;     -- the customer ticked automatic renewal; takes effect only once this order is paid
ALTER TABLE service_orders ADD COLUMN redirect_url TEXT;                        -- payment page, so an unfinished payment can be continued
ALTER TABLE service_orders ADD COLUMN action_url TEXT;                          -- the customer's bank wants them to confirm this card charge
ALTER TABLE service_orders ADD COLUMN review_ack TEXT;                          -- the last review reason a person marked as dealt with
CREATE INDEX idx_service_claimed_project ON service_orders(project_id, kind, status);

-- Every stretch of subscription time given to a site. paid_through is worked out from the ones not reversed.
CREATE TABLE hosting_periods (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  order_id TEXT UNIQUE,                   -- empty for free months from an admin
  mode TEXT NOT NULL CHECK (mode IN ('test','live','any')),
  months INTEGER NOT NULL CHECK (months > 0),
  granted_at INTEGER NOT NULL,
  active_from INTEGER,                    -- when charging was switched on, as it stood at the time
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  reversed_at INTEGER
);
CREATE INDEX idx_hosting_periods ON hosting_periods(project_id, granted_at);
INSERT INTO hosting_periods (id, project_id, order_id, mode, months, granted_at, active_from, starts_at, ends_at)
  SELECT 'per_' || id, project_id, id, mode, months, applied_at, (SELECT CAST(value AS INTEGER) FROM system_settings WHERE key = 'hosting_active_from'), period_start, period_end
  FROM service_orders WHERE kind = 'hosting' AND status = 'paid' AND period_end IS NOT NULL;

ALTER TABLE site_hosting ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;             -- goes up with every change, so nobody overwrites what they haven't seen
ALTER TABLE site_hosting ADD COLUMN last_op TEXT;                               -- the change that set the current rev
ALTER TABLE site_hosting ADD COLUMN paid_mode TEXT;                             -- payments mode paid_through was worked out for
ALTER TABLE site_hosting ADD COLUMN auto_off_at INTEGER;                        -- a payment started before this can't switch renewal back on

-- A saved card belongs to one site, one provider and one environment. Replaces saved_cards, which stays empty.
CREATE TABLE project_cards (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test','live')),
  order_id TEXT NOT NULL,                 -- the payment the customer agreed on
  token_enc TEXT NOT NULL,
  email TEXT NOT NULL,
  last4 TEXT,
  expiry TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, provider, mode)
);

-- Refunds as the payment company reports them. The parts are added up per payment.
CREATE TABLE service_refunds (
  provider TEXT NOT NULL,
  mode TEXT NOT NULL,
  refund_id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  amount REAL NOT NULL,                   -- in whole units of the currency, as reported
  done INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, mode, refund_id)
);
CREATE INDEX idx_service_refunds_payment ON service_refunds(provider, mode, payment_id);

ALTER TABLE domains ADD COLUMN fail_count INTEGER NOT NULL DEFAULT 0;           -- checks in a row that found the address no longer ours to serve
ALTER TABLE domains ADD COLUMN lost_at INTEGER;

-- What the customer was quoted, so a later change of settings can't change what counts as paid.
ALTER TABLE builder_checkout_sessions ADD COLUMN product_id TEXT;
ALTER TABLE builder_checkout_sessions ADD COLUMN tax_inclusive INTEGER;

-- Screenshots customers showed us for inspiration are private, including those uploaded before this. Any the customer
-- also placed on their own site stays as it is.
UPDATE site_assets SET visibility = 'private', kind = 'screenshot'
  WHERE id IN (SELECT screenshot_asset_id FROM inspiration_references WHERE screenshot_asset_id IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = site_assets.project_id AND instr(COALESCE(p.draft_json, ''), '"assetId":"' || site_assets.id || '"') > 0)
    AND NOT EXISTS (SELECT 1 FROM site_versions v WHERE v.project_id = site_assets.project_id AND instr(v.doc_json, '"assetId":"' || site_assets.id || '"') > 0)
    AND NOT EXISTS (SELECT 1 FROM products d WHERE d.project_id = site_assets.project_id AND instr(d.images_json, '"assetId":"' || site_assets.id || '"') > 0);
