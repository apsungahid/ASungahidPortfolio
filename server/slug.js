// URL slugs: lowercase ASCII words joined by hyphens. Pure, no I/O.
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(text) {
  return String(text ?? '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 80).replace(/-+$/, '') || 'untitled';
}

// /gallery/categories is the gallery's Categories view, so no album may take that address.
export const RESERVED_ALBUM_SLUGS = new Set(['categories']);

// Returns slug, or slug-2, slug-3... so it is not in `taken` (a Set or a function).
export function uniqueSlug(text, taken) {
  const has = typeof taken === 'function' ? taken : s => taken.has(s);
  const base = slugify(text);
  let s = base, n = 2;
  while (has(s)) s = `${base}-${n++}`;
  return s;
}
