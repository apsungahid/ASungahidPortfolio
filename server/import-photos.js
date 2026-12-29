// CLI: load a folder of photos into the database, through the same pipeline as an upload.
//   npm run import-photos -- <folder> [--album "Title"] [--category "Name"] [--match text] [--manifest file.json] [--append]
// Without a manifest every JPEG, PNG, WebP or AVIF in the folder is added (titles from the file names).
// A manifest gives albums, titles, descriptions, categories, the slideshow and album covers:
//   { "albums": [{ "title", "year", "blurb", "cover": "file.jpg" }],
//     "photos": [{ "file", "title", "alt", "caption", "location", "album", "categories": [], "featured": true }] }
// It refuses to add to a database that already has photos unless --append is given.
// Uses DATA_DIR from .env (or the environment), like the server.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { processImage, removePhotoFiles } from './images.js';
import { watermarkText } from './brand.js';
import { uniqueSlug, RESERVED_ALBUM_SLUGS } from './slug.js';

const IMAGE_RE = /\.(jpe?g|png|webp|avif)$/i;
const titleFromFilename = n => String(n).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';

export async function importPhotos(db, dirs, folder, { manifest = null, album = null, categories = [], match = null, append = false, log = () => {} } = {}) {
  if (!append && db.prepare('SELECT EXISTS (SELECT 1 FROM photos)').pluck().get()) throw new Error('This database already has photos. Add --append to add more.');
  const files = (await readdir(folder)).filter(f => IMAGE_RE.test(f) && (!match || f.toLowerCase().includes(match.toLowerCase()))).sort();
  const plan = manifest
    ? manifest.photos.map(p => { if (!files.includes(p.file)) throw new Error(`Not found in the folder (or not a JPEG, PNG, WebP or AVIF): ${p.file}`); return p; })
    : files.map(f => ({ file: f, title: titleFromFilename(f), album, categories }));

  // Process every file first, so a bad one leaves the database untouched.
  const made = [];
  try {
    for (const [i, p] of plan.entries()) {
      log(`(${i + 1}/${plan.length}) ${p.file}`);
      made.push(await processImage(await readFile(path.join(folder, p.file)), dirs, { watermark: watermarkText(db) }));
    }
  } catch (e) { await Promise.all(made.map(m => removePhotoFiles(m, dirs))); throw e; }

  return db.transaction(() => {
    const slugTaken = t => db.prepare(`SELECT 1 FROM ${t} WHERE slug = ?`).pluck();
    const nextOrder = t => db.prepare(`SELECT COALESCE(MAX(sort_order), -1) + 1 FROM ${t}`).pluck().get();
    const albumIds = new Map(), catIds = new Map();
    const albumInfo = new Map((manifest?.albums || []).map(a => [a.title, a]));
    const albumId = title => {
      if (!title) return null;
      if (albumIds.has(title)) return albumIds.get(title);
      const found = db.prepare('SELECT id FROM albums WHERE title = ?').pluck().get(title);
      const a = albumInfo.get(title) || {};
      const aid = found ?? db.prepare('INSERT INTO albums (title, slug, blurb, year, sort_order) VALUES (?, ?, ?, ?, ?)')
        .run(title, uniqueSlug(title, s => RESERVED_ALBUM_SLUGS.has(s) || !!slugTaken('albums').get(s)), a.blurb ?? null, a.year ?? null, nextOrder('albums')).lastInsertRowid;
      albumIds.set(title, aid); return aid;
    };
    const catId = n => {
      if (catIds.has(n)) return catIds.get(n);
      const found = db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE').pluck().get(n);
      const cid = found ?? db.prepare('INSERT INTO categories (name, slug, sort_order) VALUES (?, ?, ?)').run(n, uniqueSlug(n, s => !!slugTaken('categories').get(s)), nextOrder('categories')).lastInsertRowid;
      catIds.set(n, cid); return cid;
    };
    const ins = db.prepare(`INSERT INTO photos (title, album_id, file, width, height, aspect_ratio, alt, caption, location, year, exif_json, sort_order, featured, featured_order, gps_lat, gps_lng)
      VALUES (@title, @albumId, @file, @width, @height, @aspectRatio, @alt, @caption, @location, @year, @exif, @order, @featured, @featuredOrder, @gpsLat, @gpsLng)`);
    const link = db.prepare('INSERT INTO photo_categories (photo_id, category_id) VALUES (?, ?)');
    let order = nextOrder('photos'), fo = db.prepare('SELECT COALESCE(MAX(featured_order), -1) + 1 FROM photos WHERE featured = 1').pluck().get();
    for (const al of manifest?.albums || []) albumId(al.title); // albums in the manifest's order
    const idByFile = new Map();
    plan.forEach((p, i) => {
      const m = made[i];
      const pid = ins.run({ title: p.title || titleFromFilename(p.file), albumId: albumId(p.album), file: m.file, width: m.width, height: m.height, aspectRatio: m.aspectRatio,
        alt: p.alt ?? null, caption: p.caption ?? null, location: p.location ?? null, year: m.year ?? albumInfo.get(p.album)?.year ?? null, exif: JSON.stringify(m.exif), order: order++,
        featured: p.featured ? 1 : 0, featuredOrder: p.featured ? fo++ : 0, gpsLat: m.gps?.lat ?? null, gpsLng: m.gps?.lng ?? null }).lastInsertRowid;
      for (const c of new Set(p.categories || [])) link.run(pid, catId(c));
      idByFile.set(p.file, pid);
    });
    for (const a of manifest?.albums || []) if (a.cover && idByFile.has(a.cover)) db.prepare('UPDATE albums SET cover_photo_id = ? WHERE id = ?').run(idByFile.get(a.cover), albumId(a.title));
    return { photos: plan.length, albums: albumIds.size, categories: catIds.size };
  })();
}

// CLI
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
  const folder = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && args[i - 1] !== '--append'));
  if (!folder) { console.error('Usage: npm run import-photos -- <folder> [--album "Title"] [--category "Name"] [--match text] [--manifest file.json] [--append]'); process.exit(1); }
  const { loadConfig, loadEnvFile } = await import('./config.js');
  const { openDb, migrate } = await import('./db.js');
  loadEnvFile();
  const config = loadConfig();
  const db = openDb(config.dbPath);
  migrate(db);
  try {
    const manifest = opt('--manifest') ? JSON.parse(await readFile(opt('--manifest'), 'utf8')) : null;
    const n = await importPhotos(db, { uploadsDir: config.uploadsDir, mediaDir: config.mediaDir }, folder, {
      manifest, album: opt('--album'), categories: opt('--category') ? [opt('--category')] : [], match: opt('--match'), append: args.includes('--append'), log: m => console.log(m)
    });
    console.log(`Added ${n.photos} photos (${n.albums} albums, ${n.categories} categories) to ${config.dbPath}.`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
  finally { db.close(); }
}
