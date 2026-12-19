import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { makeApp } from './helpers.js';
import { saveUser } from '../server/auth.js';

async function signedIn() {
  const dir = mkdtempSync(path.join(tmpdir(), 'pf-content-'));
  const ctx = makeApp({ DATA_DIR: dir }, { seed: true });
  await saveUser(ctx.db, 'owner@example.test', 'correct horse battery');
  const agent = request.agent(ctx.app);
  const token = (await agent.post('/api/admin/login').send({ email: 'owner@example.test', password: 'correct horse battery' }).expect(200)).body.csrfToken;
  const T = r => r.set('X-CSRF-Token', token);
  return { ...ctx, agent, T, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('stories: drafts stay private; published stories list newest first with blocks and photos', async () => {
  const s = await signedIn();
  try {
    const a = (await s.T(s.agent.post('/api/admin/stories')).send({ title: 'Oslob', date: '2026-03-14' }).expect(201)).body;
    assert.equal(a.slug, 'oslob'); assert.equal(a.published, false); assert.deepEqual(a.blocks, []);
    const b = (await s.T(s.agent.post('/api/admin/stories')).send({ title: 'Older one', date: '2024-01-01' }).expect(201)).body;
    assert.deepEqual((await request(s.app).get('/api/stories').expect(200)).body, [], 'drafts are not public');
    await request(s.app).get('/api/stories/oslob').expect(404);
    assert.equal((await request(s.app).get('/api/menu')).body.stories, false);

    const blocks = [{ type: 'text', text: 'Before sunrise.' }, { type: 'photo', photoId: 2, caption: 'First one' }, { type: 'photo', photoId: 1 }];
    const up = (await s.T(s.agent.patch('/api/admin/stories/' + a.id)).send({ blocks, published: true, intro: 'Hi' }).expect(200)).body;
    assert.equal(up.photoCount, 2); assert.equal(up.cover.title, 'Reef', 'cover defaults to the first photo');
    await s.T(s.agent.patch('/api/admin/stories/' + b.id)).send({ published: true, coverPhotoId: 3 }).expect(200);

    const list = (await request(s.app).get('/api/stories').expect(200)).body;
    assert.deepEqual(list.map(x => x.title), ['Oslob', 'Older one']);
    assert.equal('blocks' in list[0], false);
    assert.equal(list[1].cover.title, 'Ridge');
    const one = (await request(s.app).get('/api/stories/oslob').expect(200)).body;
    assert.deepEqual(one.blocks.map(x => x.type === 'text' ? x.text : x.photo.title + '|' + (x.caption ?? '')), ['Before sunrise.', 'Reef|First one', 'Whale shark|']);
    assert.equal('notes' in one.blocks[2].photo, false, 'no private notes in public photos');
    assert.equal((await request(s.app).get('/api/menu')).body.stories, true);

    s.db.prepare('DELETE FROM photos WHERE id = 2').run();
    const after = (await request(s.app).get('/api/stories/oslob')).body;
    assert.equal(after.blocks.length, 2, 'blocks of deleted photos are dropped'); assert.equal(after.cover.title, 'Whale shark');

    const renamed = (await s.T(s.agent.patch('/api/admin/stories/' + a.id)).send({ title: 'Older one' }).expect(200)).body;
    assert.equal(renamed.slug, 'older-one-2', 'slugs stay unique');
    await s.T(s.agent.delete('/api/admin/stories/' + b.id)).expect(204);
    await s.T(s.agent.delete('/api/admin/stories/' + b.id)).expect(404);
  } finally { s.cleanup(); }
});

test('stories: validation', async () => {
  const s = await signedIn();
  try {
    const a = (await s.T(s.agent.post('/api/admin/stories')).send({ title: 'X' }).expect(201)).body;
    for (const bad of [{ blocks: [{ type: 'text', text: '' }] }, { blocks: [{ type: 'photo', photoId: 999 }] }, { blocks: [{ type: 'video', url: 'x' }] },
      { blocks: [{ type: 'text', text: 'a', html: '<b>' }] }, { date: '14/03/2026' }, { coverPhotoId: 999 }, { title: '' }, { published: 'yes' }]) {
      await s.T(s.agent.patch('/api/admin/stories/' + a.id)).send(bad).expect(400);
    }
    await s.T(s.agent.post('/api/admin/stories')).send({ title: '' }).expect(400);
    await s.T(s.agent.patch('/api/admin/stories/999')).send({ title: 'y' }).expect(404);
    await request(s.app).post('/api/admin/stories').send({ title: 'x' }).expect(401);
  } finally { s.cleanup(); }
});

test('awards: CRUD, newest year first, https links only, photo optional', async () => {
  const s = await signedIn();
  try {
    assert.equal((await request(s.app).get('/api/menu')).body.awards, false);
    const a = (await s.T(s.agent.post('/api/admin/awards')).send({ title: 'Finalist', year: 2024, organisation: 'Example Awards', photoId: 1 }).expect(201)).body;
    assert.equal(a.kind, 'award'); assert.equal(a.photo.title, 'Whale shark');
    await s.T(s.agent.post('/api/admin/awards')).send({ title: 'Show', year: 2025, kind: 'exhibition', url: 'https://example.com' }).expect(201);
    await s.T(s.agent.post('/api/admin/awards')).send({ title: 'Undated' }).expect(201);
    assert.deepEqual((await request(s.app).get('/api/awards').expect(200)).body.map(x => [x.year, x.title]), [[2025, 'Show'], [2024, 'Finalist'], [null, 'Undated']]);
    assert.equal((await request(s.app).get('/api/menu')).body.awards, true);
    const up = (await s.T(s.agent.patch('/api/admin/awards/' + a.id)).send({ note: 'Nature category', photoId: null }).expect(200)).body;
    assert.equal(up.note, 'Nature category'); assert.equal(up.photo, null); assert.equal(up.title, 'Finalist');
    for (const bad of [{ title: '' }, { url: 'http://insecure.example' }, { kind: 'prize' }, { photoId: 999 }, { year: 1500 }, { extra: 1 }]) {
      await s.T(s.agent.patch('/api/admin/awards/' + a.id)).send(bad).expect(400);
    }
    await s.T(s.agent.delete('/api/admin/awards/' + a.id)).expect(204);
    await s.T(s.agent.delete('/api/admin/awards/' + a.id)).expect(404);
  } finally { s.cleanup(); }
});

test('menu reports saved pages, and the Admin link only outside production', async () => {
  const { app, db } = makeApp({}, { seed: true });
  assert.deepEqual((await request(app).get('/api/menu').expect(200)).body, { pages: [], stories: false, awards: false, map: false, admin: true });
  const prod = makeApp({ NODE_ENV: 'production', SESSION_SECRET: 'p'.repeat(48), PUBLIC_URL: 'https://example.test' });
  assert.equal((await request(prod.app).get('/api/menu').expect(200)).body.admin, false);
  db.prepare("INSERT INTO pages (slug, title) VALUES ('contact', 'Contact')").run();
  assert.deepEqual((await request(app).get('/api/menu')).body.pages, ['contact']);
});
