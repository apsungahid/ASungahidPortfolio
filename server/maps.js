// Maps through MapTiler, with the key kept on the server:
// - GET /api/tiles/:z/:x/:y.png (public): map tiles for the Map page and the admin's location picker,
//   fetched from MapTiler and passed on, so visitors' browsers never see the key.
// - GET /api/admin/places?q= and /api/admin/places/reverse?lat=&lng= (admin): place search and
//   "what place is at this GPS position", for suggesting a photo's location.
// Without MAPTILER_KEY every route answers 503 and the site hides the map.
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { parse, httpError } from './validate.js';

const API = 'https://api.maptiler.com';
const TIMEOUT_MS = 8000;
const CACHE_MAX = 400; // recently used tiles kept in memory (about 10 MB)

function need(config) {
  if (!config.maptiler) throw httpError(503, 'The map is not set up yet: add MAPTILER_KEY to .env and restart.');
  return config.maptiler;
}

async function get(url, as = 'json') {
  let res;
  try { res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: as === 'json' ? 'application/json' : 'image/png' } }); }
  catch { throw httpError(502, 'The map service could not be reached. Try again in a moment.'); }
  if (res.status === 401 || res.status === 403) throw httpError(502, 'The map service refused the MapTiler key. Check MAPTILER_KEY in .env.');
  if (res.status === 404 && as !== 'json') return null;
  if (!res.ok) throw httpError(502, `The map service answered ${res.status}.`);
  return as === 'json' ? res.json() : Buffer.from(await res.arrayBuffer());
}

// A short place name from a MapTiler geocoding feature: the place, its town, province and country,
// e.g. "Tan-awan, Oslob, Cebu, Philippines" (MapTiler's full name also lists regions and time zones).
export function placeName(f) {
  const ctx = Array.isArray(f.context) ? f.context : [];
  const part = kind => { const c = ctx.find(x => String(x.id || '').split('.')[0] === kind); return c ? (c.text_en || c.text) : null; };
  const own = f.text_en || f.text;
  const parts = own && ctx.length ? [own, part('municipality'), part('county') || part('region'), part('country')] : [f.place_name_en || f.place_name || own];
  return [...new Set(parts.filter(Boolean))].join(', ').slice(0, 120);
}
const toPlace = f => Array.isArray(f.center) && f.center.length === 2 ? { name: placeName(f), lat: +f.center[1].toFixed(6), lng: +f.center[0].toFixed(6) } : null;

const TILE_RE = /^(\d{1,7})(@2x)?\.png$/;
export function tileRoutes(config) {
  const r = Router();
  const cache = new Map();
  const limiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 3000, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ error: 'Too many map requests. Wait a few minutes.' }) });

  r.get('/tiles/:z/:x/:file', limiter, async (req, res, next) => {
    try {
      const mt = need(config);
      const z = Number(req.params.z), x = Number(req.params.x), m = TILE_RE.exec(req.params.file);
      const y = m ? Number(m[1]) : NaN, n = 2 ** z;
      if (!Number.isInteger(z) || z < 0 || z > 19 || !/^\d+$/.test(req.params.x) || !m || x >= n || y >= n) throw httpError(404, 'No such map tile.');
      const key = `${z}/${x}/${y}${m[2] || ''}`;
      let png = cache.get(key);
      if (png) { cache.delete(key); cache.set(key, png); } // most recently used goes last
      else {
        png = await get(`${API}/maps/${mt.map}/256/${key}.png?key=${encodeURIComponent(mt.key)}`, 'png');
        if (!png) throw httpError(404, 'No such map tile.');
        cache.set(key, png);
        if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
      }
      res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' }).send(png);
    } catch (e) { next(e); }
  });
  return r;
}

const searchQuery = z.object({ q: z.string().trim().min(2).max(120) }).strict();
const reverseQuery = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).strict();

export function placeRoutes(config) {
  const r = Router();
  r.get('/places', async (req, res, next) => {
    try {
      const mt = need(config), { q } = parse(searchQuery, req.query);
      const data = await get(`${API}/geocoding/${encodeURIComponent(q)}.json?key=${encodeURIComponent(mt.key)}&limit=6&language=en`);
      res.json((data.features || []).map(toPlace).filter(Boolean));
    } catch (e) { next(e); }
  });
  r.get('/places/reverse', async (req, res, next) => {
    try {
      const mt = need(config), { lat, lng } = parse(reverseQuery, req.query);
      // Town level: the nearest road or shop makes a poor photo location.
      const data = await get(`${API}/geocoding/${lng},${lat}.json?key=${encodeURIComponent(mt.key)}&types=municipality,locality,place&language=en`);
      const f = (data.features || [])[0];
      res.json({ name: f ? placeName(f) : null, lat, lng });
    } catch (e) { next(e); }
  });
  return r;
}
