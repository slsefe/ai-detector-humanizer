-- shipsite_events: the site's measurement record (page_view, task_start,
-- task_complete, export from the client kit; checkout_started, checkout_completed,
-- purchase, refund, trial_task from the server). Ids stay unique; rows are never
-- rewritten or deleted (the 90-day purge needs separate owner consent).
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  props TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  sid TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_occurred_at ON shipsite_events(occurred_at);
CREATE INDEX IF NOT EXISTS idx_shipsite_events_name_occurred_at ON shipsite_events(name, occurred_at);
