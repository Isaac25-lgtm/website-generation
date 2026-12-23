-- Fixes for the audit of 2bdd304 (docs/integrity-review-2bdd304.md). Only adds; the previous release still runs on it.

-- 1. The monthly price the customer agreed to have charged. A higher price is never charged until they agree to it.
ALTER TABLE project_cards ADD COLUMN agreed_cents INTEGER;
UPDATE project_cards SET agreed_cents = (SELECT o.amount_cents FROM service_orders o WHERE o.id = project_cards.order_id AND o.months = 1);
ALTER TABLE consents ADD COLUMN detail_json TEXT;                               -- amount, currency and interval agreed to

-- 4. A claim belongs to a payment that is under way. A settled one is history and must not block the next.
UPDATE service_orders SET claim_key = NULL WHERE applied_at IS NOT NULL;

-- 5. What the payment company really said about a refund. `done` stays in step: 1 only when the money has been sent.
ALTER TABLE service_refunds ADD COLUMN state TEXT NOT NULL DEFAULT 'started';   -- started | paid | failed | unknown
ALTER TABLE service_refunds ADD COLUMN raw_status TEXT;
ALTER TABLE service_refunds ADD COLUMN first_at INTEGER;
UPDATE service_refunds SET state = CASE WHEN done = 1 THEN 'paid' ELSE 'started' END, first_at = updated_at;

-- 11. Disputes live on their own, so nothing that happens to the payment can erase one. A person closes them.
CREATE TABLE service_disputes (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test','live')),
  dispute_key TEXT NOT NULL,              -- the company's own id for it, or the payment it is about
  order_id TEXT,                          -- empty until the payment is known here
  payment_id TEXT,
  opened_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT,
  UNIQUE (provider, mode, dispute_key)
);
CREATE INDEX idx_service_disputes_order ON service_disputes(order_id);
CREATE INDEX idx_service_disputes_payment ON service_disputes(provider, mode, payment_id);

-- 6, 7. A name is only ever bought in the payments mode it was paid in, and a hold stays until a person lifts it.
ALTER TABLE domains ADD COLUMN mode TEXT;
ALTER TABLE domains ADD COLUMN hold_reason TEXT;
UPDATE domains SET mode = (SELECT o.mode FROM service_orders o WHERE o.domain_id = domains.id ORDER BY o.created_at DESC LIMIT 1) WHERE source = 'purchased';

-- 20. An email that couldn't be sent waits here and is tried again by itself. Emptied once it is sent.
ALTER TABLE notices ADD COLUMN msg_json TEXT;
ALTER TABLE notices ADD COLUMN first_at INTEGER;
CREATE INDEX idx_notices_waiting ON notices(sent_at) WHERE msg_json IS NOT NULL;
