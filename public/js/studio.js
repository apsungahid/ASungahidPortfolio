// Photographer's studio: inquiry triage, photo and gear management, site and rates.
// Gated by the server session (GET /api/admin/me); every write is checked again by the API.
import { h, copyText, toast, money, longDate, ratioLabel, saveFile } from './util.js';
import { state, saveDoc, deleteDoc, saveSite, setInquiryStatus, saveInquiryNotes, uploadPhotos, addCategory, removeCategory, login, logout, exportData, allCategories, photoCats } from './store.js';
import { media } from './gallery.js';
import { quoteFromInquiry, openPlan } from './assistant-ui.js';
import { draftQuote } from './engine.js';
import { BUDGETS } from './inquiry-rules.js';
import { FEATURES } from './features.js';

let tab = FEATURES.inquire ? 'enq' : 'photos', filter = 'all', modals = 0;
export const studioBusy = () => modals > 0;

const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const put = (o, p, v) => { const ks = p.split('.'); let a = o; ks.slice(0, -1).forEach(k => { a = a[k] = a[k] || {}; }); a[ks[ks.length - 1]] = v; };

function modal(title, body, foot) {
  const prev = document.activeElement; modals++;
  const back = h('div', { class: 'modal-back', onclick: e => { if (e.target === back) close(); } });
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h3', {}, title), body, foot);
  back.append(box); document.body.append(back);
  const close = () => { back.remove(); modals--; document.removeEventListener('keydown', esc); if (!modals) rerender(); prev && prev.isConnected && prev.focus ? prev.focus() : null; }; // repaint skipped while open
  const esc = e => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', esc);
  setTimeout(() => { const f = box.querySelector('input,select,textarea,button'); f && f.focus(); }, 0);
  return close;
}
function confirmBox(msg, label = 'Delete') {
  return new Promise(res => {
    let close; const done = v => () => { close(); res(v); };
    close = modal('Are you sure?', h('p', {}, msg), h('div', { class: 'modal-foot' }, h('button', { type: 'button', class: 'btn-s', onclick: done(false) }, 'Cancel'), h('button', { type: 'button', class: 'btn danger', onclick: done(true) }, label)));
  });
}

function openForm({ title, fields, value, onSave }) {
  const v = JSON.parse(JSON.stringify(value || {})), err = h('p', { class: 'err', role: 'alert' });
  const rows = fields.map(f => {
    const id = 'sf-' + f.k.replace(/\./g, '-'), cur = get(v, f.k);
    let el;
    if (f.type === 'select') el = h('select', { id }, f.options.map(([val, lab]) => h('option', { value: val, selected: String(cur ?? '') === String(val) }, lab)));
    else if (f.type === 'textarea') { el = h('textarea', { id, rows: 3 }); el.value = cur ?? ''; }
    else if (f.type === 'checkbox') { el = h('input', { id, type: 'checkbox' }); el.checked = !!cur; }
    else if (f.type === 'multi') { const sel = Array.isArray(cur) && cur.length ? cur : (v.category ? [v.category] : []); el = h('div', { id, class: 'chips-in', role: 'group', 'aria-label': f.label }, f.options.map(([val, lab]) => h('label', {}, h('input', { type: 'checkbox', value: val, checked: sel.includes(val) ? true : null }), lab))); }
    else { el = h('input', { id, type: f.type === 'number' ? 'number' : 'text', step: f.step || (f.type === 'number' ? 'any' : null), min: f.min }); el.value = f.type === 'list' ? (cur || []).join(', ') : (cur ?? ''); }
    el.dataset.k = f.k; el.dataset.t = f.type;
    return h('div', { class: 'f' + (f.type === 'checkbox' ? ' f-check' : '') + (f.wide ? ' wide' : '') }, f.type === 'checkbox' ? [el, h('label', { for: id }, f.label)] : [h('label', { for: id }, f.label), el]);
  });
  const form = h('form', { class: 'grid2 modal-form', onsubmit: async e => {
    e.preventDefault(); err.textContent = '';
    const out = JSON.parse(JSON.stringify(value || {}));
    for (const el of form.querySelectorAll('[data-k]')) {
      const t = el.dataset.t; let val = t === 'multi' ? [...el.querySelectorAll('input:checked')].map(i => i.value) : t === 'checkbox' ? el.checked : t === 'number' ? (el.value === '' ? undefined : Number(el.value)) : t === 'list' ? el.value.split(',').map(s => s.trim()).filter(Boolean).map(s => (isNaN(s) ? s : Number(s))) : el.value.trim();
      if (t === 'number' && val !== undefined && !isFinite(val)) { err.textContent = 'Enter a valid number.'; return; }
      if (val === undefined || val === '') { const ks = el.dataset.k.split('.'); const parent = ks.length > 1 ? get(out, ks.slice(0, -1).join('.')) : out; if (parent) delete parent[ks[ks.length - 1]]; } else put(out, el.dataset.k, val);
    }
    if (Array.isArray(out.categories)) out.category = out.categories[0] || out.category;
    const req = fields.find(f => f.req && (!get(out, f.k) || (Array.isArray(get(out, f.k)) && !get(out, f.k).length))); if (req) { err.textContent = req.label + ' is required.'; return; }
    const b = form.querySelector('[type=submit]'); b.disabled = true;
    try { await onSave(out); close(); toast('Saved'); } catch (x) { err.textContent = (x && x.message) || 'Could not save. Check your connection and try again.'; b.disabled = false; }
  } }, rows, err, h('div', { class: 'modal-foot wide' }, h('button', { type: 'button', class: 'btn-s', onclick: () => close() }, 'Cancel'), h('button', { type: 'submit', class: 'btn' }, 'Save')));
  const close = modal(title, form);
}

const T = (label, k, type = 'text', extra = {}) => ({ label, k, type, ...extra });
const PHOTO_FIELDS = () => [T('Title', 'title', 'text', { req: true }), T('Categories (choose one or more)', 'categories', 'multi', { req: true, wide: true, options: allCategories().map(c => [c, c]) }),
  T('Series', 'series', 'select', { options: [['', 'None'], ...state.series.map(s => [s.id, s.title])] }), T('Year', 'year', 'number', { step: 1 }),
  T('Alt text (describe the photo for screen readers)', 'alt', 'text', { wide: true }), T('Caption', 'caption', 'textarea', { wide: true }), T('Location', 'location'),
  T('Crop locked', 'lockCrop', 'checkbox'), T('Feature on Work page', 'hero', 'checkbox'),
  T('Tags, comma separated', 'tags', 'list', { wide: true }), T('Notes', 'notes', 'textarea', { wide: true }),
  T('Camera', 'exif.camera'), T('Lens', 'exif.lens'), T('Focal length (mm)', 'exif.focal', 'number'), T('Aperture (f/)', 'exif.aperture', 'number'), T('Shutter, e.g. 1/500', 'exif.shutter'), T('ISO', 'exif.iso', 'number'), T('White balance', 'exif.wb'), T('Lighting notes', 'exif.flash')];
const GEAR_FIELDS = kind => kind === 'body' ? [T('Name', 'name', 'text', { req: true }), T('Mount', 'mount', 'text', { req: true }), T('Sensor', 'sensor', 'select', { options: [['FF', 'Full frame'], ['APS-C', 'APS-C']] }), T('Megapixels', 'mp', 'number'), T('Stabilised in body', 'ibis', 'checkbox'), T('Autofocus limit (f/)', 'afLimitF', 'number'), T('Notes', 'notes', 'textarea', { wide: true })]
  : kind === 'lens' ? [T('Name', 'name', 'text', { req: true }), T('Mount', 'mount', 'text', { req: true }), T('Shortest focal length (mm)', 'fMin', 'number', { req: true }), T('Longest focal length (mm)', 'fMax', 'number', { req: true }), T('Widest aperture, short end (f/)', 'apWide', 'number'), T('Widest aperture, long end (f/)', 'apTele', 'number'), T('Lens stabilisation', 'oss', 'checkbox'), T('Compatible teleconverters, e.g. 1.4, 2', 'tc', 'list'), T('Notes', 'notes', 'textarea', { wide: true })]
    : [T('Name', 'name', 'text', { req: true }), T('Factor (e.g. 1.4)', 'factor', 'number', { req: true }), T('Notes', 'notes', 'textarea', { wide: true })];

const btn = (label, fn, cls = 'btn-s', extra = {}) => h('button', { type: 'button', class: cls, onclick: fn, ...extra }, label);
const act = fn => async () => { try { await fn(); } catch (e) { toast((e && e.message) || 'That did not work. Try again.'); } };

// ---------- panels ----------
function panelEnq() {
  const all = state.inquiries, n = s => all.filter(q => q.status === s).length, list = all.filter(q => filter === 'all' || q.status === filter);
  const S = state.site;
  return h('div', {},
    h('div', { class: 'stats' }, [['new', 'New'], ['replied', 'Replied'], ['booked', 'Booked']].map(([k, l]) => h('div', { class: 'stat s-' + k }, h('b', {}, n(k)), h('span', {}, l)))),
    h('div', { class: 'tags', role: 'group', 'aria-label': 'Filter by status' }, ['all', 'new', 'replied', 'booked'].map(s => h('button', { type: 'button', class: 'tag' + (filter === s ? ' on' : ''), 'aria-pressed': String(filter === s), onclick: () => { filter = s; rerender(); } }, s[0].toUpperCase() + s.slice(1)))),
    list.length ? list.map(q => {
      const est = draftQuote({ ...q }, S);
      return h('article', { class: 'inq-card st-' + q.status },
        h('header', {}, h('div', {}, h('h4', {}, q.name), h('p', { class: 'k' }, `${(S.rates.find(r => r.key === q.type) || {}).label || q.type} · ${q.date ? longDate(q.date) : 'no date'} · received ${String(q.createdAt || '').slice(0, 10)}${q.reference ? ' · ' + q.reference : ''}`)),
          h('div', { class: 'seg', role: 'group', 'aria-label': 'Status for ' + q.name }, ['new', 'replied', 'booked'].map(s => h('button', { type: 'button', 'aria-pressed': String(q.status === s), onclick: act(async () => { await setInquiryStatus(q.id, s); toast('Marked ' + s); }) }, s)))),
        h('p', { class: 'msg' }, q.message),
        h('dl', { class: 'meta' }, [['Email', q.email], ['Phone', q.phone], ['Location', q.location], ['Backup date', q.altDate && longDate(q.altDate)], ['Hours / images', `${q.hours} h, ${q.images} images`], ['Licence', (S.usage.find(u => u.key === q.usage) || {}).label], ['Travel', (S.travel.find(u => u.key === q.travel) || {}).label], ['Budget', q.budget && ((BUDGETS.find(b => b[0] === q.budget) || [])[1] || q.budget)], ['Rate-card estimate', money(est.total, S.currency)]].filter(r => r[1]).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))])),
        notesBox(q), savedQuotes(q),
        h('div', { class: 'cta' }, btn('Draft quote with assistant', () => quoteFromInquiry(q), 'btn'), btn('Copy email address', () => copyText(q.email)), h('a', { class: 'btn-s', href: 'mailto:' + encodeURIComponent(q.email) + '?subject=' + encodeURIComponent('Your shoot enquiry' + (q.reference ? ' ' + q.reference : '')) }, 'Reply by email')));
    }) : h('p', { class: 'empty' }, all.length ? 'No enquiries with this status.' : 'No enquiries yet. They appear here when someone sends the form.'));
}

// Quotes saved from the assistant for this enquiry (quote plans carry its id in their inputs).
function savedQuotes(q) {
  const list = state.plans.filter(p => p.mode === 'quote' && String((p.inputs || {}).inquiryId) === String(q.id));
  if (!list.length) return null;
  return h('div', { class: 'saved-q' }, h('span', { class: 'k' }, 'Saved quotes'), list.map(p => h('button', { type: 'button', class: 'link', onclick: () => openPlan(p) }, `${p.title} (${String(p.updatedAt || '').slice(0, 10)})`)));
}

// Private notes on an enquiry. Saved on demand so typing is never interrupted by a repaint.
function notesBox(q) {
  const id = 'notes-' + q.id, ta = h('textarea', { id, rows: 2, maxlength: 5000, placeholder: 'Only you see these notes' }); ta.value = q.adminNotes || '';
  const save = btn('Save notes', act(async () => { save.disabled = true; try { await saveInquiryNotes(q.id, ta.value.trim()); toast('Notes saved'); } finally { save.disabled = false; } }));
  return h('div', { class: 'f inq-notes' }, h('label', { for: id }, 'Notes'), ta, h('div', {}, save));
}

function panelPhotos() {
  const sample = state.usingSample.photos, fileIn = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, id: 'add-file', onchange: e => { const fl = [...e.target.files]; e.target.value = ''; if (fl.length) openUpload(fl); } });
  return h('div', {},
    sample ? h('div', { class: 'banner' }, h('p', {}, h('b', {}, 'No photos uploaded yet. '), 'The public pages show generated sample frames until you add your own. Your first upload replaces them.')) : null,
    h('div', { class: 'cta' }, fileIn, btn('Add photos', () => fileIn.click(), 'btn'), h('span', { class: 'note' }, 'JPEG, PNG, WebP, AVIF or HEIC, up to 25 MB each.')),
    h('div', { class: 'tbl wide' }, h('table', {}, h('thead', {}, h('tr', {}, ['', 'Title', 'Categories', 'Ratio', 'Crop lock', ''].map(x => h('th', {}, x)))), h('tbody', {}, state.photos.map(p => h('tr', {}, h('td', { class: 'thumb' }, media(p, 140)), h('td', {}, h('b', {}, p.title), h('br'), h('span', { class: 'k' }, [p.location, !p.alt && !sample ? 'needs alt text' : ''].filter(Boolean).join(' · '))), h('td', {}, photoCats(p).join(', ')), h('td', {}, ratioLabel(p.aspectRatio || 1.5)),
      h('td', {}, h('input', { type: 'checkbox', checked: p.lockCrop ? true : null, disabled: sample ? true : null, 'aria-label': 'Crop locked: ' + p.title, onchange: act(e => saveDoc('photos', { ...p, lockCrop: e.target.checked })) })),
      h('td', { class: 'row-act' }, btn('Edit', () => openForm({ title: 'Edit photo', fields: PHOTO_FIELDS(), value: p, onSave: v => saveDoc('photos', v) }), 'btn-s', { disabled: sample ? true : null }),
        btn('Delete', act(async () => { if (await confirmBox(`Delete “${p.title}”? Its files are removed from the server as well.`)) { await deleteDoc('photos', p.id); toast('Deleted'); } }), 'btn-s', { disabled: sample ? true : null }))))))),
    h('h4', {}, 'Series'), h('ul', { class: 'saved' }, state.series.map(s => h('li', {}, h('div', {}, h('b', {}, s.title), h('span', {}, [s.category, s.year].filter(Boolean).join(' · '))),
      btn('Edit', () => openForm({ title: 'Edit series', fields: SERIES_FIELDS, value: s, onSave: v => saveDoc('series', v) }), 'btn-s', { disabled: sample ? true : null }),
      btn('Delete', act(async () => { if (await confirmBox(`Delete the series “${s.title}”? Photos in it stay but become unassigned.`)) await deleteDoc('series', s.id); }), 'btn-s', { disabled: sample ? true : null })))),
    btn('Add series', () => openForm({ title: 'New series', fields: SERIES_FIELDS, value: { year: new Date().getFullYear() }, onSave: v => saveDoc('series', v) }), 'btn-s'));
}
function openUpload(files) {
  const picked = new Set(), cats = allCategories(), added = [], status = h('p', { class: 'note', role: 'status' }), err = h('p', { class: 'err', role: 'alert' });
  const chips = h('div', { class: 'chips-in', role: 'group', 'aria-label': 'Categories' });
  const addChip = (c, on) => { const cb = h('input', { type: 'checkbox', value: c, checked: on ? true : null, onchange: e => { e.target.checked ? picked.add(c) : picked.delete(c); } }); if (on) picked.add(c); chips.append(h('label', {}, cb, c)); };
  cats.forEach(c => addChip(c, false));
  const newIn = h('input', { type: 'text', id: 'up-new', placeholder: 'New category, e.g. Birding', 'aria-label': 'New category name' });
  const addNew = () => { const c = newIn.value.trim().slice(0, 40); if (!c) return; if (![...cats, ...added].some(x => x.toLowerCase() === c.toLowerCase())) { added.push(c); addChip(c, true); } newIn.value = ''; };
  newIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addNew(); } });
  const series = h('select', { id: 'up-series' }, h('option', { value: '' }, 'No series'), state.series.map(x => h('option', { value: x.id }, x.title)));
  const titles = files.map(f => h('input', { type: 'text', value: f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 80), 'aria-label': 'Title for ' + f.name }));
  const save = h('button', { type: 'button', class: 'btn' }, `Upload ${files.length} photo${files.length > 1 ? 's' : ''}`);
  const close = modal('Add photos', h('div', {}, h('p', { class: 'note' }, 'Choose the categories these photos belong in. A photo can be in several, and you can change them later.'), chips,
    h('div', { class: 'up-add' }, newIn, btn('Add category', addNew)),
    h('h4', {}, 'Series (optional)'), series, h('h4', {}, 'Titles'), h('div', { class: 'up-row' }, titles), err, status),
    h('div', { class: 'modal-foot' }, btn('Cancel', () => close()), save));
  save.onclick = async () => {
    err.textContent = ''; if (!picked.size) { err.textContent = 'Choose at least one category.'; return; }
    const big = files.find(f => f.size > 25 * 1024 * 1024);
    if (big) { err.textContent = `${big.name} is larger than 25 MB.`; return; }
    save.disabled = true; const list = [...picked];
    try {
      await uploadPhotos(files, { categories: list.filter(c => !added.includes(c)), newCategories: list.filter(c => added.includes(c)), seriesId: series.value, titles: titles.map(t => t.value.trim()) },
        (i, n) => { status.textContent = `Uploading and processing ${i} of ${n}…`; });
      close(); toast(`Added ${files.length} photo${files.length > 1 ? 's' : ''}. Add alt text to each one.`);
    } catch (e) { err.textContent = (e && e.message) || 'Upload stopped. Photos already uploaded are kept; try the rest again.'; save.disabled = false; status.textContent = ''; }
  };
}
const SERIES_FIELDS = [T('Title', 'title', 'text', { req: true }), T('Year', 'year', 'number', { step: 1 }), T('Blurb', 'blurb', 'textarea', { wide: true })];

function panelGear() {
  const sample = state.usingSample.gear, dis = sample ? true : null;
  return h('div', {},
    sample ? h('div', { class: 'banner' }, h('p', {}, h('b', {}, 'This is the sample kit. '), 'Add your own items; your first item replaces the sample kit on the public pages.')) : null,
    [['body', 'Bodies'], ['lens', 'Lenses'], ['tc', 'Teleconverters']].map(([k, l]) => h('section', {}, h('div', { class: 'sec-h tight' }, h('h4', {}, l), btn('Add', () => openForm({ title: 'Add ' + l.toLowerCase().replace(/s$/, ''), fields: GEAR_FIELDS(k), value: k === 'body' ? { kind: k, sensor: 'FF' } : k === 'lens' ? { kind: k, tc: [] } : { kind: k, mount: 'any' }, onSave: v => saveDoc('gear_items', v) }))),
      h('ul', { class: 'saved' }, state.gear.filter(g => g.kind === k).map(g => h('li', {}, h('div', {}, h('b', {}, g.name), h('span', {}, k === 'body' ? `${g.mount} · ${g.sensor} · ${g.mp} MP · AF to f/${g.afLimitF}` : k === 'lens' ? `${g.mount} · ${g.fMin}–${g.fMax} mm · f/${g.apWide}–${g.apTele}` : `${g.factor}×`)),
        btn('Edit', () => openForm({ title: 'Edit ' + g.name, fields: GEAR_FIELDS(k), value: g, onSave: v => saveDoc('gear_items', v) }), 'btn-s', { disabled: dis }),
        btn('Delete', act(async () => { if (await confirmBox(`Remove ${g.name} from the kit list?`, 'Remove')) await deleteDoc('gear_items', g.id); }), 'btn-s', { disabled: dis })))))),
    h('p', { class: 'note' }, 'Compatibility, teleconverter and autofocus limits come from these values. Treat the starter numbers as defaults and check them against your manuals.'));
}

function panelSite() {
  const S = state.site, saveAs = (mut) => async () => { const n = JSON.parse(JSON.stringify(S)); mut(n); await saveSite(n); };
  const list = (title, arr, fields, key) => h('section', {}, h('h4', {}, title), h('ul', { class: 'saved' }, S[key].map((r, i) => h('li', {}, h('div', {}, h('b', {}, r.label), h('span', {}, key === 'rates' ? money(r.base, S.currency) : key === 'usage' ? '× ' + r.mult : money(r.fee, S.currency))),
    btn('Edit', () => openForm({ title: 'Edit ' + r.label, fields, value: r, onSave: v => saveAs(n => { n[key][i] = v; })() }))))));
  return h('div', {},
    state.usingSample.site ? h('div', { class: 'banner' }, h('p', {}, h('b', {}, 'These are sample details. '), 'Saving any change stores your own copy.')) : null,
    h('section', {}, h('h4', {}, 'Studio'), h('p', {}, [S.name, S.email, S.location].filter(Boolean).join('. ') + '.'), btn('Edit studio details', () => openForm({ title: 'Studio details', value: S, fields: [T('Name', 'name', 'text', { req: true }), T('Tagline', 'tagline', 'text', { wide: true }), T('Email', 'email', 'text', { req: true }), T('Location line', 'location'), T('Facebook page URL', 'social.facebook', 'text', { wide: true }), T('Facebook share link', 'social.facebookShare', 'text', { wide: true }), T('Instagram URL', 'social.instagram', 'text', { wide: true }), ...(FEATURES.gearRates ? [T('Currency code, e.g. PHP or USD', 'currencyCode', 'text', { req: true }), T('Deposit %', 'depositPct', 'number'), T('Short-notice surcharge %', 'rushPct', 'number'), T('Delivery, working days', 'turnaroundDays', 'number')] : [])], onSave: v => saveSite(v) }))),
    h('section', {}, h('h4', {}, 'Categories'), h('p', { class: 'note' }, 'Photos can be in several categories. Categories with no photos are hidden from the public gallery.'), h('div', { class: 'tags' }, allCategories().map(c => h('span', { class: 'ref' }, c, h('button', { type: 'button', 'aria-label': 'Remove category ' + c, onclick: act(async () => { if (state.photos.some(p => photoCats(p).includes(c))) { toast('Move the photos out of ' + c + ' first.'); return; } await removeCategory(c); toast('Removed ' + c); }) }, '×')))), btn('Add category', () => openForm({ title: 'New category', value: {}, fields: [T('Name', 'name', 'text', { req: true })], onSave: v => addCategory(v.name) }))),
    ...(FEATURES.gearRates ? [list('Rates', S.rates, [T('Label', 'label', 'text', { req: true }), T('Base price', 'base', 'number'), T('Hours included', 'baseHours', 'number'), T('Images included', 'baseImages', 'number'), T('Extra hour', 'hour', 'number'), T('Extra image', 'image', 'number'), T('Note', 'note', 'textarea', { wide: true })], 'rates'),
    list('Licensing', S.usage, [T('Label', 'label', 'text', { req: true }), T('Multiplier', 'mult', 'number')], 'usage'),
    list('Travel', S.travel, [T('Label', 'label', 'text', { req: true }), T('Fee', 'fee', 'number')], 'travel')] : []));
}

async function downloadBackup() {
  const text = await exportData();
  saveFile(`portfolio-export-${new Date().toISOString().slice(0, 10)}.json`, text);
}
function panelData() {
  return h('div', {},
    h('section', {}, h('h4', {}, 'Collections'), h('ul', { class: 'saved' }, [['Photos', state.photos.length, state.usingSample.photos], ['Series', state.series.length, state.usingSample.series], ['Kit', state.gear.length, state.usingSample.gear], ['Categories', state.categoryList.length, false], ['Enquiries', state.inquiries.length, false], ['Saved plans', state.plans.length, false]].map(([k, n, s]) => h('li', {}, h('div', {}, h('b', {}, k), h('span', {}, `${n} ${s ? 'sample ' : ''}item${n === 1 ? '' : 's'}`)))))),
    h('section', {}, h('h4', {}, 'Backup'), h('p', {}, 'Download everything in the database as one JSON file: site, categories, series, photo details, kit, enquiries and plans. Photo files are backed up separately on the server.'), btn('Download backup', act(downloadBackup), 'btn')),
    h('section', {}, h('h4', {}, 'Who can do what'), h('ul', { class: 'plain' }, h('li', {}, 'Visitors see photos, series, kit and rates. They never see your notes, enquiries or the original photo files.'), h('li', {}, 'Only you, signed in here, can upload, edit, delete and read enquiries. The server checks every change.'), h('li', {}, 'Signing in again on another device works; changing the password with npm run create-admin signs out every device.'))));
}

function renderLogin(root) {
  if (!state.loaded) { root.replaceChildren(h('p', { class: 'note', role: 'status' }, 'Checking your access…')); return; }
  const err = h('p', { class: 'err', role: 'alert' });
  const email = h('input', { id: 'li-email', type: 'email', autocomplete: 'username', required: true });
  const pw = h('input', { id: 'li-pw', type: 'password', autocomplete: 'current-password', required: true });
  const submit = h('button', { type: 'submit', class: 'btn' }, 'Sign in');
  const form = h('form', { class: 'login', onsubmit: async e => {
    e.preventDefault(); err.textContent = ''; submit.disabled = true; submit.textContent = 'Signing in…';
    try { await login(email.value.trim(), pw.value); toast('Signed in'); }
    catch (x) { err.textContent = (x && x.message) || 'Could not sign in.'; submit.disabled = false; submit.textContent = 'Sign in'; pw.value = ''; pw.focus(); }
  } }, h('div', { class: 'f' }, h('label', { for: 'li-email' }, 'Email'), email), h('div', { class: 'f' }, h('label', { for: 'li-pw' }, 'Password'), pw), err, h('div', { class: 'cta' }, submit, h('a', { class: 'btn-s', href: '#work' }, 'Back to the portfolio')));
  root.replaceChildren(h('section', { class: 'locked' }, h('p', { class: 'k' }, 'Studio'), h('h1', { class: 'h2' }, 'Sign in'),
    h('p', {}, FEATURES.inquire || FEATURES.gearRates ? 'This area is for the photographer: enquiries, photos, kit and rates.' : 'This area is for the photographer: photos, categories and site details.'), form));
}

let hostRoot = null;
function rerender() { if (hostRoot) renderStudio(hostRoot); }
export function renderStudio(root) {
  hostRoot = root;
  if (state.role !== 'admin') return renderLogin(root);
  const tabs = [['enq', `Enquiries${state.inquiries.filter(q => q.status === 'new').length ? ' (' + state.inquiries.filter(q => q.status === 'new').length + ')' : ''}`], ['photos', 'Photos'], ['gear', 'Kit'], ['site', FEATURES.gearRates ? 'Site and rates' : 'Site'], ['data', 'Data']]
    .filter(([k]) => (k !== 'enq' || FEATURES.inquire) && (k !== 'gear' || FEATURES.gearRates));
  const panel = { enq: panelEnq, photos: panelPhotos, gear: panelGear, site: panelSite, data: panelData }[tab]();
  root.replaceChildren(h('div', { class: 'sec-h' }, h('h1', { class: 'h2' }, 'Studio'), h('p', { class: 'k' }, state.dbReady ? `Signed in as ${state.adminEmail}` : 'Database unavailable: changes cannot be saved', ' ', btn('Sign out', act(async () => { await logout(); toast('Signed out'); }), 'link'))),
    h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; rerender(); } }, l))), panel);
}
