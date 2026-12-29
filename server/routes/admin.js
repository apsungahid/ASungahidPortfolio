// Admin API. Mounted behind requireAdmin + csrf in app.js.
import { mkdir, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { parse, httpError } from '../validate.js';
import { uniqueSlug, RESERVED_ALBUM_SLUGS } from '../slug.js';
import * as S from '../serialize.js';
import { photoQueries } from '../photos.js';
import { processImage, removePhotoFiles, MAX_FILE_BYTES, MAX_FILES } from '../images.js';
import { watermarkText, siteName } from '../brand.js';
import sharp from 'sharp';
import { suggestWords } from '../ai.js';
import { aiProviders } from '../llm.js';
import { PLATFORM_KEYS } from '../../public/js/platforms.js';

// ---- shared field rules ----------------------------------------------------
const blankToNull = v => (typeof v === 'string' && v.trim() === '' ? null : v);
const text = max => z.preprocess(blankToNull, z.string().trim().max(max).nullable());
const name = max => z.string().trim().min(1, 'is required').max(max);
const id = z.coerce.number().int().positive();
const year = z.preprocess(blankToNull, z.coerce.number().int().min(1900).max(2200).nullable());
const ids = z.array(id).max(1000).refine(a => new Set(a).size === a.length, 'contains duplicates');
const httpsUrl = z.preprocess(blankToNull, z.url().max(300).refine(u => u.startsWith('https://'), 'must start with https://').nullable());
const num = (min, max) => z.coerce.number().min(min).max(max);

const exifSchema = z.object({
  camera: text(120), lens: text(120), focal: num(0, 5000).nullable(), aperture: num(0, 128).nullable(),
  shutter: text(20), iso: z.coerce.number().int().min(0).max(10_000_000).nullable(), wb: text(40), flash: text(200)
}).partial().strict();
const tags = z.array(z.string().trim().min(1).max(40)).max(30).transform(a => [...new Set(a)]);

const photoPatch = z.object({
  title: name(120), alt: text(250), caption: text(1000), notes: text(2000), location: text(120), year,
  albumId: z.preprocess(blankToNull, id.nullable()), categoryIds: ids.max(20),
  lockCrop: z.boolean(), featured: z.boolean(), exif: exifSchema, tags,
  lat: z.number().min(-90).max(90).nullable(), lng: z.number().min(-180).max(180).nullable()
}).partial().strict().refine(v => ('lat' in v) === ('lng' in v) && (v.lat == null) === (v.lng == null), { message: 'Send both latitude and longitude, or neither.', path: ['lat'] });

const phone = z.preprocess(blankToNull, z.string().trim().max(40).regex(/^[+0-9 ()./-]+$/, 'may only contain digits, spaces and + ( ) - . /').nullable());
// A link: platform from the list, optional display text, an https address (required).
const link = z.object({
  platform: z.enum(PLATFORM_KEYS, { message: 'choose a platform from the list' }),
  label: text(80).optional(),
  url: z.url({ message: 'must be a full web address' }).max(500).refine(u => u.startsWith('https://'), 'must start with https://')
}).strict();
const siteSchema = z.object({
  name: name(80), tagline: text(200), email: z.preprocess(blankToNull, z.email().max(200).nullable()), phone: phone.optional(), location: text(120),
  links: z.array(link).max(30).optional()
}).strict();
// PATCH: only the fields sent change (links, when sent, replace the whole list).
const sitePatch = siteSchema.partial().strict();
const pageSchema = z.object({
  title: name(80), intro: text(400), body: text(10000), photoId: z.preprocess(blankToNull, id.nullable())
}).partial({ intro: true, body: true, photoId: true }).strict();
const pageSlug = z.enum(['about', 'contact']);

const albumCreate = z.object({ title: name(120), blurb: text(1000).optional(), year: year.optional() }).strict();
const albumPatch = z.object({ title: name(120), blurb: text(1000), year, coverPhotoId: z.preprocess(blankToNull, id.nullable()) }).partial().strict();
const categoryCreate = z.object({ name: name(40) }).strict();
const categoryPatch = z.object({ name: name(40), sortOrder: z.coerce.number().int().min(0).max(100000), coverPhotoId: z.preprocess(blankToNull, id.nullable()) }).partial().strict();
const reorder = z.object({ ids: ids.min(1) }).strict();
const featuredList = z.object({ ids: ids.max(50) }).strict();

// multipart text fields arrive as strings or arrays; accept "x" and "x[]" names.
const many = (body, key) => [body[key], body[key + '[]']].flat().filter(v => v != null);
const uploadFields = z.object({
  categoryIds: z.array(id).max(20).default([]),
  newCategories: z.array(name(40)).max(20).default([]),
  albumId: z.preprocess(blankToNull, id.nullable()).default(null),
  titles: z.array(z.string().trim().max(120)).max(MAX_FILES).default([])
});

const titleFromFilename = n => String(n || '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/[^\p{L}\p{N} .,'()&]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';

export function adminRoutes(db, config) {
  const r = Router();
  const photos = photoQueries(db);
  const dirs = { uploadsDir: config.uploadsDir, mediaDir: config.mediaDir };
  const tmpDir = path.join(config.dataDir, 'tmp');

  r.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  const q = {
    categoryById: db.prepare('SELECT * FROM categories WHERE id = ?'),
    categoryByName: db.prepare('SELECT * FROM categories WHERE name = ? COLLATE NOCASE'),
    slugTaken: table => db.prepare(`SELECT 1 FROM ${table} WHERE slug = ? AND id IS NOT ?`),
    nextOrder: table => db.prepare(`SELECT COALESCE(MAX(sort_order), -1) + 1 FROM ${table}`).pluck(),
    albumById: db.prepare('SELECT * FROM albums WHERE id = ?'),
    photoRow: db.prepare('SELECT * FROM photos WHERE id = ?')
  };
  const slugFor = (table, t, selfId = null) => { const st = q.slugTaken(table); return uniqueSlug(t, s => (table === 'albums' && RESERVED_ALBUM_SLUGS.has(s)) || !!st.get(s, selfId)); };
  const mustExist = (stmt, value, what) => { const row = stmt.get(value); if (!row) throw httpError(404, `${what} not found.`); return row; };
  const checkCategories = list => { for (const c of list) if (!q.categoryById.get(c)) throw httpError(400, `categoryIds: category ${c} does not exist`); };
  const checkAlbum = a => { if (a != null && !q.albumById.get(a)) throw httpError(400, `albumId: album ${a} does not exist`); };
  const setCategories = db.transaction((photoId, catIds) => {
    db.prepare('DELETE FROM photo_categories WHERE photo_id = ?').run(photoId);
    const ins = db.prepare('INSERT INTO photo_categories (photo_id, category_id) VALUES (?, ?)');
    for (const c of catIds) ins.run(photoId, c);
  });
  function ensureCategory(n) {
    const found = q.categoryByName.get(n);
    if (found) return found.id;
    return db.prepare('INSERT INTO categories (name, slug, sort_order) VALUES (?, ?, ?)').run(n, slugFor('categories', n), q.nextOrder('categories').get()).lastInsertRowid;
  }
  const reorderTable = (table, list) => db.transaction(() => {
    const exists = db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`), upd = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`);
    for (const x of list) if (!exists.get(x)) throw httpError(400, `ids: ${x} does not exist`);
    list.forEach((x, i) => upd.run(i, x));
  })();
  const categoryOut = cid => photos.categories({ id: cid, withEmpty: true })[0];
  const albumOut = aid => photos.albums({ id: aid, withEmpty: true })[0];

  // ---- photos ----
  r.get('/photos', (req, res) => res.json(photos.find({}, { admin: true })));

  const upload = multer({
    storage: multer.diskStorage({ destination: (req, file, cb) => mkdir(tmpDir, { recursive: true }).then(() => cb(null, tmpDir), cb) }), // random names; client filename never used on disk
    limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES, fields: 200, fieldSize: 10_000, parts: MAX_FILES + 200 }
  }).array('files', MAX_FILES);
  const runUpload = (req, res) => new Promise((resolve, reject) => upload(req, res, e => {
    if (!e) return resolve();
    if (e instanceof multer.MulterError) {
      const msg = { LIMIT_FILE_SIZE: 'Each photo must be 25 MB or smaller.', LIMIT_FILE_COUNT: `Upload at most ${MAX_FILES} photos at a time.`, LIMIT_UNEXPECTED_FILE: 'Send photos in the "files" field.' }[e.code] || 'The upload was not accepted.';
      return reject(httpError(e.code === 'LIMIT_FILE_SIZE' ? 413 : 400, msg));
    }
    reject(e);
  }));

  // Categories are optional: a photo with none still shows under "All" in its album.
  r.post('/photos', async (req, res, next) => {
    const done = [];
    try {
      await runUpload(req, res);
      const files = req.files || [];
      if (!files.length) throw httpError(400, 'Choose at least one photo.');
      const b = req.body || {};
      const f = parse(uploadFields, { categoryIds: many(b, 'categoryIds'), newCategories: many(b, 'newCategories'), albumId: b.albumId, titles: many(b, 'titles') });
      checkCategories(f.categoryIds); checkAlbum(f.albumId);

      for (const file of files) {
        const buf = await readFile(file.path);
        done.push({ ...(await processImage(buf, dirs, { watermark: watermarkText(db) })), original: file.originalname });
      }
      const created = db.transaction(() => {
        const catIds = [...new Set([...f.categoryIds, ...f.newCategories.map(ensureCategory)])];
        let order = q.nextOrder('photos').get();
        const ins = db.prepare(`INSERT INTO photos (title, album_id, file, width, height, aspect_ratio, year, exif_json, sort_order, gps_lat, gps_lng)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        return done.map((d, i) => {
          const pid = ins.run(f.titles[i] || titleFromFilename(d.original), f.albumId, d.file, d.width, d.height, d.aspectRatio, d.year, JSON.stringify(d.exif), order++, d.gps?.lat ?? null, d.gps?.lng ?? null).lastInsertRowid;
          setCategories(pid, catIds);
          return pid;
        });
      })();
      res.status(201).json({ photos: created.map(pid => photos.one(pid, { admin: true })) });
    } catch (e) {
      await Promise.all(done.map(d => removePhotoFiles(d, dirs)));
      next(e);
    } finally {
      await Promise.all((req.files || []).map(file => unlink(file.path).catch(() => {})));
    }
  });

  const nextFeatured = db.prepare('SELECT COALESCE(MAX(featured_order), -1) + 1 FROM photos WHERE featured = 1').pluck();
  r.patch('/photos/:id', (req, res) => {
    const pid = parse(id, req.params.id);
    const cur = mustExist(q.photoRow, pid, 'Photo');
    const v = parse(photoPatch, req.body ?? {});
    if (v.categoryIds) checkCategories(v.categoryIds);
    if ('albumId' in v) checkAlbum(v.albumId);
    const cols = { title: v.title, alt: v.alt, caption: v.caption, notes: v.notes, location: v.location, year: v.year, album_id: v.albumId, lat: v.lat, lng: v.lng,
      lock_crop: v.lockCrop === undefined ? undefined : +v.lockCrop, featured: v.featured === undefined ? undefined : +v.featured,
      exif_json: v.exif && JSON.stringify(Object.fromEntries(Object.entries(v.exif).filter(([, x]) => x != null && x !== ''))), tags_json: v.tags && JSON.stringify(v.tags) };
    const key = { album_id: 'albumId', lock_crop: 'lockCrop', exif_json: 'exif', tags_json: 'tags' };
    const set = Object.entries(cols).filter(([k]) => (key[k] || k) in v);
    if (v.featured && !cur.featured) set.push(['featured_order', nextFeatured.get()]); // newly featured photos go to the end of the slideshow
    db.transaction(() => {
      if (set.length) db.prepare(`UPDATE photos SET ${set.map(([k]) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...Object.fromEntries(set), id: pid });
      if (v.categoryIds) setCategories(pid, v.categoryIds);
    })();
    res.json(photos.one(pid, { admin: true }));
  });

  // Which optional services are set up in .env (the admin hides what is not).
  r.get('/features', (req, res) => res.json({ map: !!config.maptiler, suggest: aiProviders(config).length > 0, ai: aiProviders(config) }));

  // Suggested title, caption and description (Google Gemini). Nothing is saved here.
  const suggestBody = z.object({ hint: text(300) }).partial().strict();
  r.post('/photos/:id/suggest', async (req, res, next) => {
    try {
      const pid = parse(id, req.params.id);
      const row = mustExist(q.photoRow, pid, 'Photo');
      const { hint } = parse(suggestBody, req.body ?? {});
      if (!aiProviders(config).length) throw httpError(503, 'Suggestions are not set up yet: add GEMINI_API_KEY or OPENAI_API_KEY to .env and restart.');
      if (!row.file) throw httpError(400, 'This photo has no image file to describe.');
      let jpeg;
      try { jpeg = await sharp(path.join(dirs.uploadsDir, row.file)).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer(); }
      catch { throw httpError(500, 'The original of this photo could not be read.'); }
      const p = photos.one(pid, { admin: true });
      const album = row.album_id ? db.prepare('SELECT title FROM albums WHERE id = ?').pluck().get(row.album_id) : null;
      res.json(await suggestWords(config, jpeg, { siteName: siteName(db), album, location: row.location, year: row.year, categories: p.categories, camera: p.exif?.camera, hint }));
    } catch (e) { next(e); }
  });

  r.delete('/photos/:id', async (req, res) => {
    const pid = parse(id, req.params.id);
    const row = mustExist(q.photoRow, pid, 'Photo');
    db.prepare('DELETE FROM photos WHERE id = ?').run(pid);
    await removePhotoFiles(row, dirs);
    res.status(204).end();
  });

  r.post('/photos/reorder', (req, res) => { reorderTable('photos', parse(reorder, req.body ?? {}).ids); res.status(204).end(); });

  // ---- featured: the whole slideshow list in order; photos left out stop being featured ----
  r.put('/featured', (req, res) => {
    const list = parse(featuredList, req.body ?? {}).ids;
    db.transaction(() => {
      for (const x of list) if (!q.photoRow.get(x)) throw httpError(400, `ids: photo ${x} does not exist`);
      db.prepare('UPDATE photos SET featured = 0, featured_order = 0').run();
      const upd = db.prepare('UPDATE photos SET featured = 1, featured_order = ? WHERE id = ?');
      list.forEach((x, i) => upd.run(i, x));
    })();
    res.json(photos.find({ featured: true }));
  });

  // ---- categories ----
  r.get('/categories', (req, res) => res.json(photos.categories({ withEmpty: true })));
  r.post('/categories', (req, res) => {
    const v = parse(categoryCreate, req.body ?? {});
    if (q.categoryByName.get(v.name)) throw httpError(409, 'A category with that name already exists.');
    const cid = ensureCategory(v.name);
    res.status(201).json(categoryOut(cid));
  });
  r.patch('/categories/:id', (req, res) => {
    const cid = parse(id, req.params.id);
    const cur = mustExist(q.categoryById, cid, 'Category');
    const v = parse(categoryPatch, req.body ?? {});
    if (v.name) { const clash = q.categoryByName.get(v.name); if (clash && clash.id !== cid) throw httpError(409, 'A category with that name already exists.'); }
    if (v.coverPhotoId != null && !db.prepare('SELECT 1 FROM photo_categories WHERE category_id = ? AND photo_id = ?').get(cid, v.coverPhotoId)) {
      throw httpError(400, 'coverPhotoId: the cover must be a photo in this category');
    }
    db.prepare('UPDATE categories SET name = ?, slug = ?, sort_order = ?, cover_photo_id = ? WHERE id = ?')
      .run(v.name ?? cur.name, v.name && v.name !== cur.name ? slugFor('categories', v.name, cid) : cur.slug, v.sortOrder ?? cur.sort_order,
        'coverPhotoId' in v ? v.coverPhotoId : cur.cover_photo_id, cid);
    res.json(categoryOut(cid));
  });
  r.delete('/categories/:id', (req, res) => {
    const cid = parse(id, req.params.id);
    mustExist(q.categoryById, cid, 'Category');
    const n = db.prepare('SELECT COUNT(*) FROM photo_categories WHERE category_id = ?').pluck().get(cid);
    if (n) throw httpError(409, `Move the ${n} photo${n === 1 ? '' : 's'} out of this category first.`);
    db.prepare('DELETE FROM categories WHERE id = ?').run(cid);
    res.status(204).end();
  });
  r.post('/categories/reorder', (req, res) => { reorderTable('categories', parse(reorder, req.body ?? {}).ids); res.status(204).end(); });

  // ---- albums ----
  r.get('/albums', (req, res) => res.json(photos.albums({ withEmpty: true })));
  r.post('/albums', (req, res) => {
    const v = parse(albumCreate, req.body ?? {});
    const aid = db.prepare('INSERT INTO albums (title, slug, blurb, year, sort_order) VALUES (?, ?, ?, ?, ?)')
      .run(v.title, slugFor('albums', v.title), v.blurb ?? null, v.year ?? null, q.nextOrder('albums').get()).lastInsertRowid;
    res.status(201).json(albumOut(aid));
  });
  r.patch('/albums/:id', (req, res) => {
    const aid = parse(id, req.params.id);
    const cur = mustExist(q.albumById, aid, 'Album');
    const v = parse(albumPatch, req.body ?? {});
    if (v.coverPhotoId != null) {
      const p = q.photoRow.get(v.coverPhotoId);
      if (!p || p.album_id !== aid) throw httpError(400, 'coverPhotoId: the cover must be a photo in this album');
    }
    db.prepare('UPDATE albums SET title = ?, slug = ?, blurb = ?, year = ?, cover_photo_id = ? WHERE id = ?').run(
      v.title ?? cur.title, v.title && v.title !== cur.title ? slugFor('albums', v.title, aid) : cur.slug,
      'blurb' in v ? v.blurb : cur.blurb, 'year' in v ? v.year : cur.year, 'coverPhotoId' in v ? v.coverPhotoId : cur.cover_photo_id, aid);
    res.json(albumOut(aid));
  });
  r.delete('/albums/:id', (req, res) => {
    const aid = parse(id, req.params.id);
    mustExist(q.albumById, aid, 'Album');
    db.prepare('DELETE FROM albums WHERE id = ?').run(aid); // photos keep existing; album_id becomes NULL
    res.status(204).end();
  });
  r.post('/albums/reorder', (req, res) => { reorderTable('albums', parse(reorder, req.body ?? {}).ids); res.status(204).end(); });

  // ---- site ----
  const siteRow = db.prepare('SELECT * FROM site WHERE id = 1');
  const saveSite = v => db.prepare(`INSERT INTO site (id, name, tagline, email, phone, location, links_json)
      VALUES (1, @name, @tagline, @email, @phone, @location, @links)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, tagline = excluded.tagline, email = excluded.email, phone = excluded.phone,
        location = excluded.location, links_json = excluded.links_json`).run({
    name: v.name, tagline: v.tagline ?? null, email: v.email ?? null, phone: v.phone ?? null, location: v.location ?? null,
    links: JSON.stringify((v.links || []).map(l => ({ platform: l.platform, label: l.label ?? null, url: l.url })))
  });
  r.get('/site', (req, res) => res.json(S.site(siteRow.get()) ?? null));
  r.put('/site', (req, res) => {
    const v = parse(siteSchema, req.body ?? {});
    const cur = S.site(siteRow.get());
    saveSite({ ...v, phone: 'phone' in v ? v.phone : cur?.phone, links: v.links ?? cur?.links }); // PUT without a phone or links keeps the saved ones
    res.json(S.site(siteRow.get()));
  });
  r.patch('/site', (req, res) => {
    const v = parse(sitePatch, req.body ?? {});
    const cur = S.site(siteRow.get());
    if (!cur && !v.name) throw httpError(409, 'Save the site name first, in Site details.');
    saveSite({ ...(cur || {}), ...v });
    res.json(S.site(siteRow.get()));
  });

  // ---- pages (About, Contact) ----
  const pageRow = db.prepare('SELECT * FROM pages WHERE slug = ?');
  const pageOut = sl => { const row = pageRow.get(sl); return row ? { ...S.page(row, row.photo_id ? photos.one(row.photo_id) : null), saved: true } : { ...S.page({ slug: sl, title: S.PAGE_TITLES[sl] }), saved: false }; };
  r.get('/pages', (req, res) => res.json(['about', 'contact'].map(pageOut)));
  r.put('/pages/:slug', (req, res) => {
    const sl = parse(pageSlug, req.params.slug);
    const v = parse(pageSchema, req.body ?? {});
    if (v.photoId != null && !q.photoRow.get(v.photoId)) throw httpError(400, `photoId: photo ${v.photoId} does not exist`);
    db.prepare(`INSERT INTO pages (slug, title, intro, body, photo_id, updated_at) VALUES (@slug, @title, @intro, @body, @photoId, datetime('now'))
      ON CONFLICT(slug) DO UPDATE SET title = excluded.title, intro = excluded.intro, body = excluded.body, photo_id = excluded.photo_id, updated_at = excluded.updated_at`)
      .run({ slug: sl, title: v.title, intro: v.intro ?? null, body: v.body ?? null, photoId: v.photoId ?? null });
    res.json(pageOut(sl));
  });
  // Hides the page from visitors (and the menu). Saving it again brings it back.
  r.delete('/pages/:slug', (req, res) => {
    const sl = parse(pageSlug, req.params.slug);
    db.prepare('DELETE FROM pages WHERE slug = ?').run(sl);
    res.status(204).end();
  });

  // ---- export: content only, never credentials or sessions ----
  r.get('/export', (req, res) => {
    const all = t => db.prepare(`SELECT * FROM ${t}`).all();
    const body = {
      exportedAt: new Date().toISOString(),
      schemaVersion: db.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get(),
      site: db.prepare('SELECT * FROM site WHERE id = 1').get() ?? null,
      categories: all('categories'), albums: all('albums'), photos: all('photos'), photo_categories: all('photo_categories'), pages: all('pages'), stories: all('stories'), awards: all('awards')
    };
    res.set('Content-Disposition', `attachment; filename="portfolio-export-${body.exportedAt.slice(0, 10)}.json"`);
    res.json(body);
  });

  return r;
}
