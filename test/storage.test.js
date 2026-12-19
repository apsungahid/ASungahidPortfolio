// Storage use in the admin: sizes measured on disk, the plan size the owner enters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { makeApp } from './helpers.js';
import { saveUser } from '../server/auth.js';
import { dirSize } from '../server/storage.js';

test('storage: admin only, measures the data folder, saves and clears the plan size', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pf-storage-'));
  const s = makeApp({ DATA_DIR: dir });
  try {
    mkdirSync(path.join(dir, 'uploads', 'deep'), { recursive: true }); mkdirSync(path.join(dir, 'media'), { recursive: true });
    writeFileSync(path.join(dir, 'uploads', 'a.jpg'), Buffer.alloc(3000));
    writeFileSync(path.join(dir, 'uploads', 'deep', 'b.jpg'), Buffer.alloc(2000));
    writeFileSync(path.join(dir, 'media', 'a-960.webp'), Buffer.alloc(700));
    assert.equal(await dirSize(path.join(dir, 'uploads')), 5000);
    assert.equal(await dirSize(path.join(dir, 'missing')), 0);
    await request(s.app).get('/api/admin/storage').expect(401);
    await saveUser(s.db, 'owner@example.test', 'correct horse battery');
    const agent = request.agent(s.app);
    const token = (await agent.post('/api/admin/login').send({ email: 'owner@example.test', password: 'correct horse battery' }).expect(200)).body.csrfToken;
    const st = (await agent.get('/api/admin/storage').expect(200)).body;
    assert.equal(st.originals, 5000); assert.equal(st.copies, 700);
    assert.ok(st.total >= 5700 + st.database); assert.equal(st.planGb, null); assert.equal(st.planBytes, null);
    assert.ok(st.disk === null || st.disk.free > 0);
    await agent.put('/api/admin/storage').set('X-CSRF-Token', token).send({ planGb: 25 }).expect(200);
    const after = (await agent.get('/api/admin/storage')).body;
    assert.equal(after.planGb, 25); assert.equal(after.planBytes, 25 * 1024 ** 3);
    for (const bad of [{ planGb: 0 }, { planGb: -1 }, { planGb: '25' }, {}]) await agent.put('/api/admin/storage').set('X-CSRF-Token', token).send(bad).expect(400);
    await agent.put('/api/admin/storage').set('X-CSRF-Token', token).send({ planGb: null }).expect(200);
    assert.equal((await agent.get('/api/admin/storage')).body.planGb, null);
  } finally { s.db.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
