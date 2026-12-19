// Demo content for development: npm run seed [-- --reset].
// Every photo is a generated placeholder scene (sky, sun and hills), run through the same image
// pipeline as a real upload, so the pages show real files. Real uploads replace them.
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { uniqueSlug } from './slug.js';
import { processImage, removePhotoFiles } from './images.js';
import { watermarkText } from './brand.js';

const CONTENT_TABLES = ['photo_categories', 'photos', 'categories', 'albums'];
const LONG_EDGE = 1600;

export const DEMO = {
  site: {
    name: 'A. Sungahid Photography', tagline: 'Animals, people and places, in the light they were given.',
    email: 'studio@example.com', location: 'Philippines, working worldwide',
    instagram: 'https://www.instagram.com/apsungahid', facebook: 'https://www.facebook.com/apsungahidstories', facebookShare: 'https://www.facebook.com/share/1AF8MPJDG9/'
  },
  categories: ['Wildlife', 'Underwater', 'Landscape', 'Street', 'Portraits'],
  albums: [
    { title: 'Gentle Giants', year: 2026, blurb: 'Placeholder album. Replace it with your own photos in the admin.' },
    { title: 'Mountain Mornings', year: 2025, blurb: 'Placeholder album.' },
    { title: 'City After Dark', year: 2025, blurb: 'Placeholder album.' },
    { title: 'Faces of the Market', year: 2024, blurb: 'Placeholder album.' },
    { title: 'Island Days', year: 2024, blurb: 'Placeholder album.' }
  ],
  // [title, album index, aspect ratio, hue, categories, featured]
  photos: [
    ['Blue hour dive', 0, 1.5, 200, ['Underwater', 'Wildlife'], true],
    ['Shadow below', 0, 0.667, 210, ['Underwater'], false],
    ['Surface light', 0, 1.333, 190, ['Underwater', 'Wildlife'], false],
    ['The long glide', 0, 1.778, 205, ['Wildlife'], false],
    ['First light ridge', 1, 1.5, 28, ['Landscape'], true],
    ['Cloud sea', 1, 1.778, 35, ['Landscape'], false],
    ['Pine silhouette', 1, 0.8, 18, ['Landscape'], false],
    ['Summit wind', 1, 1.5, 40, ['Landscape'], false],
    ['Neon crossing', 2, 1.5, 300, ['Street'], true],
    ['Last jeepney', 2, 0.667, 280, ['Street'], false],
    ['Rain glow', 2, 1.333, 320, ['Street'], false],
    ['The fish seller', 3, 0.8, 12, ['Portraits', 'Street'], false],
    ['Morning trade', 3, 1.5, 22, ['Street'], false],
    ['Two brothers', 3, 0.667, 8, ['Portraits'], true],
    ['Old hands', 3, 1, 15, ['Portraits'], false],
    ['Low tide', 4, 1.778, 175, ['Landscape'], true],
    ['Kingfisher', 4, 1.333, 140, ['Wildlife'], false],
    ['Outrigger', 4, 1.5, 185, ['Landscape'], false]
  ]
};

export const hasContent = db =>
  CONTENT_TABLES.some(t => db.prepare(`SELECT EXISTS (SELECT 1 FROM ${t})`).pluck().get() === 1) ||
  db.prepare('SELECT EXISTS (SELECT 1 FROM site)').pluck().get() === 1;

// A simple landscape: gradient sky, a sun, three layers of hills. Colours follow the hue.
export function sceneSvg(ar, hue, seed = 1) {
  const w = ar >= 1 ? LONG_EDGE : Math.round(LONG_EDGE * ar), h = ar >= 1 ? Math.round(LONG_EDGE / ar) : LONG_EDGE;
  const hsl = (dh, s, l) => `hsl(${(hue + dh + 360) % 360},${s}%,${l}%)`;
  const hill = (base, amp, k, fill) => {
    const pts = [];
    for (let i = 0; i <= 12; i++) { const x = (w * i) / 12; pts.push(`${x.toFixed(0)},${(h * base + Math.sin(i * k + seed) * h * amp).toFixed(0)}`); }
    return `<polygon fill="${fill}" points="0,${h} ${pts.join(' ')} ${w},${h}"/>`;
  };
  return { w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hsl(0, 45, 22)}"/><stop offset="1" stop-color="${hsl(30, 60, 62)}"/></linearGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
    <circle cx="${(w * (0.25 + (seed % 5) / 10)).toFixed(0)}" cy="${(h * 0.42).toFixed(0)}" r="${(Math.min(w, h) * 0.07).toFixed(0)}" fill="${hsl(40, 90, 85)}"/>
    ${hill(0.62, 0.05, 0.9, hsl(-10, 25, 38))}${hill(0.72, 0.04, 1.3, hsl(-20, 25, 24))}${hill(0.84, 0.03, 1.7, hsl(-30, 25, 12))}
  </svg>` };
}
const sceneJpeg = (ar, hue, seed) => sharp(Buffer.from(sceneSvg(ar, hue, seed).svg)).jpeg({ quality: 88 }).toBuffer();

// Writes DEMO into an empty database and generates its image files. With reset, first removes
// the site, albums, categories and photos (and the photos' files). Never touches the admin account.
export async function seedDemo(db, dirs, { reset = false, photos: limit = Infinity } = {}) {
  if (reset) {
    for (const row of db.prepare('SELECT file FROM photos').all()) if (row.file) await removePhotoFiles(row, dirs);
    db.transaction(() => { for (const t of [...CONTENT_TABLES, 'site']) db.prepare(`DELETE FROM ${t}`).run(); })();
  } else if (hasContent(db)) throw new Error('The database already has content. Run with --reset to replace the site, albums, categories and photos.');

  const list = DEMO.photos.slice(0, limit), made = [];
  try {
    for (const [, , ar, hue] of list) made.push(await processImage(await sceneJpeg(ar, hue, made.length + 1), dirs, { watermark: watermarkText(db) }));
  } catch (e) { await Promise.all(made.map(m => removePhotoFiles(m, dirs))); throw e; }

  return db.transaction(() => {
    const S = DEMO.site;
    db.prepare(`INSERT INTO site (id, name, tagline, email, location, links_json)
      VALUES (1, @name, @tagline, @email, @location, @links)`).run({ ...S, links: JSON.stringify([
      { platform: 'instagram', label: null, url: S.instagram }, { platform: 'facebook', label: null, url: S.facebook }, { platform: 'facebook', label: 'Share page', url: S.facebookShare }]) });
    const catId = new Map(), catSlugs = new Set();
    DEMO.categories.forEach((name, i) => { const s = uniqueSlug(name, catSlugs); catSlugs.add(s); catId.set(name, db.prepare('INSERT INTO categories (name, slug, sort_order) VALUES (?, ?, ?)').run(name, s, i).lastInsertRowid); });
    const albumIds = [], albumSlugs = new Set();
    DEMO.albums.forEach((a, i) => { const s = uniqueSlug(a.title, albumSlugs); albumSlugs.add(s); albumIds.push(db.prepare('INSERT INTO albums (title, slug, blurb, year, sort_order) VALUES (?, ?, ?, ?, ?)').run(a.title, s, a.blurb, a.year, i).lastInsertRowid); });
    const addPhoto = db.prepare(`INSERT INTO photos (title, album_id, file, width, height, aspect_ratio, featured, featured_order, alt, year, sort_order)
      VALUES (@title, @albumId, @file, @width, @height, @aspectRatio, @featured, @featuredOrder, @alt, @year, @order)`);
    const link = db.prepare('INSERT INTO photo_categories (photo_id, category_id) VALUES (?, ?)');
    let fo = 0;
    list.forEach(([title, ai, , , cats, featured], i) => {
      const m = made[i];
      const pid = addPhoto.run({ title, albumId: albumIds[ai], file: m.file, width: m.width, height: m.height, aspectRatio: m.aspectRatio,
        featured: featured ? 1 : 0, featuredOrder: featured ? fo++ : 0, alt: `Placeholder landscape: ${title}`, year: DEMO.albums[ai].year, order: i }).lastInsertRowid;
      for (const c of cats) link.run(pid, catId.get(c));
    });
    return { photos: list.length, albums: albumIds.length, categories: catId.size };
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
    const n = await seedDemo(db, { uploadsDir: config.uploadsDir, mediaDir: config.mediaDir }, { reset: process.argv.includes('--reset') });
    console.log(`Seeded ${n.photos} placeholder photos in ${n.albums} albums and ${n.categories} categories.`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
  finally { db.close(); }
}
