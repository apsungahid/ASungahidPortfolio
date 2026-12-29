import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import exifr from 'exifr';
import { makeApp } from './helpers.js';
import { saveUser } from '../server/auth.js';
import { listMigrations } from '../server/db.js';
import { rebuildMedia } from '../server/rebuild-media.js';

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
  await saveUser(ctx.db, EMAIL, PASSWORD);
  const agent = request.agent(ctx.app);
  const res = await agent.post('/api/admin/login').send({ email: EMAIL, password: PASSWORD }).expect(200);
  return { ...ctx, dir, agent, token: res.body.csrfToken, cleanup: () => { sharp.cache(false); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } }; // Windows: sharp may still hold a file briefly
}
const catId = (db, name) => db.prepare('SELECT id FROM categories WHERE name = ?').pluck().get(name);

describe('auth', () => {
  test('admin routes need a session', async () => {
    const { app, db } = makeApp();
    await saveUser(db, EMAIL, PASSWORD);
    const res = await request(app).get('/api/admin/photos').expect(401);
    assert.match(res.body.error, /Sign in/);
    assert.deepEqual((await request(app).get('/api/admin/me').expect(200)).body, { authenticated: false });
  });

  test('login sets a hardened cookie, /me returns the CSRF token, logout ends the session', async () => {
    const { app, db } = makeApp();
    await saveUser(db, EMAIL, PASSWORD);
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
    await saveUser(db, EMAIL, PASSWORD);
    const res = await request(app).post('/api/admin/login').set('X-Forwarded-Proto', 'https').send({ email: EMAIL, password: PASSWORD }).expect(200);
    assert.match(res.headers['set-cookie'].join(';'), /Secure/);
  });

  test('wrong password, unknown admin and bad bodies are refused with the same message', async () => {
    const { app, db } = makeApp();
    const none = await request(app).post('/api/admin/login').send({ email: EMAIL, password: PASSWORD }).expect(401);
    await saveUser(db, EMAIL, PASSWORD);
    const t0 = Date.now();
    const wrong = await request(app).post('/api/admin/login').send({ email: EMAIL, password: 'nope' }).expect(401);
    assert.ok(Date.now() - t0 >= 380, 'failure is delayed');
    assert.equal(none.body.error, wrong.body.error);
    await request(app).post('/api/admin/login').send({ email: EMAIL }).expect(400);
    await request(app).post('/api/admin/login').type('form').send('email=a&password=b').expect(400);
  });

  test('login is rate limited after 5 failures', async () => {
    const { app, db } = makeApp();
    await saveUser(db, EMAIL, PASSWORD);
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

  test('a second account can sign in; a deleted account is signed out', async () => {
    const s = await setup();
    try {
      await saveUser(s.db, 'Helper@Example.test', 'another long password');
      assert.equal(s.db.prepare('SELECT COUNT(*) FROM users').pluck().get(), 2);
      const b = request.agent(s.app);
      const res = await b.post('/api/admin/login').send({ email: 'helper@example.test', password: 'another long password' }).expect(200);
      assert.equal(res.body.email, 'helper@example.test');
      await b.get('/api/admin/photos').expect(200);
      await s.agent.get('/api/admin/photos').expect(200); // the first account stays signed in
      await b.post('/api/admin/login').send({ email: EMAIL, password: 'another long password' }).expect(401);
      s.db.prepare("DELETE FROM users WHERE email = 'helper@example.test'").run();
      await b.get('/api/admin/photos').expect(401);
      assert.ok(s.db.prepare('SELECT last_login_at FROM users WHERE email = ?').pluck().get(EMAIL));
    } finally { s.cleanup(); }
  });

  test('saveUser rejects weak passwords and bad emails, and changing a password signs that account out', async () => {
    const s = await setup();
    try {
      await assert.rejects(saveUser(s.db, EMAIL, 'short'), /at least 12/);
      await assert.rejects(saveUser(s.db, 'not-an-email', PASSWORD));
      await saveUser(s.db, EMAIL, 'another long password');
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
    assert.deepEqual(created[0].media.widths.map(x => x.w), [480, 960, 1600, 2048]);
    assert.deepEqual(created[1].media.widths.map(x => x.w), [480, 960, 1200]);
  });

  test('served copies are web-sized and carry the watermark at the bottom left', async () => {
    const file = path.join(s.dir, 'media', path.basename(created[0].media.large));
    const m = await sharp(file).metadata();
    assert.ok(Math.max(m.width, m.height) <= 2048);
    // The test photo is one flat brown: white watermark pixels appear only in the bottom-left corner.
    const corner = async (left, top) => Math.max(...await sharp(file).extract({ left, top, width: 500, height: 70 }).raw().toBuffer());
    assert.ok(await corner(0, m.height - 70) > 200, 'watermark at the bottom left');
    const elsewhere = await corner(m.width - 500, 0);
    assert.ok(elsewhere < 140, 'nothing elsewhere: ' + elsewhere);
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
    // The file's GPS is kept privately as a suggestion for the admin, never shown to visitors.
    assert.deepEqual(p.gps, { lat: 14.583333, lng: 120.966667 });
    assert.equal(p.lat, null);
    const pub = (await request(s.app).get('/api/photos').expect(200)).body.find(x => x.id === p.id);
    assert.equal(pub.geo, null);
    assert.doesNotMatch(JSON.stringify(pub), /gps|latitude|14\.58/i);
  });

  test('a chosen location is exact in the admin, rounded to about 1 km for visitors; both halves are required', async () => {
    const p = created[0];
    const res = await s.agent.patch('/api/admin/photos/' + p.id).set('X-CSRF-Token', s.token).send({ lat: 9.4632711, lng: 123.3801234, location: 'Oslob, Cebu' }).expect(200);
    assert.equal(res.body.lat, 9.4632711);
    const pub = (await request(s.app).get('/api/photos').expect(200)).body.find(x => x.id === p.id);
    assert.deepEqual(pub.geo, { lat: 9.46, lng: 123.38 });
    assert.doesNotMatch(JSON.stringify(pub), /9\.4632/);
    await s.agent.patch('/api/admin/photos/' + p.id).set('X-CSRF-Token', s.token).send({ lat: 9.4 }).expect(400);
    await s.agent.patch('/api/admin/photos/' + p.id).set('X-CSRF-Token', s.token).send({ lat: 91, lng: 0 }).expect(400);
    await s.agent.patch('/api/admin/photos/' + p.id).set('X-CSRF-Token', s.token).send({ lat: null, lng: null }).expect(200);
    assert.equal((await request(s.app).get('/api/photos').expect(200)).body.find(x => x.id === p.id).geo, null);
  });

  test('rebuild-media makes the copies again under new names and removes the old ones', async () => {
    const before = readdirSync(path.join(s.dir, 'media'));
    const r = await rebuildMedia(s.db, { uploadsDir: path.join(s.dir, 'uploads'), mediaDir: path.join(s.dir, 'media') });
    assert.equal(r.done, 3);
    assert.ok(r.failed.every(x => /^a\d\.jpg: /.test(x)), 'only the test fixture rows, which have no original file, fail');
    assert.equal(r.watermark, '© Test Studio');
    const p = (await s.agent.get('/api/admin/photos').expect(200)).body.find(x => x.id === created[0].id);
    assert.match(p.media.large, /-r1-2048\.webp$/);
    const after = readdirSync(path.join(s.dir, 'media'));
    assert.equal(after.length, before.length);
    assert.ok(after.every(f => /-r1-/.test(f)), 'old copies removed');
    created = (await s.agent.get('/api/admin/photos').expect(200)).body.filter(x => created.some(c => c.id === x.id))
      .sort((a, b) => created.findIndex(c => c.id === a.id) - created.findIndex(c => c.id === b.id));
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
      assert.equal(s.db.prepare('SELECT COUNT(*) FROM photos').pluck().get(), 4, 'no new rows');
    } finally { s.cleanup(); }
  });

  test('categories are optional; unknown categories or albums and missing files are refused', async () => {
    const s = await setup();
    try {
      const img = await jpeg(400, 300);
      const p = (await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('albumId', '1').attach('files', img, 'a.jpg').expect(201)).body.photos[0];
      assert.deepEqual(p.categories, []); assert.equal(p.albumSlug, 'gentle-giants');
      await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('categoryIds[]', '9999').attach('files', img, 'a.jpg').expect(400);
      await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).field('albumId', '9999').attach('files', img, 'a.jpg').expect(400);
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
      const pid = 3;
      const res = await s.agent.patch('/api/admin/photos/' + pid).set('X-CSRF-Token', s.token)
        .send({ title: 'Fox, melt', alt: 'A red fox on grey snow', categoryIds: [catId(s.db, 'Wildlife'), catId(s.db, 'Landscape')], lockCrop: true, featured: true, tags: ['fox', 'fox', 'winter'], exif: { iso: 800, wb: '' }, albumId: null }).expect(200);
      assert.equal(res.body.title, 'Fox, melt');
      assert.deepEqual(res.body.categories, ['Wildlife', 'Landscape']);
      assert.equal(res.body.lockCrop, true);
      assert.deepEqual(res.body.tags, ['fox', 'winter']);
      assert.deepEqual(res.body.exif, { iso: 800 });
      assert.equal(res.body.albumId, null);
      assert.equal(res.body.featured, true);
      assert.equal(res.body.featuredOrder, 2, 'newly featured photos go to the end of the slideshow');
      const l = (await request(s.app).get('/api/photos?category=landscape')).body.map(p => p.id);
      assert.ok(l.includes(pid));
      for (const bad of [{ categoryIds: [999] }, { title: '' }, { color: 'red' }, { lockCrop: 'yes' }, { albumId: 999 }, { year: 1500 }, { hero: true }]) {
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
      assert.equal(list[0].notes, 'private note');
      assert.equal('file' in list[0], true);
    } finally { s.cleanup(); }
  });
});

describe('categories, albums, featured, site, export', () => {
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

  test('category cover: chosen from its photos, automatic again when cleared or when the photo leaves the category', async () => {
    const s = await setup();
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const patch = body => T(s.agent.patch('/api/admin/categories/2')).send(body);
      const c = (await patch({ coverPhotoId: 2 }).expect(200)).body;
      assert.equal(c.cover.title, 'Reef'); assert.equal(c.coverPhotoId, 2); assert.equal(c.name, 'Landscape');
      await patch({ coverPhotoId: 1 }).expect(400); // not in this category
      assert.equal((await patch({ name: 'Land' }).expect(200)).body.coverPhotoId, 2, 'renaming keeps the cover');
      await T(s.agent.patch('/api/admin/photos/2')).send({ categoryIds: [1] }).expect(200);
      const after = (await request(s.app).get('/api/categories/land').expect(200)).body;
      assert.equal(after.coverPhotoId, null); assert.equal(after.cover.title, 'Ridge');
      assert.equal((await patch({ coverPhotoId: null }).expect(200)).body.coverPhotoId, null);
    } finally { s.cleanup(); }
  });

  test('an album called "Categories" does not take the address of the Categories view', async () => {
    const s = await setup();
    try {
      const a = (await s.agent.post('/api/admin/albums').set('X-CSRF-Token', s.token).send({ title: 'Categories' }).expect(201)).body;
      assert.equal(a.slug, 'categories-2');
    } finally { s.cleanup(); }
  });

  test('albums: CRUD, cover must be one of its photos, reorder; deleting keeps its photos', async () => {
    const s = await setup();
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const a = (await T(s.agent.post('/api/admin/albums')).send({ title: 'Night Market', year: 2026, blurb: 'Placeholder' }).expect(201)).body;
      assert.equal(a.slug, 'night-market'); assert.equal(a.count, 0); assert.equal(a.cover, null);
      await T(s.agent.post('/api/admin/albums')).send({ title: '' }).expect(400);
      assert.ok((await s.agent.get('/api/admin/albums').expect(200)).body.some(x => x.id === a.id), 'admin sees empty albums');
      assert.ok(!(await request(s.app).get('/api/albums')).body.some(x => x.id === a.id), 'public does not');
      const up = (await T(s.agent.patch('/api/admin/albums/' + a.id)).send({ blurb: '', title: 'Night Market Cebu' }).expect(200)).body;
      assert.equal(up.blurb, null); assert.equal(up.slug, 'night-market-cebu');
      const cov = (await T(s.agent.patch('/api/admin/albums/1')).send({ coverPhotoId: 2 }).expect(200)).body;
      assert.equal(cov.cover.title, 'Reef');
      await T(s.agent.patch('/api/admin/albums/1')).send({ coverPhotoId: 3 }).expect(400); // photo 3 is in another album
      await T(s.agent.post('/api/admin/albums/reorder')).send({ ids: [2, 1] }).expect(204);
      assert.deepEqual((await request(s.app).get('/api/albums')).body.map(x => x.id), [2, 1]);
      await T(s.agent.delete('/api/admin/albums/1')).expect(204);
      assert.equal(s.db.prepare('SELECT COUNT(*) FROM photos').pluck().get(), 4);
      assert.equal(s.db.prepare('SELECT album_id FROM photos WHERE id = 1').pluck().get(), null);
      await T(s.agent.delete('/api/admin/albums/1')).expect(404);
    } finally { s.cleanup(); }
  });

  test('featured: PUT sets the slideshow list and order; photos left out stop being featured', async () => {
    const s = await setup();
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const list = (await T(s.agent.put('/api/admin/featured')).send({ ids: [3, 1] }).expect(200)).body;
      assert.deepEqual(list.map(p => p.id), [3, 1]);
      assert.deepEqual((await request(s.app).get('/api/featured')).body.map(p => p.title), ['Ridge', 'Whale shark']);
      assert.equal(s.db.prepare('SELECT featured FROM photos WHERE id = 2').pluck().get(), 0);
      await T(s.agent.put('/api/admin/featured')).send({ ids: [999] }).expect(400);
      await T(s.agent.put('/api/admin/featured')).send({ ids: [1, 1] }).expect(400);
      await T(s.agent.put('/api/admin/featured')).send({ ids: [] }).expect(200);
      assert.deepEqual((await request(s.app).get('/api/featured')).body, []);
    } finally { s.cleanup(); }
  });

  test('site: PUT validates and saves; public API reflects it', async () => {
    const s = await setup({ seed: false });
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const site = { name: 'Apsungahid Stories', tagline: '', email: 'hello@example.test', location: '', links: [{ platform: 'instagram', label: '', url: 'https://www.instagram.com/apsungahid' }] };
      const saved = (await T(s.agent.put('/api/admin/site')).send(site).expect(200)).body;
      assert.equal(saved.tagline, null);
      assert.deepEqual((await request(s.app).get('/api/site')).body.links, [{ platform: 'instagram', label: null, url: 'https://www.instagram.com/apsungahid' }]);
      for (const bad of [{ ...site, name: '' }, { ...site, links: [{ platform: 'instagram', url: 'http://insecure.example' }] }, { ...site, links: [{ platform: 'myspace', url: 'https://x.example' }] },
        { ...site, links: [{ platform: 'other', label: 'x' }] }, { ...site, email: 'nope' }, { ...site, currency: 'PHP' }]) {
        await T(s.agent.put('/api/admin/site')).send(bad).expect(400);
      }
    } finally { s.cleanup(); }
  });

  test('export includes content but never credentials or sessions', async () => {
    const s = await setup();
    try {
      const res = await s.agent.get('/api/admin/export').expect(200);
      assert.match(res.headers['content-disposition'], /attachment; filename="portfolio-export-/);
      assert.equal(res.body.photos.length, 4);
      assert.equal(res.body.albums.length, 3);
      assert.equal(res.body.schemaVersion, listMigrations().at(-1).version);
      assert.doesNotMatch(res.text, /argon2|password_hash|pf\.sid|"sess"/);
      await request(s.app).get('/api/admin/export').expect(401);
    } finally { s.cleanup(); }
  });
});

describe('About & Contact pages, site patch', () => {
  test('pages: defaults until saved, save with photo, validation, hide', async () => {
    const s = await setup();
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const list = (await s.agent.get('/api/admin/pages').expect(200)).body;
      assert.deepEqual(list.map(p => [p.slug, p.title, p.saved]), [['about', 'About', false], ['contact', 'Contact', false]]);
      const saved = (await T(s.agent.put('/api/admin/pages/about')).send({ title: 'About me', intro: 'Hi.', body: 'Text', photoId: 1 }).expect(200)).body;
      assert.equal(saved.saved, true); assert.equal(saved.photo.title, 'Whale shark');
      assert.equal((await request(s.app).get('/api/pages/about')).body.title, 'About me');
      for (const bad of [{ title: '' }, { title: 'x', photoId: 999 }, { title: 'x', html: '<b>' }, { title: 'x'.repeat(81) }]) {
        await T(s.agent.put('/api/admin/pages/about')).send(bad).expect(400);
      }
      await T(s.agent.put('/api/admin/pages/blog')).send({ title: 'Blog' }).expect(400);
      await T(s.agent.delete('/api/admin/pages/about')).expect(204);
      await request(s.app).get('/api/pages/about').expect(404);
      await request(s.app).put('/api/admin/pages/about').send({ title: 'x' }).expect(401);
    } finally { s.cleanup(); }
  });

  test('site PATCH changes only the fields sent, replaces the link list, and checks the phone', async () => {
    const s = await setup();
    try {
      const T = r => r.set('X-CSRF-Token', s.token);
      const before = (await T(s.agent.patch('/api/admin/site')).send({ phone: '+63 912 345 6789' }).expect(200)).body;
      assert.deepEqual(before.links, [{ platform: 'instagram', label: null, url: 'https://www.instagram.com/x' }], 'links kept when not sent');
      const links = [{ platform: 'instagram', label: '@studio', url: 'https://www.instagram.com/studio' }, { platform: 'instagram', label: '@studio.weddings', url: 'https://www.instagram.com/studio.weddings' },
        { platform: 'other', label: '', url: 'https://example.org/portfolio' }];
      const out = (await T(s.agent.patch('/api/admin/site')).send({ links }).expect(200)).body;
      assert.equal(out.phone, '+63 912 345 6789'); assert.equal(out.name, 'Test Studio'); assert.equal(out.email, 'hello@example.test');
      assert.deepEqual(out.links, links.map(l => ({ ...l, label: l.label || null })), 'two accounts on one platform, in order');
      await T(s.agent.patch('/api/admin/site')).send({ phone: 'call me' }).expect(400);
      await T(s.agent.patch('/api/admin/site')).send({ name: '' }).expect(400);
      // PUT without a phone keeps it
      await T(s.agent.put('/api/admin/site')).send({ name: 'New', tagline: null, email: null, location: null }).expect(200);
      assert.equal((await request(s.app).get('/api/site')).body.phone, '+63 912 345 6789');
    } finally { s.cleanup(); }
    const e = await setup({ seed: false });
    try { await e.agent.patch('/api/admin/site').set('X-CSRF-Token', e.token).send({ phone: '123' }).expect(409); } finally { e.cleanup(); }
  });
});
