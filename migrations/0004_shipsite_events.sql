-- Shipsite's own measurement events (owner-accounts.md, "Events"). The site's
-- measurement kit posts them to POST /api/_site/events; the Worker stores
-- them here. No delete triggers: the 90-day purge needs separate owner
-- consent.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT,
  occurred_at TEXT NOT NULL,
  sid TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_occurred ON shipsite_events(occurred_at);
CREATE INDEX IF NOT EXISTS events_name ON shipsite_events(name, occurred_at);
CREATE INDEX IF NOT EXISTS events_sid ON shipsite_events(sid, occurred_at);
