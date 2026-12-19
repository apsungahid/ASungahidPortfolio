-- Photo contests the owner may enter (admin only). Descriptive fields come from imports (AI search,
-- Markdown upload, content/contests.md) or are typed in; status, result and notes are the owner's own
-- and imports never change them. ref: a stable key (slug of the title) used to match on re-import.
CREATE TABLE contests (
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  organiser TEXT,
  url TEXT,
  scope TEXT CHECK (scope IN ('local', 'international')),
  opens TEXT,                 -- YYYY-MM-DD
  deadline TEXT,              -- YYYY-MM-DD
  fee TEXT,                   -- as written, e.g. "Free" or "USD 15 per image"
  free INTEGER CHECK (free IN (0, 1)),
  categories TEXT,
  prizes TEXT,
  eligibility TEXT,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'watching' CHECK (status IN ('watching', 'entered', 'results', 'skipped')),
  result TEXT,
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai', 'markdown', 'file')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_contests_deadline ON contests(deadline);

-- Small admin settings, one row per key (values are JSON).
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
