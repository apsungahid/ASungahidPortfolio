-- Stories: photo essays made of blocks, in order: {"type":"text","text":...} or {"type":"photo","photoId":N,"caption":...}.
-- Drafts (published = 0) are only visible in the admin.
CREATE TABLE stories (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  intro TEXT,
  story_date TEXT,                                -- YYYY-MM-DD, optional
  cover_photo_id INTEGER REFERENCES photos(id) ON DELETE SET NULL,
  blocks_json TEXT NOT NULL DEFAULT '[]',
  published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_stories_published ON stories(published, story_date);

-- Awards & features: competitions, exhibitions, publications and other features of the work.
CREATE TABLE awards (
  id INTEGER PRIMARY KEY,
  year INTEGER,
  kind TEXT NOT NULL DEFAULT 'award' CHECK (kind IN ('award', 'exhibition', 'publication', 'feature')),
  title TEXT NOT NULL,
  organisation TEXT,
  note TEXT,
  url TEXT,
  photo_id INTEGER REFERENCES photos(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
