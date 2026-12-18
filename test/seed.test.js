import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import { seedDemo, hasContent } from '../server/seed.js';
import { SAMPLE } from '../public/js/seed.js';

const fresh = () => { const db = openDb(':memory:'); migrate(db); return db; };
const count = (db, t) => db.prepare(`SELECT COUNT(*) FROM ${t}`).pluck().get();

test('seedDemo loads the sample content', () => {
  const db = fresh();
  assert.equal(hasContent(db), false);
  seedDemo(db);
  assert.equal(count(db, 'photos'), SAMPLE.photos.length);
  assert.equal(count(db, 'series'), SAMPLE.series.length);
  assert.equal(count(db, 'gear_items'), SAMPLE.gear.length);
  const links = SAMPLE.photos.reduce((n, p) => n + new Set(p.categories || [p.category]).size, 0);
  assert.equal(count(db, 'photo_categories'), links);
  // Aspect ratio preserved for every photo.
  for (const p of db.prepare('SELECT width, height, aspect_ratio FROM photos').all()) {
    assert.ok(Math.abs(p.width / p.height - p.aspect_ratio) < 0.002);
  }
});

test('seedDemo refuses to overwrite content unless reset', () => {
  const db = fresh();
  seedDemo(db);
  assert.throws(() => seedDemo(db), /already has content/);
  assert.equal(count(db, 'photos'), SAMPLE.photos.length);
});

test('reset replaces demo content but keeps admin, inquiries and plans', () => {
  const db = fresh();
  seedDemo(db);
  db.prepare("INSERT INTO admin (id, email, password_hash) VALUES (1, 'a@b.c', 'h')").run();
  db.prepare("INSERT INTO inquiries (name, email, shoot_type, message) VALUES ('n', 'a@b.c', 'portrait', 'm')").run();
  db.prepare("INSERT INTO shoot_plans (mode, title, input_json, output_md) VALUES ('plan', 't', '{}', '#')").run();
  seedDemo(db, { reset: true });
  assert.equal(count(db, 'photos'), SAMPLE.photos.length);
  assert.equal(count(db, 'admin'), 1);
  assert.equal(count(db, 'inquiries'), 1);
  assert.equal(count(db, 'shoot_plans'), 1);
});
