// Row -> JSON shapes for the API. Pure, so routes and tests share them.
import { mediaUrls } from './media.js';
import { PLATFORM_KEYS } from '../public/js/platforms.js';

export function json(text, fallback) {
  if (text == null || text === '') return fallback;
  try { return JSON.parse(text); } catch { return fallback; }
}
const arr = (text) => { const v = json(text, []); return Array.isArray(v) ? v : []; };
const httpsOnly = u => (typeof u === 'string' && u.startsWith('https://') ? u : null);

// Public site settings. Never includes anything from the admin table.
export const site = row => row && ({
  name: row.name,
  tagline: row.tagline,
  email: row.email,
  phone: row.phone ?? null,
  location: row.location,
  // Links in the owner's order; only https links with a known platform are ever shown.
  links: arr(row.links_json).filter(l => l && httpsOnly(l.url) && PLATFORM_KEYS.includes(l.platform))
    .map(l => ({ platform: l.platform, label: typeof l.label === 'string' && l.label.trim() ? l.label.trim() : null, url: l.url }))
});

// Default titles for pages that have not been saved yet (admin only).
export const PAGE_TITLES = { about: 'About', contact: 'Contact' };

// An About or Contact page. `photo` is the serialized photo (or null).
export const page = (row, photo = null) => ({
  slug: row.slug, title: row.title, intro: row.intro ?? null, body: row.body ?? null,
  photoId: row.photo_id ?? null, photo, updatedAt: row.updated_at ?? null
});

// A category. `cover` is the cover photo (or null); coverPhotoId is the owner's choice (null = picked automatically).
export const category = (row, cover = null) => ({
  id: row.id, name: row.name, slug: row.slug, sortOrder: row.sort_order, count: row.count ?? 0,
  coverPhotoId: row.cover_photo_id ?? null, cover
});

// An album. `cover` is the cover photo (or null), already serialized by the caller.
export const album = (row, cover = null) => ({
  id: row.id, title: row.title, slug: row.slug, blurb: row.blurb, year: row.year, sortOrder: row.sort_order,
  coverPhotoId: row.cover_photo_id ?? null, count: row.count ?? 0, cover
});

// Visitors only ever see a photo's position rounded to 0.01 degree (about 1 km), so exact spots stay private.
export const roundGeo = n => Math.round(n * 100) / 100;
export const publicGeo = row => (row.lat != null && row.lng != null ? { lat: roundGeo(row.lat), lng: roundGeo(row.lng) } : null);

// Public photo. `notes` (the photographer's working notes) are admin-only.
export function photo(row, categoryNames = [], { admin = false } = {}) {
  const out = {
    id: row.id,
    title: row.title,
    albumId: row.album_id,
    albumSlug: row.album_slug ?? null,
    categories: categoryNames,
    width: row.width,
    height: row.height,
    aspectRatio: row.aspect_ratio,
    lockCrop: !!row.lock_crop,
    featured: !!row.featured,
    featuredOrder: row.featured_order ?? 0,
    alt: row.alt,
    caption: row.caption,
    location: row.location,
    year: row.year,
    exif: json(row.exif_json, {}),
    tags: arr(row.tags_json),
    sortOrder: row.sort_order,
    media: mediaUrls(row.file, row.width, row.height, row.media_rev || 0),
    geo: publicGeo(row)
  };
  if (admin) Object.assign(out, { notes: row.notes, file: row.file, createdAt: row.created_at,
    lat: row.lat ?? null, lng: row.lng ?? null, gps: row.gps_lat != null && row.gps_lng != null ? { lat: row.gps_lat, lng: row.gps_lng } : null });
  return out;
}
