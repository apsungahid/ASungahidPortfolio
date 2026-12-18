import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDb, migrate, listMigrations } from '../server/db.js';

test('migrations create every table in the brief', () => {
  const db = openDb(':memory:');
  assert.deepEqual(migrate(db), listMigrations().map(m => m.name));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").pluck().all();
  for (const t of ['site', 'categories', 'albums', 'photos', 'photo_categories', 'gear_items', 'shoot_plans', 'inquiries', 'admin', 'schema_migrations']) {
    assert.ok(tables.includes(t), `missing table ${t}`);
  }
});

test('migrate is idempotent', () => {
  const db = openDb(':memory:');
  migrate(db);
  assert.deepEqual(migrate(db), []);
  assert.equal(db.prepare('SELECT COUNT(*) FROM schema_migrations').pluck().get(), listMigrations().length);
  const cols = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
  assert.ok(cols('site').includes('location'));
  assert.ok(cols('photos').includes('featured_order'));
  assert.ok(cols('albums').includes('cover_photo_id'));
});

test('foreign keys are enforced and a photo can sit in several categories', () => {
  const db = openDb(':memory:');
  migrate(db);
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  db.prepare("INSERT INTO categories (id, name, slug) VALUES (1, 'Wildlife', 'wildlife'), (2, 'Landscape', 'landscape')").run();
  db.prepare("INSERT INTO photos (id, title, file, width, height, aspect_ratio) VALUES (1, 't', 'a.jpg', 3000, 2000, 1.5)").run();
  db.prepare('INSERT INTO photo_categories VALUES (1, 1), (1, 2)').run();
  assert.throws(() => db.prepare('INSERT INTO photo_categories VALUES (1, 99)').run(), /FOREIGN KEY/);
  db.prepare('DELETE FROM photos WHERE id = 1').run();
  assert.equal(db.prepare('SELECT COUNT(*) FROM photo_categories').pluck().get(), 0);
});

test('rejects an invalid inquiry status and a second site row', () => {
  const db = openDb(':memory:');
  migrate(db);
  assert.throws(() => db.prepare("INSERT INTO inquiries (name, email, shoot_type, message, status) VALUES ('a', 'a@b.c', 'x', 'm', 'lost')").run(), /CHECK/);
  db.prepare("INSERT INTO site (id, name) VALUES (1, 'Apsungahid Stories')").run();
  assert.throws(() => db.prepare("INSERT INTO site (id, name) VALUES (2, 'Other')").run(), /CHECK/);
});

test('a failing migration rolls back and is not recorded', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mig-'));
  try {
    writeFileSync(path.join(dir, '001_ok.sql'), 'CREATE TABLE a (x INTEGER);');
    writeFileSync(path.join(dir, '002_bad.sql'), 'CREATE TABLE b (x INTEGER); INSERT INTO nope VALUES (1);');
    writeFileSync(path.join(dir, 'README.txt'), 'ignored');
    assert.deepEqual(listMigrations(dir).map(m => m.name), ['001_ok.sql', '002_bad.sql']);
    const db = openDb(':memory:');
    assert.throws(() => migrate(db, dir), /no such table/);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all();
    assert.ok(tables.includes('a') && !tables.includes('b'));
    assert.deepEqual(db.prepare('SELECT name FROM schema_migrations').pluck().all(), ['001_ok.sql']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
