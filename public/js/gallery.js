// Gallery: tall album panels in a sideways carousel (like hipa.ae/gallery), and the album page
// (banner, "All galleries", category tabs, two-column photo grid, full-screen viewer).
import { h, api, photoImg, reducedMotion, plural } from './util.js';
import { openLightbox } from './lightbox.js';

// ---------- /gallery ----------
export async function renderGallery(root, ctx) {
  const albums = await api('/api/albums');
  if (!ctx.alive()) return;
  ctx.setTitle('Gallery');
  if (!albums.length) {
    root.replaceChildren(h('section', { class: 'empty-page' }, h('h1', {}, 'Gallery'), h('p', {}, 'No albums yet. They appear here once photos are added in the admin.')));
    return;
  }
  const panels = albums.map(a => h('a', { class: 'panel', href: '/gallery/' + a.slug, 'aria-label': `${a.title}${a.year ? ', ' + a.year : ''}, ${plural(a.count, 'photo')}` },
    h('span', { class: 'panel-img', 'aria-hidden': 'true' }, a.cover ? photoImg(a.cover, { sizes: '(max-width: 700px) 85vw, (max-width: 1100px) 50vw, 34vw', alt: '' }) : null),
    h('span', { class: 'panel-txt' }, a.year ? h('span', { class: 'panel-year' }, a.year) : null, h('span', { class: 'panel-title' }, a.title))));
  const track = h('div', { class: 'panels', tabindex: '0', role: 'region', 'aria-label': 'Albums. Scroll sideways or use the arrow keys.' }, panels);
  const dots = h('div', { class: 'dots', role: 'group', 'aria-label': 'Go to album' },
    albums.map((a, i) => h('button', { type: 'button', 'aria-label': `Go to ${a.title}`, onclick: () => go(i) })));
  const prev = h('button', { type: 'button', class: 'arrow', 'aria-label': 'Previous albums', onclick: () => go(first() - 1) }, '‹');
  const next = h('button', { type: 'button', class: 'arrow', 'aria-label': 'Next albums', onclick: () => go(first() + 1) }, '›');

  const first = () => { const x = track.scrollLeft; let best = 0, d = Infinity; panels.forEach((p, i) => { const dd = Math.abs(p.offsetLeft - x); if (dd < d) { d = dd; best = i; } }); return best; };
  const go = i => { const p = panels[Math.max(0, Math.min(panels.length - 1, i))]; track.scrollTo({ left: p.offsetLeft, behavior: reducedMotion() ? 'auto' : 'smooth' }); };
  const update = () => {
    const i = first(), end = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
    [...dots.children].forEach((b, k) => b.setAttribute('aria-current', String(k === i)));
    prev.disabled = track.scrollLeft < 4; next.disabled = end;
  };
  let raf = 0;
  track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }, { passive: true });
  track.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { e.preventDefault(); go(first() + 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(first() - 1); } });
  root.replaceChildren(h('section', { class: 'gallery' }, h('h1', { class: 'sr-only' }, 'Gallery'), track,
    h('div', { class: 'gallery-bar' }, prev, dots, next)));
  requestAnimationFrame(update);
}

// ---------- /gallery/<album> ----------
export async function renderAlbum(root, ctx, slug) {
  const album = await api('/api/albums/' + encodeURIComponent(slug));
  if (!ctx.alive()) return;
  ctx.setTitle(album.title);
  const params = new URLSearchParams(location.search);
  let cat = album.categories.some(c => c.slug === params.get('category')) ? params.get('category') : '';

  const grid = h('div', { class: 'grid' });
  const tabs = album.categories.length > 1 ? h('div', { class: 'tabs', role: 'group', 'aria-label': 'Filter by category' },
    [{ slug: '', name: 'All' }, ...album.categories].map(c => h('button', { type: 'button', 'data-cat': c.slug, onclick: () => setCat(c.slug) }, c.name))) : null;

  function paint() {
    const name = (album.categories.find(c => c.slug === cat) || {}).name;
    const list = cat ? album.photos.filter(p => p.categories.includes(name)) : album.photos;
    if (tabs) [...tabs.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cat === cat)));
    grid.replaceChildren(...list.map((p, i) => h('button', { type: 'button', class: 'tile', 'aria-label': 'Open ' + p.title, onclick: e => openLightbox(list, i, e.currentTarget) },
      photoImg(p, { sizes: '(max-width: 700px) 100vw, 50vw' }), h('span', { class: 'tile-cap' }, p.title))));
  }
  function setCat(c) {
    cat = c;
    const u = new URL(location.href); if (c) u.searchParams.set('category', c); else u.searchParams.delete('category');
    history.replaceState(null, '', u.pathname + u.search);
    paint();
  }

  const banner = h('section', { class: 'banner' },
    album.cover ? h('div', { class: 'banner-img', 'aria-hidden': 'true' }, photoImg(album.cover, { sizes: '100vw', alt: '', eager: true })) : null,
    h('div', { class: 'banner-txt' },
      h('h1', {}, album.title),
      h('p', { class: 'meta' }, [album.year, plural(album.count, 'photo')].filter(Boolean).join(' · ')),
      album.blurb ? h('p', { class: 'blurb' }, album.blurb) : null,
      h('a', { class: 'outline', href: '/gallery' }, 'All galleries')));
  root.replaceChildren(banner, h('section', { class: 'album' }, tabs, grid));
  paint();
}
