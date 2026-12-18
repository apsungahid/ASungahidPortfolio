import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDb, migrate } from '../server/db.js';
import { seedDemo, hasContent, DEMO } from '../server/seed.js';

const count = (db, t) => db.prepare(`SELECT COUNT(*) FROM ${t}`).pluck().get();

test('seedDemo writes demo rows and real image files, refuses to overwrite, and reset keeps the admin', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pf-seed-'));
  const dirs = { uploadsDir: path.join(dir, 'uploads'), mediaDir: path.join(dir, 'media') };
  const db = openDb(':memory:'); migrate(db);
  try {
    assert.equal(hasContent(db), false);
    const n = await seedDemo(db, dirs, { photos: 3 });
    assert.deepEqual(n, { photos: 3, albums: DEMO.albums.length, categories: DEMO.categories.length });
    assert.equal(count(db, 'photos'), 3);
    assert.equal(readdirSync(dirs.uploadsDir).length, 3);
    for (const p of db.prepare('SELECT width, height, aspect_ratio FROM photos').all()) assert.ok(Math.abs(p.width / p.height - p.aspect_ratio) < 0.002);
    assert.ok(count(db, 'photos WHERE featured = 1') >= 1);

    await assert.rejects(seedDemo(db, dirs, { photos: 1 }), /already has content/);

    db.prepare("INSERT INTO admin (id, email, password_hash) VALUES (1, 'a@b.c', 'h')").run();
    await seedDemo(db, dirs, { reset: true, photos: 2 });
    assert.equal(count(db, 'photos'), 2);
    assert.equal(count(db, 'admin'), 1);
    assert.equal(readdirSync(dirs.uploadsDir).length, 2, 'files of replaced photos are removed');
  } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
});
