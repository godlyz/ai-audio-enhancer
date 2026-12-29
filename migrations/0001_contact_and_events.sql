-- Contact messages from the site's contact form (read by the owner's Studio inbox).
CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  path TEXT,
  payload TEXT,
  created_at TEXT
);

-- Aggregate task events the pages send (no identifiers are kept).
CREATE TABLE IF NOT EXISTS site_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT,
  created_at TEXT NOT NULL
);
