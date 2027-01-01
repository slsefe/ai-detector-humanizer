-- Orders and entitlements for the paid tiers.
-- 2026-07-01T00:00:00Z
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider_order_id TEXT UNIQUE,
  tier_id TEXT NOT NULL,
  billing_period TEXT,
  amount_usd REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'settled', 'refunded', 'cancelled')),
  environment TEXT NOT NULL,
  created_at TEXT NOT NULL,
  settled_at TEXT,
  refunded_at TEXT
);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id);

CREATE TABLE IF NOT EXISTS entitlements (
  user_id TEXT PRIMARY KEY,
  tier TEXT NOT NULL DEFAULT 'free',
  subscription_generations_remaining INTEGER NOT NULL DEFAULT 0,
  subscription_reset_at TEXT,
  credits INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
