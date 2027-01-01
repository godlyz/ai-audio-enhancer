-- Task events from the pages, in the Shipsite events contract shape:
-- id TEXT, name, path, props JSON text, occurred_at ISO, sid (only when the page sent it).
-- The legacy site_events table and its rows stay untouched: nothing is copied or retagged.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '',
  props TEXT NOT NULL DEFAULT '{}',
  occurred_at TEXT NOT NULL,
  sid TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS shipsite_events_occurred_at ON shipsite_events (occurred_at);
