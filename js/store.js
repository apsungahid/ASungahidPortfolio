// Data layer. Shows SAMPLE content immediately, then switches to the database
// when it has content. All writes go through here; views never touch db directly.
import { SAMPLE } from './seed.js';
import { cap, uid, lsGet, lsSet } from './util.js';

const clone = o => JSON.parse(JSON.stringify(o));

export const state = {
  site: clone(SAMPLE.site), series: clone(SAMPLE.series), photos: clone(SAMPLE.photos), gear: clone(SAMPLE.gear),
  inquiries: [], plans: lsGet('pf.plans.v1', []),
  usingSample: { site: true, series: true, photos: true, gear: true },
  role: 'visitor',      // 'admin' when the viewer can edit the artifact
  uid: null, dbReady: false, canWrite: false, assets: false, dbNote: '', loaded: false
};

const subs = new Set();
export const onChange = f => { subs.add(f); return () => subs.delete(f); };
let pending = false;
const emit = () => { if (pending) return; pending = true; queueMicrotask(() => { pending = false; subs.forEach(f => f(state)); }); };

let db = null, user = null, assetsCap = null;
const orderBy = (a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.title || a.name).localeCompare(String(b.title || b.name));

export function photoSrc(p) { return p.assetId ? '/_blob/' + p.assetId : null; }
export const getPhoto = id => state.photos.find(p => p.id === id);
export const getSeries = id => state.series.find(s => s.id === id);
export const photoCats = p => (Array.isArray(p.categories) && p.categories.length ? p.categories : [p.category]).filter(Boolean);
const usedCats = () => { const u = new Set(); state.photos.forEach(p => photoCats(p).forEach(c => u.add(c))); return u; };
// Public list: only categories that have photos, in the photographer's order.
export const categories = () => { const u = usedCats(); return [...new Set([...(state.site.categories || []).filter(c => u.has(c)), ...u])]; };
// Studio list: every category the photographer has defined, plus any in use.
export const allCategories = () => [...new Set([...(state.site.categories || []), ...usedCats()])];

function watchCollection(name, key, sortFn, onDocs) {
  let timer = setTimeout(() => { state.dbNote = 'The database is slow to answer. Showing what is already loaded.'; emit(); }, 10000);
  db.collection(name).onSnapshot(snap => {
    clearTimeout(timer); if (state.dbNote) { state.dbNote = ''; }
    if (onDocs) { onDocs(snap.docs.map(d => ({ ...d.data(), _id: d.id }))); return; }
    const docs = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    if (docs.length) { state[key] = docs.sort(sortFn); state.usingSample[key] = false; }
    else if (!snap.metadata.fromCache) { state.usingSample[key] = true; }
    emit();
  }, () => { clearTimeout(timer); });
}

export async function init() {
  emit();
  const [d, u, a] = await Promise.all([cap('db'), cap('user'), cap('assets')]);
  db = d; user = u; assetsCap = a;
  state.assets = !!a;
  try { state.role = u && (await u.canEdit()) ? 'admin' : 'visitor'; } catch { state.role = 'visitor'; }
  try { state.uid = u ? await u.id() : null; } catch { state.uid = null; }
  try { const w = u ? await u.can('data.write') : null; state.canWrite = w === null ? !!d : !!w; } catch { state.canWrite = !!d; }
  state.dbReady = !!d; state.loaded = true; emit();
  if (!db) return;

  db.doc('settings/site').onSnapshot(s => {
    if (s.exists) { state.site = { ...clone(SAMPLE.site), ...s.data() }; state.usingSample.site = false; emit(); }
  }, () => {});
  watchCollection('series', 'series', orderBy);
  watchCollection('photos', 'photos', orderBy);
  watchCollection('gear_items', 'gear', orderBy);
  if (state.role === 'admin') {
    watchCollection('inquiries', null, null, docs => {
      state.inquiries = docs.flatMap(d => (d.entries || []).map(e => ({ ...e, uid: d._id })))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      emit();
    });
    watchCollection('shoot_plans', null, null, docs => { state.plans = docs.map(d => { const { _id, ...rest } = d; return { ...rest, id: _id }; }).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))); emit(); });
  }
}

const needAdmin = () => { if (state.role !== 'admin' || !db) throw new Error('Only the photographer can change this, and the database must be available.'); };
const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (k === '_id' ? undefined : v)));

export async function saveDoc(coll, item) {
  needAdmin();
  const id = item.id || uid(coll[0]);
  await db.doc(coll + '/' + id).set(strip({ ...item, id }));
  return id;
}
export async function deleteDoc(coll, id) { needAdmin(); await db.doc(coll + '/' + id).delete(); }
export async function saveSite(site) { needAdmin(); await db.doc('settings/site').set(strip(site)); }

export async function uploadPhotoFile(file) {
  if (!assetsCap) throw new Error('Uploads are available to the photographer only.');
  const dims = await new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { res({ w: im.naturalWidth, h: im.naturalHeight }); URL.revokeObjectURL(u); }; im.onerror = () => rej(new Error('That file is not an image the browser can read.')); im.src = u; });
  const up = await assetsCap.upload(file);
  return { assetId: up.id, aspectRatio: +(dims.w / dims.h).toFixed(4) };
}

export async function seedSample(progress) {
  needAdmin();
  const jobs = [['settings/site', SAMPLE.site], ...SAMPLE.series.map((s, i) => ['series/' + s.id, { ...s, order: i }]),
    ...SAMPLE.photos.map((p, i) => ['photos/' + p.id, { ...p, order: i }]), ...SAMPLE.gear.map((g, i) => ['gear_items/' + g.id, { ...g, order: i }])];
  let n = 0;
  for (const [path, data] of jobs) { await db.doc(path).set(strip(data)); progress && progress(++n, jobs.length); if (n % 8 === 0) await new Promise(r => setTimeout(r, 400)); }
}

// ---- inquiries -------------------------------------------------------------
// Visitors write only to inquiries/<their id>; only the photographer can read the collection.
export async function submitInquiry(values) {
  const entry = { ...values, id: uid('q'), status: 'new', createdAt: new Date().toISOString() };
  if (!db || !state.uid || !state.canWrite) return { ok: false, entry, reason: 'unavailable' };
  try {
    const ref = db.doc('inquiries/' + state.uid);
    const snap = await ref.get();
    const entries = snap.exists && Array.isArray(snap.data().entries) ? [...snap.data().entries] : [];
    entries.push(entry);
    await ref.set({ entries: entries.slice(-20), updatedAt: entry.createdAt });
    return { ok: true, entry };
  } catch (e) { return { ok: false, entry, reason: (e && e.code) || 'error' }; }
}

export async function setInquiryStatus(owner, id, status) {
  needAdmin();
  const ref = db.doc('inquiries/' + owner), snap = await ref.get();
  if (!snap.exists) return;
  const data = { ...snap.data() };
  data.entries = (data.entries || []).map(e => e.id === id ? { ...e, status } : e);
  await ref.set(data);
}

// ---- saved assistant plans: database for the photographer, this browser for everyone else ----
export async function savePlan(plan) {
  const p = { ...plan, id: plan.id || uid('plan'), updatedAt: new Date().toISOString() };
  if (state.role === 'admin' && db) { await db.doc('shoot_plans/' + p.id).set(strip(p)); return p; }
  const list = [p, ...state.plans.filter(x => x.id !== p.id)].slice(0, 30); state.plans = list; lsSet('pf.plans.v1', list); emit(); return p;
}
export async function deletePlan(id) {
  if (state.role === 'admin' && db) { await db.doc('shoot_plans/' + id).delete(); return; }
  state.plans = state.plans.filter(x => x.id !== id); lsSet('pf.plans.v1', state.plans); emit();
}
