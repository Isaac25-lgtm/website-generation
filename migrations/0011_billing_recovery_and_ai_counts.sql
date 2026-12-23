-- Payment safety (Codex audits; owner go-ahead 23 Dec 2026).
-- One payment can grant a site at most once, even if two confirmations are processed at the same moment.
CREATE UNIQUE INDEX idx_entitlements_payment ON entitlements(payment_id) WHERE payment_id IS NOT NULL;
-- Why a received payment was not applied automatically (wrong amount, currency or product). Shown to admins.
ALTER TABLE payments ADD COLUMN review_reason TEXT;
CREATE INDEX idx_payments_review ON payments(review_reason) WHERE review_reason IS NOT NULL;
CREATE INDEX idx_checkout_open ON builder_checkout_sessions(status, created_at);

-- The AI polish that is part of a site's first build is not one of the customer's 20 suggestions.
ALTER TABLE generation_jobs ADD COLUMN counted INTEGER NOT NULL DEFAULT 1;
-- A service-wide ceiling on AI calls a day, so no number of accounts can run up the bill. Editable in admin.
INSERT INTO system_settings (key, value, updated_at) VALUES ('ai_daily_call_budget', '2000', 1798000000000)
ON CONFLICT(key) DO NOTHING;
