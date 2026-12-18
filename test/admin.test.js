import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import exifr from 'exifr';
import { makeApp } from './helpers.js';
import { setAdmin } from '../server/auth.js';
import { listMigrations } from '../server/db.js';

const EMAIL = 'owner@example.test', PASSWORD = 'correct horse battery';
const GPS = { IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '14/1 35/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '120/1 58/1 0/1' } };

function jpeg(width, height, extra = {}) {
  return sharp({ create: { width, height, channels: 3, background: '#7a5230' } }).jpeg()
    .withExif({ IFD0: { Make: 'SONY', Model: 'ILCE-1' }, IFD2: { FNumber: '63/10', ExposureTime: '1/1600', ISOSpeedRatings: '1250', FocalLength: '600/1', LensModel: 'FE 200-600mm', DateTimeOriginal: '2025:03:04 06:12:00' }, ...GPS, ...extra })
    .toBuffer();
}
const png = (w, h) => sharp({ create: { width: w, height: h, channels: 4, background: { r: 10, g: 80, b: 120, alpha: 0.5 } } }).png().toBuffer();

async function setup({ seed = true } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'pf-admin-'));
  const ctx = makeApp({ DATA_DIR: dir }, { seed });
  await setAdmin(ctx.db, EMAIL, PASSWORD);
  const agent = request.agent(ctx.app);
  const res = await agent.post('/api/admin/login').send({ email: EMAIL, password: PASSWORD }).expect(200);
  return { ...ctx, dir, agent, token: res.body.csrfToken, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
const catId = (db, name) => db.prepare('SELECT id FROM categories WHERE name = ?').pluck().get(name);

describe('auth', () => {
  test('admin routes need a session', async () => {
    const { app, db } = makeApp();
    await setAdmin(db, EMAIL, PASSWORD);
    const res = await request(app).get('/api/admin/photos').expect(401);
    assert.match(res.body.error, /Sign in/);
    assert.deepEqual((await request(app).get('/api/admin/me').expect(200)).body, { authenticated: false });
  });

  test('login sets a hardened cookie, /me returns the CSRF token, logout ends the session', async () => {
    const { app, db } = makeApp();
    await setAdmin(db, EMAIL, PASSWORD);
    const agent = request.agent(app);
    const res = await agent.post('/api/admin/login').send({ email: 'Owner@Example.test ', password: PASSWORD }).expect(200);
    const cookie = res.headers['set-cookie'].join(';');
    assert.match(cookie, /pf\.sid=/); assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/);
    assert.doesNotMatch(res.text, /argon2|password/i);
    const me = (await agent.get('/api/admin/me').expect(200)).body;
    assert.equal(me.authenticated, true);
    assert.equal(me.csrfToken, res.body.csrfToken);
    await agent.post('/api/admin/logout').expect(403); // no CSRF header
    await agent.post('/api/admin/logout').set('X-CSRF-Token', me.csrfToken).expect(204);
    await agent.get('/api/admin/photos').expect(401);
  });

  test('cookie is Secure in production behind the proxy', async () => {
    const { app, db } = makeApp({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(40) });
    await setAdmin(db, EMAIL, PASSWORD);
    const res = await request(app).post('/api/admin/login').set('X-Forwarded-Proto', 'https').send({ email: EMAIL, password: PASSWORD }).expect(200);
    assert.match(res.headers['set-cookie'].join(';'), /Secure/);
  });

  test('wrong password, unknown admin and bad bodies are refused with the same message', async () => {
    const { app, db } = makeApp();
    const none = await request(app).post('/api/admin/login').send({ email: EMAIL, password: PASSWORD }).expect(401);
    await setAdmin(db, EMAIL, PASSWORD);
    const t0 = Date.now();
    const wrong = await request(app).post('/api/admin/login').send({ email: EMAIL, password: 'nope' }).expect(401);
    assert.ok(Date.now() - t0 >= 380, 'failure is delayed');
    assert.equal(none.body.error, wrong.body.error);
    await request(app).post('/api/admin/login').send({ email: EMAIL }).expect(400);
    await request(app).post('/api/admin/login').type('form').send('email=a&password=b').expect(400);
  });

  test('login is rate limited after 5 failures', async () => {
    const { app, db } = makeApp();
    await setAdmin(db, EMAIL, PASSWORD);
    for (let i = 0; i < 5; i++) await request(app).post('/api/admin/login').send({ email: EMAIL, password: 'bad' + i }).expect(401);
    const res = await request(app).post('/api/admin/login').send({ email: EMAIL, password: PASSWORD }).expect(429);
    assert.match(res.body.error, /Too many/);
  });

  test('state-changing admin requests need the CSRF token', async () => {
    const s = await setup();
    try {
      await s.agent.post('/api/admin/categories').send({ name: 'Birding' }).expect(403);
      await s.agent.post('/api/admin/categories').set('X-CSRF-Token', 'wrong').send({ name: 'Birding' }).expect(403);
      await s.agent.post('/api/admin/categories').set('X-CSRF-Token', s.token).send({ name: 'Birding' }).expect(201);
    } finally { s.cleanup(); }
  });

  test('setAdmin rejects weak passwords and bad emails, and changing credentials signs everyone out', async () => {
    const s = await setup();
    try {
      await assert.rejects(setAdmin(s.db, EMAIL, 'short'), /at least 12/);
      await assert.rejects(setAdmin(s.db, 'not-an-email', PASSWORD));
      await setAdmin(s.db, EMAIL, 'another long password');
      await s.agent.get('/api/admin/photos').expect(401);
    } finally { s.cleanup(); }
  });
});

describe('uploads (phase 3 acceptance)', () => {
  let s, created;
  before(async () => {
    s = await setup();
    const res = await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token)
      .field('categoryIds[]', String(catId(s.db, 'Wildlife')))
      .field('newCategories[]', 'Birding')
      .field('titles[]', 'Wide heron').field('titles[]', '').field('titles[]', 'Square')
      .attach('files', await jpeg(3000, 2000), 'IMG_0001.JPG')
      .attach('files', await jpeg(1200, 1800), 'tall-frame_02.jpg')
      .attach('files', await png(800, 800), 'square.png')
      .expect(201);
    created = res.body.photos;
  });
  after(() => s.cleanup());

  test('3 photos with 2 categories each appear under both category tabs', async () => {
    assert.equal(created.length, 3);
    for (const p of created) assert.deepEqual(p.categories, ['Wildlife', 'Birding']);
    const birding = (await request(s.app).get('/api/photos?category=birding').expect(200)).body.map(p => p.id);
    const wildlife = (await request(s.app).get('/api/photos?category=wildlife').expect(200)).body.map(p => p.id);
    for (const p of created) { assert.ok(birding.includes(p.id)); assert.ok(wildlife.includes(p.id)); }
    const cats = (await request(s.app).get('/api/categories').expect(200)).body;
    assert.equal(cats.find(c => c.name === 'Birding').count, 3);
  });

  test('titles come from the form, or from the file name when blank', () => {
    assert.deepEqual(created.map(p => p.title), ['Wide heron', 'tall frame 02', 'Square']);
  });

  test('original aspect ratios are intact in the row and in every derivative', async () => {
    const expected = [[3000, 2000], [1200, 1800], [800, 800]];
    for (const [i, p] of created.entries()) {
      const [w, h] = expected[i];
      assert.equal(p.width, w); assert.equal(p.height, h);
      assert.equal(p.aspectRatio, +(w / h).toFixed(4));
      for (const { url, w: dw } of p.media.widths) {
        const m = await sharp(path.join(s.dir, 'media', path.basename(url))).metadata();
        assert.equal(m.width, dw);
        assert.ok(Math.abs(m.width / m.height - w / h) < 0.01, `${url} keeps ratio`);
        assert.ok(dw <= w, 'never upscaled');
      }
    }
    assert.deepEqual(created[2].media.widths.map(x => x.w), [480, 800]);
    assert.deepEqual(created[0].media.widths.map(x => x.w), [480, 960, 1600, 2400]);
  });

  test('GPS and other EXIF are absent from every served file, but camera data is kept in the row', async () => {
    const files = readdirSync(path.join(s.dir, 'media'));
    assert.equal(files.length, 4 + 1 + 3 + 1 + 2 + 1);
    for (const f of files) {
      const res = await request(s.app).get('/media/' + f).expect(200);
      const m = await sharp(res.body).metadata();
      assert.equal(m.exif, undefined, f + ' has no EXIF');
      assert.equal(await exifr.gps(res.body).catch(() => undefined), undefined, f + ' has no GPS');
    }
    const p = created[0];
    assert.deepEqual(p.exif, { camera: 'SONY ILCE-1', lens: 'FE 200-600mm', focal: 600, aperture: 6.3, shutter: '1/1600', iso: 1250 });
    assert.equal(p.year, 2025);
    assert.doesNotMatch(JSON.stringify(created), /latitude|GPS/i);
  });

  test('originals are stored privately and never served', async () => {
    const originals = readdirSync(path.join(s.dir, 'uploads'));
    assert.equal(originals.length, 3);
    assert.ok((await exifr.gps(path.join(s.dir, 'uploads', created[0].file))).latitude > 14, 'original kept intact');
    for (const f of originals) {
      await request(s.app).get('/media/' + f).expect(404);
      await request(s.app).get('/uploads/' + f).expect(404);
    }
    assert.equal(readdirSync(path.join(s.dir, 'tmp')).length, 0, 'temp files cleaned up');
  });

  test('public API never exposes the stored file name or notes', async () => {
    const pub = (await request(s.app).get('/api/photos?category=birding').expect(200)).body[0];
    assert.equal('file' in pub, false); assert.equal('notes' in pub, false);
  });
});

describe('upload rejections', () => {
  test('rejects non-images by content, not by name, and leaves nothing behind', async () => {
    const s = await setup();
    try {
      const res = await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('categoryIds[]', String(catId(s.db, 'Wildlife')))
        .attach('files', await jpeg(400, 300), 'ok.jpg')
        .attach('files', Buffer.from('<?php echo "hi"; ?>'.repeat(10)), 'evil.jpg').expect(415);
      assert.match(res.body.error, /JPEG, PNG, WebP, AVIF and HEIC/);
      for (const d of ['uploads', 'media', 'tmp']) { const p = path.join(s.dir, d); if (existsSync(p)) assert.deepEqual(readdirSync(p), [], d); }
      assert.equal(s.db.prepare("SELECT COUNT(*) FROM photos WHERE file != ''").pluck().get(), 0);
    } finally { s.cleanup(); }
  });

  test('requires a category, a known category id and at least one file', async () => {
    const s = await setup();
    try {
      const img = await jpeg(400, 300);
      await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).attach('files', img, 'a.jpg').expect(400);
      await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('categoryIds[]', '9999').attach('files', img, 'a.jpg').expect(400);
      await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('categoryIds[]', '1').expect(400);
      await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('categoryIds[]', '1').attach('other', img, 'a.jpg').expect(400);
    } finally { s.cleanup(); }
  });

  test('rejects files over 25 MB', async () => {
    const s = await setup();
    try {
      const big = Buffer.alloc(25 * 1024 * 1024 + 10, 0xff);
      const res = await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('categoryIds[]', '1').attach('files', big, 'big.jpg').expect(413);
      assert.match(res.body.error, /25 MB/);
    } finally { s.cleanup(); }
  });

  test('applies the camera orientation to width and height', async () => {
    const s = await setup();
    try {
      const rotated = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#333' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
      const p = (await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('categoryIds[]', '1').attach('files', rotated, 'r.jpg').expect(201)).body.photos[0];
      assert.equal(p.width, 200); assert.equal(p.height, 300);
      const m = await sharp(path.join(s.dir, 'media', path.basename(p.media.large))).metadata();
      assert.equal(m.width, 200); assert.equal(m.height, 300);
    } finally { s.cleanup(); }
  });
});

describe('photo edit and delete', () => {
  test('PATCH updates fields and categories; validation errors are 400; unknown ids are 404', async () => {
    const s = await setup();
    try {
      const pid = s.db.prepare("SELECT id FROM photos WHERE title = 'Fox in snow-melt'").pluck().get();
      const res = await s.agent.patch('/api/admin/photos/' + pid).set('X-CSRF-Token', s.token)
        .send({ title: 'Fox, melt', alt: 'A red fox on grey snow', categoryIds: [catId(s.db, 'Wildlife'), catId(s.db, 'Landscape')], lockCrop: true, hero: true, tags: ['fox', 'fox', 'winter'], exif: { iso: 800, wb: '' }, seriesId: null }).expect(200);
      assert.equal(res.body.title, 'Fox, melt');
      assert.deepEqual(res.body.categories, ['Wildlife', 'Landscape']);
      assert.equal(res.body.lockCrop, true);
      assert.deepEqual(res.body.tags, ['fox', 'winter']);
      assert.deepEqual(res.body.exif, { iso: 800 });
      assert.equal(res.body.seriesId, null);
      const l = (await request(s.app).get('/api/photos?category=landscape')).body.map(p => p.id);
      assert.ok(l.includes(pid));
      for (const bad of [{ categoryIds: [] }, { categoryIds: [999] }, { title: '' }, { color: 'red' }, { lockCrop: 'yes' }, { seriesId: 999 }, { year: 1500 }]) {
        await s.agent.patch('/api/admin/photos/' + pid).set('X-CSRF-Token', s.token).send(bad).expect(400);
      }
      await s.agent.patch('/api/admin/photos/99999').set('X-CSRF-Token', s.token).send({ title: 'x' }).expect(404);
      await s.agent.patch('/api/admin/photos/abc').set('X-CSRF-Token', s.token).send({ title: 'x' }).expect(400);
    } finally { s.cleanup(); }
  });

  test('DELETE removes the row, its category links and every file', async () => {
    const s = await setup();
    try {
      const p = (await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('categoryIds[]', '1').attach('files', await jpeg(2000, 1000), 'a.jpg').expect(201)).body.photos[0];
      assert.equal(readdirSync(path.join(s.dir, 'media')).length, 5);
      await s.agent.delete('/api/admin/photos/' + p.id).set('X-CSRF-Token', s.token).expect(204);
      assert.deepEqual(readdirSync(path.join(s.dir, 'media')), []);
      assert.deepEqual(readdirSync(path.join(s.dir, 'uploads')), []);
      assert.equal(s.db.prepare('SELECT COUNT(*) FROM photo_categories WHERE photo_id = ?').pluck().get(p.id), 0);
      await s.agent.delete('/api/admin/photos/' + p.id).set('X-CSRF-Token', s.token).expect(404);
    } finally { s.cleanup(); }
  });

  test('reorder sets sort order and rejects unknown ids', async () => {
    const s = await setup();
    try {
      const ids = s.db.prepare('SELECT id FROM photos ORDER BY sort_order').pluck().all().reverse();
      await s.agent.post('/api/admin/photos/reorder').set('X-CSRF-Token', s.token).send({ ids }).expect(204);
      assert.deepEqual((await request(s.app).get('/api/photos')).body.map(p => p.id), ids);
      await s.agent.post('/api/admin/photos/reorder').set('X-CSRF-Token', s.token).send({ ids: [99999] }).expect(400);
      await s.agent.post('/api/admin/photos/reorder').set('X-CSRF-Token', s.token).send({ ids: [ids[0], ids[0]] }).expect(400);
    } finally { s.cleanup(); }
  });

  test('admin photo list includes notes and the stored file', async () => {
    const s = await setup();
    try {
      const list = (await s.agent.get('/api/admin/photos').expect(200)).body;
      assert.ok(list[0].notes.length > 0);
      assert.equal('file' in list[0], true);
    } finally { s.cleanup(); }
  });
});

describe('categories, series, gear, site, export', () => {
  test('categories: create, rename, reorder, refuse duplicates and deleting non-empty ones', async () => {
    const s = await setup();
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const c = (await T(s.agent.post('/api/admin/categories')).send({ name: 'Street' }).expect(201)).body;
      assert.equal(c.slug, 'street');
      await T(s.agent.post('/api/admin/categories')).send({ name: 'street' }).expect(409);
      await T(s.agent.post('/api/admin/categories')).send({ name: '' }).expect(400);
      const all = (await s.agent.get('/api/admin/categories').expect(200)).body;
      assert.equal(all.find(x => x.name === 'Street').count, 0); // admin sees empty categories
      assert.ok(!(await request(s.app).get('/api/categories')).body.some(x => x.name === 'Street')); // public does not
      const renamed = (await T(s.agent.patch('/api/admin/categories/' + c.id)).send({ name: 'Street & City' }).expect(200)).body;
      assert.equal(renamed.slug, 'street-and-city');
      await T(s.agent.patch('/api/admin/categories/' + c.id)).send({ name: 'Wildlife' }).expect(409);
      await T(s.agent.delete('/api/admin/categories/' + catId(s.db, 'Wildlife'))).expect(409);
      await T(s.agent.post('/api/admin/categories/reorder')).send({ ids: [c.id] }).expect(204);
      await T(s.agent.delete('/api/admin/categories/' + c.id)).expect(204);
      await T(s.agent.delete('/api/admin/categories/' + c.id)).expect(404);
    } finally { s.cleanup(); }
  });

  test('series: CRUD; deleting a series keeps its photos', async () => {
    const s = await setup();
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const ser = (await T(s.agent.post('/api/admin/series')).send({ title: 'Night Market', year: 2026, blurb: 'Placeholder' }).expect(201)).body;
      assert.equal(ser.slug, 'night-market');
      await T(s.agent.post('/api/admin/series')).send({ title: '' }).expect(400);
      const up = (await T(s.agent.patch('/api/admin/series/' + ser.id)).send({ blurb: '' }).expect(200)).body;
      assert.equal(up.blurb, null);
      const estuary = s.db.prepare("SELECT id FROM series WHERE slug = 'estuary-hours'").pluck().get();
      const before = s.db.prepare('SELECT COUNT(*) FROM photos').pluck().get();
      await T(s.agent.delete('/api/admin/series/' + estuary)).expect(204);
      assert.equal(s.db.prepare('SELECT COUNT(*) FROM photos').pluck().get(), before);
      assert.equal(s.db.prepare('SELECT COUNT(*) FROM photos WHERE series_id = ?').pluck().get(estuary), 0);
    } finally { s.cleanup(); }
  });

  test('gear: CRUD with flattened data; bad kind is rejected', async () => {
    const s = await setup();
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const g = (await T(s.agent.post('/api/admin/gear')).send({ kind: 'lens', name: 'Placeholder 50mm', data: { mount: 'E', fMin: 50, fMax: 50, oss: false, tc: [] } }).expect(201)).body;
      assert.equal(g.fMin, 50); assert.equal(g.kind, 'lens');
      const up = (await T(s.agent.patch('/api/admin/gear/' + g.id)).send({ name: 'Placeholder 50mm f/1.8' }).expect(200)).body;
      assert.equal(up.mount, 'E');
      await T(s.agent.post('/api/admin/gear')).send({ kind: 'drone', name: 'x' }).expect(400);
      await T(s.agent.post('/api/admin/gear')).send({ kind: 'lens', name: 'x', data: { 'bad key': 1 } }).expect(400);
      await T(s.agent.delete('/api/admin/gear/' + g.id)).expect(204);
    } finally { s.cleanup(); }
  });

  test('site: PUT validates and saves; public API reflects it', async () => {
    const s = await setup({ seed: false });
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const site = { name: 'Apsungahid Stories', tagline: '', email: 'hello@example.test', location: '', social: { instagram: 'https://www.instagram.com/apsungahid', facebook: '', facebookShare: null },
        currency: 'php', depositPct: 30, rushPct: 25, turnaroundDays: 10,
        rates: [{ key: 'portrait', label: 'Portrait session', base: 5000, baseHours: 2, baseImages: 20, hour: 1500, image: 200, note: '' }],
        usage: [{ key: 'personal', label: 'Personal use', mult: 1 }], travel: [{ key: 'local', label: 'Local', fee: 0 }] };
      const saved = (await T(s.agent.put('/api/admin/site')).send(site).expect(200)).body;
      assert.equal(saved.currency, 'PHP');
      assert.equal(saved.tagline, null);
      assert.equal((await request(s.app).get('/api/site')).body.rates[0].base, 5000);
      for (const bad of [{ ...site, currency: 'Peso' }, { ...site, social: { instagram: 'http://insecure.example' } }, { ...site, rates: [] },
        { ...site, rates: [site.rates[0], site.rates[0]] }, { ...site, depositPct: 150 }, { ...site, email: 'nope' }, { ...site, extra: 1 }]) {
        await T(s.agent.put('/api/admin/site')).send(bad).expect(400);
      }
    } finally { s.cleanup(); }
  });

  test('export includes content but never credentials or sessions', async () => {
    const s = await setup();
    try {
      const res = await s.agent.get('/api/admin/export').expect(200);
      assert.match(res.headers['content-disposition'], /attachment; filename="portfolio-export-/);
      assert.equal(res.body.photos.length, 16);
      assert.equal(res.body.schemaVersion, listMigrations().at(-1).version);
      assert.doesNotMatch(res.text, /argon2|password_hash|pf\.sid|"sess"/);
      await request(s.app).get('/api/admin/export').expect(401);
    } finally { s.cleanup(); }
  });
});
