// Row -> JSON shapes for the API. Pure, so routes and tests share them.
import { mediaUrls } from './media.js';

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
  location: row.location,
  social: { instagram: httpsOnly(row.instagram), facebook: httpsOnly(row.facebook), facebookShare: httpsOnly(row.facebook_share) },
  currency: row.currency,
  depositPct: row.deposit_pct,
  rushPct: row.rush_pct,
  turnaroundDays: row.turnaround_days,
  rates: arr(row.rates_json),
  usage: arr(row.usage_json),
  travel: arr(row.travel_json)
});

export const category = row => ({
  id: row.id, name: row.name, slug: row.slug, sortOrder: row.sort_order,
  count: row.count, leadPhotoId: row.lead_photo_id
});

export const series = row => ({
  id: row.id, title: row.title, slug: row.slug, blurb: row.blurb, year: row.year, sortOrder: row.sort_order
});

// Public photo. `notes` (the photographer's working notes) are admin-only.
export function photo(row, categoryNames = [], { admin = false } = {}) {
  const out = {
    id: row.id,
    title: row.title,
    seriesId: row.series_id,
    seriesSlug: row.series_slug ?? null,
    categories: categoryNames,
    width: row.width,
    height: row.height,
    aspectRatio: row.aspect_ratio,
    lockCrop: !!row.lock_crop,
    hero: !!row.hero,
    alt: row.alt,
    caption: row.caption,
    location: row.location,
    year: row.year,
    exif: json(row.exif_json, {}),
    tags: arr(row.tags_json),
    sortOrder: row.sort_order,
    media: mediaUrls(row.file, row.width),
    art: row.file ? null : json(row.art_json, null)
  };
  if (admin) Object.assign(out, { notes: row.notes, file: row.file, createdAt: row.created_at });
  return out;
}

// Gear rows keep their specs in data_json; flatten them next to the core fields.
export function gear(row) {
  const data = json(row.data_json, {});
  return { ...(data && typeof data === 'object' && !Array.isArray(data) ? data : {}), id: row.id, kind: row.kind, name: row.name, brand: row.brand };
}

// Admin-only: an enquiry as the Studio uses it.
export const inquiry = row => ({
  id: row.id, reference: row.reference, status: row.status, name: row.name, email: row.email, phone: row.phone,
  type: row.shoot_type, date: row.event_date, altDate: row.alt_date, location: row.location,
  hours: row.hours, images: row.images, usage: row.usage, travel: row.travel, budget: row.budget, deliverables: row.deliverables,
  message: row.message, adminNotes: row.admin_notes, createdAt: row.created_at, updatedAt: row.updated_at
});

// Admin-only: a saved assistant plan. photoIds are limited to photos that still exist.
export const plan = (row, existing = null) => {
  const ids = json(row.photo_ids_json, []);
  return {
    id: row.id, mode: row.mode, title: row.title, inputs: json(row.input_json, {}), markdown: row.output_md,
    data: json(row.output_json, {}), photoIds: Array.isArray(ids) ? ids.filter(x => !existing || existing.has(x)) : [],
    createdAt: row.created_at, updatedAt: row.updated_at || row.created_at
  };
};
