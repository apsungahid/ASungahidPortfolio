// Stories (photo essays) and Awards & features: queries plus the public and admin routes.
import { Router } from 'express';
import { z } from 'zod';
import { parse, httpError, slug } from './validate.js';
import { uniqueSlug } from './slug.js';
import { json } from './serialize.js';
import { photoQueries } from './photos.js';

// ---- validation ----
const blankToNull = v => (typeof v === 'string' && v.trim() === '' ? null : v);
const text = max => z.preprocess(blankToNull, z.string().trim().max(max).nullable());
const name = max => z.string().trim().min(1, 'is required').max(max);
const id = z.coerce.number().int().positive();
const optId = z.preprocess(blankToNull, id.nullable());
const isoDate = z.preprocess(blankToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date (YYYY-MM-DD)').nullable());
const year = z.preprocess(blankToNull, z.coerce.number().int().min(1900).max(2200).nullable());
const httpsUrl = z.preprocess(blankToNull, z.url().max(500).refine(u => u.startsWith('https://'), 'must start with https://').nullable());

export const KINDS = ['award', 'exhibition', 'publication', 'feature'];
const block = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().trim().min(1, 'text blocks cannot be empty').max(10000) }).strict(),
  z.object({ type: z.literal('photo'), photoId: id, caption: text(500).optional() }).strict()
]);
const storyCreate = z.object({ title: name(120), intro: text(600).optional(), date: isoDate.optional() }).strict();
const storyPatch = z.object({
  title: name(120), intro: text(600), date: isoDate, coverPhotoId: optId, published: z.boolean(), blocks: z.array(block).max(200)
}).partial().strict();
const awardFields = { year, kind: z.enum(KINDS), title: name(200), organisation: text(200), note: text(600), url: httpsUrl, photoId: optId };
const awardCreate = z.object(awardFields).partial({ year: true, kind: true, organisation: true, note: true, url: true, photoId: true }).strict();
const awardPatch = z.object(awardFields).partial().strict();

export function contentQueries(db) {
  const photos = photoQueries(db);
  const photoOr = pid => (pid ? photos.one(pid) : null);
  const q = {
    stories: db.prepare(`SELECT * FROM stories WHERE (:all = 1 OR published = 1)
      ORDER BY COALESCE(story_date, substr(created_at, 1, 10)) DESC, id DESC`),
    storyBySlug: db.prepare('SELECT * FROM stories WHERE slug = ?'),
    storyById: db.prepare('SELECT * FROM stories WHERE id = ?'),
    awards: db.prepare('SELECT * FROM awards ORDER BY year IS NULL, year DESC, id DESC'),
    awardById: db.prepare('SELECT * FROM awards WHERE id = ?')
  };

  // A story's blocks with each photo resolved; blocks whose photo was deleted are dropped.
  function storyOut(row, { full = true } = {}) {
    const raw = json(row.blocks_json, []);
    const blocks = (Array.isArray(raw) ? raw : []).map(b => (b.type === 'photo' ? { ...b, photo: photos.one(b.photoId) } : b))
      .filter(b => b.type === 'text' || b.photo);
    const firstPhoto = blocks.find(b => b.type === 'photo');
    const out = {
      id: row.id, title: row.title, slug: row.slug, intro: row.intro ?? null, date: row.story_date ?? null,
      published: !!row.published, coverPhotoId: row.cover_photo_id ?? null,
      cover: photoOr(row.cover_photo_id) ?? (firstPhoto ? firstPhoto.photo : null),
      photoCount: blocks.filter(b => b.type === 'photo').length, updatedAt: row.updated_at
    };
    if (full) out.blocks = blocks;
    return out;
  }
  const awardOut = row => ({
    id: row.id, year: row.year ?? null, kind: row.kind, title: row.title, organisation: row.organisation ?? null,
    note: row.note ?? null, url: row.url ?? null, photoId: row.photo_id ?? null, photo: photoOr(row.photo_id)
  });
  return { q, photos, storyOut, awardOut };
}

export function publicContentRoutes(db) {
  const r = Router();
  const { q, storyOut, awardOut } = contentQueries(db);
  r.get('/stories', (req, res) => res.json(q.stories.all({ all: 0 }).map(s => storyOut(s, { full: false }))));
  r.get('/stories/:slug', (req, res) => {
    const row = q.storyBySlug.get(parse(slug, req.params.slug));
    if (!row || !row.published) throw httpError(404, 'Story not found.');
    res.json(storyOut(row));
  });
  r.get('/awards', (req, res) => res.json(q.awards.all().map(awardOut)));
  return r;
}

export function adminContentRoutes(db) {
  const r = Router();
  const { q, storyOut, awardOut } = contentQueries(db);
  const photoExists = db.prepare('SELECT 1 FROM photos WHERE id = ?').pluck();
  const slugTaken = db.prepare('SELECT 1 FROM stories WHERE slug = ? AND id IS NOT ?');
  const slugFor = (t, selfId = null) => uniqueSlug(t, s => !!slugTaken.get(s, selfId));
  const mustExist = (stmt, v, what) => { const row = stmt.get(v); if (!row) throw httpError(404, `${what} not found.`); return row; };
  const checkPhoto = (pid, field) => { if (pid != null && !photoExists.get(pid)) throw httpError(400, `${field}: photo ${pid} does not exist`); };

  // ---- stories ----
  r.get('/stories', (req, res) => res.json(q.stories.all({ all: 1 }).map(s => storyOut(s))));
  r.post('/stories', (req, res) => {
    const v = parse(storyCreate, req.body ?? {});
    const sid = db.prepare('INSERT INTO stories (title, slug, intro, story_date) VALUES (?, ?, ?, ?)')
      .run(v.title, slugFor(v.title), v.intro ?? null, v.date ?? null).lastInsertRowid;
    res.status(201).json(storyOut(q.storyById.get(sid)));
  });
  r.patch('/stories/:id', (req, res) => {
    const sid = parse(id, req.params.id);
    const cur = mustExist(q.storyById, sid, 'Story');
    const v = parse(storyPatch, req.body ?? {});
    if ('coverPhotoId' in v) checkPhoto(v.coverPhotoId, 'coverPhotoId');
    if (v.blocks) v.blocks.forEach((b, i) => { if (b.type === 'photo') checkPhoto(b.photoId, `blocks.${i}.photoId`); });
    db.prepare(`UPDATE stories SET title = @title, slug = @slug, intro = @intro, story_date = @date, cover_photo_id = @cover,
      published = @published, blocks_json = @blocks, updated_at = datetime('now') WHERE id = @id`).run({
      id: sid, title: v.title ?? cur.title, slug: v.title && v.title !== cur.title ? slugFor(v.title, sid) : cur.slug,
      intro: 'intro' in v ? v.intro : cur.intro, date: 'date' in v ? v.date : cur.story_date,
      cover: 'coverPhotoId' in v ? v.coverPhotoId : cur.cover_photo_id, published: 'published' in v ? +v.published : cur.published,
      blocks: v.blocks ? JSON.stringify(v.blocks.map(b => (b.type === 'photo' ? { type: 'photo', photoId: b.photoId, caption: b.caption ?? null } : b))) : cur.blocks_json
    });
    res.json(storyOut(q.storyById.get(sid)));
  });
  r.delete('/stories/:id', (req, res) => {
    const sid = parse(id, req.params.id);
    mustExist(q.storyById, sid, 'Story');
    db.prepare('DELETE FROM stories WHERE id = ?').run(sid); // the photos stay in Photos
    res.status(204).end();
  });

  // ---- awards & features ----
  r.get('/awards', (req, res) => res.json(q.awards.all().map(awardOut)));
  r.post('/awards', (req, res) => {
    const v = parse(awardCreate, req.body ?? {});
    checkPhoto(v.photoId, 'photoId');
    const aid = db.prepare('INSERT INTO awards (year, kind, title, organisation, note, url, photo_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(v.year ?? null, v.kind ?? 'award', v.title, v.organisation ?? null, v.note ?? null, v.url ?? null, v.photoId ?? null).lastInsertRowid;
    res.status(201).json(awardOut(q.awardById.get(aid)));
  });
  r.patch('/awards/:id', (req, res) => {
    const aid = parse(id, req.params.id);
    const cur = mustExist(q.awardById, aid, 'Entry');
    const v = parse(awardPatch, req.body ?? {});
    if ('photoId' in v) checkPhoto(v.photoId, 'photoId');
    const pick = (k, col) => (k in v ? v[k] : cur[col]);
    db.prepare('UPDATE awards SET year = ?, kind = ?, title = ?, organisation = ?, note = ?, url = ?, photo_id = ? WHERE id = ?')
      .run(pick('year', 'year'), pick('kind', 'kind'), pick('title', 'title'), pick('organisation', 'organisation'), pick('note', 'note'), pick('url', 'url'), pick('photoId', 'photo_id'), aid);
    res.json(awardOut(q.awardById.get(aid)));
  });
  r.delete('/awards/:id', (req, res) => {
    const aid = parse(id, req.params.id);
    mustExist(q.awardById, aid, 'Entry');
    db.prepare('DELETE FROM awards WHERE id = ?').run(aid);
    res.status(204).end();
  });
  return r;
}
