// Admin: sign in, then manage the home slideshow, albums, photos, categories and site details.
// Every change is saved at once through /api/admin (the server checks everything again).
import { h, $, api, photoImg, plural } from './util.js';

const S = { csrf: '', email: '', site: null, albums: [], categories: [], photos: [], tab: 'home', albumFilter: '' };
const TABS = [['home', 'Home slideshow'], ['albums', 'Albums'], ['photos', 'Photos'], ['categories', 'Categories'], ['site', 'Site details']];
const app = () => $('#app');

// ---------- helpers ----------
const call = (path, opts = {}) => api('/api/admin' + path, { ...opts, headers: { 'X-CSRF-Token': S.csrf } });
let toastTimer = 0;
function toast(msg, bad = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'on' + (bad ? ' bad' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 3500);
}
async function refresh() { await loadAll(); render(); }
// Runs a change, shows the result, and reloads the lists so every tab stays current.
async function act(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); await refresh(); }
  catch (e) { if (e.status === 401) { toast('Your session ended. Please sign in again.', true); return showLogin(); } toast(e.message, true); }
}
async function loadAll() {
  const [site, albums, categories, photos] = await Promise.all([call('/site'), call('/albums'), call('/categories'), call('/photos')]);
  Object.assign(S, { site, albums, categories, photos });
}
const thumb = (p, size = '160px') => (p ? photoImg(p, { sizes: size, alt: '' }) : h('span', { class: 'ph' }));
const albumName = id => (S.albums.find(a => a.id === id) || {}).title || 'No album';
const field = (label, control, hint) => h('label', { class: 'f' }, h('span', {}, label), control, hint ? h('small', {}, hint) : null);
const input = (name, value, attrs = {}) => h('input', { name, value: value ?? '', ...attrs });
const btn = (label, onclick, cls = 'b', attrs = {}) => h('button', { type: 'button', class: cls, onclick, ...attrs }, label);
const move = (list, i, d) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return a; [a[i], a[j]] = [a[j], a[i]]; return a; };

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
  document.body.append(d); d.showModal();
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
    btn(l, () => { S.tab = k; render(); }, 'tab', { 'aria-current': S.tab === k ? 'page' : null })));
  const panel = { home: panelHome, albums: panelAlbums, photos: panelPhotos, categories: panelCategories, site: panelSite }[S.tab]();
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
    h('p', { class: 'muted' }, 'These photos fill the home page, one after another, in this order. ',
      featured.length ? '' : 'None chosen yet, so the home page shows your newest photos.'),
    featured.length ? h('ol', { class: 'list' }, featured.map((p, i) => h('li', { class: 'item' }, h('span', { class: 'th' }, thumb(p)),
      h('div', { class: 'grow' }, h('b', {}, p.title), h('small', {}, albumName(p.albumId))),
      btn('↑', () => save(move(ids, i, -1)), 'b icon', { 'aria-label': 'Move ' + p.title + ' up', disabled: i === 0 }),
      btn('↓', () => save(move(ids, i, 1)), 'b icon', { 'aria-label': 'Move ' + p.title + ' down', disabled: i === featured.length - 1 }),
      btn('Remove', () => save(ids.filter(x => x !== p.id)), 'b ghost')))) : null,
    h('h2', {}, 'Add to the slideshow'),
    others.length ? h('div', { class: 'pick' }, others.map(p => h('button', { type: 'button', class: 'pick-i', title: p.title, 'aria-label': 'Add ' + p.title, onclick: () => save([...ids, p.id]) }, thumb(p), h('span', {}, '+ ' + p.title))))
      : h('p', { class: 'muted' }, S.photos.length ? 'Every photo is already in the slideshow.' : 'Upload photos first, in the Photos tab.'));
}

// ---------- albums ----------
function albumForm(a = {}) {
  const photos = a.id ? S.photos.filter(p => p.albumId === a.id) : [];
  const coverId = a.coverPhotoId ?? (a.cover && a.cover.id);
  return [
    field('Title', input('title', a.title, { required: true, maxlength: 120 })),
    field('Year', input('year', a.year, { type: 'number', min: 1900, max: 2200 })),
    field('Description', h('textarea', { name: 'blurb', rows: 3, maxlength: 1000 }, a.blurb || ''), 'Shown under the title on the album page.'),
    a.id ? h('fieldset', { class: 'covers' }, h('legend', {}, 'Cover photo'),
      photos.length ? photos.map(p => h('label', { class: 'cover-opt' }, h('input', { type: 'radio', name: 'coverPhotoId', value: p.id, checked: coverId === p.id }), thumb(p), h('span', {}, p.title)))
        : h('p', { class: 'muted' }, 'Add photos to this album to choose a cover.')) : null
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
      btn('Delete', () => { if (confirm(`Delete the album "${a.title}"? Its ${plural(a.count, 'photo')} stay in Photos, without an album.`)) act(() => call('/albums/' + a.id, { method: 'DELETE' }), 'Album deleted'); }, 'b danger'))))
      : h('p', { class: 'muted' }, 'No albums yet. Create one, then upload photos into it.'));
}

// ---------- photos ----------
const albumSelect = (name, value, blank = 'No album') => h('select', { name }, h('option', { value: '' }, blank),
  S.albums.map(a => h('option', { value: a.id, selected: String(value) === String(a.id) }, a.title + (a.year ? ` (${a.year})` : ''))));
const categoryChecks = (chosen = []) => h('fieldset', { class: 'checks' }, h('legend', {}, 'Categories'),
  S.categories.length ? S.categories.map(c => h('label', {}, h('input', { type: 'checkbox', name: 'categoryIds', value: c.id, checked: chosen.includes(c.name) }), c.name))
    : h('p', { class: 'muted' }, 'No categories yet.'));

function uploadBox() {
  const status = h('p', { class: 'muted', role: 'status' });
  const form = h('form', { class: 'upload' },
    h('h2', {}, 'Upload photos'),
    field('Photos', input('files', '', { type: 'file', multiple: true, accept: 'image/jpeg,image/png,image/webp,image/avif', required: true }), 'JPEG, PNG, WebP or AVIF, up to 25 MB each. On iPhone, export as JPEG first.'),
    field('Album', albumSelect('albumId', /^\d+$/.test(S.albumFilter) ? S.albumFilter : '', 'No album (choose later)')),
    categoryChecks(),
    field('New category', input('newCategory', '', { maxlength: 40, placeholder: 'e.g. Underwater' }), 'Optional. Added to the list and given to these photos.'),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'b primary' }, 'Upload')), status);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const fd = new FormData(form), files = [...form.elements.files.files], b = form.querySelector('[type=submit]');
    if (!files.length) return;
    b.disabled = true; let done = 0, failed = 0;
    for (const file of files) { // one request per photo, so one bad file does not stop the rest
      status.textContent = `Uploading ${done + failed + 1} of ${files.length}…`;
      const body = new FormData();
      body.append('files', file);
      if (fd.get('albumId')) body.append('albumId', fd.get('albumId'));
      for (const c of fd.getAll('categoryIds')) body.append('categoryIds', c);
      const nc = String(fd.get('newCategory') || '').trim(); if (nc) body.append('newCategories', nc);
      try { await call('/photos', { method: 'POST', body }); done++; }
      catch (x) { failed++; toast(`${file.name}: ${x.message}`, true); if (x.status === 401) return showLogin(); }
    }
    b.disabled = false; status.textContent = '';
    toast(`${plural(done, 'photo')} uploaded${failed ? `, ${failed} failed` : ''}`, failed > 0);
    await refresh();
  });
  return form;
}

function editPhoto(p) {
  const body = [
    h('div', { class: 'edit-th' }, thumb(p, '600px')),
    field('Title', input('title', p.title, { required: true, maxlength: 120 })),
    field('Caption', h('textarea', { name: 'caption', rows: 2, maxlength: 1000 }, p.caption || ''), 'Shown in the full-screen viewer.'),
    field('Description', input('alt', p.alt, { maxlength: 250 }), 'What the photo shows, in one sentence. Read aloud to blind visitors and used by search engines.'),
    h('div', { class: 'two' }, field('Location', input('location', p.location, { maxlength: 120 })), field('Year', input('year', p.year, { type: 'number', min: 1900, max: 2200 }))),
    field('Album', albumSelect('albumId', p.albumId ?? '')),
    categoryChecks(p.categories),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'featured', checked: p.featured }), 'Show in the home slideshow'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'lockCrop', checked: p.lockCrop }), 'Always show the whole photo (never crop it in tiles and covers)')
  ];
  const del = btn('Delete photo', () => {
    if (!confirm(`Delete "${p.title}"? The photo and all its sizes are removed for good.`)) return;
    d.close(); act(() => call('/photos/' + p.id, { method: 'DELETE' }), 'Photo deleted');
  }, 'b danger');
  const d = dialog('Edit photo', body, async fd => {
    await call('/photos/' + p.id, { method: 'PATCH', body: {
      title: fd.get('title'), caption: fd.get('caption'), alt: fd.get('alt'), location: fd.get('location'), year: fd.get('year') || null,
      albumId: fd.get('albumId') || null, categoryIds: fd.getAll('categoryIds').map(Number), featured: fd.has('featured'), lockCrop: fd.has('lockCrop')
    } });
    await saved('Photo saved')();
  }, { extra: del });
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
  const nameForm = (v = '') => [field('Name', input('name', v, { required: true, maxlength: 40 }))];
  return h('section', {},
    h('div', { class: 'row between' }, h('h1', {}, 'Categories'),
      btn('New category', () => dialog('New category', nameForm(), async fd => { await call('/categories', { method: 'POST', body: { name: fd.get('name') } }); await saved('Category added')(); }), 'b primary')),
    h('p', { class: 'muted' }, 'Categories are the tabs inside an album (All, Wildlife, Landscape…). A photo can have several.'),
    S.categories.length ? h('ol', { class: 'list' }, S.categories.map((c, i) => h('li', { class: 'item' },
      h('div', { class: 'grow' }, h('b', {}, c.name), h('small', {}, plural(c.count, 'photo'))),
      btn('↑', () => reorder(move(ids, i, -1)), 'b icon', { 'aria-label': 'Move ' + c.name + ' up', disabled: i === 0 }),
      btn('↓', () => reorder(move(ids, i, 1)), 'b icon', { 'aria-label': 'Move ' + c.name + ' down', disabled: i === S.categories.length - 1 }),
      btn('Rename', () => dialog('Rename category', nameForm(c.name), async fd => { await call('/categories/' + c.id, { method: 'PATCH', body: { name: fd.get('name') } }); await saved('Category renamed')(); }), 'b'),
      btn('Delete', () => act(() => call('/categories/' + c.id, { method: 'DELETE' }), 'Category deleted'), 'b danger', { disabled: c.count > 0, title: c.count ? 'Take it off its photos first' : null }))))
      : h('p', { class: 'muted' }, 'No categories yet.'));
}

// ---------- site details ----------
function panelSite() {
  const s = S.site || { social: {} };
  const form = h('form', { class: 'site' },
    h('h1', {}, 'Site details'),
    field('Name', input('name', s.name, { required: true, maxlength: 80 }), 'Shown at the top of every page and on the home page.'),
    field('Tagline', input('tagline', s.tagline, { maxlength: 200 }), 'One line under your name on the home page.'),
    field('Email', input('email', s.email, { type: 'email', maxlength: 200 }), 'Shown in the footer.'),
    field('Location', input('location', s.location, { maxlength: 120 })),
    field('Instagram link', input('instagram', s.social.instagram, { type: 'url', placeholder: 'https://www.instagram.com/…' })),
    field('Facebook page link', input('facebook', s.social.facebook, { type: 'url', placeholder: 'https://www.facebook.com/…' })),
    h('div', { class: 'row' }, h('button', { type: 'submit', class: 'b primary' }, 'Save')));
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    act(() => call('/site', { method: 'PUT', body: { name: fd.get('name'), tagline: fd.get('tagline'), email: fd.get('email'), location: fd.get('location'),
      social: { instagram: fd.get('instagram'), facebook: fd.get('facebook'), facebookShare: s.social.facebookShare || null } } }), 'Site details saved');
  });
  return form;
}

// ---------- start ----------
(async () => {
  try {
    const me = await api('/api/admin/me');
    if (!me.authenticated) return showLogin();
    S.csrf = me.csrfToken; S.email = me.email;
    await refresh();
  } catch (e) { app().replaceChildren(h('p', { class: 'err' }, 'Could not reach the server: ' + e.message)); }
})();
