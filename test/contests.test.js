// Photo contests: the Markdown format, imports that keep the owner's own fields, the project file,
// the admin API and the AI search (simulated).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { makeApp } from './helpers.js';
import { saveUser } from '../server/auth.js';
import { parseContestsMarkdown, toIsoDate, researchPrompt, contestToMarkdown } from '../server/contests-md.js';
import { applyContestsFile } from '../server/contests.js';

const MD = `# My list
Some notes before the first contest are ignored.

## Wildlife Photographer of the Year
- **Organiser:** Natural History Museum
- Link: https://www.nhm.ac.uk/wpy (official)
- Scope: International
- Deadline: 5 December 2027
- Entry fee: Free
- Categories: Wildlife

## Lakbay Pilipinas Photo Contest
- Organizer: Department of Tourism
- URL: https://example.ph/lakbay
- Scope: Local
- Closes: March 1, 2028
- Fee: PHP 200 per entry

## Bad date contest
- Deadline: sometime soon

## Wildlife Photographer of the Year
- Deadline: 2027-12-06
`;

test('Markdown contests are read loosely and checked', () => {
  const { items, problems } = parseContestsMarkdown(MD);
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], { ref: 'wildlife-photographer-of-the-year', title: 'Wildlife Photographer of the Year', organiser: 'Natural History Museum',
    url: 'https://www.nhm.ac.uk/wpy', scope: 'international', opens: null, deadline: '2027-12-05', fee: 'Free', categories: 'Wildlife', prizes: null, eligibility: null, details: null, free: 1 });
  assert.equal(items[1].organiser, 'Department of Tourism');
  assert.equal(items[1].deadline, '2028-03-01');
  assert.equal(items[1].scope, 'local');
  assert.equal(items[1].free, 0);
  assert.equal(problems.length, 2);
  assert.match(problems[0], /Bad date contest.*not a date/);
  assert.match(problems[1], /appears twice/);
  assert.match(parseContestsMarkdown('just text').problems[0], /No contests found/);
  // Any heading level, group headings and numbered titles, as AIs often write them.
  const ai = parseContestsMarkdown('# Contests\n\n## International\n\n### 1. Sony World Photography Awards 2027 – Single Image\n- Organiser: World Photography Organisation\n- Link: https://www.worldphoto.org/x\n- Deadline: 2027-01-05\n- Entry fee: Free\n\n### Local Contest\n1. **Deadline**: 2027-03-01\n');
  assert.deepEqual(ai.items.map(i => [i.title, i.deadline, i.free]), [['Sony World Photography Awards 2027 – Single Image', '2027-01-05', 1], ['Local Contest', '2027-03-01', null]]);
  assert.deepEqual(ai.problems, []);
  assert.equal(toIsoDate('2027-02-30'), null);
  assert.equal(toIsoDate('Feb 3rd, 2027'), '2027-02-03');
  // What we write can be read back.
  assert.deepEqual(parseContestsMarkdown(contestToMarkdown(items[1])).items[0], items[1]);
});

test('the research prompt carries the eligibility rules, the format and the contests already listed', () => {
  const p = researchPrompt({ prefs: { residence: 'the Philippines', freeOnly: true, genres: ['Wildlife'] }, known: [{ title: 'Known Contest', deadline: '2027-05-01' }], today: '2026-12-19' });
  for (const s of ['lives in the Philippines', 'free to enter', 'after 2026-12-19', 'Prefer contests for: Wildlife', 'Known Contest (deadline 2027-05-01)', '## Official contest name', '- Deadline: YYYY-MM-DD']) assert.ok(p.includes(s), s);
});

async function setup(env = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'pf-contests-'));
  const ctx = makeApp({ DATA_DIR: dir, ...env });
  await saveUser(ctx.db, 'owner@example.test', 'correct horse battery');
  const agent = request.agent(ctx.app);
  const token = (await agent.post('/api/admin/login').send({ email: 'owner@example.test', password: 'correct horse battery' }).expect(200)).body.csrfToken;
  const send = (method, url, body) => agent[method](url).set('X-CSRF-Token', token).send(body);
  return { ...ctx, dir, agent, send, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('contests are admin only; add, edit, delete; settings', async () => {
  const s = await setup();
  try {
    await request(s.app).get('/api/admin/contests').expect(401);
    const c = (await s.send('post', '/api/admin/contests', { title: 'Siklab Photo Awards', url: 'https://example.ph/siklab', deadline: '2027-04-30', fee: 'Free', scope: 'local' }).expect(201)).body;
    assert.equal(c.status, 'watching'); assert.equal(c.free, true); assert.equal(c.source, 'manual');
    await s.send('post', '/api/admin/contests', { title: 'Siklab Photo Awards' }).expect(409);
    await s.send('post', '/api/admin/contests', { title: 'X', url: 'javascript:alert(1)' }).expect(400);
    await s.send('post', '/api/admin/contests', { title: 'X', deadline: '30/04/2027' }).expect(400);
    const e = (await s.send('patch', '/api/admin/contests/' + c.id, { status: 'entered', notes: 'Sent 3 photos', fee: 'USD 10' }).expect(200)).body;
    assert.equal(e.status, 'entered'); assert.equal(e.free, false);
    await s.send('patch', '/api/admin/contests/' + c.id, { status: 'won' }).expect(400);
    assert.deepEqual((await s.agent.get('/api/admin/contest-settings').expect(200)).body, { residence: 'the Philippines', freeOnly: true, genres: [] });
    await s.send('put', '/api/admin/contest-settings', { residence: 'the Philippines', freeOnly: false, genres: ['Wildlife'] }).expect(200);
    assert.equal((await s.agent.get('/api/admin/contest-settings')).body.freeOnly, false);
    await s.send('delete', '/api/admin/contests/' + c.id).expect(204);
    await s.send('delete', '/api/admin/contests/' + c.id).expect(404);
    const prompt = await s.agent.get('/api/admin/contests/prompt.md').expect(200).expect('Content-Type', /text\/markdown/);
    assert.match(prompt.headers['content-disposition'], /find-photo-contests\.md/);
    assert.match(prompt.text, /Prefer contests for: Wildlife/);
  } finally { s.cleanup(); }
});

test('Markdown import: preview first, then add; re-import updates details but keeps status and notes', async () => {
  const s = await setup();
  try {
    const pv = (await s.send('post', '/api/admin/contests/parse-markdown', { markdown: MD }).expect(200)).body;
    assert.equal(pv.items.length, 2); assert.equal(pv.items[0].existingId, null); assert.equal(pv.problems.length, 2);
    assert.equal((await s.agent.get('/api/admin/contests')).body.length, 0, 'preview saves nothing');
    assert.deepEqual((await s.send('post', '/api/admin/contests/import', { items: pv.items, source: 'markdown' }).expect(200)).body, { added: 2, updated: 0, unchanged: 0 });
    const wpy = (await s.agent.get('/api/admin/contests')).body.find(c => c.ref === 'wildlife-photographer-of-the-year');
    await s.send('patch', '/api/admin/contests/' + wpy.id, { status: 'entered', notes: 'mine' }).expect(200);
    const again = parseContestsMarkdown(MD.replace('5 December 2027', '2027-12-10')).items;
    const pv2 = (await s.send('post', '/api/admin/contests/parse-markdown', { markdown: MD.replace('5 December 2027', '2027-12-10') })).body;
    assert.equal(pv2.items[0].existingId, wpy.id);
    assert.deepEqual((await s.send('post', '/api/admin/contests/import', { items: again, source: 'markdown' })).body, { added: 0, updated: 1, unchanged: 1 });
    const after = (await s.agent.get('/api/admin/contests')).body.find(c => c.id === wpy.id);
    assert.equal(after.deadline, '2027-12-10'); assert.equal(after.status, 'entered'); assert.equal(after.notes, 'mine');
    await s.send('post', '/api/admin/contests/import', { items: [{ title: '' }], source: 'markdown' }).expect(400);
    await s.send('post', '/api/admin/contests/import', { items: again, source: 'file' }).expect(400);
  } finally { s.cleanup(); }
});

test('content/contests.md is applied once per change, never deleting or touching status', async () => {
  const s = await setup();
  try {
    const file = path.join(s.dir, 'contests.md');
    assert.equal(applyContestsFile(s.db, file), null, 'no file: nothing to do');
    writeFileSync(file, MD);
    assert.equal(applyContestsFile(s.db, file).added, 2);
    assert.equal(applyContestsFile(s.db, file), null, 'unchanged file is not applied again');
    s.db.prepare("UPDATE contests SET status = 'skipped'").run();
    writeFileSync(file, MD.split('## Lakbay')[0]);
    const r = applyContestsFile(s.db, file);
    assert.equal(r.added, 0);
    assert.equal(s.db.prepare('SELECT COUNT(*) FROM contests').pluck().get(), 2, 'removing a contest from the file does not delete it');
    assert.equal(s.db.prepare("SELECT COUNT(*) FROM contests WHERE status = 'skipped'").pluck().get(), 2);
    assert.equal(s.db.prepare('SELECT source FROM contests LIMIT 1').pluck().get(), 'file');
    // The real project file holds instructions only, so it adds nothing.
    assert.equal(parseContestsMarkdown((await import('node:fs')).readFileSync('content/contests.md', 'utf8')).items.length, 0);
  } finally { s.cleanup(); }
});

test('Find contests: Gemini with Google Search, past contests dropped, links checked, nothing saved', async t => {
  const s = await setup({ GEMINI_API_KEY: 'gm_test_key_1234567' });
  const off = await setup();
  try {
    await off.send('post', '/api/admin/contests/find', {}).expect(503);
    const found = [
      { title: 'Open Contest', organiser: 'Org', url: 'https://good.example/contest', scope: 'International', deadline: '2099-01-31', fee: 'Free' },
      { title: 'Closed Contest', url: 'https://good.example/old', deadline: '2001-01-01' },
      { title: 'Dead Link Contest', url: 'https://dead.example/x', deadline: '2099-05-01', fee: 'Free' }
    ];
    let sent;
    t.mock.method(globalThis, 'fetch', async (url, opts) => {
      url = String(url);
      if (url.includes('generativelanguage')) { sent = JSON.parse(opts.body); return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Here you go:\n```json\n' + JSON.stringify(found) + '\n```' }] } }] }), { status: 200 }); }
      return new Response('', { status: url.includes('dead.example') ? 404 : 200 });
    });
    const r = (await s.send('post', '/api/admin/contests/find', {}).expect(200)).body.items;
    assert.deepEqual(r.map(x => [x.title, x.linkOk]), [['Open Contest', true], ['Dead Link Contest', false]]);
    assert.deepEqual(sent.tools, [{ google_search: {} }]);
    assert.match(sent.contents[0].parts[0].text, /free to enter/);
    assert.equal((await s.agent.get('/api/admin/contests')).body.length, 0);
    assert.equal((await s.send('post', '/api/admin/contests/import', { items: [r[0]], source: 'ai' }).expect(200)).body.added, 1);
    assert.equal((await s.agent.get('/api/admin/contests')).body[0].source, 'ai');
  } finally { s.cleanup(); off.cleanup(); }
});
