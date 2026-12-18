// Photographer's studio: inquiry triage, photo and gear management, site and rates.
// The view is hidden from visitors, and the database rules also refuse their reads and writes.
import { h, $, uid, copyText, toast, money, longDate, ratioLabel } from './util.js';
import { state, saveDoc, deleteDoc, saveSite, setInquiryStatus, uploadPhotoFile, seedSample, allCategories, photoCats } from './store.js';
import { media } from './gallery.js';
import { quoteFromInquiry } from './assistant-ui.js';
import { draftQuote } from './engine.js';

let tab = 'enq', filter = 'all', modals = 0;
export const studioBusy = () => modals > 0;

const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const put = (o, p, v) => { const ks = p.split('.'); let a = o; ks.slice(0, -1).forEach(k => { a = a[k] = a[k] || {}; }); a[ks[ks.length - 1]] = v; };

function modal(title, body, foot) {
  const prev = document.activeElement; modals++;
  const back = h('div', { class: 'modal-back', onclick: e => { if (e.target === back) close(); } });
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h3', {}, title), body, foot);
  back.append(box); document.body.append(back);
  const close = () => { back.remove(); modals--; prev && prev.focus && prev.focus(); document.removeEventListener('keydown', esc); };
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
  T('Aspect ratio (width ÷ height)', 'aspectRatio', 'number', { step: 0.001, req: true }), T('Location', 'location'),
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
        h('header', {}, h('div', {}, h('h4', {}, q.name), h('p', { class: 'k' }, `${(S.rates.find(r => r.key === q.type) || {}).label || q.type} · ${q.date ? longDate(q.date) : 'no date'} · received ${String(q.createdAt || '').slice(0, 10)}`)),
          h('div', { class: 'seg', role: 'group', 'aria-label': 'Status for ' + q.name }, ['new', 'replied', 'booked'].map(s => h('button', { type: 'button', 'aria-pressed': String(q.status === s), onclick: act(async () => { await setInquiryStatus(q.uid, q.id, s); toast('Marked ' + s); }) }, s)))),
        h('p', { class: 'msg' }, q.message),
        h('dl', { class: 'meta' }, [['Email', q.email], ['Phone', q.phone], ['Location', q.location], ['Backup date', q.altDate && longDate(q.altDate)], ['Hours / images', `${q.hours} h, ${q.images} images`], ['Licence', (S.usage.find(u => u.key === q.usage) || {}).label], ['Travel', (S.travel.find(u => u.key === q.travel) || {}).label], ['Budget', q.budget], ['Rate-card estimate', money(est.total, S.currency)]].filter(r => r[1]).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))])),
        h('div', { class: 'cta' }, btn('Draft quote with assistant', () => quoteFromInquiry(q), 'btn'), btn('Copy email address', () => copyText(q.email))));
    }) : h('p', { class: 'empty' }, all.length ? 'No enquiries with this status.' : 'No enquiries yet. They appear here when someone sends the form.'));
}

function panelPhotos() {
  const sample = state.usingSample.photos, fileIn = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, id: 'add-file', onchange: e => { const fl = [...e.target.files]; e.target.value = ''; if (fl.length) openUpload(fl); } });
  return h('div', {},
    sample ? h('div', { class: 'banner' }, h('p', {}, h('b', {}, 'You are looking at sample frames. '), 'Load them into your database to edit them, or add your own photo. Adding your first photo replaces the sample set on the public pages.'), btn('Load sample content', loadSample, 'btn')) : null,
    h('div', { class: 'cta' }, state.assets ? [fileIn, btn('Add photos', () => fileIn.click(), 'btn')] : h('p', { class: 'note' }, 'Uploads are not available in this view.')),
    h('div', { class: 'tbl wide' }, h('table', {}, h('thead', {}, h('tr', {}, ['', 'Title', 'Categories', 'Ratio', 'Crop lock', ''].map(x => h('th', {}, x)))), h('tbody', {}, state.photos.map(p => h('tr', {}, h('td', { class: 'thumb' }, media(p, 140)), h('td', {}, h('b', {}, p.title), h('br'), h('span', { class: 'k' }, p.location || '')), h('td', {}, photoCats(p).join(', ')), h('td', {}, ratioLabel(p.aspectRatio || 1.5)),
      h('td', {}, h('input', { type: 'checkbox', checked: p.lockCrop ? true : null, disabled: sample ? true : null, 'aria-label': 'Crop locked: ' + p.title, onchange: act(e => saveDoc('photos', { ...p, lockCrop: e.target.checked })) })),
      h('td', { class: 'row-act' }, btn('Edit', () => openForm({ title: 'Edit photo', fields: PHOTO_FIELDS(), value: p, onSave: v => saveDoc('photos', v) }), 'btn-s', { disabled: sample ? true : null }),
        btn('Delete', act(async () => { if (await confirmBox(`Delete “${p.title}”? The uploaded file stays in storage.`)) { await deleteDoc('photos', p.id); toast('Deleted'); } }), 'btn-s', { disabled: sample ? true : null }))))))),
    h('h4', {}, 'Series'), h('ul', { class: 'saved' }, state.series.map(s => h('li', {}, h('div', {}, h('b', {}, s.title), h('span', {}, `${s.category} · ${s.year}`)),
      btn('Edit', () => openForm({ title: 'Edit series', fields: SERIES_FIELDS, value: s, onSave: v => saveDoc('series', v) }), 'btn-s', { disabled: sample ? true : null }),
      btn('Delete', act(async () => { if (await confirmBox(`Delete the series “${s.title}”? Photos in it stay but become unassigned.`)) await deleteDoc('series', s.id); }), 'btn-s', { disabled: sample ? true : null })))),
    btn('Add series', () => openForm({ title: 'New series', fields: SERIES_FIELDS, value: { id: uid('s-'), category: 'Wildlife', year: new Date().getFullYear(), order: state.series.length }, onSave: v => saveDoc('series', v) }), 'btn-s', { disabled: sample ? true : null }));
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
    save.disabled = true; const list = [...picked];
    try {
      for (let i = 0; i < files.length; i++) {
        status.textContent = `Uploading ${i + 1} of ${files.length}…`;
        const up = await uploadPhotoFile(files[i]);
        await saveDoc('photos', { title: titles[i].value.trim() || 'Untitled', category: list[0], categories: list, series: series.value || '', year: new Date().getFullYear(), lockCrop: false, tags: [], exif: {}, notes: '', order: state.photos.length + i, ...up });
      }
      if (added.length) await saveSite({ ...state.site, categories: [...new Set([...(state.site.categories || []), ...cats, ...added])] });
      close(); toast(`Added ${files.length} photo${files.length > 1 ? 's' : ''}`);
    } catch (e) { err.textContent = (e && e.message) || 'Upload stopped. Photos already uploaded are kept; try the rest again.'; save.disabled = false; status.textContent = ''; }
  };
}
const SERIES_FIELDS = [T('Title', 'title', 'text', { req: true }), T('Category', 'category'), T('Year', 'year', 'number', { step: 1 }), T('Blurb', 'blurb', 'textarea', { wide: true })];

function panelGear() {
  const sample = state.usingSample.gear, dis = sample ? true : null;
  return h('div', {},
    sample ? h('div', { class: 'banner' }, h('p', {}, h('b', {}, 'This is the sample kit. '), 'Load it into your database to edit it, or add your own items. Adding your first item replaces the sample kit.'), btn('Load sample content', loadSample, 'btn')) : null,
    [['body', 'Bodies'], ['lens', 'Lenses'], ['tc', 'Teleconverters']].map(([k, l]) => h('section', {}, h('div', { class: 'sec-h tight' }, h('h4', {}, l), btn('Add', () => openForm({ title: 'Add ' + l.toLowerCase().replace(/s$/, ''), fields: GEAR_FIELDS(k), value: { id: uid('g-'), kind: k, mount: k === 'tc' ? 'any' : '', sensor: 'FF', tc: [], order: state.gear.length }, onSave: v => saveDoc('gear_items', v) }))),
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
    h('section', {}, h('h4', {}, 'Studio'), h('p', {}, `${S.name}. ${S.email}. ${S.location}.`), btn('Edit studio details', () => openForm({ title: 'Studio details', value: S, fields: [T('Name', 'name', 'text', { req: true }), T('Tagline', 'tagline', 'text', { wide: true }), T('Email', 'email', 'text', { req: true }), T('Location line', 'location'), T('Facebook page URL', 'social.facebook', 'text', { wide: true }), T('Facebook share link', 'social.facebookShare', 'text', { wide: true }), T('Instagram URL', 'social.instagram', 'text', { wide: true }), T('Currency symbol', 'currency'), T('Deposit %', 'depositPct', 'number'), T('Short-notice surcharge %', 'rushPct', 'number'), T('Delivery, working days', 'turnaroundDays', 'number')], onSave: v => saveSite(v) }))),
    h('section', {}, h('h4', {}, 'Categories'), h('p', { class: 'note' }, 'Photos can be in several categories. Categories with no photos are hidden from the public gallery.'), h('div', { class: 'tags' }, allCategories().map(c => h('span', { class: 'ref' }, c, h('button', { type: 'button', 'aria-label': 'Remove category ' + c, onclick: act(async () => { if (state.photos.some(p => photoCats(p).includes(c))) { toast('Move the photos out of ' + c + ' first.'); return; } await saveSite({ ...S, categories: allCategories().filter(x => x !== c) }); }) }, '×')))), btn('Add category', () => openForm({ title: 'New category', value: {}, fields: [T('Name', 'name', 'text', { req: true })], onSave: v => saveSite({ ...S, categories: [...new Set([...allCategories(), v.name])] }) }))),
    list('Rates', S.rates, [T('Label', 'label', 'text', { req: true }), T('Base price', 'base', 'number'), T('Hours included', 'baseHours', 'number'), T('Images included', 'baseImages', 'number'), T('Extra hour', 'hour', 'number'), T('Extra image', 'image', 'number'), T('Note', 'note', 'textarea', { wide: true })], 'rates'),
    list('Licensing', S.usage, [T('Label', 'label', 'text', { req: true }), T('Multiplier', 'mult', 'number')], 'usage'),
    list('Travel', S.travel, [T('Label', 'label', 'text', { req: true }), T('Fee', 'fee', 'number')], 'travel'));
}

let seeding = '';
async function loadSample() {
  if (!(await confirmBox('Write the sample photos, series, kit and rates into your database? Existing items with the same ids are overwritten.', 'Load sample'))) return;
  try { await seedSample((n, t) => { seeding = `Writing ${n} of ${t}…`; const b = $('#seed-status'); if (b) b.textContent = seeding; }); seeding = ''; toast('Sample content loaded'); }
  catch (e) { seeding = ''; toast((e && e.message) || 'Loading stopped part way. Run it again to finish.'); }
}
function panelData() {
  return h('div', {},
    h('section', {}, h('h4', {}, 'Collections'), h('ul', { class: 'saved' }, [['photos', state.photos.length, state.usingSample.photos], ['series', state.series.length, state.usingSample.series], ['gear_items', state.gear.length, state.usingSample.gear], ['inquiries', state.inquiries.length, false], ['shoot_plans', state.plans.length, false]].map(([k, n, s]) => h('li', {}, h('div', {}, h('b', {}, k), h('span', {}, `${n} ${s ? 'sample ' : ''}item${n === 1 ? '' : 's'}`)))))),
    h('section', {}, h('h4', {}, 'Sample content'), h('p', {}, 'Photos on the public pages are generated placeholders until you upload your own. Loading the sample set copies everything into the database so you can edit it.'), btn('Load sample content', loadSample, 'btn'), h('p', { id: 'seed-status', class: 'note' }, seeding)),
    h('section', {}, h('h4', {}, 'Who can do what'), h('ul', { class: 'plain' }, h('li', {}, 'Everyone who can open the page reads photos, series, gear and rates.'), h('li', {}, 'Only editors of this page write photos, series, gear, rates and status changes.'), h('li', {}, 'Signed-in contributors can send an enquiry. Only editors can read enquiries.'), h('li', {}, 'People who open the link without signing in see the portfolio but cannot send the form from this page. They get a copy-as-email fallback.'))));
}

function renderLocked(root) {
  root.replaceChildren(h('section', { class: 'locked' }, h('p', { class: 'k' }, 'Studio'), h('h1', { class: 'h2' }, 'This area is for the photographer.'),
    h('p', {}, state.loaded ? 'Open this page while signed in as its owner or an editor to review enquiries and manage photos.' : 'Checking your access…'),
    h('p', { class: 'note' }, 'Enquiries are stored where only editors of this page can read them, so this is enforced by the database and not only by hiding this screen.'), h('a', { class: 'btn-s', href: '#work' }, 'Back to the portfolio')));
}

let hostRoot = null;
function rerender() { if (hostRoot) renderStudio(hostRoot); }
export function renderStudio(root) {
  hostRoot = root;
  if (state.role !== 'admin') return renderLocked(root);
  const tabs = [['enq', `Enquiries${state.inquiries.filter(q => q.status === 'new').length ? ' (' + state.inquiries.filter(q => q.status === 'new').length + ')' : ''}`], ['photos', 'Photos'], ['gear', 'Kit'], ['site', 'Site and rates'], ['data', 'Data']];
  const panel = { enq: panelEnq, photos: panelPhotos, gear: panelGear, site: panelSite, data: panelData }[tab]();
  root.replaceChildren(h('div', { class: 'sec-h' }, h('h1', { class: 'h2' }, 'Studio'), h('p', { class: 'k' }, state.dbReady ? 'Signed in as the photographer' : 'Database unavailable: changes cannot be saved')),
    h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { tab = k; rerender(); } }, l))), panel);
}
