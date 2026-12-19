// Map tiles and place search (MapTiler) and suggested words (Gemini), with both services simulated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { makeApp } from './helpers.js';
import { saveUser } from '../server/auth.js';
import { buildPrompt } from '../server/ai.js';
import { placeName } from '../server/maps.js';

const EMAIL = 'owner@example.test', PASSWORD = 'correct horse battery';
const KEYS = { MAPTILER_KEY: 'mt_test_key_123', GEMINI_API_KEY: 'gm_test_key_1234567' };
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a49c0000000049454e44ae426082', 'hex');

async function setup(env = KEYS) {
  const dir = mkdtempSync(path.join(tmpdir(), 'pf-maps-'));
  const ctx = makeApp({ DATA_DIR: dir, ...env }, { seed: true });
  await saveUser(ctx.db, EMAIL, PASSWORD);
  const agent = request.agent(ctx.app);
  const token = (await agent.post('/api/admin/login').send({ email: EMAIL, password: PASSWORD }).expect(200)).body.csrfToken;
  return { ...ctx, agent, token, cleanup: () => { sharp.cache(false); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } };
}
const reply = (body, status = 200, type = 'application/json') =>
  new Response(Buffer.isBuffer(body) ? body : JSON.stringify(body), { status, headers: { 'Content-Type': type } });

test('without keys: no map in the menu, tiles and places answer 503, the admin knows what is off', async () => {
  const s = await setup({});
  try {
    s.db.prepare('UPDATE photos SET lat = 10, lng = 120 WHERE id = 1').run();
    assert.equal((await request(s.app).get('/api/menu').expect(200)).body.map, false);
    await request(s.app).get('/api/tiles/3/4/2.png').expect(503);
    await s.agent.get('/api/admin/places?q=Oslob').expect(503);
    assert.deepEqual((await s.agent.get('/api/admin/features').expect(200)).body, { map: false, suggest: false, ai: [] });
    const sug = await s.agent.post('/api/admin/photos/1/suggest').set('X-CSRF-Token', s.token).send({}).expect(res => assert.ok([400, 503].includes(res.status)));
    assert.ok(sug.body.error);
    await request(s.app).get('/map').expect(404);
  } finally { s.cleanup(); }
});

test('tiles come through the server: the key stays private, bad tile numbers are refused, tiles are cached', async t => {
  const s = await setup();
  try {
    const seen = [];
    t.mock.method(globalThis, 'fetch', async url => { seen.push(String(url)); return reply(PNG, 200, 'image/png'); });
    const res = await request(s.app).get('/api/tiles/3/4/2.png').expect(200).expect('Content-Type', 'image/png');
    assert.ok(res.body.equals(PNG));
    assert.match(seen[0], /^https:\/\/api\.maptiler\.com\/maps\/dataviz-dark\/256\/3\/4\/2\.png\?key=mt_test_key_123$/);
    await request(s.app).get('/api/tiles/3/4/2@2x.png').expect(200);
    assert.match(seen[1], /\/3\/4\/2@2x\.png\?key=/);
    await request(s.app).get('/api/tiles/3/4/2.png').expect(200);
    assert.equal(seen.length, 2, 'the repeat came from the cache');
    for (const bad of ['/api/tiles/3/8/2.png', '/api/tiles/20/1/1.png', '/api/tiles/3/4/x.png', '/api/tiles/3/4/2.jpg', '/api/tiles/-1/0/0.png']) await request(s.app).get(bad).expect(404);
    assert.equal(seen.length, 2);
  } finally { s.cleanup(); }
});

test('place search and "what is here" are admin only and return names with coordinates', async t => {
  const s = await setup();
  try {
    const seen = [];
    t.mock.method(globalThis, 'fetch', async url => {
      seen.push(String(url));
      return reply({ features: [{ place_name: 'Oslob, Cebu, Philippines', center: [123.4, 9.46] }] });
    });
    await request(s.app).get('/api/admin/places?q=Oslob').expect(401);
    assert.deepEqual((await s.agent.get('/api/admin/places?q=Oslob').expect(200)).body, [{ name: 'Oslob, Cebu, Philippines', lat: 9.46, lng: 123.4 }]);
    assert.match(seen[0], /geocoding\/Oslob\.json\?key=mt_test_key_123/);
    assert.deepEqual((await s.agent.get('/api/admin/places/reverse?lat=9.46&lng=123.4').expect(200)).body, { name: 'Oslob, Cebu, Philippines', lat: 9.46, lng: 123.4 });
    assert.match(seen[1], /geocoding\/123\.4,9\.46\.json/);
    await s.agent.get('/api/admin/places?q=x').expect(400);
    await s.agent.get('/api/admin/places/reverse?lat=95&lng=0').expect(400);
    t.mock.method(globalThis, 'fetch', async () => reply({ message: 'Invalid key' }, 403));
    assert.match((await s.agent.get('/api/admin/places?q=Oslob').expect(502)).body.error, /MAPTILER_KEY/);
  } finally { s.cleanup(); }
});

test('the Map page and menu item appear once the map is set up and a photo has a location', async () => {
  const s = await setup();
  try {
    assert.equal((await request(s.app).get('/api/menu').expect(200)).body.map, false);
    await request(s.app).get('/map').expect(404);
    s.db.prepare('UPDATE photos SET lat = 10.31234, lng = 123.89111 WHERE id = 1').run();
    assert.equal((await request(s.app).get('/api/menu').expect(200)).body.map, true);
    assert.match((await request(s.app).get('/map').expect(200)).text, /<title>Map · /);
    assert.match((await request(s.app).get('/sitemap.xml').expect(200)).text, /\/map</);
  } finally { s.cleanup(); }
});

test('suggest sends a small copy of the photo to Gemini and returns words without saving them', async t => {
  const s = await setup();
  try {
    const jpg = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#335577' } }).jpeg().toBuffer();
    const up = await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).attach('files', jpg, 'sea.jpg').expect(201);
    const pid = up.body.photos[0].id;
    let sent;
    t.mock.method(globalThis, 'fetch', async (url, opts) => {
      sent = { url: String(url), opts, body: JSON.parse(opts.body) };
      return reply({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: '"Blue hour over the bay."', caption: 'Calm water before dawn.', alt: 'A calm blue sea under a clear sky.' }) }] } }] });
    });
    const res = await s.agent.post(`/api/admin/photos/${pid}/suggest`).set('X-CSRF-Token', s.token).send({ hint: 'taken from the ferry' }).expect(200);
    assert.deepEqual(res.body, { title: 'Blue hour over the bay', caption: 'Calm water before dawn.', alt: 'A calm blue sea under a clear sky.', provider: 'gemini' });
    assert.match(sent.url, /models\/gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(sent.opts.headers['x-goog-api-key'], 'gm_test_key_1234567');
    const img = Buffer.from(sent.body.contents[0].parts[0].inline_data.data, 'base64');
    const m = await sharp(img).metadata();
    assert.ok(Math.max(m.width, m.height) <= 1024, 'a small copy is sent');
    assert.equal(m.exif, undefined, 'no metadata is sent');
    assert.match(sent.body.contents[0].parts[1].text, /taken from the ferry/);
    assert.equal(s.db.prepare('SELECT title FROM photos WHERE id = ?').pluck().get(pid), 'sea', 'nothing saved');

    t.mock.method(globalThis, 'fetch', async () => reply({ error: { message: 'quota' } }, 429));
    assert.match((await s.agent.post(`/api/admin/photos/${pid}/suggest`).set('X-CSRF-Token', s.token).send({}).expect(429)).body.error, /free suggestion limit/);
    // Busy once, then fine: retried automatically. Busy twice: a clear message.
    let calls = 0;
    t.mock.method(globalThis, 'fetch', async () => (++calls === 1 ? reply({}, 503) : reply({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: 'Again', caption: 'c', alt: 'a' }) }] } }] })));
    assert.equal((await s.agent.post(`/api/admin/photos/${pid}/suggest`).set('X-CSRF-Token', s.token).send({}).expect(200)).body.title, 'Again');
    t.mock.method(globalThis, 'fetch', async () => reply({}, 503));
    assert.match((await s.agent.post(`/api/admin/photos/${pid}/suggest`).set('X-CSRF-Token', s.token).send({}).expect(503)).body.error, /busy/);
    t.mock.method(globalThis, 'fetch', async () => reply({ candidates: [{ content: { parts: [{ text: 'not json' }] } }] }));
    await s.agent.post(`/api/admin/photos/${pid}/suggest`).set('X-CSRF-Token', s.token).send({}).expect(502);
    await s.agent.post(`/api/admin/photos/${pid}/suggest`).send({}).expect(403); // CSRF token required
    await s.agent.post('/api/admin/photos/9999/suggest').set('X-CSRF-Token', s.token).send({}).expect(404);
  } finally { s.cleanup(); }
});

test('the suggestion prompt includes what is known and never asks to invent names', () => {
  const p = buildPrompt({ siteName: 'A. Sungahid Photography', album: 'Wildlife', location: 'Olango', year: 2024, categories: ['Birds'], hint: 'a shrike' });
  for (const s of ['A. Sungahid Photography', 'Album: Wildlife', 'Place: Olango', 'Year: 2024', 'Categories: Birds', "Photographer's note: a shrike", 'certain', 'watermark']) assert.ok(p.includes(s), s);
  assert.ok(!buildPrompt({}).includes('already knows'));
});

test('place names are short: place, town, province, country', () => {
  const ctx = [{ id: 'municipality.1', text: 'Oslob' }, { id: 'county.2', text: 'Cebu' }, { id: 'region.3', text: 'Central Visayas' }, { id: 'timezone.4', text: 'Asia/Manila' }, { id: 'country.5', text: 'Philippines' }];
  assert.equal(placeName({ text: 'Tan-awan', context: ctx }), 'Tan-awan, Oslob, Cebu, Philippines');
  assert.equal(placeName({ text: 'Cebu City', context: [{ id: 'region.3', text: 'Central Visayas' }, { id: 'country.5', text: 'Philippines' }] }), 'Cebu City, Central Visayas, Philippines');
  assert.equal(placeName({ text: 'Oslob', place_name: 'Oslob, Cebu, Philippines' }), 'Oslob, Cebu, Philippines');
});

test('when Gemini fails, OpenAI writes the words; with both failing, both reasons are shown', async t => {
  const OPENAI_KEY = 'sk-test_openai_key_0123456789';
  const s = await setup({ ...KEYS, OPENAI_API_KEY: OPENAI_KEY });
  const only = await setup({ OPENAI_API_KEY: OPENAI_KEY, AI_ORDER: 'openai,gemini' });
  try {
    assert.deepEqual((await s.agent.get('/api/admin/features')).body.ai, ['gemini', 'openai']);
    const jpg = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#335577' } }).jpeg().toBuffer();
    const pid = (await s.agent.post('/api/admin/photos').set('X-CSRF-Token', s.token).attach('files', jpg, 'sea.jpg').expect(201)).body.photos[0].id;
    let openaiBody, openaiAuth, openaiStatus = 200;
    t.mock.method(globalThis, 'fetch', async (url, opts) => {
      if (String(url).includes('generativelanguage')) return reply({ error: { message: 'quota' } }, 429);
      openaiBody = JSON.parse(opts.body); openaiAuth = opts.headers.Authorization;
      if (openaiStatus !== 200) return reply({ error: { code: 'credit_balance_exhausted', type: 'insufficient_quota', message: 'no credit' } }, openaiStatus);
      return reply({ output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ title: 'Quiet bay', caption: 'Still water.', alt: 'A calm sea.' }) }] }] });
    });
    const res = await s.agent.post(`/api/admin/photos/${pid}/suggest`).set('X-CSRF-Token', s.token).send({}).expect(200);
    assert.deepEqual(res.body, { title: 'Quiet bay', caption: 'Still water.', alt: 'A calm sea.', provider: 'openai' });
    assert.equal(openaiAuth, 'Bearer ' + OPENAI_KEY);
    assert.equal(openaiBody.model, 'gpt-6-luna');
    assert.equal(openaiBody.text.format.type, 'json_schema');
    assert.match(openaiBody.input[0].content[1].image_url, /^data:image\/jpeg;base64,/);
    openaiStatus = 429;
    const both = await s.agent.post(`/api/admin/photos/${pid}/suggest`).set('X-CSRF-Token', s.token).send({}).expect(503);
    assert.match(both.body.error, /^Gemini: [^\n]+\nChatGPT: The OpenAI credit is used up/);
    t.mock.method(globalThis, 'fetch', async url => String(url).includes('generativelanguage') ? reply({}, 429)
      : new Response(JSON.stringify({ error: { code: 'rate_limit_exceeded', type: 'tokens', message: 'Rate limit reached. You can increase your rate limit by adding a payment method.' } }), { status: 429, headers: { 'retry-after': '25221' } }));
    assert.match((await s.agent.post(`/api/admin/photos/${pid}/suggest`).set('X-CSRF-Token', s.token).send({}).expect(503)).body.error, /ChatGPT: OpenAI's limit for this account is used up for about 7 hours/);
    // Contest search: OpenAI with its web search tool.
    openaiStatus = 200;
    t.mock.method(globalThis, 'fetch', async (url, opts) => {
      url = String(url);
      if (url.includes('generativelanguage')) return reply({}, 429);
      if (url.includes('api.openai.com')) { openaiBody = JSON.parse(opts.body); return reply({ output: [{ type: 'web_search_call' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify([{ title: 'Open Contest', url: 'https://good.example/c', deadline: '2099-01-31', fee: 'Free' }]) }] }] }); }
      return reply('', 200, 'text/html');
    });
    const found = (await only.agent.post('/api/admin/contests/find').set('X-CSRF-Token', only.token).send({}).expect(200)).body;
    assert.equal(found.provider, 'openai');
    assert.deepEqual(found.items.map(i => [i.title, i.linkOk]), [['Open Contest', true]]);
    assert.deepEqual(openaiBody.tools, [{ type: 'web_search' }]);
    t.mock.method(globalThis, 'fetch', async () => reply({}, 429));
    const failed = (await s.agent.post('/api/admin/contests/find').set('X-CSRF-Token', s.token).send({}).expect(503)).body.error;
    assert.match(failed, /^Gemini: Google's free plan has no web search[^\n]*\nChatGPT: [^\n]+\n\nMeanwhile: download "Research prompt \(\.md\)"/);
  } finally { s.cleanup(); only.cleanup(); }
});
