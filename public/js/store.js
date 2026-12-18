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
  role: 'visitor',      // 'admin' after signing in to the Studio
  adminEmail: '', categoryList: [],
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
// Studio list: every category in the database (including empty ones), plus any in use.
export const allCategories = () => [...new Set([...state.categoryList.map(c => c.name), ...(state.site.categories || []), ...usedCats()])];

// ---- API -------------------------------------------------------------------
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, { credentials: 'same-origin', ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}) } });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) { const e = new Error((body && body.error) || `Request failed (${res.status})`); e.status = res.status; e.field = body && body.field; throw e; }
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
    state.site = { ...clone(SAMPLE.site), ...real, currency: real.currency ? currencySymbol(real.currency) : SAMPLE.site.currency, currencyCode: real.currency || 'USD', categories: names.length ? names : SAMPLE.site.categories };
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

async function loadPublic() {
  const [site, cats, series, photos, gear] = await Promise.all(['/site', '/categories', '/series', '/photos', '/gear'].map(p => api(p)));
  state.categoryList = []; state.inquiries = []; state.plans = localPlans();
  applySite(site, cats);
  if (photos.length) { state.photos = photos.map(toPhoto); state.usingSample.photos = false; } else useSample('photos');
  // Series only make sense with their photos: if photos are sample, series are too.
  if (series.length && !state.usingSample.photos) { state.series = series.map(toSeries); state.usingSample.series = false; } else useSample('series');
  if (gear.length) { state.gear = gear.map(toGear); state.usingSample.gear = false; } else useSample('gear');
  deriveSeriesCategory();
}

export async function init() {
  emit();
  try {
    const me = await api('/admin/me').catch(() => ({ authenticated: false }));
    if (me.authenticated) { csrf = me.csrfToken; state.role = 'admin'; state.adminEmail = me.email; }
    await (state.role === 'admin' ? loadAdmin() : loadPublic());
    state.dbReady = true; state.dbNote = '';
  } catch (e) {
    console.error(e);
    state.site = clone(SAMPLE.site); state.usingSample.site = true;
    ['photos', 'series', 'gear'].forEach(useSample);
    state.dbNote = 'The server could not be reached. Showing sample content.';
  }
  state.loaded = true; emit();
}

// ---- admin session and writes ------------------------------------------
// The CSRF token lives only in memory; GET /api/admin/me hands it back after a reload.
let csrf = null;

async function adminApi(path, { method = 'GET', body, form } = {}) {
  const opts = { method, headers: {} };
  if (method !== 'GET') opts.headers['X-CSRF-Token'] = csrf || '';
  if (form) opts.body = form;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  try { return await api('/admin' + path, opts); }
  catch (e) {
    if (e.status === 401) { state.role = 'visitor'; csrf = null; emit(); e.message = 'Your Studio session has ended. Sign in again.'; }
    throw e;
  }
}

async function loadAdmin() {
  const [photos, cats, series, gear, site, inquiries, plans] = await Promise.all(['/photos', '/categories', '/series', '/gear', '/site', '/inquiries', '/plans'].map(p => adminApi(p)));
  state.categoryList = cats;
  state.plans = plans.map(toPlan);
  state.inquiries = inquiries.map(q => ({ ...q, id: String(q.id) }));
  applySite(site, cats);
  if (photos.length) { state.photos = photos.map(toPhoto); state.usingSample.photos = false; } else useSample('photos');
  if (series.length) { state.series = series.map(toSeries); state.usingSample.series = false; } else { state.series = []; state.usingSample.series = false; }
  if (state.usingSample.photos) useSample('series');
  if (gear.length) { state.gear = gear.map(toGear); state.usingSample.gear = false; } else useSample('gear');
  deriveSeriesCategory();
}

// Re-reads everything after a write, so every view shows what the database holds.
export async function refresh() {
  if (state.role === 'admin') await loadAdmin(); else await loadPublic();
  emit();
}

export async function login(email, password) {
  const me = await api('/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  csrf = me.csrfToken; state.role = 'admin'; state.adminEmail = me.email;
  await refresh();
}
export async function logout() {
  try { await adminApi('/logout', { method: 'POST' }); } catch { /* already signed out */ }
  csrf = null; state.role = 'visitor'; state.adminEmail = ''; state.categoryList = [];
  await refresh();
}

const isDbId = v => /^\d+$/.test(String(v ?? ''));
const catIds = names => names.map(n => { const c = state.categoryList.find(x => x.name.toLowerCase() === String(n).toLowerCase()); if (!c) throw new Error(`Category “${n}” does not exist yet.`); return c.id; });
const EXIF_KEYS = ['camera', 'lens', 'focal', 'aperture', 'shutter', 'iso', 'wb', 'flash'];
const GEAR_CORE = ['id', 'kind', 'name', 'brand', 'order'];
const KIND_OUT = { tc: 'teleconverter' };
const COLL = { photos: '/photos', series: '/series', gear_items: '/gear' };

function photoBody(p) {
  const exif = Object.fromEntries(EXIF_KEYS.filter(k => p.exif && p.exif[k] != null && p.exif[k] !== '').map(k => [k, p.exif[k]]));
  return {
    title: p.title, alt: p.alt ?? null, caption: p.caption ?? null, notes: p.notes ?? null, location: p.location ?? null, year: p.year ?? null,
    seriesId: isDbId(p.series) ? Number(p.series) : null, categoryIds: catIds(photoCats(p)),
    lockCrop: !!p.lockCrop, hero: !!p.hero, exif, tags: (p.tags || []).map(String)
  };
}
const seriesBody = s => ({ title: s.title, blurb: s.blurb ?? null, year: s.year ?? null });
function gearBody(g) {
  const data = Object.fromEntries(Object.entries(g).filter(([k]) => !GEAR_CORE.includes(k)));
  return { kind: KIND_OUT[g.kind] || g.kind, name: g.name, brand: g.brand ?? null, data };
}

export async function saveDoc(coll, item) {
  if (!COLL[coll]) throw new Error('Unknown collection ' + coll);
  if (coll === 'photos' && !isDbId(item.id)) throw new Error('Sample photos are not in the database. Upload your own, or run npm run seed on the server.');
  const body = coll === 'photos' ? photoBody(item) : coll === 'series' ? seriesBody(item) : gearBody(item);
  const exists = isDbId(item.id);
  const out = await adminApi(COLL[coll] + (exists ? '/' + item.id : ''), { method: exists ? 'PATCH' : 'POST', body });
  await refresh();
  return String(out.id);
}
export async function deleteDoc(coll, id) {
  if (!COLL[coll] || !isDbId(id)) throw new Error('That item is not in the database.');
  await adminApi(`${COLL[coll]}/${id}`, { method: 'DELETE' });
  await refresh();
}

export async function saveSite(site) {
  const s = site.social || {};
  await adminApi('/site', { method: 'PUT', body: {
    name: site.name, tagline: site.tagline ?? null, email: site.email ?? null, location: site.location ?? null,
    social: { instagram: s.instagram || null, facebook: s.facebook || null, facebookShare: s.facebookShare || null },
    currency: site.currencyCode || 'USD', depositPct: site.depositPct, rushPct: site.rushPct, turnaroundDays: site.turnaroundDays,
    rates: site.rates, usage: site.usage, travel: site.travel
  } });
  await refresh();
}

export async function addCategory(name) { await adminApi('/categories', { method: 'POST', body: { name } }); await refresh(); }
export async function removeCategory(name) {
  const c = state.categoryList.find(x => x.name === name);
  if (!c) throw new Error('That category is not in the database.');
  await adminApi('/categories/' + c.id, { method: 'DELETE' }); await refresh();
}

// Uploads one file per request so progress is visible and a failure keeps earlier photos.
export async function uploadPhotos(files, { categories: names = [], newCategories = [], seriesId = '', titles = [] }, onProgress) {
  // Names not yet in the database (for example from the sample list) are created by the server.
  const known = n => state.categoryList.some(c => c.name.toLowerCase() === n.toLowerCase());
  const ids = catIds(names.filter(known));
  newCategories = [...new Set([...newCategories, ...names.filter(n => !known(n))])];
  let done = 0;
  try {
    for (let i = 0; i < files.length; i++) {
      onProgress && onProgress(i + 1, files.length);
      const form = new FormData();
      ids.forEach(x => form.append('categoryIds[]', String(x)));
      newCategories.forEach(x => form.append('newCategories[]', x));
      if (isDbId(seriesId)) form.append('seriesId', String(seriesId));
      form.append('titles[]', titles[i] || '');
      form.append('files', files[i], files[i].name);
      await adminApi('/photos', { method: 'POST', form });
      done++;
    }
  } catch (e) {
    e.message = `${files[done] ? files[done].name + ': ' : ''}${e.message}${done ? ` (${done} uploaded before this one are saved.)` : ''}`;
    throw e;
  } finally { await refresh().catch(() => {}); }
  return done;
}

export async function exportData() {
  const res = await fetch('/api/admin/export', { credentials: 'same-origin' });
  if (!res.ok) throw new Error('Could not export. Sign in again and retry.');
  return res.text();
}

export async function setInquiryStatus(id, status) {
  await adminApi('/inquiries/' + id, { method: 'PATCH', body: { status } }); await refresh();
}
export async function saveInquiryNotes(id, adminNotes) {
  await adminApi('/inquiries/' + id, { method: 'PATCH', body: { adminNotes } }); await refresh();
}

// Sends the booking form. The server re-validates everything and answers with a reference.
// Returns { ok, entry, reason, error, field } so the form can show what went wrong.
export async function submitInquiry(values) {
  const entry = { ...values };
  try {
    const res = await api('/inquiries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
    return { ok: true, entry: { ...entry, id: res.reference } };
  } catch (e) {
    return { ok: false, entry, reason: e.status === 429 ? 'rate' : e.status === 400 ? 'invalid' : 'unavailable', error: e.message, field: e.field };
  }
}

// ---- saved assistant plans: the database when signed in, this browser otherwise ----
const LOCAL_PLANS = 'pf.plans.v1';
export const localPlans = () => lsGet(LOCAL_PLANS, []);
const toPlan = p => ({ id: String(p.id), title: p.title, mode: p.mode, inputs: p.inputs || {}, markdown: p.markdown, data: p.data || {}, refs: (p.photoIds || []).map(String), updatedAt: p.updatedAt, inDb: true });

async function postPlan(plan) {
  const photoIds = (plan.refs || []).filter(isDbId).map(Number).slice(0, 12);
  return adminApi('/plans', { method: 'POST', body: { mode: plan.mode, title: String(plan.title || 'Untitled plan').slice(0, 200), inputs: plan.inputs || {}, markdown: plan.markdown, data: plan.data ?? {}, photoIds } });
}

export async function savePlan(plan) {
  if (state.role === 'admin') { const saved = toPlan(await postPlan(plan)); await refresh(); return saved; }
  const p = { ...plan, id: plan.id || uid('plan'), updatedAt: new Date().toISOString() };
  const list = [p, ...localPlans().filter(x => x.id !== p.id)].slice(0, 30); state.plans = list; lsSet(LOCAL_PLANS, list); emit(); return p;
}
export async function deletePlan(id) {
  if (state.role === 'admin' && isDbId(id)) { await adminApi('/plans/' + id, { method: 'DELETE' }); await refresh(); return; }
  state.plans = localPlans().filter(x => x.id !== id); lsSet(LOCAL_PLANS, state.plans); emit();
}
// Moves plans saved in this browser (before signing in) into the database, then clears them here.
export async function importLocalPlans() {
  const list = localPlans(); let moved = 0;
  for (const p of [...list].reverse()) { if (p.markdown) { await postPlan(p); moved++; } }
  lsSet(LOCAL_PLANS, []); await refresh(); return moved;
}
