// Public read API and (later) the inquiry form. No auth.
import { Router } from 'express';
import { z } from 'zod';
import { query, slug } from '../validate.js';
import * as S from '../serialize.js';

const photosQuery = z.object({
  category: slug.optional(),
  series: slug.optional(),
  tag: z.string().trim().min(1).max(40).optional()
}).strict();

export function publicRoutes(db) {
  const r = Router();
  const q = {
    site: db.prepare('SELECT * FROM site WHERE id = 1'),
    categories: db.prepare(`
      SELECT c.id, c.name, c.slug, c.sort_order, COUNT(pc.photo_id) AS count,
        (SELECT p.id FROM photo_categories x JOIN photos p ON p.id = x.photo_id
          WHERE x.category_id = c.id ORDER BY p.lock_crop, p.sort_order, p.id LIMIT 1) AS lead_photo_id
      FROM categories c JOIN photo_categories pc ON pc.category_id = c.id
      GROUP BY c.id ORDER BY c.sort_order, c.name`),
    photos: db.prepare(`
      SELECT p.*, s.slug AS series_slug FROM photos p LEFT JOIN series s ON s.id = p.series_id
      WHERE (:category IS NULL OR EXISTS (SELECT 1 FROM photo_categories pc JOIN categories c ON c.id = pc.category_id
                                         WHERE pc.photo_id = p.id AND c.slug = :category))
        AND (:series IS NULL OR s.slug = :series)
        AND (:tag IS NULL OR EXISTS (SELECT 1 FROM json_each(p.tags_json) WHERE value = :tag))
      ORDER BY p.sort_order, p.id`),
    photoCats: db.prepare(`
      SELECT pc.photo_id, c.name FROM photo_categories pc JOIN categories c ON c.id = pc.category_id
      ORDER BY c.sort_order, c.name`),
    series: db.prepare('SELECT * FROM series ORDER BY sort_order, id'),
    gear: db.prepare('SELECT * FROM gear_items ORDER BY id')
  };

  r.use((req, res, next) => { res.set('Cache-Control', 'no-cache'); next(); });

  // null until the photographer has saved studio details (or run the seed).
  r.get('/site', (req, res) => res.json(S.site(q.site.get()) ?? null));

  r.get('/categories', (req, res) => res.json(q.categories.all().map(S.category)));

  r.get('/photos', query(photosQuery), (req, res) => {
    const { category = null, series = null, tag = null } = req.valid.query;
    const rows = q.photos.all({ category, series, tag });
    const cats = new Map();
    for (const { photo_id, name } of q.photoCats.all()) {
      if (!cats.has(photo_id)) cats.set(photo_id, []);
      cats.get(photo_id).push(name);
    }
    res.json(rows.map(row => S.photo(row, cats.get(row.id) ?? [])));
  });

  r.get('/series', (req, res) => res.json(q.series.all().map(S.series)));

  r.get('/gear', (req, res) => res.json(q.gear.all().map(S.gear)));

  return r;
}
