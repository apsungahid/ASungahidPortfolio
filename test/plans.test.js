import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { makeApp } from './helpers.js';
import { setAdmin } from '../server/auth.js';
import * as E from '../public/js/engine.js';

const EMAIL = 'owner@example.test', PASSWORD = 'correct horse battery';
async function session(app) {
  const agent = request.agent(app);
  const { body } = await agent.post('/api/admin/login').send({ email: EMAIL, password: PASSWORD }).expect(200);
  return { agent, T: r => r.set('X-CSRF-Token', body.csrfToken) };
}
async function setup() {
  const ctx = makeApp({}, { seed: true });
  await setAdmin(ctx.db, EMAIL, PASSWORD);
  return ctx;
}
// A real plan from the engine, as the Assistant would save it.
function realPlan(photoIds = []) {
  const r = E.planShoot({ ...E.DEFAULTS.plan, type: 'portrait', location: 'Studio', date: '2027-01-20' });
  return { mode: 'plan', title: r.title, inputs: { type: 'portrait', location: 'Studio' }, markdown: r.markdown, data: r.data, photoIds };
}

test('a plan saved in one admin session is listed in another (phase 5 acceptance)', async () => {
  const { app, db } = await setup();
  const phone = await session(app), laptop = await session(app);
  const ref = db.prepare('SELECT id FROM photos ORDER BY id LIMIT 2').pluck().all();
  const saved = (await phone.T(phone.agent.post('/api/admin/plans')).send(realPlan(ref)).expect(201)).body;
  assert.equal(saved.mode, 'plan');
  assert.deepEqual(saved.photoIds, ref);
  const list = (await laptop.agent.get('/api/admin/plans').expect(200)).body;
  assert.equal(list.length, 1);
  assert.equal(list[0].id, saved.id);
  assert.equal(list[0].markdown, saved.markdown);
  assert.deepEqual(list[0].inputs, { type: 'portrait', location: 'Studio' });
  assert.ok(list[0].data && typeof list[0].data === 'object');
  assert.ok(list[0].createdAt && list[0].updatedAt);
});

test('plans are admin-only and writes need CSRF', async () => {
  const { app } = await setup();
  await request(app).get('/api/admin/plans').expect(401);
  await request(app).post('/api/admin/plans').send(realPlan()).expect(401);
  const s = await session(app);
  await s.agent.post('/api/admin/plans').send(realPlan()).expect(403);
});

test('rejects bad plans', async () => {
  const { app } = await setup();
  const s = await session(app);
  const base = realPlan();
  for (const bad of [{ ...base, mode: 'chat' }, { ...base, title: '' }, { ...base, markdown: '' }, { ...base, extra: 1 },
    { ...base, photoIds: Array.from({ length: 13 }, (_, i) => i + 1) }, { ...base, photoIds: [1, 1] }, { ...base, markdown: 'x'.repeat(200_001) }]) {
    await s.T(s.agent.post('/api/admin/plans')).send(bad).expect(400);
  }
});

test('reference photos that no longer exist are dropped; delete removes the plan', async () => {
  const { app, db } = await setup();
  const s = await session(app);
  const [a, b] = db.prepare('SELECT id FROM photos ORDER BY id LIMIT 2').pluck().all();
  const saved = (await s.T(s.agent.post('/api/admin/plans')).send(realPlan([a, b, 99999])).expect(201)).body;
  assert.deepEqual(saved.photoIds, [a, b]);
  db.prepare('DELETE FROM photos WHERE id = ?').run(a);
  assert.deepEqual((await s.agent.get('/api/admin/plans')).body[0].photoIds, [b]);
  await s.T(s.agent.delete('/api/admin/plans/' + saved.id)).expect(204);
  await s.T(s.agent.delete('/api/admin/plans/' + saved.id)).expect(404);
  assert.deepEqual((await s.agent.get('/api/admin/plans')).body, []);
});

test('saved plans are included in the export', async () => {
  const { app } = await setup();
  const s = await session(app);
  await s.T(s.agent.post('/api/admin/plans')).send(realPlan()).expect(201);
  const ex = (await s.agent.get('/api/admin/export').expect(200)).body;
  assert.equal(ex.shoot_plans.length, 1);
});
