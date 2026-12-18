// Admin API. Mounted behind requireAdmin + csrf in app.js.
import { mkdir, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { parse, httpError } from '../validate.js';
import { uniqueSlug } from '../slug.js';
import * as S from '../serialize.js';
import { photoQueries } from '../photos.js';
import { processImage, removePhotoFiles, MAX_FILE_BYTES, MAX_FILES } from '../images.js';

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
  seriesId: z.preprocess(blankToNull, id.nullable()), categoryIds: ids.min(1, 'choose at least one category').max(20),
  lockCrop: z.boolean(), hero: z.boolean(), exif: exifSchema, tags
}).partial().strict();

const keyed = shape => z.object({ key: z.string().trim().regex(/^[a-z0-9-]{1,40}$/, 'must be lowercase letters, digits or hyphens'), label: name(80), ...shape }).strict();
const uniqueKeys = a => new Set(a.map(x => x.key)).size === a.length;
const siteSchema = z.object({
  name: name(80), tagline: text(200), email: z.preprocess(blankToNull, z.email().max(200).nullable()), location: text(120),
  social: z.object({ instagram: httpsUrl, facebook: httpsUrl, facebookShare: httpsUrl }).partial().strict().default({}),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'must be a 3-letter code such as PHP or USD'),
  depositPct: z.coerce.number().int().min(0).max(100), rushPct: z.coerce.number().int().min(0).max(300),
  turnaroundDays: z.coerce.number().int().min(0).max(365),
  rates: z.array(keyed({ base: num(0, 1e9), baseHours: num(0, 1000), baseImages: num(0, 100000), hour: num(0, 1e9), image: num(0, 1e9), note: text(300).optional() })).min(1).max(20).refine(uniqueKeys, 'rate keys must be unique'),
  usage: z.array(keyed({ mult: num(0.01, 100) })).min(1).max(20).refine(uniqueKeys, 'usage keys must be unique'),
  travel: z.array(keyed({ fee: num(0, 1e9) })).min(1).max(20).refine(uniqueKeys, 'travel keys must be unique')
}).strict();

const gearValue = z.union([z.string().max(300), z.number(), z.boolean(), z.null(), z.array(z.union([z.string().max(40), z.number()])).max(20)]);
const gearData = z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/), gearValue).refine(o => Object.keys(o).length <= 40, 'too many fields');
const gearKind = z.enum(['body', 'lens', 'teleconverter', 'light', 'other']);
const gearCreate = z.object({ kind: gearKind, name: name(120), brand: text(80).optional(), data: gearData.default({}) }).strict();
const gearPatch = z.object({ kind: gearKind, name: name(120), brand: text(80), data: gearData }).partial().strict(); // no defaults: absent means unchanged

const seriesCreate = z.object({ title: name(120), blurb: text(1000).optional(), year: year.optional() }).strict();
const seriesPatch = z.object({ title: name(120), blurb: text(1000), year }).partial().strict();
const categoryCreate = z.object({ name: name(40) }).strict();
const categoryPatch = z.object({ name: name(40), sortOrder: z.coerce.number().int().min(0).max(100000) }).partial().strict();
const reorder = z.object({ ids: ids.min(1) }).strict();

// multipart text fields arrive as strings or arrays; accept "x" and "x[]" names.
const many = (body, key) => [body[key], body[key + '[]']].flat().filter(v => v != null);
const uploadFields = z.object({
  categoryIds: z.array(id).max(20).default([]),
  newCategories: z.array(name(40)).max(20).default([]),
  seriesId: z.preprocess(blankToNull, id.nullable()).default(null),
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
    categoryAll: db.prepare(`SELECT c.*, COUNT(pc.photo_id) AS count, NULL AS lead_photo_id FROM categories c
      LEFT JOIN photo_categories pc ON pc.category_id = c.id GROUP BY c.id ORDER BY c.sort_order, c.name`),
    categoryById: db.prepare('SELECT * FROM categories WHERE id = ?'),
    categoryByName: db.prepare('SELECT * FROM categories WHERE name = ? COLLATE NOCASE'),
    slugTaken: table => db.prepare(`SELECT 1 FROM ${table} WHERE slug = ? AND id IS NOT ?`),
    nextOrder: table => db.prepare(`SELECT COALESCE(MAX(sort_order), -1) + 1 FROM ${table}`).pluck(),
    seriesById: db.prepare('SELECT * FROM series WHERE id = ?'),
    photoRow: db.prepare('SELECT * FROM photos WHERE id = ?'),
    gearById: db.prepare('SELECT * FROM gear_items WHERE id = ?')
  };
  const slugFor = (table, text, selfId = null) => { const st = q.slugTaken(table); return uniqueSlug(text, s => !!st.get(s, selfId)); };
  const mustExist = (stmt, value, what) => { const row = stmt.get(value); if (!row) throw httpError(404, `${what} not found.`); return row; };
  const checkCategories = list => { for (const c of list) if (!q.categoryById.get(c)) throw httpError(400, `categoryIds: category ${c} does not exist`); };
  const checkSeries = s => { if (s != null && !q.seriesById.get(s)) throw httpError(400, `seriesId: series ${s} does not exist`); };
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

  r.post('/photos', async (req, res, next) => {
    const done = [];
    try {
      await runUpload(req, res);
      const files = req.files || [];
      if (!files.length) throw httpError(400, 'Choose at least one photo.');
      const b = req.body || {};
      const f = parse(uploadFields, { categoryIds: many(b, 'categoryIds'), newCategories: many(b, 'newCategories'), seriesId: b.seriesId, titles: many(b, 'titles') });
      if (!f.categoryIds.length && !f.newCategories.length) throw httpError(400, 'Choose at least one category.');
      checkCategories(f.categoryIds); checkSeries(f.seriesId);

      for (const file of files) {
        const buf = await readFile(file.path);
        done.push({ ...(await processImage(buf, dirs)), original: file.originalname });
      }
      const created = db.transaction(() => {
        const catIds = [...new Set([...f.categoryIds, ...f.newCategories.map(ensureCategory)])];
        let order = q.nextOrder('photos').get();
        const ins = db.prepare(`INSERT INTO photos (title, series_id, file, width, height, aspect_ratio, year, exif_json, sort_order)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
        return done.map((d, i) => {
          const pid = ins.run(f.titles[i] || titleFromFilename(d.original), f.seriesId, d.file, d.width, d.height, d.aspectRatio, d.year, JSON.stringify(d.exif), order++).lastInsertRowid;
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

  r.patch('/photos/:id', (req, res) => {
    const pid = parse(id, req.params.id);
    mustExist(q.photoRow, pid, 'Photo');
    const v = parse(photoPatch, req.body ?? {});
    if (v.categoryIds) checkCategories(v.categoryIds);
    if ('seriesId' in v) checkSeries(v.seriesId);
    const cols = { title: v.title, alt: v.alt, caption: v.caption, notes: v.notes, location: v.location, year: v.year, series_id: v.seriesId,
      lock_crop: v.lockCrop === undefined ? undefined : +v.lockCrop, hero: v.hero === undefined ? undefined : +v.hero,
      exif_json: v.exif && JSON.stringify(Object.fromEntries(Object.entries(v.exif).filter(([, x]) => x != null && x !== ''))), tags_json: v.tags && JSON.stringify(v.tags) };
    const set = Object.entries(cols).filter(([k]) => ({ series_id: 'seriesId', lock_crop: 'lockCrop', exif_json: 'exif', tags_json: 'tags' }[k] || k) in v);
    db.transaction(() => {
      if (set.length) db.prepare(`UPDATE photos SET ${set.map(([k]) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...Object.fromEntries(set), id: pid });
      if (v.categoryIds) setCategories(pid, v.categoryIds);
    })();
    res.json(photos.one(pid, { admin: true }));
  });

  r.delete('/photos/:id', async (req, res) => {
    const pid = parse(id, req.params.id);
    const row = mustExist(q.photoRow, pid, 'Photo');
    db.prepare('DELETE FROM photos WHERE id = ?').run(pid);
    await removePhotoFiles(row, dirs);
    res.status(204).end();
  });

  r.post('/photos/reorder', (req, res) => { reorderTable('photos', parse(reorder, req.body ?? {}).ids); res.status(204).end(); });

  // ---- categories ----
  r.get('/categories', (req, res) => res.json(q.categoryAll.all().map(S.category)));
  r.post('/categories', (req, res) => {
    const v = parse(categoryCreate, req.body ?? {});
    if (q.categoryByName.get(v.name)) throw httpError(409, 'A category with that name already exists.');
    const cid = ensureCategory(v.name);
    res.status(201).json(S.category({ ...q.categoryById.get(cid), count: 0, lead_photo_id: null }));
  });
  r.patch('/categories/:id', (req, res) => {
    const cid = parse(id, req.params.id);
    const cur = mustExist(q.categoryById, cid, 'Category');
    const v = parse(categoryPatch, req.body ?? {});
    if (v.name) { const clash = q.categoryByName.get(v.name); if (clash && clash.id !== cid) throw httpError(409, 'A category with that name already exists.'); }
    db.prepare('UPDATE categories SET name = ?, slug = ?, sort_order = ? WHERE id = ?')
      .run(v.name ?? cur.name, v.name && v.name !== cur.name ? slugFor('categories', v.name, cid) : cur.slug, v.sortOrder ?? cur.sort_order, cid);
    res.json(S.category(q.categoryAll.all().find(c => c.id === cid)));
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

  // ---- series ----
  r.get('/series', (req, res) => res.json(db.prepare('SELECT * FROM series ORDER BY sort_order, id').all().map(S.series)));
  r.post('/series', (req, res) => {
    const v = parse(seriesCreate, req.body ?? {});
    const sid = db.prepare('INSERT INTO series (title, slug, blurb, year, sort_order) VALUES (?, ?, ?, ?, ?)')
      .run(v.title, slugFor('series', v.title), v.blurb ?? null, v.year ?? null, q.nextOrder('series').get()).lastInsertRowid;
    res.status(201).json(S.series(q.seriesById.get(sid)));
  });
  r.patch('/series/:id', (req, res) => {
    const sid = parse(id, req.params.id);
    const cur = mustExist(q.seriesById, sid, 'Series');
    const v = parse(seriesPatch, req.body ?? {});
    db.prepare('UPDATE series SET title = ?, slug = ?, blurb = ?, year = ? WHERE id = ?').run(
      v.title ?? cur.title, v.title && v.title !== cur.title ? slugFor('series', v.title, sid) : cur.slug,
      'blurb' in v ? v.blurb : cur.blurb, 'year' in v ? v.year : cur.year, sid);
    res.json(S.series(q.seriesById.get(sid)));
  });
  r.delete('/series/:id', (req, res) => {
    const sid = parse(id, req.params.id);
    mustExist(q.seriesById, sid, 'Series');
    db.prepare('DELETE FROM series WHERE id = ?').run(sid); // photos keep existing; series_id becomes NULL
    res.status(204).end();
  });
  r.post('/series/reorder', (req, res) => { reorderTable('series', parse(reorder, req.body ?? {}).ids); res.status(204).end(); });

  // ---- gear ----
  r.get('/gear', (req, res) => res.json(db.prepare('SELECT * FROM gear_items ORDER BY id').all().map(S.gear)));
  r.post('/gear', (req, res) => {
    const v = parse(gearCreate, req.body ?? {});
    const gid = db.prepare('INSERT INTO gear_items (kind, name, brand, data_json) VALUES (?, ?, ?, ?)').run(v.kind, v.name, v.brand ?? null, JSON.stringify(v.data)).lastInsertRowid;
    res.status(201).json(S.gear(q.gearById.get(gid)));
  });
  r.patch('/gear/:id', (req, res) => {
    const gid = parse(id, req.params.id);
    const cur = mustExist(q.gearById, gid, 'Gear item');
    const v = parse(gearPatch, req.body ?? {});
    db.prepare('UPDATE gear_items SET kind = ?, name = ?, brand = ?, data_json = ? WHERE id = ?')
      .run(v.kind ?? cur.kind, v.name ?? cur.name, 'brand' in v ? v.brand : cur.brand, v.data ? JSON.stringify(v.data) : cur.data_json, gid);
    res.json(S.gear(q.gearById.get(gid)));
  });
  r.delete('/gear/:id', (req, res) => {
    const gid = parse(id, req.params.id);
    mustExist(q.gearById, gid, 'Gear item');
    db.prepare('DELETE FROM gear_items WHERE id = ?').run(gid);
    res.status(204).end();
  });

  // ---- site ----
  r.get('/site', (req, res) => res.json(S.site(db.prepare('SELECT * FROM site WHERE id = 1').get()) ?? null));
  r.put('/site', (req, res) => {
    const v = parse(siteSchema, req.body ?? {});
    db.prepare(`INSERT INTO site (id, name, tagline, email, location, instagram, facebook, facebook_share, currency, deposit_pct, rush_pct, turnaround_days, rates_json, usage_json, travel_json)
      VALUES (1, @name, @tagline, @email, @location, @instagram, @facebook, @facebookShare, @currency, @depositPct, @rushPct, @turnaroundDays, @rates, @usage, @travel)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, tagline = excluded.tagline, email = excluded.email, location = excluded.location,
        instagram = excluded.instagram, facebook = excluded.facebook, facebook_share = excluded.facebook_share, currency = excluded.currency,
        deposit_pct = excluded.deposit_pct, rush_pct = excluded.rush_pct, turnaround_days = excluded.turnaround_days,
        rates_json = excluded.rates_json, usage_json = excluded.usage_json, travel_json = excluded.travel_json`).run({
      name: v.name, tagline: v.tagline, email: v.email, location: v.location,
      instagram: v.social.instagram ?? null, facebook: v.social.facebook ?? null, facebookShare: v.social.facebookShare ?? null,
      currency: v.currency, depositPct: v.depositPct, rushPct: v.rushPct, turnaroundDays: v.turnaroundDays,
      rates: JSON.stringify(v.rates), usage: JSON.stringify(v.usage), travel: JSON.stringify(v.travel)
    });
    res.json(S.site(db.prepare('SELECT * FROM site WHERE id = 1').get()));
  });

  // ---- inquiries ----
  const inquiryList = z.object({ status: z.enum(['new', 'replied', 'booked']).optional() }).strict();
  const inquiryPatch = z.object({ status: z.enum(['new', 'replied', 'booked']), adminNotes: text(5000) }).partial().strict()
    .refine(v => Object.keys(v).length > 0, 'nothing to change');
  const inquiryById = db.prepare('SELECT * FROM inquiries WHERE id = ?');
  r.get('/inquiries', (req, res) => {
    const { status = null } = parse(inquiryList, req.query);
    res.json(db.prepare('SELECT * FROM inquiries WHERE (? IS NULL OR status = ?) ORDER BY created_at DESC, id DESC').all(status, status).map(S.inquiry));
  });
  r.patch('/inquiries/:id', (req, res) => {
    const qid = parse(id, req.params.id);
    const cur = mustExist(inquiryById, qid, 'Enquiry');
    const v = parse(inquiryPatch, req.body ?? {});
    db.prepare("UPDATE inquiries SET status = ?, admin_notes = ?, updated_at = datetime('now') WHERE id = ?")
      .run(v.status ?? cur.status, 'adminNotes' in v ? v.adminNotes : cur.admin_notes, qid);
    res.json(S.inquiry(inquiryById.get(qid)));
  });

  // ---- saved assistant plans ----
  const MAX_JSON = 200_000;
  const smallJson = (label, max) => z.unknown().refine(v => { try { return JSON.stringify(v ?? null).length <= max; } catch { return false; } }, `${label} is too large`);
  const planCreate = z.object({
    mode: z.enum(['plan', 'gear', 'cull', 'quote']), title: name(200),
    inputs: z.record(z.string(), z.unknown()).default({}).refine(v => JSON.stringify(v).length <= 50_000, 'inputs are too large'),
    markdown: z.string().min(1).max(MAX_JSON), data: smallJson('data', MAX_JSON).default({}),
    photoIds: ids.max(12).default([])
  }).strict();
  const existingPhotoIds = () => new Set(db.prepare('SELECT id FROM photos').pluck().all());
  const planById = db.prepare('SELECT * FROM shoot_plans WHERE id = ?');
  r.get('/plans', (req, res) => {
    const ex = existingPhotoIds();
    res.json(db.prepare('SELECT * FROM shoot_plans ORDER BY created_at DESC, id DESC').all().map(row => S.plan(row, ex)));
  });
  r.post('/plans', (req, res) => {
    const v = parse(planCreate, req.body ?? {});
    const ex = existingPhotoIds();
    const pid = db.prepare(`INSERT INTO shoot_plans (mode, title, input_json, output_md, output_json, photo_ids_json, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`).run(v.mode, v.title, JSON.stringify(v.inputs), v.markdown, JSON.stringify(v.data ?? {}), JSON.stringify(v.photoIds.filter(x => ex.has(x)))).lastInsertRowid;
    res.status(201).json(S.plan(planById.get(pid), ex));
  });
  r.delete('/plans/:id', (req, res) => {
    const pid = parse(id, req.params.id);
    mustExist(planById, pid, 'Plan');
    db.prepare('DELETE FROM shoot_plans WHERE id = ?').run(pid);
    res.status(204).end();
  });

  // ---- export: everything except credentials and sessions ----
  r.get('/export', (req, res) => {
    const all = t => db.prepare(`SELECT * FROM ${t}`).all();
    const body = {
      exportedAt: new Date().toISOString(),
      schemaVersion: db.prepare('SELECT MAX(version) FROM schema_migrations').pluck().get(),
      site: db.prepare('SELECT * FROM site WHERE id = 1').get() ?? null,
      categories: all('categories'), series: all('series'), photos: all('photos'), photo_categories: all('photo_categories'),
      gear_items: all('gear_items'), inquiries: all('inquiries'), shoot_plans: all('shoot_plans')
    };
    res.set('Content-Disposition', `attachment; filename="portfolio-export-${body.exportedAt.slice(0, 10)}.json"`);
    res.json(body);
  });

  return r;
}

