// Gallery, laid out like icc.dualcrest.com/gallery: full-height album panels in a sideways carousel
// (dimmed until hovered, "N photographs" over the album name, round arrows), and the album page
// (banner, "All galleries", a sticky row of every album, photos at their own shape in columns, viewer).
import { h, api, photoImg, reducedMotion, plural, exposure } from './util.js';
import { openLightbox } from './lightbox.js';

const photographs = n => plural(n, 'photograph');
const arrow = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'); s.append(p); return s; };

// ---------- /gallery ----------
export async function renderGallery(root, ctx) {
  const albums = await api('/api/albums');
  if (!ctx.alive()) return;
  ctx.setTitle('Gallery');
  if (!albums.length) {
    root.replaceChildren(h('section', { class: 'empty-page' }, h('h1', {}, 'Gallery'), h('p', {}, 'No albums yet. They appear here once photos are added in the admin.')));
    return;
  }
  const panels = albums.map(a => h('a', { class: 'panel', href: '/gallery/' + a.slug, 'aria-label': `${a.title}, ${photographs(a.count)}` },
    h('span', { class: 'panel-img', 'aria-hidden': 'true' }, a.cover ? photoImg(a.cover, { sizes: '(max-width: 640px) 86vw, (max-width: 960px) 50vw, 34vw', alt: '' }) : null),
    h('span', { class: 'panel-txt' }, h('span', { class: 'panel-count' }, photographs(a.count)), h('span', { class: 'panel-title' }, a.title))));
  const track = h('div', { class: 'panels n' + Math.min(albums.length, 3), tabindex: '0', role: 'region', 'aria-label': 'Albums. Scroll sideways or use the arrow keys.' }, panels);
  const prev = h('button', { type: 'button', class: 'round', 'aria-label': 'Previous albums', onclick: () => go(first() - 1) }, arrow(-1));
  const next = h('button', { type: 'button', class: 'round', 'aria-label': 'Next albums', onclick: () => go(first() + 1) }, arrow(1));

  const first = () => { const x = track.scrollLeft; let best = 0, d = Infinity; panels.forEach((p, i) => { const dd = Math.abs(p.offsetLeft - x); if (dd < d) { d = dd; best = i; } }); return best; };
  const go = i => { const p = panels[Math.max(0, Math.min(panels.length - 1, i))]; track.scrollTo({ left: p.offsetLeft, behavior: reducedMotion() ? 'auto' : 'smooth' }); };
  const update = () => { prev.disabled = track.scrollLeft < 4; next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4; };
  let raf = 0;
  track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }, { passive: true });
  track.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { e.preventDefault(); go(first() + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(first() - 1); } });
  root.replaceChildren(h('section', { class: 'gallery' }, h('h1', { class: 'sr-only' }, 'Gallery'), track,
    h('div', { class: 'slider-controls' }, prev, next)));
  requestAnimationFrame(update);
}

// ---------- /gallery/<album> ----------
export async function renderAlbum(root, ctx, slug) {
  const [album, albums] = await Promise.all([api('/api/albums/' + encodeURIComponent(slug)), api('/api/albums').catch(() => [])]);
  if (!ctx.alive()) return;
  ctx.setTitle(album.title);
  const list = album.photos;

  const hero = h('section', { class: 'album-hero' },
    album.cover ? h('div', { class: 'album-hero-img', 'aria-hidden': 'true' }, photoImg(album.cover, { sizes: '100vw', alt: '', eager: true })) : null,
    h('div', { class: 'album-hero-txt' },
      h('p', { class: 'eyebrow' }, [photographs(album.count), album.year].filter(Boolean).join(' · ')),
      h('h1', {}, album.title),
      album.blurb ? h('p', { class: 'lede' }, album.blurb) : null,
      h('a', { class: 'ghost', href: '/gallery' }, 'All galleries')));
  const tabs = albums.length > 1 ? h('nav', { class: 'album-tabs', 'aria-label': 'Albums' },
    h('div', {}, albums.map(a => h('a', { href: '/gallery/' + a.slug, 'aria-current': a.slug === album.slug ? 'page' : null }, a.title)))) : null;
  const grid = h('div', { class: 'photo-grid' }, list.map((p, i) => {
    const exp = exposure(p.exif);
    return h('button', { type: 'button', class: 'photo-tile', 'aria-label': 'Open ' + p.title, onclick: e => openLightbox(list, i, e.currentTarget) },
      photoImg(p, { sizes: '(max-width: 640px) 100vw, (max-width: 1000px) 50vw, 400px' }),
      h('span', { class: 'photo-tile-meta' }, h('span', { class: 'title' }, p.title), exp ? h('span', { class: 'exp' }, exp) : null));
  }));
  root.replaceChildren(hero, tabs, h('section', { class: 'album-photos' }, grid));
  if (tabs) tabs.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
