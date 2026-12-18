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

test('serves the prototype front end from public/', async () => {
  const { app } = makeApp();
  const html = await request(app).get('/').expect(200).expect('Content-Type', /html/);
  assert.match(html.text, /<script type="module" src="js\/main.js">/);
  await request(app).get('/js/main.js').expect(200).expect('Content-Type', /javascript/);
  await request(app).get('/css/styles.css').expect(200).expect('Content-Type', /css/);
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
