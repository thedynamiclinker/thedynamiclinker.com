-- Separate sandbox and live customers. No email, card, or medical data here.
CREATE TABLE IF NOT EXISTS gsy_billing (
  user_id TEXT NOT NULL REFERENCES users(id),
  live INTEGER NOT NULL CHECK (live IN (0,1)),
  account_ref TEXT NOT NULL UNIQUE,
  customer TEXT UNIQUE,
  attempt TEXT,
  stage INTEGER CHECK (stage BETWEEN 0 AND 3),
  session_id TEXT,
  PRIMARY KEY (user_id, live)
);

-- Store only the outcome of a signed notification. Never store the payload.
-- Interactive requests re-read Stripe instead of trusting cached entitlements.
CREATE TABLE IF NOT EXISTS gsy_billing_events (
  event_id TEXT PRIMARY KEY,
  account_ref TEXT NOT NULL REFERENCES gsy_billing(account_ref) ON DELETE CASCADE,
  created INTEGER NOT NULL,
  kind TEXT NOT NULL,
  outcome TEXT NOT NULL,
  review INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS gsy_billing_review ON gsy_billing_events(review, created);
