// Admin: sign in, then manage the home slideshow, albums, photos, categories, stories, awards & features,
// the About and Contact pages, and site details.
// Every change is saved at once through /api/admin (the server checks everything again).
import { h, $, api, photoImg, plural, shutter, iconSwap } from './util.js';
import { loadLeaflet, makeMap } from './map-util.js';
import { pulse, rubberBand, stageFocus, busyWhile } from './motion.js';
import { PLATFORMS, EXAMPLE_URL, platformName } from './platforms.js';

const S = { csrf: '', email: '', site: null, albums: [], categories: [], photos: [], pages: [], stories: [], awards: [], tab: 'home', albumFilter: '', editStory: null, features: { map: false, suggest: false } };
const TABS = [['home', 'Home slideshow'], ['albums', 'Albums'], ['photos', 'Photos'], ['categories', 'Categories'], ['stories', 'Stories'], ['awards', 'Awards & features'], ['pages', 'About & Contact'], ['contests', 'Contests'], ['site', 'Site details']];
const app = () => $('#app');

// ---------- helpers ----------
// Anything that takes over 400 ms shows the bar at the top and a spinner on the pressed button.
const call = (path, opts = {}) => busyWhile(api('/api/admin' + path, { ...opts, headers: { 'X-CSRF-Token': S.csrf } }));
let toastTimer = 0;
function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'on' + (bad ? ' bad' : '');
  if (!bad) pulse(t); // confirms the change
  // Long error messages stay up long enough to read.
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, bad ? Math.min(15000, 3500 + msg.length * 40) : 3500);
}
async function refresh() { await loadAll(); render(); }
// Runs a change, shows the result, and reloads the lists so every tab stays current.
async function act(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); await refresh(); }
  catch (e) { if (e.status === 401) { toast('Your session ended. Please sign in again.', true); return showLogin(); } toast(e.message, true); }
}
async function loadAll() {
  const [site, albums, categories, photos, pages, stories, awards, features] = await Promise.all([call('/site'), call('/albums'), call('/categories'), call('/photos'), call('/pages'), call('/stories'), call('/awards'), call('/features')]);
  const [contests, contestPrefs, storage] = await Promise.all([call('/contests'), call('/contest-settings'), call('/storage')]);
  S.storage = storage;
  Object.assign(S, { site, albums, categories, photos, pages, stories, awards, features, contests, contestPrefs });
}
const thumb = (p, size = '160px') => (p ? photoImg(p, { sizes: size, alt: '' }) : h('span', { class: 'ph' }));
const albumName = id => (S.albums.find(a => a.id === id) || {}).title || 'No album';
const field = (label, control, hint) => h('label', { class: 'f' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
const input = (name, value, attrs = {}) => h('input', { name, value: value ?? '', ...attrs });
// A year chosen from a list (newest first), instead of typing it.
function yearSelect(name, value) {
  const now = new Date().getFullYear(), years = [];
  for (let y = now + 1; y >= 1950; y--) years.push(y);
  if (value && !years.includes(Number(value))) years.push(Number(value));
  return h('select', { name }, h('option', { value: '' }, 'No year'), years.map(y => h('option', { value: y, selected: Number(value) === y }, y)));
}
// Date fields open the calendar when clicked anywhere, not only on the small icon.
document.addEventListener('click', e => {
  const d = e.target.closest && e.target.closest('input[type=date]');
  if (d && typeof d.showPicker === 'function') { try { d.showPicker(); } catch { /* not allowed here: typing still works */ } }
});
const AI_NAME = { gemini: 'Gemini', openai: 'ChatGPT' };
const btn = (label, onclick, cls = 'b', attrs = {}) => h('button', { type: 'button', class: cls, onclick, ...attrs }, label);
const move = (list, i, d) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };

// Shows a dialog staged: the page dims, the box comes in, then the focus ring lands (motion.css).
function openDialog(d, first) {
  document.body.append(d); d.showModal();
  stageFocus(first || document.activeElement);
}
// Asks before something that cannot be undone, or that loses work. Starts on Cancel, so Enter alone never confirms it.
// Resolves to true or false; `then` runs only on yes.
function ask(message, ok = 'Delete', then = null) {
  return new Promise(resolve => {
    let answered = false;
    const answer = yes => { if (answered) return; answered = true; d.close(); d.remove(); if (yes && then) then(); resolve(yes); };
    const cancel = btn('Cancel', () => answer(false), 'b ghost');
    const d = h('dialog', { class: 'dlg ask', role: 'alertdialog', 'aria-label': message }, h('div', { class: 'dlg-form' },
      h('p', {}, message), h('div', { class: 'row end' }, cancel, btn(ok, () => answer(true), 'b danger'))));
    d.addEventListener('close', () => answer(false)); // Esc
    openDialog(d, cancel);
  });
}

// A modal dialog holding a form. onSave(formData) may throw; the message shows in the dialog.
function dialog(title, body, onSave, { saveLabel = 'Save', extra = null } = {}) {
  const err = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { class: 'dlg-form' }, h('h2', {}, title), body, err,
    h('div', { class: 'row end' }, extra, btn('Cancel', () => d.close(), 'b ghost'), h('button', { type: 'submit', class: 'b primary' }, saveLabel)));
  const d = h('dialog', { class: 'dlg' }, form);
  form.addEventListener('submit', async e => {
    e.preventDefault(); err.textContent = '';
    const submit = form.querySelector('[type=submit]'); submit.disabled = true;
    try { await onSave(new FormData(form)); d.close(); }
    catch (x) { err.textContent = x.message; if (x.status === 401) { d.close(); showLogin(); } }
    finally { submit.disabled = false; }
  });
  d.addEventListener('close', () => d.remove());
  openDialog(d, form.querySelector('[name=title], [name=name]')); // the cursor starts in the main field
  return d;
}
const saved = msg => async () => { toast(msg); await refresh(); };

// ---------- sign in ----------
function showLogin() {
  $('#who').textContent = '';
  const err = h('p', { class: 'err', role: 'alert' });
  const form = h('form', { class: 'login' },
    h('h1', {}, 'Sign in'),
    field('Email', input('email', '', { type: 'email', autocomplete: 'username', required: true })),
    field('Password', input('password', '', { type: 'password', autocomplete: 'current-password', required: true })),
    err, h('button', { type: 'submit', class: 'b primary' }, 'Sign in'));
  form.addEventListener('submit', async e => {
    e.preventDefault(); err.textContent = '';
    const fd = new FormData(form), b = form.querySelector('button'); b.disabled = true;
    try {
      const me = await api('/api/admin/login', { method: 'POST', body: { email: String(fd.get('email')).trim(), password: fd.get('password') } });
      S.csrf = me.csrfToken; S.email = me.email; await refresh();
    } catch (x) { err.textContent = x.message; form.elements.password.value = ''; form.elements.password.focus(); }
    finally { b.disabled = false; }
  });
  app().replaceChildren(form);
  form.elements.email.focus();
}
async function signOut() {
  try { await call('/logout', { method: 'POST' }); } catch { /* already signed out */ }
  S.csrf = ''; S.email = ''; toast('Signed out'); showLogin();
}

// ---------- layout ----------
function render() {
  $('#who').replaceChildren(S.email, ' · ', btn('Sign out', signOut, 'link'));
  const tabs = h('nav', { class: 'a-tabs', 'aria-label': 'Admin sections' }, TABS.map(([k, l]) =>
    btn(l, async () => { if (await leaveStory()) { S.tab = k; render(); } }, 'tab', { 'aria-current': S.tab === k ? 'page' : null })));
  const panel = { home: panelHome, albums: panelAlbums, photos: panelPhotos, categories: panelCategories, stories: panelStories, awards: panelAwards, pages: panelPages, contests: panelContests, site: panelSite }[S.tab]();
  app().replaceChildren(tabs, panel);
}

// ---------- home slideshow ----------
function panelHome() {
  const featured = S.photos.filter(p => p.featured).sort((a, b) => a.featuredOrder - b.featuredOrder);
  const others = S.photos.filter(p => !p.featured);
  const ids = featured.map(p => p.id);
  const save = list => act(() => call('/featured', { method: 'PUT', body: { ids: list } }), 'Slideshow saved');
  return h('section', {},
    h('h1', {}, 'Home slideshow'),
    h('p', { class: 'muted' }, 'The home page is a collage of your photos. The ones chosen here always sit at the top, where they are always seen; photos from your gallery fill the rest. Every 10 seconds a photo from the collage, picked at random, grows out of its place to be seen large, then shrinks back as the next one grows. ',
      featured.length ? '' : 'None chosen yet, so the collage uses gallery photos only.'),
    featured.length ? h('ul', { class: 'list' }, featured.map(p => h('li', { class: 'item' }, h('span', { class: 'th' }, thumb(p)),
      h('div', { class: 'grow' }, h('b', {}, p.title), h('small', {}, albumName(p.albumId))),
      btn('Remove', () => save(ids.filter(x => x !== p.id)), 'b ghost', { 'aria-label': 'Remove ' + p.title + ' from the home page' })))) : null,
    h('h2', {}, 'Add to the slideshow'),
    others.length ? h('div', { class: 'pick' }, others.map(p => h('button', { type: 'button', class: 'pick-i', title: p.title, 'aria-label': 'Add ' + p.title, onclick: () => save([...ids, p.id]) }, thumb(p), h('span', {}, '+ ' + p.title))))
      : h('p', { class: 'muted' }, S.photos.length ? 'Every photo is already in the slideshow.' : 'Upload photos first, in the Photos tab.'));
}

// ---------- albums ----------
// Cover choice: one radio per photo; `auto` adds a first "Automatic" option (value '').
function coverChoice(photos, coverId, empty, auto = false) {
  return h('fieldset', { class: 'covers' }, h('legend', {}, 'Cover photo'),
    auto && photos.length ? h('label', { class: 'cover-opt' }, h('input', { type: 'radio', name: 'coverPhotoId', value: '', checked: !coverId }), h('span', { class: 'cover-auto' }, 'Automatic'), h('span', {}, 'Picked for you')) : null,
    photos.length ? photos.map(p => h('label', { class: 'cover-opt' }, h('input', { type: 'radio', name: 'coverPhotoId', value: p.id, checked: coverId === p.id }), thumb(p), h('span', {}, p.title)))
      : h('p', { class: 'muted' }, empty));
}
function albumForm(a = {}) {
  const photos = a.id ? S.photos.filter(p => p.albumId === a.id) : [];
  const coverId = a.coverPhotoId ?? (a.cover && a.cover.id);
  return [
    field('Title', input('title', a.title, { required: true, maxlength: 120 })),
    field('Year', yearSelect('year', a.year)),
    field('Description', h('textarea', { name: 'blurb', rows: 3, maxlength: 1000 }, a.blurb || ''), 'Shown under the title on the album page.'),
    a.id ? coverChoice(photos, coverId, 'Add photos to this album to choose a cover.') : null
  ];
}
const albumBody = fd => {
  const b = { title: fd.get('title'), year: fd.get('year') || null, blurb: fd.get('blurb') || null };
  if (fd.has('coverPhotoId')) b.coverPhotoId = Number(fd.get('coverPhotoId'));
  return b;
};
function panelAlbums() {
  const ids = S.albums.map(a => a.id);
  const reorder = list => act(() => call('/albums/reorder', { method: 'POST', body: { ids: list } }), 'Order saved');
  return h('section', {},
    h('div', { class: 'row between' }, h('h1', {}, 'Albums'),
      btn('New album', () => dialog('New album', albumForm(), async fd => { await call('/albums', { method: 'POST', body: albumBody(fd) }); await saved('Album created')(); }), 'b primary')),
    h('p', { class: 'muted' }, 'Each album is one tall panel on the Gallery page, in this order. Albums with no photos are hidden from visitors.'),
    S.albums.length ? h('ol', { class: 'list' }, S.albums.map((a, i) => h('li', { class: 'item' }, h('span', { class: 'th' }, thumb(a.cover)),
      h('div', { class: 'grow' }, h('b', {}, a.title), h('small', {}, [a.year, plural(a.count, 'photo'), a.count ? null : 'hidden until it has photos'].filter(Boolean).join(' · '))),
      btn('↑', () => reorder(move(ids, i, -1)), 'b icon', { 'aria-label': 'Move ' + a.title + ' up', disabled: i === 0 }),
      btn('↓', () => reorder(move(ids, i, 1)), 'b icon', { 'aria-label': 'Move ' + a.title + ' down', disabled: i === S.albums.length - 1 }),
      btn('Photos', () => { S.tab = 'photos'; S.albumFilter = String(a.id); render(); }, 'b ghost'),
      btn('Edit', () => dialog('Edit album', albumForm(a), async fd => { await call('/albums/' + a.id, { method: 'PATCH', body: albumBody(fd) }); await saved('Album saved')(); }), 'b'),
      btn('Delete', () => ask(`Delete the album "${a.title}"? Its ${plural(a.count, 'photo')} stay in Photos, without an album.`, 'Delete', () => act(() => call('/albums/' + a.id, { method: 'DELETE' }), 'Album deleted')), 'b danger'))))
      : h('p', { class: 'muted' }, 'No albums yet. Create one, then upload photos into it.'));
}

// ---------- photos ----------
const albumSelect = (name, value, blank = 'No album') => h('select', { name }, h('option', { value: '' }, blank),
  S.albums.map(a => h('option', { value: a.id, selected: String(value) === String(a.id) }, a.title + (a.year ? ` (${a.year})` : ''))));
const categoryChecks = (chosen = []) => h('fieldset', { class: 'checks' }, h('legend', {}, 'Categories'),
  S.categories.length ? S.categories.map(c => h('label', {}, h('input', { type: 'checkbox', name: 'categoryIds', value: c.id, checked: chosen.includes(c.name) }), c.name))
    : h('p', { class: 'muted' }, 'No categories yet.'));

// ---- location: a place name, plus a map position (exact here; rounded to about 1 km for visitors) ----
const fmt = n => Number(n).toFixed(5);
// Returns { el, get() } . p: { location, lat, lng, gps }. The photo's own GPS (phones) is offered as a suggestion.
function locationField(p = {}) {
  let lat = p.lat ?? null, lng = p.lng ?? null;
  const name = input('location', p.location, { maxlength: 120, placeholder: 'e.g. Oslob, Cebu' });
  const where = h('small', { class: 'loc-pos' });
  const actions = h('div', { class: 'row loc-actions' });
  const el = h('div', { class: 'f loc' }, h('label', { class: 'f' }, h('span', {}, 'Location'), name), where, actions);
  const named = async (la, ln) => {
    if (!S.features.map || name.value.trim()) return;
    try { const r = await call(`/places/reverse?lat=${la}&lng=${ln}`); if (r.name && !name.value.trim()) name.value = r.name; } catch { /* the name stays empty; the position is kept */ }
  };
  const set = (la, ln) => { lat = la; lng = ln; paint(); };
  function paint() {
    where.textContent = lat != null ? `On the map at ${fmt(lat)}, ${fmt(lng)} (visitors see about 1 km around it).` : 'Not on the map.';
    actions.replaceChildren(...[
      p.gps && (lat !== p.gps.lat || lng !== p.gps.lng) ? btn("Use the photo's GPS", () => { set(p.gps.lat, p.gps.lng); named(p.gps.lat, p.gps.lng); }, 'b small') : null,
      S.features.map ? btn(lat != null ? 'Move on map' : 'Pick on map', async () => {
        const r = await pickOnMap({ lat, lng, name: name.value.trim() });
        if (r) { set(r.lat, r.lng); if (r.name && !name.value.trim()) name.value = r.name; }
      }, 'b small') : h('small', {}, 'Add MAPTILER_KEY to .env to pick places on a map.'),
      lat != null ? btn('Remove from map', () => set(null, null), 'b small ghost') : null].filter(Boolean));
  }
  paint();
  // After an upload: the file's GPS becomes the suggested position (if none is chosen yet).
  const offerGps = gps => { p = { ...p, gps }; if (lat == null) { set(gps.lat, gps.lng); named(gps.lat, gps.lng); return true; } paint(); return false; };
  return { el, get: () => ({ location: name.value, lat, lng }), offerGps };
}

// A map dialog: search for a place or click the map. Resolves to { lat, lng, name } or null.
function pickOnMap(start = {}) {
  return new Promise(resolve => {
    let chosen = start.lat != null ? { lat: start.lat, lng: start.lng, name: start.name || '' } : null, map, marker, L;
    const q = input('q', start.name || '', { type: 'search', placeholder: 'Search for a place', 'aria-label': 'Search for a place' });
    const results = h('ul', { class: 'loc-results', 'aria-live': 'polite' });
    const box = h('div', { class: 'loc-map' });
    const picked = h('p', { class: 'muted', role: 'status' });
    const useBtn = h('button', { type: 'button', class: 'b primary', disabled: !chosen }, 'Use this place');
    const d = h('dialog', { class: 'dlg wide' }, h('div', { class: 'dlg-form' },
      h('h2', {}, 'Where was this photo taken?'),
      h('form', { class: 'row loc-search', onsubmit: e => { e.preventDefault(); search(); } }, q, h('button', { type: 'submit', class: 'b' }, 'Search')),
      results, box, picked,
      h('div', { class: 'row end' }, btn('Cancel', () => d.close(), 'b ghost'), useBtn)));
    const show = () => { picked.textContent = chosen ? `${chosen.name ? chosen.name + ' · ' : ''}${fmt(chosen.lat)}, ${fmt(chosen.lng)}` : 'Search, or click on the map.'; useBtn.disabled = !chosen; };
    const place = (lat, lng, name, zoom) => {
      chosen = { lat: +lat.toFixed(6), lng: +lng.toFixed(6), name: name || '' };
      if (marker) marker.setLatLng([lat, lng]); else marker = L.marker([lat, lng], { icon: L.divIcon({ html: h('span', { class: 'map-pin' }), className: 'map-pin-wrap', iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(map);
      if (zoom) map.setView([lat, lng], zoom);
      show();
    };
    async function search() {
      const term = q.value.trim(); if (term.length < 2) return;
      results.replaceChildren(h('li', { class: 'muted' }, 'Searching…'));
      try {
        const found = await call('/places?q=' + encodeURIComponent(term));
        results.replaceChildren(...(found.length ? found.map(f => h('li', {}, btn(f.name, () => { place(f.lat, f.lng, f.name, 13); results.replaceChildren(); }, 'link'))) : [h('li', { class: 'muted' }, 'Nothing found. Try another name, or click on the map.')]));
      } catch (e) { results.replaceChildren(h('li', { class: 'err' }, e.message)); }
    }
    useBtn.addEventListener('click', () => { resolve(chosen); d.close(); });
    d.addEventListener('close', () => { if (map) map.remove(); d.remove(); resolve(null); });
    openDialog(d); show();
    loadLeaflet().then(mod => {
      L = mod;
      map = makeMap(L, box, { center: chosen ? [chosen.lat, chosen.lng] : [12, 122], zoom: chosen ? 13 : 5 });
      if (chosen) place(chosen.lat, chosen.lng, chosen.name);
      map.on('click', async e => {
        place(e.latlng.lat, e.latlng.lng, '');
        try { const r = await call(`/places/reverse?lat=${e.latlng.lat.toFixed(6)}&lng=${e.latlng.lng.toFixed(6)}`); if (chosen && chosen.lat === +e.latlng.lat.toFixed(6)) { chosen.name = r.name || ''; show(); } } catch { /* keep the position */ }
      });
    }).catch(() => { box.replaceChildren(h('p', { class: 'err' }, 'The map could not be loaded.')); });
  });
}

// "Suggest": asks the server (Google Gemini) for a title, caption and description, and fills the fields.
// Nothing is saved until the owner saves. getId() returns the photo id, or null while it is still uploading.
function suggestRow(form, getId) {
  const hint = input('hint', '', { maxlength: 300, placeholder: 'Optional hint, e.g. "brown shrike, Olango"', 'aria-label': 'Hint for the suggestion' });
  const status = h('small', { role: 'status' });
  const go = btn('Suggest title & text', async () => {
    const pid = getId(); if (!pid) return;
    go.disabled = true; status.textContent = 'Writing…';
    try {
      const r = await call(`/photos/${pid}/suggest`, { method: 'POST', body: hint.value.trim() ? { hint: hint.value.trim() } : {} });
      form.elements.title.value = r.title; form.elements.caption.value = r.caption; form.elements.alt.value = r.alt;
      status.textContent = `Suggested by ${AI_NAME[r.provider] || 'the AI'}: check and change the words, then save.`;
    } catch (e) { status.textContent = e.message; if (e.status === 401) showLogin(); }
    finally { go.disabled = false; }
  }, 'b small');
  if (!S.features.suggest) return h('div', { class: 'suggest' }, h('small', {}, 'Add GEMINI_API_KEY or OPENAI_API_KEY to .env to get suggested titles and captions.'));
  return h('div', { class: 'suggest' }, h('div', { class: 'row' }, hint, go), status);
}

// Title, caption, description and location: the same fields when uploading and when editing.
function detailFields(p = {}) {
  const loc = locationField(p);
  const els = [
    field('Title', input('title', p.title, { required: true, maxlength: 120 })),
    field('Caption', h('textarea', { name: 'caption', rows: 2, maxlength: 1000 }, p.caption || ''), 'Shown in the full-screen viewer.'),
    field('Description', input('alt', p.alt, { maxlength: 250 }), 'What the photo shows, in one sentence. Read aloud to blind visitors and used by search engines.'),
    loc.el
  ];
  return { els, loc };
}
const detailBody = (fd, loc) => ({ title: fd.get('title'), caption: fd.get('caption'), alt: fd.get('alt'), ...loc.get() });

// Upload: choose photos, then each one gets a card at once to fill in its title, caption, description
// and location while it uploads. "Save details" stores every card. One request per photo, so one bad
// file does not stop the rest.
// ---------- storage ----------
const fmtBytes = n => { const u = ['bytes', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; } return (i < 2 ? Math.round(n) : n.toFixed(n < 10 ? 2 : 1)) + ' ' + u[i]; };
// Bytes an upload will take: the originals plus their web copies (the copies' share as seen so far).
const uploadNeed = bytes => { const st = S.storage; const ratio = st && st.originals > 0 ? st.copies / st.originals : 0.3; return Math.round(bytes * (1 + ratio)); };
function storageLeft() { const st = S.storage; return st && st.planBytes ? st.planBytes - st.total : null; }

// The line under the upload's file field: what the chosen photos need and whether they fit the plan.
function uploadFit(files) {
  if (!files.length || !S.storage) return null;
  const need = uploadNeed(files.reduce((n, f) => n + f.size, 0)), left = storageLeft(), disk = S.storage.disk;
  const parts = [`${plural(files.length, 'photo')}: about ${fmtBytes(need)} including web copies.`];
  let level = '';
  if (left != null) {
    if (need > left) { level = 'bad'; parts.push(`That is more than the ${fmtBytes(Math.max(0, left))} left in your plan (over by ${fmtBytes(need - Math.max(0, left))}).`); }
    else { parts.push(`${fmtBytes(left - need)} of your plan will be left.`); if ((S.storage.total + need) / S.storage.planBytes > 0.9) level = 'warn'; }
  } else parts.push('Set your plan\'s storage in Site details to see if it fits.');
  if (disk && need > disk.free) { level = 'bad'; parts.push(`The disk only has ${fmtBytes(disk.free)} free.`); }
  return h('p', { class: 'fit ' + level }, parts.join(' '));
}

function storagePanel() {
  const st = S.storage;
  if (!st) return null;
  const pct = st.planBytes ? Math.min(100, (st.total / st.planBytes) * 100) : null;
  const level = pct == null ? '' : pct >= 95 ? 'bad' : pct >= 80 ? 'warn' : '';
  const perPhoto = st.photos ? (st.originals + st.copies) / st.photos : null;
  const left = storageLeft();
  const planIn = h('input', { name: 'planGb', type: 'number', min: 0.1, step: 0.1, max: 100000, value: st.planGb ?? '', placeholder: 'e.g. 25', 'aria-describedby': 'plan-help' });
  const form = h('form', { class: 'storage' },
    h('h2', {}, 'Storage'),
    st.planBytes ? h('div', { class: 'meter ' + level, role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct), 'aria-label': 'Storage used' }, h('span', { style: null })) : null,
    h('p', {}, h('b', {}, fmtBytes(st.total)), st.planBytes ? ` used of ${fmtBytes(st.planBytes)} (${pct < 1 ? pct.toFixed(1) : Math.round(pct)}%). ` : ' used by the site. ',
      left != null && perPhoto ? (left > 0 ? `Room for about ${Math.floor(left / perPhoto).toLocaleString()} more photos like the ones so far.` : 'Your plan is full.') : ''),
    h('ul', { class: 'st-parts' },
      h('li', {}, h('span', {}, `Original photos (${st.photos})`), h('b', {}, fmtBytes(st.originals))),
      h('li', {}, h('span', {}, 'Web copies shown to visitors'), h('b', {}, fmtBytes(st.copies))),
      h('li', {}, h('span', {}, 'Database'), h('b', {}, fmtBytes(st.database))),
      h('li', {}, h('span', {}, 'Other files in the data folder'), h('b', {}, fmtBytes(st.other)))),
    st.disk ? h('p', { class: 'muted' }, `${st.production ? 'The server\'s disk' : 'This computer\'s disk (in development)'}: ${fmtBytes(st.disk.free)} free of ${fmtBytes(st.disk.size)}.`) : null,
    field('Your plan\'s storage (GB)', planIn),
    h('small', { id: 'plan-help', class: 'muted' }, 'The storage of your hosting plan, e.g. 25 for a 25 GB server. The system and the app also need about 3–5 GB of it, so the site can use a little less. Uploads warn you when photos would not fit.'),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'b primary' }, 'Save'), st.planGb ? btn('Clear', () => act(() => call('/storage', { method: 'PUT', body: { planGb: null } }), 'Plan size cleared'), 'b ghost') : null));
  const bar = form.querySelector('.meter span'); if (bar) bar.style.width = pct + '%';
  form.addEventListener('submit', e => {
    e.preventDefault();
    const v = Number(planIn.value);
    if (!planIn.value || !(v > 0)) { toast('Enter the plan\'s storage in GB, e.g. 25.', true); return; }
    act(() => call('/storage', { method: 'PUT', body: { planGb: v } }), 'Plan size saved');
  });
  return form;
}

function uploadBox() {
  const status = h('p', { class: 'muted', role: 'status' });
  const fit = h('div', { 'aria-live': 'polite' });
  const meterFill = h('span'), meter = h('div', { class: 'meter', hidden: true, 'aria-hidden': 'true' }, meterFill); // the text beside it says the same
  const progress = (n, of) => { meter.hidden = !of; meterFill.style.width = (of ? Math.max(3, n / of * 100) : 0) + '%'; };
  const cards = h('div', { class: 'up-cards' });
  const saveAll = h('button', { type: 'button', class: 'b primary', hidden: true }, 'Save details');
  const done = h('div', { class: 'row up-done', hidden: true }, saveAll, h('small', {}, 'Saves the title, caption, description and location of each new photo.'));
  const form = h('form', { class: 'upload' },
    h('h2', {}, 'Upload photos'),
    field('Photos', input('files', '', { type: 'file', multiple: true, accept: 'image/jpeg,image/png,image/webp,image/avif', required: true }), 'JPEG, PNG, WebP or AVIF, up to 25 MB each. On iPhone, export as JPEG first.'),
    fit,
    field('Album', albumSelect('albumId', /^\d+$/.test(S.albumFilter) ? S.albumFilter : '', 'No album (choose later)')),
    categoryChecks(),
    field('New category', input('newCategory', '', { maxlength: 40, placeholder: 'e.g. Underwater' }), 'Optional. Added to the list and given to these photos.'),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'b primary' }, 'Upload')), status, meter);
  form.elements.files.addEventListener('change', () => fit.replaceChildren(...[uploadFit([...form.elements.files.files])].filter(Boolean)));
  const list = [];

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form), files = [...form.elements.files.files], b = form.querySelector('[type=submit]');
    if (!files.length) return;
    b.disabled = true; let ok = 0, failed = 0;
    const batch = files.map(file => {
      const url = URL.createObjectURL(file);
      const cardForm = h('form', { class: 'up-form', onsubmit: ev => ev.preventDefault() });
      const fields = detailFields({ title: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 120) });
      const state = h('small', { class: 'up-state' }, 'Waiting…');
      const c = { file, photo: null, form: cardForm, loc: fields.loc, state, url };
      cardForm.append(...fields.els, suggestRow(cardForm, () => c.photo && c.photo.id));
      c.el = h('article', { class: 'up-card' }, h('div', { class: 'up-th' }, h('img', { src: url, alt: '' }), state), cardForm);
      cards.append(c.el); list.push(c);
      return c;
    });
    for (const c of batch) {
      c.state.textContent = 'Uploading…';
      status.textContent = `Uploading ${ok + failed + 1} of ${batch.length}…`; progress(ok + failed, batch.length);
      const body = new FormData();
      body.append('files', c.file);
      if (fd.get('albumId')) body.append('albumId', fd.get('albumId'));
      for (const cat of fd.getAll('categoryIds')) body.append('categoryIds', cat);
      const nc = String(fd.get('newCategory') || '').trim(); if (nc) body.append('newCategories', nc);
      try {
        c.photo = (await call('/photos', { method: 'POST', body })).photos[0];
        c.state.textContent = 'Uploaded';
        if (c.photo.gps && c.loc.offerGps(c.photo.gps)) c.state.textContent = 'Uploaded · location from the photo\'s GPS: please check';
        ok++;
      } catch (x) {
        failed++; c.state.textContent = 'Not uploaded: ' + x.message; c.el.classList.add('bad');
        if (x.status === 401) return showLogin();
      }
      progress(ok + failed, batch.length);
      URL.revokeObjectURL(c.url);
    }
    b.disabled = false; status.textContent = ''; progress(0, 0); form.elements.files.value = ''; fit.replaceChildren();
    call('/storage').then(st => { S.storage = st; }).catch(() => {}); // so the next upload's check counts these photos
    toast(`${plural(ok, 'photo')} uploaded${failed ? `, ${failed} failed` : ''}`, failed > 0);
    done.hidden = saveAll.hidden = !list.some(c => c.photo);
    await loadAll(); // the lists update when the details are saved
  });

  saveAll.addEventListener('click', async () => {
    saveAll.disabled = true; let n = 0;
    for (const c of list.filter(x => x.photo && !x.saved)) {
      if (!c.form.reportValidity()) { saveAll.disabled = false; return; }
      try { await call('/photos/' + c.photo.id, { method: 'PATCH', body: detailBody(new FormData(c.form), c.loc) }); c.saved = true; n++; }
      catch (x) { toast(`${c.file.name}: ${x.message}`, true); if (x.status === 401) return showLogin(); saveAll.disabled = false; return; }
    }
    toast(`Details saved for ${plural(n, 'photo')}`);
    await refresh();
  });
  return h('div', {}, form, cards, done);
}

function editPhoto(p) {
  const d0 = detailFields(p);
  const body = [
    // click the preview to see it larger
    h('button', { type: 'button', class: 'edit-th', 'aria-expanded': 'false', 'aria-label': 'Bigger preview', title: 'Bigger or smaller preview',
      onclick: e => { const t = e.currentTarget; t.setAttribute('aria-expanded', String(t.getAttribute('aria-expanded') !== 'true')); } }, thumb(p, '600px'), iconSwap('expand', 'shrink', 18)),
    ...d0.els,
    field('Year', yearSelect('year', p.year)),
    field('Album', albumSelect('albumId', p.albumId ?? '')),
    categoryChecks(p.categories),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'featured', checked: p.featured }), 'Show in the home slideshow'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'lockCrop', checked: p.lockCrop }), 'Always show the whole photo (never crop it in tiles and covers)')
  ];
  const del = btn('Delete photo', async () => {
    if (!await ask(`Delete "${p.title}"? The photo and all its sizes are removed for good.`)) return;
    d.close(); act(() => call('/photos/' + p.id, { method: 'DELETE' }), 'Photo deleted');
  }, 'b danger');
  const d = dialog('Edit photo', body, async fd => {
    await call('/photos/' + p.id, { method: 'PATCH', body: {
      ...detailBody(fd, d0.loc), year: fd.get('year') || null,
      albumId: fd.get('albumId') || null, categoryIds: fd.getAll('categoryIds').map(Number), featured: fd.has('featured'), lockCrop: fd.has('lockCrop')
    } });
    await saved('Photo saved')();
  }, { extra: del });
  d.querySelector('form').insertBefore(suggestRow(d.querySelector('form'), () => p.id), d.querySelector('form').children[2]);
}

function panelPhotos() {
  const f = S.albumFilter;
  const list = S.photos.filter(p => !f || (f === 'none' ? p.albumId == null : String(p.albumId) === f));
  const filter = h('select', { 'aria-label': 'Show photos from', onchange: e => { S.albumFilter = e.target.value; render(); } },
    h('option', { value: '' }, `All photos (${S.photos.length})`), h('option', { value: 'none', selected: f === 'none' }, 'Not in an album'),
    S.albums.map(a => h('option', { value: a.id, selected: f === String(a.id) }, `${a.title} (${a.count})`)));
  return h('section', {},
    h('h1', {}, 'Photos'),
    uploadBox(),
    h('div', { class: 'row between' }, h('h2', {}, 'Your photos'), filter),
    list.length ? h('div', { class: 'cards' }, list.map(p => h('button', { type: 'button', class: 'card', onclick: () => editPhoto(p) },
      h('span', { class: 'card-th' }, thumb(p, '240px')),
      h('span', { class: 'card-t' }, p.featured ? h('span', { class: 'star', title: 'In the home slideshow' }, '★ ') : null, p.title),
      h('small', {}, albumName(p.albumId) + (p.alt ? '' : ' · needs a description')))))
      : h('p', { class: 'muted' }, 'No photos here yet.'));
}

// ---------- categories ----------
function panelCategories() {
  const ids = S.categories.map(c => c.id);
  const reorder = list => act(() => call('/categories/reorder', { method: 'POST', body: { ids: list } }), 'Order saved');
  const form = (c = {}) => [field('Name', input('name', c.name, { required: true, maxlength: 40 })),
    c.id ? coverChoice(S.photos.filter(p => p.categories.includes(c.name)), c.coverPhotoId, 'Add this category to some photos to choose a cover.', true) : null];
  const body = fd => ({ name: fd.get('name'), ...(fd.has('coverPhotoId') ? { coverPhotoId: Number(fd.get('coverPhotoId')) || null } : {}) });
  return h('section', {},
    h('div', { class: 'row between' }, h('h1', {}, 'Categories'),
      btn('New category', () => dialog('New category', form(), async fd => { await call('/categories', { method: 'POST', body: { name: fd.get('name') } }); await saved('Category added')(); }), 'b primary')),
    h('p', { class: 'muted' }, 'Visitors can switch the Gallery page from Albums to Categories: each category is one tall panel, in this order. A photo can have several categories, and categories with no photos are hidden from visitors.'),
    S.categories.length ? h('ol', { class: 'list' }, S.categories.map((c, i) => h('li', { class: 'item' }, h('span', { class: 'th' }, thumb(c.cover)),
      h('div', { class: 'grow' }, h('b', {}, c.name), h('small', {}, [plural(c.count, 'photo'), c.count ? null : 'hidden until it has photos'].filter(Boolean).join(' · '))),
      btn('↑', () => reorder(move(ids, i, -1)), 'b icon', { 'aria-label': 'Move ' + c.name + ' up', disabled: i === 0 }),
      btn('↓', () => reorder(move(ids, i, 1)), 'b icon', { 'aria-label': 'Move ' + c.name + ' down', disabled: i === S.categories.length - 1 }),
      btn('Edit', () => dialog('Edit category', form(c), async fd => { await call('/categories/' + c.id, { method: 'PATCH', body: body(fd) }); await saved('Category saved')(); }), 'b'),
      btn('Delete', () => act(() => call('/categories/' + c.id, { method: 'DELETE' }), 'Category deleted'), 'b danger', { disabled: c.count > 0, title: c.count ? 'Take it off its photos first' : null }))))
      : h('p', { class: 'muted' }, 'No categories yet.'));
}

// ---------- photo picker ----------
// Resolves with the chosen photo, or null when cancelled. A new upload goes to Photos without an album,
// so it does not appear in the gallery.
function pickPhoto(title = 'Choose a photo') {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (done) return; done = true; d.close(); resolve(v); };
    const status = h('p', { class: 'muted', role: 'status' });
    const up = input('file', '', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/avif' });
    up.addEventListener('change', async () => {
      const file = up.files[0]; if (!file) return;
      status.textContent = 'Uploading…';
      const body = new FormData(); body.append('files', file);
      try { const r = await call('/photos', { method: 'POST', body }); await loadAll(); finish(r.photos[0]); }
      catch (x) { status.textContent = x.message; if (x.status === 401) { finish(null); showLogin(); } }
    });
    const d = h('dialog', { class: 'dlg wide' }, h('div', { class: 'dlg-form' },
      h('h2', {}, title),
      field('Upload a new photo', up, 'Added to Photos without an album, so it does not show in the gallery.'), status,
      S.photos.length ? [h('h3', {}, 'Or pick one you uploaded'), h('div', { class: 'pick' }, S.photos.map(p => h('button', { type: 'button', class: 'pick-i', 'aria-label': 'Choose ' + p.title, onclick: () => finish(p) }, thumb(p), h('span', {}, p.title))))] : null,
      h('div', { class: 'row end' }, btn('Cancel', () => finish(null), 'b ghost'))));
    d.addEventListener('close', () => { d.remove(); if (!done) { done = true; resolve(null); } });
    openDialog(d);
  });
}

// ---------- About & Contact ----------
// The site's links (Contact page and footer): one row per link, any number per platform, in this order.
function linksEditor(links = []) {
  const rows = h('div', { class: 'links-rows' });
  const addRow = (l = { platform: 'instagram', label: '', url: '' }) => {
    const platform = h('select', { 'aria-label': 'Platform' }, PLATFORMS.map(([k, n]) => h('option', { value: k, selected: l.platform === k }, n)));
    const label = h('input', { type: 'text', maxlength: 80, value: l.label || '', 'aria-label': 'Display text', placeholder: 'Display text, e.g. @yourname' });
    const url = h('input', { type: 'url', maxlength: 500, value: l.url || '', 'aria-label': 'Link', placeholder: EXAMPLE_URL[l.platform] || 'https://…' });
    platform.addEventListener('change', () => { url.placeholder = EXAMPLE_URL[platform.value] || 'https://…'; });
    const row = h('div', { class: 'link-row' }, platform, label, url,
      btn('Remove', () => row.remove(), 'b ghost small', { 'aria-label': 'Remove this link' }));
    row.read = () => ({ platform: platform.value, label: label.value.trim(), url: url.value.trim() });
    rows.append(row);
    return row;
  };
  links.forEach(addRow);
  const el = h('div', { class: 'f links-edit' }, h('span', {}, 'Links'),
    h('small', {}, 'Social accounts and other pages, shown on the Contact page and as icons in the footer. Add as many as you like, even several on one platform. The display text is optional.'),
    h('div', { class: 'link-head', 'aria-hidden': 'true' }, h('small', {}, 'Platform'), h('small', {}, 'Display text'), h('small', {}, 'Link')),
    rows, h('div', { class: 'row' }, btn('+ Add link', () => addRow().querySelector('select').focus(), 'b small')));
  const get = () => {
    const out = [];
    for (const r of rows.children) {
      const l = r.read();
      if (!l.url && !l.label) continue; // an empty row is ignored
      if (!l.url) throw new Error(`Add the link (https://…) for "${l.label || platformName(l.platform)}", or remove that row.`);
      if (!/^https:\/\//.test(l.url)) throw new Error(`The link "${l.url}" must start with https://`);
      out.push(l);
    }
    return out;
  };
  return { el, get };
}


function pageEditor(pg) {
  const contact = pg.slug === 'contact', site = S.site || { links: [] };
  const links = contact ? linksEditor(site.links) : null;
  let photo = pg.photo;
  const preview = h('div', { class: 'pg-photo' });
  const paintPhoto = () => preview.replaceChildren(photo ? thumb(photo, '320px') : h('span', { class: 'muted' }, 'No photo'));
  paintPhoto();
  const form = h('form', { class: 'pg' },
    h('div', { class: 'row between' }, h('h2', {}, contact ? 'Contact page' : 'About page'),
      h('span', { class: 'badge' + (pg.saved ? ' on' : '') }, pg.saved ? 'On the site' : 'Not on the site yet')),
    field('Title', input('title', pg.title, { required: true, maxlength: 80 }), contact ? 'e.g. "Get in touch"' : 'e.g. "About me" or your name'),
    field('Intro', h('textarea', { name: 'intro', rows: 2, maxlength: 400 }, pg.intro || ''), 'One or two sentences, shown larger under the title.'),
    contact ? h('fieldset', { class: 'checks stack' }, h('legend', {}, 'Contact details (also shown in the footer)'),
      field('Email', input('email', site.email, { type: 'email', maxlength: 200 })),
      field('Phone', input('phone', site.phone, { type: 'tel', maxlength: 40, placeholder: '+63 …' })),
      field('Location', input('location', site.location, { maxlength: 120, placeholder: 'e.g. Cebu, Philippines' })),
      links.el) : null,
    field('Text', h('textarea', { name: 'body', rows: contact ? 5 : 12, maxlength: 10000 }, pg.body || ''), 'Leave an empty line between paragraphs.'),
    h('div', { class: 'f' }, h('span', {}, 'Photo'), preview,
      h('div', { class: 'row' }, btn('Choose photo', async () => { const p = await pickPhoto(contact ? 'Photo for the Contact page' : 'Photo for the About page'); if (p) { photo = p; paintPhoto(); } }),
        btn('No photo', () => { photo = null; paintPhoto(); }, 'b ghost'))),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'b primary' }, pg.saved ? 'Save' : 'Save and show on the site'),
      pg.saved ? h('a', { class: 'b ghost', href: '/' + pg.slug, target: '_blank', rel: 'noopener' }, 'View page ↗') : null,
      pg.saved ? btn('Hide page', () => ask(`Hide the ${contact ? 'Contact' : 'About'} page from the site? Its text is deleted; save it again to bring it back.`, 'Hide page', () => act(() => call('/pages/' + pg.slug, { method: 'DELETE' }), 'Page hidden')), 'b danger') : null));
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    act(async () => {
      if (contact) await call('/site', { method: 'PATCH', body: { email: fd.get('email'), phone: fd.get('phone'), location: fd.get('location'), links: links.get() } });
      await call('/pages/' + pg.slug, { method: 'PUT', body: { title: fd.get('title'), intro: fd.get('intro'), body: fd.get('body'), photoId: photo ? photo.id : null } });
    }, contact ? 'Contact page saved' : 'About page saved');
  });
  return form;
}
function panelPages() {
  const get = sl => S.pages.find(p => p.slug === sl);
  return h('section', {},
    h('h1', {}, 'About & Contact'),
    h('p', { class: 'muted' }, 'Each page appears in the site menu once you save it.'),
    pageEditor(get('about')), pageEditor(get('contact')));
}

// ---------- several photos at once ----------
// Resolves with the chosen photos in the order they were picked (or [] when cancelled). New uploads are added
// to Photos without an album and come first.
function pickPhotos(title = 'Add photos') {
  return new Promise(resolve => {
    let done = false; const chosen = [];
    const finish = v => { if (done) return; done = true; d.close(); resolve(v); };
    const status = h('p', { class: 'muted', role: 'status' });
    const addBtn = btn('Add 0 photos', () => finish(chosen.map(x => S.photos.find(p => p.id === x)).filter(Boolean)), 'b primary', { disabled: true });
    const sync = () => { addBtn.textContent = `Add ${plural(chosen.length, 'photo')}`; addBtn.disabled = !chosen.length;
      grid.querySelectorAll('[data-id]').forEach(b => { const i = chosen.indexOf(Number(b.dataset.id)); b.setAttribute('aria-pressed', String(i >= 0)); b.querySelector('.n').textContent = i >= 0 ? i + 1 : ''; }); };
    const tile = p => h('button', { type: 'button', class: 'pick-i sel', 'data-id': p.id, 'aria-pressed': 'false', 'aria-label': 'Select ' + p.title,
      onclick: () => { const i = chosen.indexOf(p.id); if (i >= 0) chosen.splice(i, 1); else chosen.push(p.id); sync(); } }, thumb(p), h('span', {}, p.title), h('b', { class: 'n' }));
    const grid = h('div', { class: 'pick' }, S.photos.map(tile));
    const up = input('files', '', { type: 'file', multiple: true, accept: 'image/jpeg,image/png,image/webp,image/avif' });
    up.addEventListener('change', async () => {
      const files = [...up.files]; let k = 0;
      for (const file of files) {
        status.textContent = `Uploading ${++k} of ${files.length}…`;
        const body = new FormData(); body.append('files', file);
        try { const r = await call('/photos', { method: 'POST', body }); const p = r.photos[0]; S.photos.push(p); grid.prepend(tile(p)); chosen.push(p.id); sync(); }
        catch (x) { toast(`${file.name}: ${x.message}`, true); if (x.status === 401) { finish([]); return showLogin(); } }
      }
      status.textContent = ''; up.value = '';
    });
    const d = h('dialog', { class: 'dlg wide' }, h('div', { class: 'dlg-form' },
      h('h2', {}, title),
      field('Upload new photos', up, 'Added to Photos without an album, so they do not show in the gallery.'), status,
      h('h3', {}, 'Or pick from your photos (click in the order you want)'), grid,
      h('div', { class: 'row end' }, btn('Cancel', () => finish([]), 'b ghost'), addBtn)));
    d.addEventListener('close', () => { d.remove(); if (!done) { done = true; resolve([]); } });
    openDialog(d);
  });
}

// ---------- stories ----------
let storyDirty = false;
async function leaveStory() {
  if (S.editStory && storyDirty && !await ask('Leave this story without saving your changes?', 'Leave without saving')) return false;
  S.editStory = null; storyDirty = false; return true;
}
function panelStories() {
  if (S.editStory) { const st = S.stories.find(x => x.id === S.editStory); if (st) return storyEditor(st); S.editStory = null; }
  return h('section', {},
    h('div', { class: 'row between' }, h('h1', {}, 'Stories'),
      btn('New story', () => dialog('New story', [field('Title', input('title', '', { required: true, maxlength: 120 })), field('Date', input('date', '', { type: 'date' }), 'Optional. Stories are listed newest first.')],
        async fd => { const st = await call('/stories', { method: 'POST', body: { title: fd.get('title'), date: fd.get('date') || null } }); await loadAll(); S.editStory = st.id; storyDirty = false; render(); }, { saveLabel: 'Create' }), 'b primary')),
    h('p', { class: 'muted' }, 'A story is a photo essay: text and photos in the order you choose. Drafts are only visible here.'),
    S.stories.length ? h('ol', { class: 'list' }, S.stories.map(st => h('li', { class: 'item' }, h('span', { class: 'th' }, thumb(st.cover)),
      h('div', { class: 'grow' }, h('b', {}, st.title), h('small', {}, [st.date, plural(st.photoCount, 'photo')].filter(Boolean).join(' · '))),
      h('span', { class: 'badge' + (st.published ? ' on' : '') }, st.published ? 'Published' : 'Draft'),
      st.published ? h('a', { class: 'b ghost', href: '/stories/' + st.slug, target: '_blank', rel: 'noopener' }, 'View ↗') : null,
      btn('Edit', () => { S.editStory = st.id; storyDirty = false; render(); }, 'b'),
      btn('Delete', () => ask(`Delete the story "${st.title}"? Its photos stay in Photos.`, 'Delete', () => act(() => call('/stories/' + st.id, { method: 'DELETE' }), 'Story deleted')), 'b danger'))))
      : h('p', { class: 'muted' }, 'No stories yet.'));
}

function storyEditor(story) {
  const st = { title: story.title, intro: story.intro || '', date: story.date || '', published: story.published, cover: story.coverPhotoId ? story.cover : null,
    blocks: story.blocks.map(b => ({ ...b })) };
  const dirty = () => { storyDirty = true; };
  const blocksEl = h('div', { class: 'blocks' });
  const coverEl = h('div', { class: 'pg-photo' });
  const paintCover = () => coverEl.replaceChildren(st.cover ? thumb(st.cover, '320px') : h('span', { class: 'muted' }, 'First photo of the story'));
  function paintBlocks() {
    blocksEl.replaceChildren(...st.blocks.map((b, i) => {
      const tools = h('div', { class: 'blk-tools' },
        btn('↑', () => { st.blocks = move(st.blocks, i, -1); dirty(); paintBlocks(); }, 'b icon', { 'aria-label': 'Move block up', disabled: i === 0 }),
        btn('↓', () => { st.blocks = move(st.blocks, i, 1); dirty(); paintBlocks(); }, 'b icon', { 'aria-label': 'Move block down', disabled: i === st.blocks.length - 1 }),
        btn('Remove', () => { st.blocks.splice(i, 1); dirty(); paintBlocks(); }, 'b ghost'));
      if (b.type === 'text') {
        const ta = h('textarea', { rows: 5, maxlength: 10000, 'aria-label': 'Text block ' + (i + 1) }, b.text || '');
        ta.addEventListener('input', () => { b.text = ta.value; dirty(); });
        return h('div', { class: 'blk' }, h('div', { class: 'row between' }, h('span', { class: 'blk-k' }, 'Text'), tools), ta, h('small', {}, 'Leave an empty line between paragraphs.'));
      }
      const cap = input('', b.caption || '', { maxlength: 500, placeholder: b.photo.caption || 'Caption (optional)', 'aria-label': 'Caption for ' + b.photo.title });
      cap.addEventListener('input', () => { b.caption = cap.value; dirty(); });
      return h('div', { class: 'blk photo' }, h('div', { class: 'row between' }, h('span', { class: 'blk-k' }, 'Photo · ' + b.photo.title), tools),
        h('div', { class: 'blk-ph' }, thumb(b.photo, '400px')), cap);
    }), st.blocks.length ? null : h('p', { class: 'muted' }, 'Empty so far. Add text and photos below.'));
  }
  paintCover(); paintBlocks();

  const titleIn = input('title', st.title, { required: true, maxlength: 120 }); titleIn.addEventListener('input', () => { st.title = titleIn.value; dirty(); });
  const dateIn = input('date', st.date, { type: 'date' }); dateIn.addEventListener('input', () => { st.date = dateIn.value; dirty(); });
  const introIn = h('textarea', { name: 'intro', rows: 2, maxlength: 600 }, st.intro); introIn.addEventListener('input', () => { st.intro = introIn.value; dirty(); });
  const pubIn = h('input', { type: 'checkbox', checked: st.published }); pubIn.addEventListener('change', () => { st.published = pubIn.checked; dirty(); });
  const save = async () => {
    const empty = st.blocks.findIndex(b => b.type === 'text' && !String(b.text || '').trim());
    if (empty >= 0) { toast(`Text block ${empty + 1} is empty. Write something or remove it.`, true); return; }
    await act(async () => {
      await call('/stories/' + story.id, { method: 'PATCH', body: { title: st.title, intro: st.intro, date: st.date || null, published: st.published, coverPhotoId: st.cover ? st.cover.id : null,
        blocks: st.blocks.map(b => (b.type === 'text' ? { type: 'text', text: b.text } : { type: 'photo', photoId: b.photo.id, caption: b.caption || null })) } });
      storyDirty = false;
    }, st.published ? 'Story saved and published' : 'Draft saved');
  };
  return h('section', { class: 'story-ed' },
    h('div', { class: 'row between' }, btn('← All stories', async () => { if (await leaveStory()) render(); }, 'b ghost'),
      h('div', { class: 'row' }, story.published ? h('a', { class: 'b ghost', href: '/stories/' + story.slug, target: '_blank', rel: 'noopener' }, 'View ↗') : null, btn('Save', save, 'b primary'))),
    h('div', { class: 'pg' },
      field('Title', titleIn),
      h('div', { class: 'two' }, field('Intro', introIn, 'Shown under the title and on the Stories page.'), field('Date', dateIn)),
      h('div', { class: 'f' }, h('span', {}, 'Cover photo'), coverEl, h('div', { class: 'row' },
        btn('Choose cover', async () => { const p = await pickPhoto('Cover for this story'); if (p) { st.cover = p; dirty(); paintCover(); } }),
        btn('Use first photo', () => { st.cover = null; dirty(); paintCover(); }, 'b ghost'))),
      h('label', { class: 'check' }, pubIn, 'Published (visible on the site)')),
    h('h2', {}, 'Story'),
    blocksEl,
    h('div', { class: 'row add-blk' },
      btn('+ Text', () => { st.blocks.push({ type: 'text', text: '' }); dirty(); paintBlocks(); blocksEl.querySelector('.blk:last-of-type textarea')?.focus(); }),
      btn('+ Photos', async () => { const ps = await pickPhotos('Add photos to the story'); if (ps.length) { for (const p of ps) st.blocks.push({ type: 'photo', photo: p, caption: '' }); dirty(); paintBlocks(); } }),
      btn('Save', save, 'b primary')));
}

// ---------- awards & features ----------
const KINDS = [['award', 'Award'], ['exhibition', 'Exhibition'], ['publication', 'Publication'], ['feature', 'Feature']];
function awardForm(a = {}) {
  let photo = a.photo || null;
  const prev = h('div', { class: 'pg-photo small' });
  const paint = () => prev.replaceChildren(photo ? thumb(photo, '200px') : h('span', { class: 'muted' }, 'No photo'));
  paint();
  const hidden = input('photoId', photo ? photo.id : '', { type: 'hidden' });
  return [
    h('div', { class: 'two' }, field('Title', input('title', a.title, { required: true, maxlength: 200 }), 'e.g. "Winner, Nature category"'),
      field('Year', yearSelect('year', a.year))),
    field('Type', h('select', { name: 'kind' }, KINDS.map(([v, l]) => h('option', { value: v, selected: (a.kind || 'award') === v }, l)))),
    field('Organisation or publication', input('organisation', a.organisation, { maxlength: 200 }), 'e.g. "Sony World Photography Awards" or "National Geographic"'),
    field('Note', h('textarea', { name: 'note', rows: 2, maxlength: 600 }, a.note || ''), 'Optional. A sentence about it.'),
    field('Link', input('url', a.url, { type: 'url', placeholder: 'https://…' }), 'Optional. Must start with https://'),
    h('div', { class: 'f' }, h('span', {}, 'Photo'), prev, hidden, h('div', { class: 'row' },
      btn('Choose photo', async () => { const p = await pickPhoto('Photo for this entry'); if (p) { photo = p; hidden.value = p.id; paint(); } }),
      btn('No photo', () => { photo = null; hidden.value = ''; paint(); }, 'b ghost')))
  ];
}
const awardBody = fd => ({ title: fd.get('title'), year: fd.get('year') || null, kind: fd.get('kind'), organisation: fd.get('organisation'), note: fd.get('note'), url: fd.get('url'), photoId: fd.get('photoId') || null });
function panelAwards() {
  const label = k => (KINDS.find(x => x[0] === k) || [, k])[1];
  return h('section', {},
    h('div', { class: 'row between' }, h('h1', {}, 'Awards & features'),
      btn('Add entry', () => dialog('New entry', awardForm(), async fd => { await call('/awards', { method: 'POST', body: awardBody(fd) }); await saved('Entry added')(); }), 'b primary')),
    h('p', { class: 'muted' }, 'Competitions, exhibitions, publications and features. Listed newest year first. The page appears in the menu once there is an entry.'),
    S.awards.length ? h('ol', { class: 'list' }, S.awards.map(a => h('li', { class: 'item' }, a.photo ? h('span', { class: 'th' }, thumb(a.photo)) : null,
      h('div', { class: 'grow' }, h('b', {}, a.title), h('small', {}, [a.year, label(a.kind), a.organisation].filter(Boolean).join(' · '))),
      btn('Edit', () => dialog('Edit entry', awardForm(a), async fd => { await call('/awards/' + a.id, { method: 'PATCH', body: awardBody(fd) }); await saved('Entry saved')(); }), 'b'),
      btn('Delete', () => ask(`Delete "${a.title}"?`, 'Delete', () => act(() => call('/awards/' + a.id, { method: 'DELETE' }), 'Entry deleted')), 'b danger'))))
      : h('p', { class: 'muted' }, 'Nothing listed yet.'));
}

// ---------- site details ----------
// ---------- photo contests (private tracker) ----------
const STATUS = [['watching', 'Watching'], ['entered', 'Entered'], ['results', 'Results in'], ['skipped', 'Skipped']];
const todayIso = () => new Date().toISOString().slice(0, 10);
const daysLeft = d => Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(todayIso() + 'T00:00:00Z')) / 864e5);
const prettyDate = d => (d ? new Date(d + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const isOpen = c => !c.deadline || c.deadline >= todayIso();
const scopeName = s => (s === 'local' ? 'Local' : s === 'international' ? 'International' : '');

function deadlineBadge(c) {
  if (!c.deadline) return h('span', { class: 'badge' }, 'No deadline given');
  const n = daysLeft(c.deadline);
  if (n < 0) return h('span', { class: 'badge' }, 'Closed ' + prettyDate(c.deadline));
  return h('span', { class: 'badge' + (n <= 7 ? ' warn' : n <= 14 ? ' soon' : '') }, `${prettyDate(c.deadline)} · ${n === 0 ? 'closes today' : n === 1 ? '1 day left' : n + ' days left'}`);
}
const feeBadge = c => (c.free === true ? h('span', { class: 'badge on' }, 'Free') : c.fee ? h('span', { class: 'badge' }, 'Fee: ' + c.fee) : null);

function contestForm(c = {}) {
  return [
    field('Name', input('title', c.title, { required: true, maxlength: 200 })),
    h('div', { class: 'two' }, field('Organiser', input('organiser', c.organiser, { maxlength: 200 })),
      field('Scope', h('select', { name: 'scope' }, h('option', { value: '' }, 'Not sure'), [['local', 'Local'], ['international', 'International']].map(([v, l]) => h('option', { value: v, selected: c.scope === v }, l))))),
    field('Link', input('url', c.url, { type: 'url', maxlength: 500, placeholder: 'https://…' })),
    h('div', { class: 'two' }, field('Opens', input('opens', c.opens, { type: 'date' })), field('Deadline', input('deadline', c.deadline, { type: 'date' }))),
    h('div', { class: 'two' }, field('Entry fee', input('fee', c.fee, { maxlength: 120, placeholder: 'Free, or e.g. USD 15 per photo' })), field('Categories', input('categories', c.categories, { maxlength: 300 }))),
    field('Prizes', input('prizes', c.prizes, { maxlength: 400 })),
    field('Who can enter', input('eligibility', c.eligibility, { maxlength: 400 })),
    field('Details', h('textarea', { name: 'details', rows: 2, maxlength: 1000 }, c.details || '')),
    h('div', { class: 'two' }, field('Status', h('select', { name: 'status' }, STATUS.map(([v, l]) => h('option', { value: v, selected: (c.status || 'watching') === v }, l)))),
      field('Result', input('result', c.result, { maxlength: 400, placeholder: 'e.g. Shortlisted, Honourable mention' }))),
    field('My notes', h('textarea', { name: 'notes', rows: 2, maxlength: 2000 }, c.notes || ''), 'Private. Imports never change your status, result or notes.')
  ];
}
const contestBody = fd => Object.fromEntries(['title', 'organiser', 'scope', 'url', 'opens', 'deadline', 'fee', 'categories', 'prizes', 'eligibility', 'details', 'status', 'result', 'notes'].map(k => [k, fd.get(k)]));

// A checklist of contests (from the AI or a Markdown file) to add; nothing is saved until "Add".
function importPreview(title, items, problems, source, note) {
  if (!items.length) { toast(problems[0] || 'No contests found.', true); return; }
  const rows = items.map((c, i) => h('label', { class: 'c-pick' },
    h('input', { type: 'checkbox', name: 'pick', value: i, checked: true }),
    h('span', { class: 'grow' }, h('b', {}, c.title),
      h('small', {}, [c.organiser, scopeName(c.scope), c.deadline ? 'deadline ' + prettyDate(c.deadline) : 'no deadline given', c.fee].filter(Boolean).join(' · ')),
      c.url ? h('small', {}, h('a', { href: c.url, target: '_blank', rel: 'noopener noreferrer' }, c.url), c.linkOk === false ? h('span', { class: 'bad-text' }, '  · link did not open: check it') : null) : h('small', { class: 'bad-text' }, 'No link'),
      c.existingId ? h('small', { class: 'muted' }, 'Already on your list: its details will be updated') : null)));
  dialog(title, [note ? h('p', { class: 'muted' }, note) : null, h('div', { class: 'c-picks' }, rows),
    problems.length ? h('details', { class: 'muted' }, h('summary', {}, `${problems.length} skipped`), h('ul', {}, problems.map(p => h('li', {}, p)))) : null],
  async fd => {
    const chosen = fd.getAll('pick').map(Number).map(i => items[i]);
    if (!chosen.length) throw new Error('Tick at least one contest.');
    const r = await call('/contests/import', { method: 'POST', body: { items: chosen, source } });
    await saved(`${plural(r.added, 'contest')} added, ${r.updated} updated`)();
  }, { saveLabel: 'Add ticked contests' }).classList.add('wide');
}

function findContests() {
  const wait = h('dialog', { class: 'dlg' }, h('div', { class: 'dlg-form' }, h('h2', {}, 'Finding contests…'), shutter('Searching the web'), h('p', { class: 'muted' }, 'This can take up to a minute.')));
  openDialog(wait);
  call('/contests/find', { method: 'POST', body: {} })
    .then(r => { wait.close(); wait.remove(); importPreview('Contests found', r.items, [], 'ai', `Found by ${AI_NAME[r.provider] || 'an AI'} searching the web. It can be wrong: open each link and check the dates and rules before you enter.`); })
    .catch(e => { wait.close(); wait.remove(); toast(e.message, true); if (e.status === 401) showLogin(); });
}

function importMarkdown() {
  const file = input('file', '', { type: 'file', accept: '.md,.markdown,.txt,text/markdown,text/plain' });
  const area = h('textarea', { name: 'markdown', rows: 10, placeholder: '## Contest name\n- Link: https://…\n- Deadline: 2027-02-28\n…' });
  file.addEventListener('change', async () => { const f = file.files[0]; if (f) area.value = await f.text(); });
  dialog('Import contests from Markdown', [
    h('p', { class: 'muted' }, 'Choose a .md file, or paste the text an AI gave you. Use the format in "Research prompt (.md)". You will see the list before anything is added.'),
    field('File', file), field('Or paste', area)
  ], async fd => {
    const md = String(fd.get('markdown') || '').trim();
    if (!md) throw new Error('Choose a file or paste the Markdown first.');
    const r = await call('/contests/parse-markdown', { method: 'POST', body: { markdown: md } });
    if (!r.items.length) throw new Error(r.problems[0] || 'No contests found.');
    setTimeout(() => importPreview('Contests in the file', r.items, r.problems, 'markdown'), 0);
  }, { saveLabel: 'Preview' });
}

function contestSettings() {
  const p = S.contestPrefs, cats = [...new Set([...S.categories.map(c => c.name), ...p.genres])];
  dialog('Which contests can you enter?', [
    field('Where you live', input('residence', p.residence, { required: true, maxlength: 80 }), 'Local contests there, and international ones that accept entries from there.'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'freeOnly', checked: p.freeOnly }), 'Free to enter only'),
    h('fieldset', { class: 'checks' }, h('legend', {}, 'Preferred genres (optional)'), cats.map(g => h('label', {}, h('input', { type: 'checkbox', name: 'genres', value: g, checked: p.genres.includes(g) }), g)))
  ], async fd => {
    await call('/contest-settings', { method: 'PUT', body: { residence: fd.get('residence'), freeOnly: fd.has('freeOnly'), genres: fd.getAll('genres') } });
    await saved('Saved: used by "Find contests" and the research prompt')();
  });
}

function panelContests() {
  const p = S.contestPrefs, view = S.contestView || 'open';
  const lists = {
    open: S.contests.filter(c => isOpen(c) && c.status === 'watching'),
    entered: S.contests.filter(c => c.status === 'entered' || c.status === 'results'),
    closed: S.contests.filter(c => c.status === 'skipped' || (!isOpen(c) && c.status === 'watching')),
    all: S.contests
  };
  const list = lists[view];
  const setStatus = (c, status) => act(() => call('/contests/' + c.id, { method: 'PATCH', body: { status } }), 'Status saved');
  return h('section', {},
    h('div', { class: 'row between' }, h('h1', {}, 'Photo contests'),
      h('div', { class: 'row' },
        btn('Find contests', findContests, 'b primary', { disabled: !S.features.suggest, title: S.features.suggest ? 'Search the web with ' + S.features.ai.map(n => AI_NAME[n]).join(', then ') : 'Add GEMINI_API_KEY or OPENAI_API_KEY to .env' }),
        h('a', { class: 'b', href: '/api/admin/contests/prompt.md', download: 'find-photo-contests.md' }, 'Research prompt (.md)'),
        btn('Import Markdown', importMarkdown),
        btn('Add contest', () => dialog('Add a contest', contestForm(), async fd => { await call('/contests', { method: 'POST', body: contestBody(fd) }); await saved('Contest added')(); })))),
    h('p', { class: 'muted' }, `Private: only you see this. Looking for contests open to residents of ${p.residence}${p.freeOnly ? ', free to enter' : ''}${p.genres.length ? ', preferring ' + p.genres.join(', ') : ''}. `, btn('Change', contestSettings, 'link')),
    h('nav', { class: 'row c-views', 'aria-label': 'Show contests' }, [['open', 'Open'], ['entered', 'Entered'], ['closed', 'Closed & skipped'], ['all', 'All']].map(([k, l]) =>
      btn(`${l} (${lists[k].length})`, () => { S.contestView = k; render(); }, 'tab', { 'aria-current': view === k ? 'page' : null }))),
    list.length ? h('ul', { class: 'list' }, list.map(c => h('li', { class: 'item c-item' },
      h('div', { class: 'grow' },
        h('b', {}, c.url ? h('a', { href: c.url, target: '_blank', rel: 'noopener noreferrer' }, c.title + ' ↗') : c.title),
        h('small', {}, [c.organiser, scopeName(c.scope), c.categories].filter(Boolean).join(' · ')),
        h('div', { class: 'row c-badges' }, deadlineBadge(c), feeBadge(c), c.result ? h('span', { class: 'badge on' }, c.result) : null, c.notes ? h('span', { class: 'badge', title: c.notes }, 'Notes') : null)),
      h('select', { 'aria-label': 'Status of ' + c.title, onchange: e => setStatus(c, e.target.value) }, STATUS.map(([v, l]) => h('option', { value: v, selected: c.status === v }, l))),
      btn('Edit', () => dialog('Edit contest', contestForm(c), async fd => { await call('/contests/' + c.id, { method: 'PATCH', body: contestBody(fd) }); await saved('Contest saved')(); }), 'b'),
      btn('Delete', () => ask(`Delete "${c.title}" from your list?`, 'Delete', () => act(() => call('/contests/' + c.id, { method: 'DELETE' }), 'Contest deleted')), 'b danger'))))
      : h('p', { class: 'muted' }, view === 'open' ? 'No open contests on your list. Use "Find contests", or import a Markdown list.' : 'Nothing here.'));
}

function panelSite() {
  const s = S.site || { links: [] };
  const form = h('form', { class: 'site' },
    h('h1', {}, 'Site details'),
    field('Name', input('name', s.name, { required: true, maxlength: 80 }), 'Shown at the top of every page and on the home page.'),
    field('Tagline', input('tagline', s.tagline, { maxlength: 200 }), 'One line under your name on the home page.'),
    h('p', { class: 'muted' }, 'Email, phone, location and social links are edited on the Contact page, in About & Contact.'),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'b primary' }, 'Save')));
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    act(() => call('/site', { method: 'PATCH', body: { name: fd.get('name'), tagline: fd.get('tagline') } }), 'Site details saved');
  });
  return h('div', {}, form, storagePanel());
}

// ---------- start ----------
rubberBand(app());
(async () => {
  try {
    const me = await api('/api/admin/me');
    if (!me.authenticated) return showLogin();
    S.csrf = me.csrfToken; S.email = me.email;
    await refresh();
  } catch (e) { app().replaceChildren(h('p', { class: 'err' }, 'Could not reach the server: ' + e.message)); }
})();
