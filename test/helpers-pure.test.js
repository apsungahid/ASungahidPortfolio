import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify, uniqueSlug } from '../server/slug.js';
import { derivativeWidths, jpegWidth, mediaUrls } from '../server/media.js';

test('slugify', () => {
  assert.equal(slugify('Still Life, Edged'), 'still-life-edged');
  assert.equal(slugify('  Café & Crème  '), 'cafe-and-creme');
  assert.equal(slugify('Ñandú — 2025!'), 'nandu-2025');
  assert.equal(slugify('!!!'), 'untitled');
  assert.ok(slugify('a'.repeat(200)).length <= 80);
});

test('uniqueSlug', () => {
  assert.equal(uniqueSlug('Wildlife', new Set(['wildlife', 'wildlife-2'])), 'wildlife-3');
  assert.equal(uniqueSlug('Portraits', () => false), 'portraits');
});

test('derivative widths never upscale', () => {
  assert.deepEqual(derivativeWidths(6000), [480, 960, 1600, 2400]);
  assert.deepEqual(derivativeWidths(2400), [480, 960, 1600, 2400]);
  assert.deepEqual(derivativeWidths(1000), [480, 960, 1000]);
  assert.deepEqual(derivativeWidths(300), [300]);
  assert.equal(jpegWidth(6000), 1600);
  assert.equal(jpegWidth(900), 900);
});

test('mediaUrls is null without a file', () => {
  assert.equal(mediaUrls('', 3000), null);
  assert.equal(mediaUrls('f00d.heic', 3000).src, '/media/f00d-1600.jpg');
});
