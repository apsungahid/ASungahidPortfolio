// Demo content for development: npm run seed [-- --reset].
// Source of truth is public/js/seed.js, which the front end also uses as its empty-state preview.
// Every photo is a generated placeholder (no file); real uploads replace them.
import { pathToFileURL } from 'node:url';
import { SAMPLE } from '../public/js/seed.js';
import { uniqueSlug } from './slug.js';

const CONTENT_TABLES = ['photo_categories', 'photos', 'categories', 'series', 'gear_items'];
const GEAR_KIND = { tc: 'teleconverter' };
const LONG_EDGE = 3000; // nominal size for placeholders, so width/height/aspect stay consistent

export const hasContent = db =>
  CONTENT_TABLES.some(t => db.prepare(`SELECT EXISTS (SELECT 1 FROM ${t})`).pluck().get() === 1) ||
  db.prepare('SELECT EXISTS (SELECT 1 FROM site)').pluck().get() === 1;

function size(ar) {
  return ar >= 1 ? { width: LONG_EDGE, height: Math.round(LONG_EDGE / ar) } : { width: Math.round(LONG_EDGE * ar), height: LONG_EDGE };
}

// Writes SAMPLE into an empty database. With reset, clears demo-able content first
// (site, photos, categories, series, gear). Never touches admin, inquiries or plans.
export function seedDemo(db, { reset = false } = {}) {
  return db.transaction(() => {
    if (reset) { for (const t of [...CONTENT_TABLES, 'site']) db.prepare(`DELETE FROM ${t}`).run(); }
    else if (hasContent(db)) throw new Error('The database already has content. Run with --reset to replace site, photos, categories, series and gear.');

    const S = SAMPLE.site;
    db.prepare(`INSERT INTO site (id, name, tagline, email, location, instagram, facebook, facebook_share, currency,
        deposit_pct, rush_pct, turnaround_days, rates_json, usage_json, travel_json)
      VALUES (1, @name, @tagline, @email, @location, @instagram, @facebook, @facebookShare, @currency,
        @depositPct, @rushPct, @turnaroundDays, @rates, @usage, @travel)`).run({
      name: S.name, tagline: S.tagline, email: S.email, location: S.location,
      instagram: S.social.instagram, facebook: S.social.facebook, facebookShare: S.social.facebookShare,
      currency: 'USD', // placeholder figures are USD until the owner sets the real rate card
      depositPct: S.depositPct, rushPct: S.rushPct, turnaroundDays: S.turnaroundDays,
      rates: JSON.stringify(S.rates), usage: JSON.stringify(S.usage), travel: JSON.stringify(S.travel)
    });

    const catId = new Map(), slugs = new Set();
    const addCat = db.prepare('INSERT INTO categories (name, slug, sort_order) VALUES (?, ?, ?)');
    const allCats = [...new Set([...S.categories, ...SAMPLE.photos.flatMap(p => p.categories || [p.category])])];
    allCats.forEach((name, i) => { const s = uniqueSlug(name, slugs); slugs.add(s); catId.set(name, addCat.run(name, s, i).lastInsertRowid); });

    const seriesId = new Map(), seriesSlugs = new Set();
    const addSeries = db.prepare('INSERT INTO series (title, slug, blurb, year, sort_order) VALUES (?, ?, ?, ?, ?)');
    SAMPLE.series.forEach((s, i) => { const sl = uniqueSlug(s.title, seriesSlugs); seriesSlugs.add(sl); seriesId.set(s.id, addSeries.run(s.title, sl, s.blurb, s.year, i).lastInsertRowid); });

    const addPhoto = db.prepare(`INSERT INTO photos (title, series_id, file, width, height, aspect_ratio, lock_crop, hero,
        alt, caption, notes, location, year, exif_json, tags_json, sort_order, art_json)
      VALUES (@title, @seriesId, '', @width, @height, @ar, @lockCrop, @hero, NULL, NULL, @notes, @location, @year, @exif, @tags, @order, @art)`);
    const link = db.prepare('INSERT INTO photo_categories (photo_id, category_id) VALUES (?, ?)');
    SAMPLE.photos.forEach((p, i) => {
      const id = addPhoto.run({
        title: p.title, seriesId: seriesId.get(p.series) ?? null, ...size(p.aspectRatio), ar: p.aspectRatio,
        lockCrop: p.lockCrop ? 1 : 0, hero: p.hero ? 1 : 0, notes: p.notes ?? null, location: p.location ?? null,
        year: p.year ?? null, exif: JSON.stringify(p.exif || {}), tags: JSON.stringify(p.tags || []), order: i, art: JSON.stringify(p.art || null)
      }).lastInsertRowid;
      for (const c of new Set(p.categories && p.categories.length ? p.categories : [p.category])) link.run(id, catId.get(c));
    });

    const addGear = db.prepare('INSERT INTO gear_items (kind, name, brand, data_json) VALUES (?, ?, NULL, ?)');
    for (const g of SAMPLE.gear) {
      const { id, kind, name, ...data } = g;
      addGear.run(GEAR_KIND[kind] || kind, name, JSON.stringify(data));
    }
    return { categories: catId.size, series: seriesId.size, photos: SAMPLE.photos.length, gear: SAMPLE.gear.length };
  })();
}

// CLI
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { loadConfig, loadEnvFile } = await import('./config.js');
  const { openDb, migrate } = await import('./db.js');
  loadEnvFile();
  const config = loadConfig();
  if (config.isProd) { console.error('Refusing to load demo content with NODE_ENV=production.'); process.exit(1); }
  const db = openDb(config.dbPath);
  migrate(db);
  try {
    const n = seedDemo(db, { reset: process.argv.includes('--reset') });
    console.log(`Seeded ${n.photos} placeholder photos, ${n.categories} categories, ${n.series} series and ${n.gear} gear items.`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
  finally { db.close(); }
}
