import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { openDb, migrate } from '../server/db.js';
import { importPhotos } from '../server/import-photos.js';

async function setup() {
  const dir = mkdtempSync(path.join(tmpdir(), 'pf-import-'));
  const src = path.join(dir, 'src'); mkdirSync(src);
  for (const [n, c] of [['b.jpg', '#a33'], ['a.jpg', '#3a3'], ['c.png', '#33a']]) await sharp({ create: { width: 300, height: 200, channels: 3, background: c } }).toFile(path.join(src, n));
  writeFileSync(path.join(src, 'notes.txt'), 'not an image');
  const dirs = { uploadsDir: path.join(dir, 'uploads'), mediaDir: path.join(dir, 'media') };
  const db = openDb(':memory:'); migrate(db);
  sharp.cache(false);
  return { dir, src, dirs, db, cleanup: () => { db.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } };
}

test('import a folder: every image, titles from file names, one album', async () => {
  const s = await setup();
  try {
    const n = await importPhotos(s.db, s.dirs, s.src, { album: 'Trip', categories: ['Travel'] });
    assert.deepEqual(n, { photos: 3, albums: 1, categories: 1 });
    assert.deepEqual(s.db.prepare('SELECT p.title, a.title album FROM photos p JOIN albums a ON a.id = p.album_id ORDER BY p.sort_order').all().map(r => r.title + '/' + r.album), ['a/Trip', 'b/Trip', 'c/Trip']);
    await assert.rejects(importPhotos(s.db, s.dirs, s.src), /already has photos/);
    assert.equal((await importPhotos(s.db, s.dirs, s.src, { match: 'c', append: true })).photos, 1);
  } finally { s.cleanup(); }
});

test('import with a manifest: albums in order, covers, slideshow order, categories', async () => {
  const s = await setup();
  try {
    const manifest = {
      albums: [{ title: 'Second', year: 2020, cover: 'c.png' }, { title: 'First' }],
      photos: [{ file: 'b.jpg', title: 'Bee', album: 'First', featured: true, categories: ['X', 'X'] }, { file: 'c.png', title: 'Sea', album: 'Second', featured: true, caption: 'Hi' }, { file: 'a.jpg', title: 'Ant', album: 'Second' }]
    };
    await importPhotos(s.db, s.dirs, s.src, { manifest });
    assert.deepEqual(s.db.prepare('SELECT title FROM albums ORDER BY sort_order').pluck().all(), ['Second', 'First']);
    assert.equal(s.db.prepare("SELECT p.title FROM albums a JOIN photos p ON p.id = a.cover_photo_id WHERE a.title = 'Second'").pluck().get(), 'Sea');
    assert.deepEqual(s.db.prepare('SELECT title FROM photos WHERE featured = 1 ORDER BY featured_order').pluck().all(), ['Bee', 'Sea']);
    assert.equal(s.db.prepare("SELECT caption FROM photos WHERE title = 'Sea'").pluck().get(), 'Hi');
    assert.equal(s.db.prepare('SELECT COUNT(*) FROM photo_categories').pluck().get(), 1);
    await assert.rejects(importPhotos(s.db, s.dirs, s.src, { manifest: { photos: [{ file: 'missing.jpg' }] }, append: true }), /Not found/);
  } finally { s.cleanup(); }
});
