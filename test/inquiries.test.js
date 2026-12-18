import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { loadConfig } from '../server/config.js';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { seedDemo } from '../server/seed.js';
import { setAdmin } from '../server/auth.js';
import { createMailer } from '../server/mail.js';
import { validateInquiry } from '../public/js/inquiry-rules.js';
import { SAMPLE } from '../public/js/seed.js';

const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const valid = (over = {}) => ({
  name: 'Maria Santos', email: 'Maria@Example.test', phone: '+63 917 000 0000', type: 'portrait', date: day(30), altDate: '',
  location: 'Quezon City', hours: 2, images: 20, usage: 'web', travel: 'local', budget: '1-3k',
  message: 'Family portraits at home, late afternoon light, two kids and a dog.', consent: true, ...over
});

function build({ seed = true, smtp = false } = {}) {
  const config = loadConfig({ NODE_ENV: 'test', ...(smtp ? { SMTP_HOST: 'smtp.example.test', NOTIFY_EMAIL: 'owner@example.test', SMTP_FROM: 'Portfolio <owner@example.test>' } : {}) });
  const db = openDb(':memory:'); migrate(db); if (seed) seedDemo(db);
  const sent = [];
  const transport = { sendMail: async m => { sent.push(m); return { messageId: 'x' }; } };
  const mailer = createMailer(config, smtp ? transport : null);
  return { app: createApp({ config, db, mailer }), db, sent };
}
const flush = () => new Promise(r => setImmediate(r));

describe('POST /api/inquiries', () => {
  test('stores a valid enquiry with status new and returns a reference', async () => {
    const { app, db } = build();
    const res = await request(app).post('/api/inquiries').send(valid()).expect(201);
    assert.match(res.body.reference, /^Q-\d{6}-[0-9A-F]{6}$/);
    const row = db.prepare('SELECT * FROM inquiries').get();
    assert.equal(row.status, 'new');
    assert.equal(row.email, 'maria@example.test');
    assert.equal(row.shoot_type, 'portrait');
    assert.equal(row.hours, 2); assert.equal(row.images, 20);
    assert.equal(row.usage, 'web'); assert.equal(row.budget, '1-3k');
    assert.equal(row.alt_date, null);
    assert.ok(row.consent_at);
    assert.equal(row.reference, res.body.reference);
    assert.doesNotMatch(JSON.stringify(res.body), /maria/i);
  });

  test('re-validates on the server with the shared rules and reports the field', async () => {
    const { app, db } = build();
    const cases = [
      [{ email: 'not-an-email' }, 'email'], [{ date: day(-3) }, 'date'], [{ date: day(800) }, 'date'], [{ type: 'wedding' }, 'type'],
      [{ usage: 'billboard' }, 'usage'], [{ hours: 0 }, 'hours'], [{ images: 1000 }, 'images'], [{ message: 'too short' }, 'message'],
      [{ name: 'A' }, 'name'], [{ phone: 'call me maybe' }, 'phone'], [{ location: '' }, 'location']
    ];
    for (const [over, field] of cases) {
      const res = await request(app).post('/api/inquiries').send(valid(over)).expect(400);
      assert.equal(res.body.field, field, JSON.stringify(over));
      assert.equal(typeof res.body.error, 'string');
    }
    assert.equal(db.prepare('SELECT COUNT(*) FROM inquiries').pluck().get(), 0);
  });

  test('rejects missing consent, unknown fields, bad budgets and oversized text', async () => {
    const { app } = build();
    await request(app).post('/api/inquiries').send(valid({ consent: false })).expect(400);
    await request(app).post('/api/inquiries').send(valid({ status: 'booked' })).expect(400);
    await request(app).post('/api/inquiries').send(valid({ budget: 'a million' })).expect(400);
    await request(app).post('/api/inquiries').send(valid({ message: 'x'.repeat(2001) })).expect(400);
    await request(app).post('/api/inquiries').send(valid({ message: 'x'.repeat(1600) })).expect(400); // shared rule: 1,500 max
    await request(app).post('/api/inquiries').type('form').send('name=x').expect(400);
  });

  test('honeypot submissions look successful but are not stored or emailed', async () => {
    const { app, db, sent } = build({ smtp: true });
    const res = await request(app).post('/api/inquiries').send(valid({ website: 'http://spam.example' })).expect(201);
    assert.equal(res.body.ok, true);
    await flush();
    assert.equal(db.prepare('SELECT COUNT(*) FROM inquiries').pluck().get(), 0);
    assert.equal(sent.length, 0);
  });

  test('is rate limited to 5 per hour per IP', async () => {
    const { app } = build();
    for (let i = 0; i < 8; i++) await request(app).post('/api/inquiries').send(valid({ email: 'bad' })).expect(400); // rejected posts do not count
    for (let i = 0; i < 5; i++) await request(app).post('/api/inquiries').send(valid()).expect(201);
    const res = await request(app).post('/api/inquiries').send(valid()).expect(429);
    assert.match(res.body.error, /Too many enquiries/);
  });

  test('validates against the sample rate card when the site is not set up yet', async () => {
    const { app } = build({ seed: false });
    await request(app).post('/api/inquiries').send(valid({ type: SAMPLE.site.rates[0].key })).expect(201);
  });

  test('emails the photographer when SMTP is configured, with reply-to set to the client', async () => {
    const { app, sent } = build({ smtp: true });
    await request(app).post('/api/inquiries').send(valid({ name: 'Maria\r\nBcc: evil@example.test' })).expect(400); // one-line fields refuse CR/LF
    await request(app).post('/api/inquiries').send(valid({ name: 'Maria Santos' })).expect(201);
    await flush();
    assert.equal(sent.length, 1);
    const m = sent[0];
    assert.equal(m.to, 'owner@example.test');
    assert.equal(m.from, 'Portfolio <owner@example.test>');
    assert.equal(m.replyTo.address, 'maria@example.test');
    assert.match(m.subject, /^New enquiry: Maria Santos, Portrait session, \d{4}-\d{2}-\d{2}$/);
    assert.match(m.text, /Family portraits at home/);
    assert.match(m.text, /Usage: Web and social, 1 year/);
  });

  test('a failing mail server does not lose the enquiry', async () => {
    const config = loadConfig({ NODE_ENV: 'test', SMTP_HOST: 'smtp.example.test', NOTIFY_EMAIL: 'o@example.test' });
    const db = openDb(':memory:'); migrate(db); seedDemo(db);
    const mailer = createMailer(config, { sendMail: async () => { throw new Error('connection refused'); } });
    const app = createApp({ config, db, mailer });
    const errLog = console.error; const logged = []; console.error = (...a) => logged.push(a.join(' '));
    try {
      await request(app).post('/api/inquiries').send(valid()).expect(201);
      await flush(); await flush();
    } finally { console.error = errLog; }
    assert.equal(db.prepare('SELECT COUNT(*) FROM inquiries').pluck().get(), 1);
    assert.ok(logged.some(l => /notification failed: connection refused/.test(l)));
  });
});

describe('mailer', () => {
  test('is a no-op without SMTP settings', async () => {
    const m = createMailer(loadConfig({ NODE_ENV: 'test' }));
    assert.equal(m.enabled, false);
    assert.deepEqual(await m.notifyInquiry({}, {}), { sent: false, reason: 'disabled' });
  });
  test('strips line breaks from the subject and reply-to name', async () => {
    const sent = [];
    const m = createMailer(loadConfig({ NODE_ENV: 'test', SMTP_HOST: 'h', NOTIFY_EMAIL: 'o@example.test' }), { sendMail: async x => sent.push(x) });
    await m.notifyInquiry({ reference: 'Q', name: 'Eve\r\nBcc: x@example.test', email: 'e@example.test', shoot_type: 'portrait', event_date: '2027-01-01', message: 'm' }, SAMPLE.site);
    assert.doesNotMatch(sent[0].subject, /[\r\n]/);
    assert.doesNotMatch(sent[0].replyTo.name, /[\r\n]/);
  });
  test('SMTP_SECURE defaults from the port', () => {
    assert.equal(loadConfig({ SMTP_HOST: 'h', SMTP_PORT: '465' }).smtp.secure, true);
    assert.equal(loadConfig({ SMTP_HOST: 'h', SMTP_PORT: '587' }).smtp.secure, false);
    assert.equal(loadConfig({ SMTP_HOST: 'h', SMTP_PORT: '2525', SMTP_SECURE: 'true' }).smtp.secure, true);
  });
});

describe('admin inquiries', () => {
  async function signedIn() {
    const ctx = build();
    await setAdmin(ctx.db, 'owner@example.test', 'correct horse battery');
    const agent = request.agent(ctx.app);
    const { body } = await agent.post('/api/admin/login').send({ email: 'owner@example.test', password: 'correct horse battery' }).expect(200);
    return { ...ctx, agent, token: body.csrfToken };
  }

  test('a submitted enquiry appears in the Studio list; status and notes changes persist', async () => {
    const s = await signedIn();
    await request(s.app).post('/api/inquiries').send(valid()).expect(201);
    await request(s.app).post('/api/inquiries').send(valid({ name: 'Second Client', type: 'wildlife' })).expect(201);
    const list = (await s.agent.get('/api/admin/inquiries').expect(200)).body;
    assert.equal(list.length, 2);
    const maria = list.find(q => q.name === 'Maria Santos');
    assert.equal(maria.status, 'new'); assert.equal(maria.type, 'portrait'); assert.equal(maria.hours, 2);
    const up = (await s.agent.patch('/api/admin/inquiries/' + maria.id).set('X-CSRF-Token', s.token).send({ status: 'replied', adminNotes: 'Sent quote, follow up Friday' }).expect(200)).body;
    assert.equal(up.status, 'replied'); assert.equal(up.adminNotes, 'Sent quote, follow up Friday');
    // persists: fresh read, and filter by status
    const again = (await s.agent.get('/api/admin/inquiries?status=replied').expect(200)).body;
    assert.deepEqual(again.map(q => q.id), [maria.id]);
    assert.equal(again[0].adminNotes, 'Sent quote, follow up Friday');
    await s.agent.patch('/api/admin/inquiries/' + maria.id).set('X-CSRF-Token', s.token).send({ status: 'booked' }).expect(200);
    assert.equal(s.db.prepare('SELECT status, admin_notes FROM inquiries WHERE id = ?').get(maria.id).admin_notes, 'Sent quote, follow up Friday');
    assert.equal(s.db.prepare('SELECT status FROM inquiries WHERE id = ?').pluck().get(maria.id), 'booked');
  });

  test('rejects bad statuses, empty patches, unknown ids, and requests without CSRF or a session', async () => {
    const s = await signedIn();
    await request(s.app).post('/api/inquiries').send(valid()).expect(201);
    const qid = s.db.prepare('SELECT id FROM inquiries').pluck().get();
    const T = r => r.set('X-CSRF-Token', s.token);
    await T(s.agent.patch('/api/admin/inquiries/' + qid)).send({ status: 'lost' }).expect(400);
    await T(s.agent.patch('/api/admin/inquiries/' + qid)).send({}).expect(400);
    await T(s.agent.patch('/api/admin/inquiries/' + qid)).send({ email: 'x@example.test' }).expect(400);
    await T(s.agent.patch('/api/admin/inquiries/99999')).send({ status: 'replied' }).expect(404);
    await s.agent.patch('/api/admin/inquiries/' + qid).send({ status: 'replied' }).expect(403);
    await s.agent.get('/api/admin/inquiries?status=lost').expect(400);
    await request(s.app).get('/api/admin/inquiries').expect(401);
  });
});

test('shared rules: same verdicts in Node as in the browser module', () => {
  assert.deepEqual(validateInquiry(valid(), SAMPLE.site), {});
  assert.ok(validateInquiry(valid({ consent: false }), SAMPLE.site).consent);
});
