import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { makeApp } from './helpers.js';

test('GET /api/site is null before setup, then public settings only', async () => {
  const empty = makeApp();
  assert.equal((await request(empty.app).get('/api/site').expect(200)).body, null);
  const { app, db } = makeApp({}, { seed: true });
  db.prepare("INSERT INTO users (email, password_hash) VALUES ('owner@example.test', 'secret-hash')").run();
  const res = await request(app).get('/api/site').expect(200);
  assert.deepEqual(res.body, { name: 'Test Studio', tagline: 'A tagline', email: 'hello@example.test', phone: null, location: 'Cebu',
    links: [{ platform: 'instagram', label: null, url: 'https://www.instagram.com/x' }] }); // non-https links are dropped
  assert.doesNotMatch(res.text, /owner@example|secret-hash/);
});

test('GET /api/featured lists featured photos in slideshow order', async () => {
  const { app } = makeApp({}, { seed: true });
  const list = (await request(app).get('/api/featured').expect(200)).body;
  assert.deepEqual(list.map(p => p.title), ['Reef', 'Whale shark']);
  assert.equal(list[0].lockCrop, true);
});

test('GET /api/albums lists albums with photos, in order, with count and cover', async () => {
  const { app, db } = makeApp({}, { seed: true });
  let albums = (await request(app).get('/api/albums').expect(200)).body;
  assert.deepEqual(albums.map(a => [a.title, a.year, a.count]), [['Gentle Giants', 2026, 2], ['Mountain Mornings', 2025, 1]]); // empty album hidden
  assert.equal(albums[0].cover.title, 'Whale shark', 'default cover: first photo that is not crop-locked');
  db.prepare('UPDATE albums SET cover_photo_id = 2 WHERE id = 1').run();
  albums = (await request(app).get('/api/albums').expect(200)).body;
  assert.equal(albums[0].cover.title, 'Reef', 'chosen cover');
});

test('GET /api/albums/:slug returns the album, its photos and the categories they use', async () => {
  const { app } = makeApp({}, { seed: true });
  const a = (await request(app).get('/api/albums/gentle-giants').expect(200)).body;
  assert.equal(a.title, 'Gentle Giants'); assert.equal(a.blurb, 'Sharks.');
  assert.deepEqual(a.photos.map(p => p.title), ['Whale shark', 'Reef']);
  assert.deepEqual(a.categories.map(c => c.name), ['Wildlife', 'Landscape']);
  assert.deepEqual(a.photos[1].categories, ['Wildlife', 'Landscape']);
  await request(app).get('/api/albums/empty-album').expect(404);
  await request(app).get('/api/albums/nope').expect(404);
  await request(app).get('/api/albums/Bad_Slug').expect(400);
});

test('GET /api/photos filters by category and album, and never exposes notes or file names', async () => {
  const { app } = makeApp({}, { seed: true });
  const all = (await request(app).get('/api/photos').expect(200)).body;
  assert.equal(all.length, 4);
  assert.equal('notes' in all[0], false); assert.equal('file' in all[0], false);
  assert.deepEqual((await request(app).get('/api/photos?category=landscape')).body.map(p => p.title), ['Reef', 'Ridge']);
  assert.deepEqual((await request(app).get('/api/photos?album=mountain-mornings')).body.map(p => p.title), ['Ridge']);
  await request(app).get('/api/photos?album=Not%20A%20Slug').expect(400);
  await request(app).get('/api/photos?color=red').expect(400);
});

test('GET /api/categories lists only categories with photos, with counts', async () => {
  const { app } = makeApp({}, { seed: true });
  const cats = (await request(app).get('/api/categories').expect(200)).body;
  assert.deepEqual(cats.map(c => [c.name, c.count]), [['Wildlife', 2], ['Landscape', 2]]);
  assert.deepEqual(cats.map(c => c.cover.title), ['Whale shark', 'Ridge'], 'covers are picked automatically, not the same photo twice');
});

test('GET /api/categories/:slug returns the category and its photos from every album; unknown and empty ones are 404', async () => {
  const { app } = makeApp({}, { seed: true });
  const c = (await request(app).get('/api/categories/landscape').expect(200)).body;
  assert.equal(c.name, 'Landscape'); assert.equal(c.count, 2);
  assert.deepEqual(c.photos.map(p => [p.title, p.albumSlug]), [['Reef', 'gentle-giants'], ['Ridge', 'mountain-mornings']]);
  assert.ok(!('notes' in c.photos[0]));
  await request(app).get('/api/categories/portraits').expect(404); // no photos
  await request(app).get('/api/categories/nope').expect(404);
});

test('photos carry derivative URLs without upscaling', async () => {
  const { app } = makeApp({}, { seed: true });
  const ridge = (await request(app).get('/api/photos').expect(200)).body.find(p => p.title === 'Ridge');
  assert.equal(ridge.media.src, '/media/a3-1600.jpg');
  assert.equal(ridge.media.srcset, '/media/a3-480.webp 480w, /media/a3-960.webp 960w, /media/a3-1600.webp 1600w, /media/a3-2000.webp 2000w');
});

test('empty database: list endpoints return empty arrays', async () => {
  const { app } = makeApp();
  for (const p of ['/api/categories', '/api/photos', '/api/albums', '/api/featured']) {
    assert.deepEqual((await request(app).get(p).expect(200)).body, [], p);
  }
});

test('/media serves derivatives with immutable caching and never serves uploads', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pf-'));
  try {
    mkdirSync(path.join(dir, 'media')); mkdirSync(path.join(dir, 'uploads'));
    writeFileSync(path.join(dir, 'media', 'abc-480.webp'), 'x');
    writeFileSync(path.join(dir, 'uploads', 'abc.jpg'), 'original');
    const { app } = makeApp({ DATA_DIR: dir });
    const res = await request(app).get('/media/abc-480.webp').expect(200);
    assert.match(res.headers['cache-control'], /max-age=31536000/);
    assert.match(res.headers['cache-control'], /immutable/);
    await request(app).get('/media/missing.webp').expect(404);
    for (const p of ['/uploads/abc.jpg', '/media/../uploads/abc.jpg', '/media/%2e%2e/uploads/abc.jpg', '/data/uploads/abc.jpg']) {
      await request(app).get(p).expect(404);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('About and Contact: listed and served once saved, with their photo; unknown pages are 404', async () => {
  const { app, db } = makeApp({}, { seed: true });
  assert.deepEqual((await request(app).get('/api/pages').expect(200)).body, []);
  await request(app).get('/api/pages/about').expect(404);
  db.prepare("INSERT INTO pages (slug, title, intro, body, photo_id) VALUES ('about', 'About me', 'Hi.', 'One.\n\nTwo.', 2)").run();
  db.prepare("INSERT INTO pages (slug, title) VALUES ('contact', 'Get in touch')").run();
  assert.deepEqual((await request(app).get('/api/pages').expect(200)).body, [{ slug: 'about', title: 'About me' }, { slug: 'contact', title: 'Get in touch' }]);
  const about = (await request(app).get('/api/pages/about').expect(200)).body;
  assert.equal(about.body, 'One.\n\nTwo.');
  assert.equal(about.photo.title, 'Reef'); assert.equal('notes' in about.photo, false);
  await request(app).get('/api/pages/blog').expect(404);
  db.prepare('DELETE FROM photos WHERE id = 2').run();
  assert.equal((await request(app).get('/api/pages/about')).body.photo, null, 'deleting the photo leaves the page without one');
});
