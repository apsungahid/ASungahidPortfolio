// Photo listing shared by the public and admin routes.
import * as S from './serialize.js';

export function photoQueries(db) {
  const list = db.prepare(`
    SELECT p.*, s.slug AS series_slug FROM photos p LEFT JOIN series s ON s.id = p.series_id
    WHERE (:id IS NULL OR p.id = :id)
      AND (:category IS NULL OR EXISTS (SELECT 1 FROM photo_categories pc JOIN categories c ON c.id = pc.category_id
                                       WHERE pc.photo_id = p.id AND c.slug = :category))
      AND (:series IS NULL OR s.slug = :series)
      AND (:tag IS NULL OR EXISTS (SELECT 1 FROM json_each(p.tags_json) WHERE value = :tag))
    ORDER BY p.sort_order, p.id`);
  const cats = db.prepare(`
    SELECT pc.photo_id, c.name FROM photo_categories pc JOIN categories c ON c.id = pc.category_id
    WHERE (:id IS NULL OR pc.photo_id = :id) ORDER BY c.sort_order, c.name`);

  function find({ id = null, category = null, series = null, tag = null } = {}, { admin = false } = {}) {
    const rows = list.all({ id, category, series, tag });
    const byPhoto = new Map();
    for (const { photo_id, name } of cats.all({ id })) {
      if (!byPhoto.has(photo_id)) byPhoto.set(photo_id, []);
      byPhoto.get(photo_id).push(name);
    }
    return rows.map(row => S.photo(row, byPhoto.get(row.id) ?? [], { admin }));
  }
  return { find, one: (id, opts) => find({ id }, opts)[0] ?? null };
}
