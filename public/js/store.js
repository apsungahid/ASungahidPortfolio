// Data layer. Loads everything from the server's JSON API and maps it to the shapes
// the views use. Falls back to SAMPLE content, clearly labelled, when the database is
// empty or the server cannot be reached. Views never call fetch directly.
import { SAMPLE } from './seed.js';
import { uid, lsGet, lsSet } from './util.js';

const clone = o => JSON.parse(JSON.stringify(o));

export const state = {
  site: clone(SAMPLE.site), series: [], photos: [], gear: [],
  inquiries: [], plans: lsGet('pf.plans.v1', []),
  usingSample: { site: false, series: false, photos: false, gear: false },
  role: 'visitor',      // 'admin' once the Studio login exists (phase 3)
  uid: null, dbReady: false, canWrite: false, assets: false, dbNote: '', loaded: false
};

const subs = new Set();
export const onChange = f => { subs.add(f); return () => subs.delete(f); };
let pending = false;
const emit = () => { if (pending) return; pending = true; queueMicrotask(() => { pending = false; subs.forEach(f => f(state)); }); };

export function photoSrc(p) { return (p.media && p.media.src) || null; }
export const getPhoto = id => state.photos.find(p => p.id === String(id));
export const getSeries = id => state.series.find(s => s.id === String(id));
export const photoCats = p => (Array.isArray(p.categories) && p.categories.length ? p.categories : [p.category]).filter(Boolean);
const usedCats = () => { const u = new Set(); state.photos.forEach(p => photoCats(p).forEach(c => u.add(c))); return u; };
// Public list: only categories that have photos, in the photographer's order.
export const categories = () => { const u = usedCats(); return [...new Set([...(state.site.categories || []).filter(c => u.has(c)), ...u])]; };
// Studio list: every category the photographer has defined, plus any in use.
export const allCategories = () => [...new Set([...(state.site.categories || []), ...usedCats()])];

// ---- API -------------------------------------------------------------------
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, { credentials: 'same-origin', ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}) } });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) { const e = new Error((body && body.error) || `Request failed (${res.status})`); e.status = res.status; throw e; }
  return body;
}

// Currency is stored as an ISO code (PHP, USD...); the views prepend a symbol.
export function currencySymbol(code) {
  if (!code) return '$';
  try { return new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find(x => x.type === 'currency').value; }
  catch { return code + ' '; }
}

const GEAR_KIND = { teleconverter: 'tc' };
const toSeries = s => ({ id: String(s.id), slug: s.slug, title: s.title, blurb: s.blurb || '', year: s.year, category: '' });
const toPhoto = p => ({
  ...p, id: String(p.id), series: p.seriesId == null ? '' : String(p.seriesId),
  category: p.categories[0] || '', categories: p.categories, tags: p.tags || [], exif: p.exif || {}
});
const toGear = g => ({ ...g, id: String(g.id), kind: GEAR_KIND[g.kind] || g.kind });

function applySite(site, cats) {
  const ok = site && Array.isArray(site.rates) && site.rates.length && site.usage.length && site.travel.length;
  const names = cats.map(c => c.name);
  if (!ok) {
    // Not set up yet: show the sample rate card so the pages still work, labelled as sample.
    const real = Object.fromEntries(Object.entries(site || {}).filter(([k, v]) => v != null && v !== '' && !['rates', 'usage', 'travel'].includes(k)));
    state.site = { ...clone(SAMPLE.site), ...real, currency: real.currency ? currencySymbol(real.currency) : SAMPLE.site.currency, categories: names.length ? names : SAMPLE.site.categories };
    state.usingSample.site = true;
    return;
  }
  state.site = { ...site, currencyCode: site.currency, currency: currencySymbol(site.currency), categories: names };
  state.usingSample.site = false;
}

// A series has no category of its own; show the one most of its photos share.
function deriveSeriesCategory() {
  const order = categories();
  for (const s of state.series) {
    if (state.usingSample.series) continue; // sample series carry their own
    const n = {};
    state.photos.filter(p => p.series === s.id).forEach(p => photoCats(p).forEach(c => { n[c] = (n[c] || 0) + 1; }));
    s.category = Object.keys(n).sort((a, b) => n[b] - n[a] || order.indexOf(a) - order.indexOf(b))[0] || '';
  }
}

function useSample(key) { state[key] = clone(SAMPLE[key]); state.usingSample[key] = true; }

export async function init() {
  emit();
  try {
    const [site, cats, series, photos, gear] = await Promise.all(['/site', '/categories', '/series', '/photos', '/gear'].map(p => api(p)));
    applySite(site, cats);
    if (photos.length) { state.photos = photos.map(toPhoto); state.usingSample.photos = false; } else useSample('photos');
    // Series only make sense with their photos: if photos are sample, series are too.
    if (series.length && !state.usingSample.photos) { state.series = series.map(toSeries); state.usingSample.series = false; } else useSample('series');
    if (gear.length) { state.gear = gear.map(toGear); state.usingSample.gear = false; } else useSample('gear');
    deriveSeriesCategory();
    state.dbReady = true; state.dbNote = '';
  } catch (e) {
    console.error(e);
    state.site = clone(SAMPLE.site); state.usingSample.site = true;
    ['photos', 'series', 'gear'].forEach(useSample);
    state.dbNote = 'The server could not be reached. Showing sample content.';
  }
  state.loaded = true; emit();
}

// ---- writes: admin API arrives in phase 3, inquiries in phase 4 -------------
const notYet = () => { throw new Error('Editing is not available yet. The Studio login arrives in the next phase.'); };
export async function saveDoc() { notYet(); }
export async function deleteDoc() { notYet(); }
export async function saveSite() { notYet(); }
export async function setInquiryStatus() { notYet(); }
export async function uploadPhotoFile() { notYet(); }
export async function seedSample() { notYet(); }

// Returns { ok:false, reason:'unavailable' } until POST /api/inquiries exists, so the
// form falls back to its copy-and-email path.
export async function submitInquiry(values) {
  const entry = { ...values, id: uid('q'), status: 'new', createdAt: new Date().toISOString() };
  return { ok: false, entry, reason: 'unavailable' };
}

// ---- saved assistant plans: this browser for now; the database for the photographer in phase 5 ----
export async function savePlan(plan) {
  const p = { ...plan, id: plan.id || uid('plan'), updatedAt: new Date().toISOString() };
  const list = [p, ...state.plans.filter(x => x.id !== p.id)].slice(0, 30); state.plans = list; lsSet('pf.plans.v1', list); emit(); return p;
}
export async function deletePlan(id) {
  state.plans = state.plans.filter(x => x.id !== id); lsSet('pf.plans.v1', state.plans); emit();
}
