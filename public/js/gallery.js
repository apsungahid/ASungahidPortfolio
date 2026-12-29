// Gallery, laid out like icc.dualcrest.com/gallery: full-height panels in a sideways carousel, by album or by category
// (dimmed until hovered, "N photographs" over the album name, round arrows), and the page of one
// album or category (banner, "All galleries", a sticky row of the others, photos at their own shape in columns, viewer).
import { h, api, photoImg, reducedMotion, plural, exposure } from './util.js';
import { openLightbox } from './lightbox.js';
import { nudge } from './motion.js';

const photographs = n => plural(n, 'photograph');
const arrow = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'); s.append(p); return s; };

// The two ways to browse: same panels and pages, different list. Categories have a name, albums a title.
const VIEWS = {
  albums: { label: 'Albums', api: '/api/albums', base: '/gallery', title: 'Gallery', back: 'All galleries' },
  categories: { label: 'Categories', api: '/api/categories', base: '/gallery/categories', title: 'Gallery by category', back: 'All categories' }
};
const nameOf = x => x.title ?? x.name;

// ---------- /gallery and /gallery/categories ----------
export const renderGallery = (root, ctx) => renderPanels(root, ctx, 'albums');
export const renderCategories = (root, ctx) => renderPanels(root, ctx, 'categories');

async function renderPanels(root, ctx, key) {
  const view = VIEWS[key];
  const [albums, categories] = await Promise.all([api(VIEWS.albums.api), api(VIEWS.categories.api)]);
  if (!ctx.alive()) return;
  const list = key === 'albums' ? albums : categories;
  if (key === 'categories' && !list.length) throw Object.assign(new Error('Page not found.'), { status: 404 });
  ctx.setTitle(view.title);
  // The switch shows only when there is something to switch to.
  const viewSwitch = categories.length ? h('nav', { class: 'view-switch', 'aria-label': 'Browse the gallery by' },
    Object.entries(VIEWS).map(([k, v]) => h('a', { href: v.base, 'aria-current': k === key ? 'page' : null }, v.label))) : null;
  if (!list.length) {
    root.replaceChildren(h('section', { class: 'empty-page' }, h('h1', {}, 'Gallery'), h('p', {}, 'No albums yet. They appear here once photos are added in the admin.'), viewSwitch));
    return;
  }
  const panels = list.map(a => h('a', { class: 'panel', href: view.base + '/' + a.slug, 'aria-label': `${nameOf(a)}, ${photographs(a.count)}` },
    h('span', { class: 'panel-img', 'aria-hidden': 'true' }, a.cover ? photoImg(a.cover, { sizes: '(max-width: 640px) 86vw, (max-width: 960px) 50vw, 34vw', alt: '' }) : null),
    h('span', { class: 'panel-txt' }, h('span', { class: 'panel-count' }, photographs(a.count)), h('span', { class: 'panel-title' }, nameOf(a)))));
  const track = h('div', { class: 'panels n' + Math.min(list.length, 3), tabindex: '0', role: 'region', 'aria-label': view.label + '. Scroll sideways or use the arrow keys.' }, panels);
  const prev = h('button', { type: 'button', class: 'round', 'aria-label': 'Previous ' + key, onclick: () => go(first() - 1) }, arrow(-1));
  const next = h('button', { type: 'button', class: 'round', 'aria-label': 'Next ' + key, onclick: () => go(first() + 1) }, arrow(1));

  const first = () => { const x = track.scrollLeft; let best = 0, d = Infinity; panels.forEach((p, i) => { const dd = Math.abs(p.offsetLeft - x); if (dd < d) { d = dd; best = i; } }); return best; };
  const go = i => { const p = panels[Math.max(0, Math.min(panels.length - 1, i))]; track.scrollTo({ left: p.offsetLeft, behavior: reducedMotion() ? 'auto' : 'smooth' }); };
  const atStart = () => track.scrollLeft < 4, atEnd = () => track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
  // Past the first or last panel the row gives a little, instead of stopping dead.
  const step = d => (d < 0 ? atStart() : atEnd()) ? nudge(track, d) : go(first() + d);
  track.addEventListener('wheel', e => { if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && (e.deltaX < 0 ? atStart() : atEnd())) nudge(track, Math.sign(e.deltaX)); }, { passive: true });
  const update = () => { prev.disabled = atStart(); next.disabled = atEnd(); };
  let raf = 0;
  track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }, { passive: true });
  track.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } });
  root.replaceChildren(h('section', { class: 'gallery' }, h('h1', { class: 'sr-only' }, view.title), viewSwitch, track,
    h('div', { class: 'slider-controls' }, prev, next)));
  requestAnimationFrame(update);
}

// ---------- /gallery/<album> and /gallery/categories/<category> ----------
export const renderAlbum = (root, ctx, slug) => renderOne(root, ctx, 'albums', slug);
export const renderCategory = (root, ctx, slug) => renderOne(root, ctx, 'categories', slug);

async function renderOne(root, ctx, key, slug) {
  const view = VIEWS[key];
  const [album, albums] = await Promise.all([api(view.api + '/' + encodeURIComponent(slug)), api(view.api).catch(() => [])]);
  if (!ctx.alive()) return;
  ctx.setTitle(nameOf(album));
  const list = album.photos;

  const hero = h('section', { class: 'album-hero' },
    album.cover ? h('div', { class: 'album-hero-img', 'aria-hidden': 'true' }, photoImg(album.cover, { sizes: '100vw', alt: '', eager: true })) : null,
    h('div', { class: 'album-hero-txt' },
      h('p', { class: 'eyebrow' }, [photographs(album.count), album.year].filter(Boolean).join(' · ')),
      h('h1', {}, nameOf(album)),
      album.blurb ? h('p', { class: 'lede' }, album.blurb) : null,
      h('a', { class: 'ghost', href: view.base }, view.back)));
  const tabs = albums.length > 1 ? h('nav', { class: 'album-tabs', 'aria-label': view.label },
    h('div', {}, albums.map(a => h('a', { href: view.base + '/' + a.slug, 'aria-current': a.slug === album.slug ? 'page' : null }, nameOf(a))))) : null;
  const grid = h('div', { class: 'photo-grid' }, list.map((p, i) => {
    const exp = exposure(p.exif);
    return h('button', { type: 'button', class: 'photo-tile', 'aria-label': 'Open ' + p.title, onclick: e => openLightbox(list, i, e.currentTarget) },
      photoImg(p, { sizes: '(max-width: 640px) 100vw, (max-width: 1000px) 50vw, 400px' }),
      h('span', { class: 'photo-tile-meta' }, h('span', { class: 'title' }, p.title), exp ? h('span', { class: 'exp' }, exp) : null));
  }));
  root.replaceChildren(hero, tabs, h('section', { class: 'album-photos' }, grid));
  if (tabs) tabs.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
