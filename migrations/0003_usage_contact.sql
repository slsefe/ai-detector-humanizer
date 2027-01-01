CREATE TABLE IF NOT EXISTS usage_ledger (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  units INTEGER NOT NULL CHECK (units > 0),
  kind TEXT NOT NULL CHECK (kind IN ('subscription', 'credits')),
  reserved_at TEXT NOT NULL,
  settled_at TEXT,
  released_at TEXT
);
CREATE INDEX IF NOT EXISTS usage_account_reserved ON usage_ledger(user_id, reserved_at);

CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS contact_rate_limits (
  visitor TEXT NOT NULL,
  bucket INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  PRIMARY KEY (visitor, bucket)
);
CREATE INDEX IF NOT EXISTS contact_rate_expiry ON contact_rate_limits(bucket);
