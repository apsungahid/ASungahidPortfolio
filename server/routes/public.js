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

export function publicRoutes(db, config = {}) {
  const r = Router();
  const photos = photoQueries(db);
  const q = {
    site: db.prepare('SELECT * FROM site WHERE id = 1'),
    pages: db.prepare("SELECT * FROM pages ORDER BY CASE slug WHEN 'about' THEN 0 ELSE 1 END"),
    page: db.prepare('SELECT * FROM pages WHERE slug = ?')
  };

  r.use((req, res, next) => { res.set('Cache-Control', 'no-cache'); next(); });

  // null until the photographer has saved the site details (or run the seed).
  r.get('/site', (req, res) => res.json(S.site(q.site.get()) ?? null));

  // What the menu shows: saved pages, and whether there are published stories and any awards.
  const menu = { stories: db.prepare('SELECT EXISTS (SELECT 1 FROM stories WHERE published = 1)').pluck(), awards: db.prepare('SELECT EXISTS (SELECT 1 FROM awards)').pluck(),
    map: db.prepare('SELECT EXISTS (SELECT 1 FROM photos WHERE lat IS NOT NULL)').pluck() };
  // admin: true outside production, so the header shows an Admin link while the site is being built.
  r.get('/menu', (req, res) => res.json({ pages: q.pages.all().map(p => p.slug), stories: menu.stories.get() === 1, awards: menu.awards.get() === 1, map: !!config.maptiler && menu.map.get() === 1, admin: !config.isProd }));

  // Saved pages (About, Contact), for the menu. A page shows once it has been saved in the admin.
  r.get('/pages', (req, res) => res.json(q.pages.all().map(p => ({ slug: p.slug, title: p.title }))));

  r.get('/pages/:slug', (req, res) => {
    const row = q.page.get(parse(slug, req.params.slug));
    if (!row) throw httpError(404, 'Page not found.');
    res.json(S.page(row, row.photo_id ? photos.one(row.photo_id) : null));
  });

  // Home-page slideshow: featured photos in the order chosen in the admin.
  r.get('/featured', (req, res) => res.json(photos.find({ featured: true })));

  // Only categories that have photos are public.
  r.get('/categories', (req, res) => res.json(photos.categories()));

  r.get('/categories/:slug', (req, res) => {
    const s = parse(slug, req.params.slug);
    const category = photos.categories({ slug: s })[0];
    if (!category) throw httpError(404, 'Category not found.');
    res.json({ ...category, photos: photos.find({ category: s }) });
  });

  // Only albums that have photos are public.
  r.get('/albums', (req, res) => res.json(photos.albums()));

  r.get('/albums/:slug', (req, res) => {
    const s = parse(slug, req.params.slug);
    const album = photos.albums({ slug: s })[0];
    if (!album) throw httpError(404, 'Album not found.');
    const list = photos.find({ album: s });
    const used = new Set(list.flatMap(p => p.categories));
    const categories = photos.categories().filter(c => used.has(c.name)).map(c => ({ id: c.id, name: c.name, slug: c.slug }));
    res.json({ ...album, categories, photos: list });
  });

  r.get('/photos', query(photosQuery), (req, res) => res.json(photos.find(req.valid.query)));

  return r;
}
