-- About and Contact pages, edited in the admin. A page is shown (and linked in the menu) once it is saved.
-- body is plain text: a blank line starts a new paragraph. It is always shown as text, never as HTML.
CREATE TABLE pages (
  slug TEXT PRIMARY KEY CHECK (slug IN ('about', 'contact')),
  title TEXT NOT NULL,
  intro TEXT,
  body TEXT,
  photo_id INTEGER REFERENCES photos(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE site ADD COLUMN phone TEXT;
