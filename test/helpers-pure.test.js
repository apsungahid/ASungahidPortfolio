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

test('derivative widths never upscale, and the longest side served is 2048px', () => {
  assert.deepEqual(derivativeWidths(6000, 4000), [480, 960, 1600, 2048]);
  assert.deepEqual(derivativeWidths(4000, 6000), [480, 960, 1365], 'portrait: 1365 x 2048');
  assert.deepEqual(derivativeWidths(2048, 1000), [480, 960, 1600, 2048]);
  assert.deepEqual(derivativeWidths(1000, 800), [480, 960, 1000]);
  assert.deepEqual(derivativeWidths(300, 300), [300]);
  assert.equal(jpegWidth(6000, 4000), 1600);
  assert.equal(jpegWidth(4000, 6000), 1066);
  assert.equal(jpegWidth(900, 600), 900);
});

test('mediaUrls is null without a file, and a rebuilt photo gets new file names', () => {
  assert.equal(mediaUrls('', 3000, 2000), null);
  assert.equal(mediaUrls('f00d.heic', 3000, 2000).src, '/media/f00d-1600.jpg');
  const m = mediaUrls('f00d.jpg', 3000, 2000, 2);
  assert.equal(m.src, '/media/f00d-r2-1600.jpg');
  assert.equal(m.large, '/media/f00d-r2-2048.webp');
});

test('link platforms: names, display text when none is given, "Other" last', async () => {
  const { PLATFORMS, platformName, linkText } = await import('../public/js/platforms.js');
  assert.equal(PLATFORMS.at(-1)[0], 'other');
  assert.equal(platformName('x'), 'X (Twitter)');
  assert.equal(linkText({ platform: 'instagram', label: null, url: 'https://www.instagram.com/apsungahid/' }), '@apsungahid');
  assert.equal(linkText({ platform: 'tiktok', label: null, url: 'https://www.tiktok.com/@shots' }), '@shots');
  assert.equal(linkText({ platform: 'facebook', label: null, url: 'https://www.facebook.com/page' }), 'Facebook');
  assert.equal(linkText({ platform: 'other', label: null, url: 'https://www.example.org/x' }), 'example.org');
  assert.equal(linkText({ platform: 'instagram', label: 'Weddings', url: 'https://www.instagram.com/w' }), 'Weddings');
});
