-- Initial schema. Pragmas (WAL, foreign_keys) are set on every connection in db.js.

CREATE TABLE site (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL, tagline TEXT, email TEXT,
  instagram TEXT, facebook TEXT, facebook_share TEXT,
  currency TEXT NOT NULL DEFAULT 'PHP',
  deposit_pct INTEGER NOT NULL DEFAULT 30,
  rush_pct INTEGER NOT NULL DEFAULT 25,
  turnaround_days INTEGER NOT NULL DEFAULT 10,
  rates_json TEXT NOT NULL DEFAULT '{}',
  usage_json TEXT NOT NULL DEFAULT '{}',
  travel_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  slug TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE series (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  blurb TEXT, year INTEGER, sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE photos (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  series_id INTEGER REFERENCES series(id) ON DELETE SET NULL,
  file TEXT NOT NULL,
  width INTEGER NOT NULL, height INTEGER NOT NULL,
  aspect_ratio REAL NOT NULL,
  lock_crop INTEGER NOT NULL DEFAULT 0,
  hero INTEGER NOT NULL DEFAULT 0,
  alt TEXT, caption TEXT, notes TEXT,
  location TEXT, year INTEGER,
  exif_json TEXT NOT NULL DEFAULT '{}',
  tags_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_photos_series ON photos(series_id);

CREATE TABLE photo_categories (
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (photo_id, category_id)
);
CREATE INDEX idx_pc_category ON photo_categories(category_id);

CREATE TABLE gear_items (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('body','lens','teleconverter','light','other')),
  name TEXT NOT NULL, brand TEXT,
  data_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE shoot_plans (
  id INTEGER PRIMARY KEY,
  mode TEXT NOT NULL, title TEXT NOT NULL,
  input_json TEXT NOT NULL, output_md TEXT NOT NULL,
  photo_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE inquiries (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT,
  shoot_type TEXT NOT NULL, event_date TEXT, location TEXT,
  deliverables TEXT, budget TEXT, message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','replied','booked')),
  admin_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_inquiries_status ON inquiries(status, created_at);

CREATE TABLE admin (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  email TEXT NOT NULL, password_hash TEXT NOT NULL
);
