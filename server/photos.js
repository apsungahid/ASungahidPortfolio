// Photo and album listing shared by the public and admin routes.
import * as S from './serialize.js';

export function photoQueries(db) {
  const list = db.prepare(`
    SELECT p.*, a.slug AS album_slug FROM photos p LEFT JOIN albums a ON a.id = p.album_id
    WHERE (:id IS NULL OR p.id = :id)
      AND (:category IS NULL OR EXISTS (SELECT 1 FROM photo_categories pc JOIN categories c ON c.id = pc.category_id
                                       WHERE pc.photo_id = p.id AND c.slug = :category))
      AND (:album IS NULL OR a.slug = :album)
      AND (:featured IS NULL OR p.featured = :featured)
    ORDER BY CASE WHEN :featured = 1 THEN p.featured_order END, p.sort_order, p.id`);
  const cats = db.prepare(`
    SELECT pc.photo_id, c.name FROM photo_categories pc JOIN categories c ON c.id = pc.category_id
    WHERE (:id IS NULL OR pc.photo_id = :id) ORDER BY c.sort_order, c.name`);

  function find({ id = null, category = null, album = null, featured = null } = {}, { admin = false } = {}) {
    const rows = list.all({ id, category, album, featured: featured == null ? null : +featured });
    const byPhoto = new Map();
    for (const { photo_id, name } of cats.all({ id })) {
      if (!byPhoto.has(photo_id)) byPhoto.set(photo_id, []);
      byPhoto.get(photo_id).push(name);
    }
    return rows.map(row => S.photo(row, byPhoto.get(row.id) ?? [], { admin }));
  }
  const one = (id, opts) => find({ id }, opts)[0] ?? null;

  // Albums with their photo count and cover. The cover is the chosen photo, or the album's first photo.
  const albumRows = db.prepare(`
    SELECT a.*, COUNT(p.id) AS count FROM albums a LEFT JOIN photos p ON p.album_id = a.id
    WHERE (:slug IS NULL OR a.slug = :slug) AND (:id IS NULL OR a.id = :id)
    GROUP BY a.id ORDER BY a.sort_order, a.id`);
  const firstPhoto = db.prepare('SELECT id FROM photos WHERE album_id = ? ORDER BY lock_crop, sort_order, id LIMIT 1').pluck();
  const coverOf = row => { const pid = row.cover_photo_id ?? firstPhoto.get(row.id); return pid ? one(pid) : null; };
  function albums({ slug = null, id = null, withEmpty = false } = {}) {
    return albumRows.all({ slug, id }).filter(r => withEmpty || r.count > 0).map(r => S.album(r, coverOf(r)));
  }
  return { find, one, albums };
}
