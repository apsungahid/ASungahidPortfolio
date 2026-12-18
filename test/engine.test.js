// The assistant engine is pure (no DOM, no network), so it runs unchanged in Node.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/js/engine.js';
import { SAMPLE } from '../public/js/seed.js';

const S = SAMPLE.site, G = SAMPLE.gear;
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const sum = lines => Math.round(lines.reduce((a, l) => a + l.amount, 0));

test('quote: base rate only for personal use, local, far-off date', () => {
  const q = E.draftQuote({ type: 'portrait', hours: 2, images: 20, usage: 'personal', travel: 'local', date: day(60), name: 'Maria Santos' }, S);
  assert.equal(q.total, 480);
  assert.equal(q.deposit, Math.round(480 * 0.3));
  assert.equal(q.rush, false);
  assert.equal(q.lines.length, 1);
  assert.match(q.emails.acknowledge.body, /^Hi Maria,/);
});

test('quote: extra hours and images, licence uplift, travel, totals add up', () => {
  const q = E.draftQuote({ type: 'portrait', hours: 4, images: 30, usage: 'web', travel: 'regional', date: day(60) }, S);
  const creative = 480 + 2 * 160 + 10 * 20; // base + 2 extra hours + 10 extra images
  assert.equal(q.total, Math.round(creative * 1.25 + 180));
  assert.equal(q.total, sum(q.lines));
});

test('quote: short notice adds the rush surcharge', () => {
  const q = E.draftQuote({ type: 'portrait', hours: 2, images: 20, usage: 'personal', travel: 'local', date: day(5) }, S);
  assert.equal(q.rush, true);
  assert.equal(q.total, Math.round(480 * 1.25));
});

test('quote: never charges less than the base allowance and falls back to the first rate', () => {
  const q = E.draftQuote({ type: 'nonsense', hours: 0, images: 0, usage: 'personal', travel: 'local' }, S);
  assert.equal(q.total, S.rates[0].base);
});

test('gear check: native pairing passes; mount mismatch and unlisted teleconverter fail', () => {
  const ok = E.checkGear({ body: 'g-a1', lens: 'g-200600', tc: '0' }, G);
  assert.equal(ok.checks.find(c => /Mount/.test(c.title)).status, 'ok');
  const bad = E.checkGear({ body: 'g-r5', lens: 'g-200600', tc: '0' }, G);
  assert.equal(bad.checks.find(c => /Mount/.test(c.title)).status, 'fail');
  const tc = E.checkGear({ body: 'g-a1', lens: 'g-85gm', tc: 'g-tc14' }, G);
  assert.equal(tc.checks.find(c => /teleconverter/i.test(c.title)).status, 'fail');
  assert.equal(E.checkGear({ body: '', lens: '' }, G).incomplete, true);
});

test('shoot plan: produces a call sheet, shot list, diagram and Markdown', () => {
  const r = E.planShoot({ type: 'portrait', date: day(30), location: 'Studio' });
  assert.ok(r.schedule.length > 3);
  assert.ok(r.shots.length > 3);
  assert.match(r.diagram, /^<svg/);
  assert.match(r.markdown, /^# /);
  assert.equal(r.header.location, 'Studio');
});

test('captions: drafted from title, EXIF and notes; crop-locked frames are flagged', () => {
  const photos = SAMPLE.photos.slice(0, 2);
  const r = E.draftCaptions(photos, {}, S);
  assert.equal(r.items.length, 2);
  for (const i of r.items) { assert.ok(i.alt.length > 0 && i.alt.length <= 125, 'alt under 125 chars'); assert.ok(i.caption.length > 0); }
  assert.equal(r.items[0].lockCrop, true);
  assert.match(r.markdown, /Heron at first light/);
});
