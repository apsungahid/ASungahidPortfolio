// Test helpers: an in-memory, migrated database and an app built on it.
import { loadConfig } from '../server/config.js';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';

// A small, known set of rows (no image files): 3 categories, 3 albums (one empty), 4 photos.
export function seedRows(db) {
  db.prepare(`INSERT INTO site (id, name, tagline, email, location, links_json)
    VALUES (1, 'Test Studio', 'A tagline', 'hello@example.test', 'Cebu', ?)`)
    .run(JSON.stringify([{ platform: 'instagram', label: null, url: 'https://www.instagram.com/x' }, { platform: 'facebook', label: 'Page', url: 'http://insecure.example/x' }]));
  const cat = db.prepare('INSERT INTO categories (id, name, slug, sort_order) VALUES (?, ?, ?, ?)');
  [[1, 'Wildlife', 'wildlife'], [2, 'Landscape', 'landscape'], [3, 'Portraits', 'portraits']].forEach(([id, n, s], i) => cat.run(id, n, s, i));
  const album = db.prepare('INSERT INTO albums (id, title, slug, year, blurb, sort_order) VALUES (?, ?, ?, ?, ?, ?)');
  album.run(1, 'Gentle Giants', 'gentle-giants', 2026, 'Sharks.', 0);
  album.run(2, 'Mountain Mornings', 'mountain-mornings', 2025, null, 1);
  album.run(3, 'Empty Album', 'empty-album', 2024, null, 2);
  const photo = db.prepare(`INSERT INTO photos (id, title, album_id, file, width, height, aspect_ratio, lock_crop, featured, featured_order, notes, sort_order)
    VALUES (@id, @title, @album, @file, @w, @h, @ar, @lock, @feat, @fo, @notes, @id)`);
  photo.run({ id: 1, title: 'Whale shark', album: 1, file: 'a1.jpg', w: 3000, h: 2000, ar: 1.5, lock: 0, feat: 1, fo: 1, notes: 'private note' });
  photo.run({ id: 2, title: 'Reef', album: 1, file: 'a2.jpg', w: 2000, h: 3000, ar: 0.6667, lock: 1, feat: 1, fo: 0, notes: null });
  photo.run({ id: 3, title: 'Ridge', album: 2, file: 'a3.jpg', w: 2000, h: 1000, ar: 2, lock: 0, feat: 0, fo: 0, notes: null });
  photo.run({ id: 4, title: 'Loose photo', album: null, file: 'a4.jpg', w: 1000, h: 1000, ar: 1, lock: 0, feat: 0, fo: 0, notes: null });
  const link = db.prepare('INSERT INTO photo_categories (photo_id, category_id) VALUES (?, ?)');
  [[1, 1], [2, 1], [2, 2], [3, 2]].forEach(([p, c]) => link.run(p, c));
}

export function makeApp(env = {}, { seed = false } = {}) {
  const config = loadConfig({ NODE_ENV: 'test', ...env });
  const db = openDb(':memory:');
  migrate(db);
  if (seed) seedRows(db);
  return { app: createApp({ config, db }), db, config };
}
