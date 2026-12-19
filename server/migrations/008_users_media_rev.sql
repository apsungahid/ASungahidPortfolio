-- Sign-in accounts. Replaces the single-row admin table (kept, unused) so more than one person can
-- manage the site later. The existing admin becomes the first account, with the same password.
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);
INSERT INTO users (email, password_hash) SELECT lower(email), password_hash FROM admin;

-- Served copies of a photo are made again by npm run rebuild-media; each rebuild gets new file names.
ALTER TABLE photos ADD COLUMN media_rev INTEGER NOT NULL DEFAULT 0;
