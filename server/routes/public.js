// Public read API. No auth.
import { Router } from 'express';
import { z } from 'zod';
import { query, slug, parse, httpError } from '../validate.js';
import * as S from '../serialize.js';
import { photoQueries } from '../photos.js';

const photosQuery = z.object({
  category: slug.optional(),
  album: slug.optional()
}).strict();

export function publicRoutes(db) {
  const r = Router();
  const photos = photoQueries(db);
  const q = {
    site: db.prepare('SELECT * FROM site WHERE id = 1'),
    categories: db.prepare(`
      SELECT c.id, c.name, c.slug, c.sort_order, COUNT(pc.photo_id) AS count
      FROM categories c JOIN photo_categories pc ON pc.category_id = c.id
      GROUP BY c.id ORDER BY c.sort_order, c.name`)
  };

  r.use((req, res, next) => { res.set('Cache-Control', 'no-cache'); next(); });

  // null until the photographer has saved the site details (or run the seed).
  r.get('/site', (req, res) => res.json(S.site(q.site.get()) ?? null));

  // Home-page slideshow: featured photos in the order chosen in the admin.
  r.get('/featured', (req, res) => res.json(photos.find({ featured: true })));

  r.get('/categories', (req, res) => res.json(q.categories.all().map(S.category)));

  // Only albums that have photos are public.
  r.get('/albums', (req, res) => res.json(photos.albums()));

  r.get('/albums/:slug', (req, res) => {
    const s = parse(slug, req.params.slug);
    const album = photos.albums({ slug: s })[0];
    if (!album) throw httpError(404, 'Album not found.');
    const list = photos.find({ album: s });
    const used = new Set(list.flatMap(p => p.categories));
    const categories = q.categories.all().filter(c => used.has(c.name)).map(c => ({ id: c.id, name: c.name, slug: c.slug }));
    res.json({ ...album, categories, photos: list });
  });

  r.get('/photos', query(photosQuery), (req, res) => res.json(photos.find(req.valid.query)));

  return r;
}
