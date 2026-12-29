import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { makeApp } from './helpers.js';

test('GET /api/health reports ok when the database answers', async () => {
  const { app } = makeApp();
  const res = await request(app).get('/api/health').expect(200).expect('Content-Type', /json/);
  assert.deepEqual(res.body, { ok: true, db: 'ok' });
});

test('GET /api/health returns 503 when the database is closed', async () => {
  const { app, db } = makeApp();
  db.close();
  const res = await request(app).get('/api/health').expect(503);
  assert.equal(res.body.ok, false);
});

test('unknown /api routes return a JSON 404', async () => {
  const { app } = makeApp();
  const res = await request(app).get('/api/nope').expect(404);
  assert.deepEqual(res.body, { error: 'Not found' });
});

test('malformed JSON bodies get a JSON 400, not a stack trace', async () => {
  const { app } = makeApp();
  const res = await request(app).post('/api/health').set('Content-Type', 'application/json').send('{bad').expect(400);
  assert.equal(typeof res.body.error, 'string');
  assert.doesNotMatch(JSON.stringify(res.body), /at .*\.js/);
});

test('serves the site pages at their addresses, the admin page, and a 404 page for unknown addresses', async () => {
  const { app, db } = makeApp({}, { seed: true });
  db.prepare("INSERT INTO pages (slug, title, intro) VALUES ('about', 'About me', 'I photograph whales.')").run();
  db.prepare("INSERT INTO stories (title, slug, intro, published) VALUES ('Oslob', 'oslob', 'A morning at sea.', 1), ('Draft', 'draft', NULL, 0)").run();
  db.prepare("INSERT INTO awards (title, year) VALUES ('Finalist', 2025)").run();
  for (const p of ['/', '/gallery', '/gallery/gentle-giants', '/gallery/categories', '/gallery/categories/wildlife', '/stories', '/stories/oslob', '/awards', '/about']) {
    const res = await request(app).get(p).expect(200).expect('Content-Type', /html/);
    assert.match(res.text, /<script type="module" src="\/js\/site.js">/, p);
    assert.match(res.text, /<meta property="og:title"/, p);
  }
  assert.match((await request(app).get('/admin').expect(200)).text, /<script type="module" src="\/js\/admin.js">/);
  for (const p of ['/no-such-page', '/gallery/no-such-album', '/stories/draft', '/contact', '/gallery/a/b', '/gallery/categories/portraits', '/gallery/categories/nope', '/gallery/categories/wildlife/x', '/gallery/Bad_Slug']) {
    const res = await request(app).get(p).expect(404).expect('Content-Type', /html/);
    assert.match(res.text, /site.js/, p); assert.match(res.text, /noindex/, p);
  }
  await request(app).get('/js/site.js').expect(200).expect('Content-Type', /javascript/);
  await request(app).get('/css/site.css').expect(200).expect('Content-Type', /css/);
  await request(app).get('/js/missing.js').expect(404);
});

test('each page has its own title, description and link-preview tags', async () => {
  const { app, db } = makeApp({}, { seed: true });
  db.prepare("INSERT INTO stories (title, slug, intro, published) VALUES ('Oslob & <the> sea', 'oslob', 'A \"morning\" at sea.', 1)").run();
  const home = (await request(app).get('/')).text;
  assert.match(home, /<title>Test Studio<\/title>/);
  assert.match(home, /<meta name="description" content="A tagline">/);
  assert.match(home, /<meta property="og:image" content="http:\/\/localhost:3000\/media\/[^"]+\.jpg">/, 'the slideshow photo, as an absolute URL');
  assert.match(home, /<link rel="canonical" href="http:\/\/localhost:3000\/">/);
  assert.equal((home.match(/<title>/g) || []).length, 1);
  const album = (await request(app).get('/gallery/gentle-giants')).text;
  assert.match(album, /<title>Gentle Giants · Test Studio<\/title>/);
  assert.match(album, /<meta property="og:description" content="Sharks.">/);
  const category = (await request(app).get('/gallery/categories/wildlife')).text;
  assert.match(category, /<title>Wildlife photographs · Test Studio<\/title>/);
  const story = (await request(app).get('/stories/oslob')).text;
  assert.match(story, /<title>Oslob &amp; &lt;the&gt; sea · Test Studio<\/title>/, 'titles are escaped');
  assert.match(story, /content="A &quot;morning&quot; at sea."/);
  assert.match(story, /<meta property="og:type" content="article">/);
  assert.doesNotMatch(story, /<the>/);
});

test('sitemap.xml lists public pages only; robots.txt keeps out the admin', async () => {
  const { app, db } = makeApp({}, { seed: true });
  db.prepare("INSERT INTO stories (title, slug, published) VALUES ('Oslob', 'oslob', 1), ('Draft', 'draft', 0)").run();
  const map = (await request(app).get('/sitemap.xml').expect(200).expect('Content-Type', /xml/)).text;
  for (const u of ['/', '/gallery', '/gallery/gentle-giants', '/gallery/mountain-mornings', '/gallery/categories', '/gallery/categories/wildlife', '/stories', '/stories/oslob']) assert.match(map, new RegExp('<loc>http://localhost:3000' + u.replace(/\//g, '\\/') + '</loc>'), u);
  for (const u of ['draft', 'empty-album', 'categories/portraits', '/awards', '/about', '/admin']) assert.doesNotMatch(map, new RegExp(u), u);
  const robots = (await request(app).get('/robots.txt').expect(200).expect('Content-Type', /text\/plain/)).text;
  assert.match(robots, /Disallow: \/admin/); assert.match(robots, /Sitemap: http:\/\/localhost:3000\/sitemap.xml/);
});

test('does not serve project files outside public/', async () => {
  const { app } = makeApp();
  for (const p of ['/CLAUDE.md', '/package.json', '/server/config.js', '/.env', '/data/portfolio.db', '/../package.json']) {
    await request(app).get(p).expect(404);
  }
});

test('sends a strict CSP and hides the framework header', async () => {
  const { app } = makeApp();
  const res = await request(app).get('/');
  const csp = res.headers['content-security-policy'];
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.equal(res.headers['x-powered-by'], undefined);
});
