import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { makeApp } from './helpers.js';
import { SAMPLE } from '../public/js/seed.js';

test('GET /api/site is null before setup', async () => {
  const { app } = makeApp();
  const res = await request(app).get('/api/site').expect(200);
  assert.equal(res.body, null);
});

test('GET /api/site returns public settings and nothing from the admin table', async () => {
  const { app, db } = makeApp({}, { seed: true });
  db.prepare("INSERT INTO admin (id, email, password_hash) VALUES (1, 'owner@private.test', '$argon2id$secret')").run();
  const res = await request(app).get('/api/site').expect(200);
  assert.equal(res.body.name, 'Apsungahid Stories');
  assert.equal(res.body.currency, 'USD');
  assert.equal(res.body.rates.length, SAMPLE.site.rates.length);
  assert.equal(res.body.social.instagram, 'https://www.instagram.com/apsungahid');
  assert.doesNotMatch(JSON.stringify(res.body), /owner@private|argon2|password/);
  assert.equal(res.headers['cache-control'], 'no-cache');
});

test('GET /api/site drops social links that are not https', async () => {
  const { app, db } = makeApp({}, { seed: true });
  db.prepare("UPDATE site SET instagram = 'javascript:alert(1)', facebook = 'http://facebook.com/x'").run();
  const res = await request(app).get('/api/site').expect(200);
  assert.equal(res.body.social.instagram, null);
  assert.equal(res.body.social.facebook, null);
});

test('GET /api/categories lists only categories with photos, in order, with counts and a lead photo', async () => {
  const { app, db } = makeApp({}, { seed: true });
  db.prepare("INSERT INTO categories (name, slug, sort_order) VALUES ('Weddings', 'weddings', 99)").run();
  const res = await request(app).get('/api/categories').expect(200);
  assert.deepEqual(res.body.map(c => c.name), ['Wildlife', 'Portraits', 'Editorial', 'Commercial', 'Landscape']);
  const wild = res.body[0];
  const expected = SAMPLE.photos.filter(p => (p.categories || [p.category]).includes('Wildlife')).length;
  assert.equal(wild.count, expected);
  assert.equal(wild.slug, 'wildlife');
  // Lead photo prefers a frame that is not crop-locked.
  const lead = db.prepare('SELECT lock_crop FROM photos WHERE id = ?').get(wild.leadPhotoId);
  assert.equal(lead.lock_crop, 0);
});

test('GET /api/photos returns every photo with categories, EXIF and no private notes', async () => {
  const { app } = makeApp({}, { seed: true });
  const res = await request(app).get('/api/photos').expect(200);
  assert.equal(res.body.length, SAMPLE.photos.length);
  const heron = res.body.find(p => p.title === 'Heron at first light');
  assert.deepEqual(heron.categories, ['Wildlife', 'Landscape']);
  assert.equal(heron.lockCrop, true);
  assert.equal(heron.aspectRatio, 1.5);
  assert.equal(heron.width / heron.height, 1.5);
  assert.equal(heron.exif.camera, 'Sony α1');
  assert.equal(heron.seriesSlug, 'estuary-hours');
  assert.equal(heron.media, null); // placeholder, no file
  assert.equal(heron.art.kind, 'mist');
  assert.equal('notes' in heron, false);
});

test('GET /api/photos?category= includes photos that are in several categories', async () => {
  const { app } = makeApp({}, { seed: true });
  const land = (await request(app).get('/api/photos?category=landscape').expect(200)).body;
  assert.deepEqual(land.map(p => p.title).sort(), ['Herd on the ridge', 'Heron at first light']);
  const wild = (await request(app).get('/api/photos?category=wildlife').expect(200)).body;
  assert.ok(wild.some(p => p.title === 'Heron at first light'));
  assert.deepEqual((await request(app).get('/api/photos?category=nothing-here').expect(200)).body, []);
});

test('GET /api/photos filters by series and tag', async () => {
  const { app } = makeApp({}, { seed: true });
  const ser = (await request(app).get('/api/photos?series=still-life-edged').expect(200)).body;
  assert.equal(ser.length, SAMPLE.photos.filter(p => p.series === 's-still').length);
  const tag = (await request(app).get('/api/photos?tag=gobo').expect(200)).body;
  assert.deepEqual(tag.map(p => p.title), ['Gobo study no. 3']);
  const both = (await request(app).get('/api/photos?category=wildlife&tag=flight').expect(200)).body;
  assert.deepEqual(both.map(p => p.title), ['Osprey, stooping', 'Kestrel, hovering']);
});

test('GET /api/photos rejects bad query parameters', async () => {
  const { app } = makeApp({}, { seed: true });
  for (const qs of ['category=Not%20A%20Slug', 'category=a&category=b', 'colour=red', 'tag=' + 'x'.repeat(41), "series=x'%20OR%201=1"]) {
    const res = await request(app).get('/api/photos?' + qs).expect(400);
    assert.equal(typeof res.body.error, 'string', qs);
  }
});

test('GET /api/photos gives derivative URLs for uploaded files, without upscaling', async () => {
  const { app, db } = makeApp({}, { seed: true });
  db.prepare("UPDATE photos SET file = 'abc123.jpg', width = 2000, height = 1000, aspect_ratio = 2 WHERE title = 'Fox in snow-melt'").run();
  const fox = (await request(app).get('/api/photos').expect(200)).body.find(p => p.title === 'Fox in snow-melt');
  assert.equal(fox.media.src, '/media/abc123-1600.jpg');
  assert.equal(fox.media.large, '/media/abc123-2000.webp');
  assert.equal(fox.media.srcset, '/media/abc123-480.webp 480w, /media/abc123-960.webp 960w, /media/abc123-1600.webp 1600w, /media/abc123-2000.webp 2000w');
  assert.equal(fox.art, null);
});

test('GET /api/series and /api/gear return seeded rows', async () => {
  const { app } = makeApp({}, { seed: true });
  const series = (await request(app).get('/api/series').expect(200)).body;
  assert.deepEqual(series.map(s => s.title), SAMPLE.series.map(s => s.title));
  const gear = (await request(app).get('/api/gear').expect(200)).body;
  assert.equal(gear.length, SAMPLE.gear.length);
  const a1 = gear.find(g => g.name === 'Sony α1');
  assert.equal(a1.kind, 'body');
  assert.equal(a1.ibis, true);
  assert.equal(gear.filter(g => g.kind === 'teleconverter').length, 2);
});

test('empty database: list endpoints return empty arrays', async () => {
  const { app } = makeApp();
  for (const p of ['/api/categories', '/api/photos', '/api/series', '/api/gear']) {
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
