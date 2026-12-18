// Stories (photo essays) and Awards & features. Both are edited in the admin.
import { h, api, photoImg, plural } from './util.js';
import { paragraphs } from './pages.js';
import { openLightbox } from './lightbox.js';

const longDate = d => { if (!d) return ''; const t = new Date(d + 'T00:00:00'); return isNaN(t) ? d : t.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }); };

// ---------- /stories ----------
export async function renderStories(root, ctx) {
  const list = await api('/api/stories');
  if (!ctx.alive()) return;
  ctx.setTitle('Stories');
  root.replaceChildren(h('section', { class: 'stories' },
    h('header', { class: 'list-head' }, h('p', { class: 'kicker' }, 'Stories'), h('h1', {}, 'Stories behind the photographs')),
    list.length ? h('div', { class: 'story-cards' }, list.map(s => h('a', { class: 'story-card', href: '/stories/' + s.slug },
      h('span', { class: 'sc-img' }, s.cover ? photoImg(s.cover, { sizes: '(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 33vw', alt: '' }) : h('span', { class: 'ph' })),
      h('span', { class: 'sc-meta' }, [longDate(s.date), plural(s.photoCount, 'photo')].filter(Boolean).join(' · ')),
      h('span', { class: 'sc-title' }, s.title),
      s.intro ? h('span', { class: 'sc-intro' }, s.intro) : null)))
      : h('p', { class: 'muted-line' }, 'No stories yet.')));
}

// ---------- /stories/<slug> ----------
export async function renderStory(root, ctx, slug) {
  const s = await api('/api/stories/' + encodeURIComponent(slug));
  if (!ctx.alive()) return;
  ctx.setTitle(s.title);
  const photos = s.blocks.filter(b => b.type === 'photo').map(b => ({ ...b.photo, caption: b.caption || b.photo.caption }));
  let n = -1;
  const body = s.blocks.map(b => {
    if (b.type === 'text') return h('div', { class: 'st-text' }, paragraphs(b.text));
    const i = ++n, p = photos[i];
    return h('figure', { class: 'st-photo' },
      h('button', { type: 'button', class: 'st-open', 'aria-label': 'View ' + p.title + ' full screen', onclick: e => openLightbox(photos, i, e.currentTarget) },
        photoImg(p, { sizes: '(max-width: 1240px) 100vw, 1200px' })),
      p.caption ? h('figcaption', {}, p.caption) : null);
  });
  root.replaceChildren(h('article', { class: 'story' },
    h('header', { class: 'st-hero' },
      s.cover ? h('div', { class: 'st-hero-img', 'aria-hidden': 'true' }, photoImg(s.cover, { sizes: '100vw', alt: '', eager: true })) : null,
      h('div', { class: 'st-hero-txt' },
        h('p', { class: 'kicker' }, h('a', { href: '/stories' }, 'Stories'), s.date ? ' · ' + longDate(s.date) : ''),
        h('h1', {}, s.title),
        s.intro ? h('p', { class: 'lead' }, s.intro) : null)),
    h('div', { class: 'st-body' }, body),
    h('footer', { class: 'st-foot' }, h('a', { class: 'btn', href: '/stories' }, 'More stories'))));
}

// ---------- /awards ----------
const KIND = { award: 'Award', exhibition: 'Exhibition', publication: 'Publication', feature: 'Feature' };
export async function renderAwards(root, ctx) {
  const list = await api('/api/awards');
  if (!ctx.alive()) return;
  ctx.setTitle('Awards & features');
  const years = [];
  for (const a of list) { const y = a.year ?? 'Other'; const g = years.find(x => x.y === y); if (g) g.items.push(a); else years.push({ y, items: [a] }); }
  root.replaceChildren(h('section', { class: 'awards' },
    h('header', { class: 'list-head' }, h('p', { class: 'kicker' }, 'Recognition'), h('h1', {}, 'Awards & features')),
    years.length ? years.map(g => h('section', { class: 'aw-year' }, h('h2', {}, String(g.y)),
      h('ul', {}, g.items.map(a => h('li', { class: 'aw' + (a.photo ? ' has-photo' : '') },
        h('div', {},
          h('p', { class: 'aw-kind' }, KIND[a.kind] || a.kind),
          h('p', { class: 'aw-title' }, a.title),
          a.organisation ? h('p', { class: 'aw-org' }, a.organisation) : null,
          a.note ? h('p', { class: 'aw-note' }, a.note) : null,
          a.url ? h('a', { class: 'aw-link', href: a.url, target: '_blank', rel: 'noopener' }, 'View ↗') : null),
        a.photo ? h('button', { type: 'button', class: 'aw-photo', 'aria-label': 'View ' + a.photo.title + ' full screen', onclick: e => openLightbox([a.photo], 0, e.currentTarget) }, photoImg(a.photo, { sizes: '200px' })) : null)))))
      : h('p', { class: 'muted-line' }, 'Nothing listed yet.')));
}
