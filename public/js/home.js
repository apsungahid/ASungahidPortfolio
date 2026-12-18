// Home: a full-screen slideshow of the featured photos (chosen and ordered in the admin),
// with the site name, tagline and a "View gallery" button on top.
import { h, api, photoImg, reducedMotion } from './util.js';

const INTERVAL = 6000;

export async function renderHome(root, ctx) {
  let photos = await api('/api/featured');
  if (!photos.length) photos = (await api('/api/photos')).slice(0, 6); // nothing featured yet: show the newest uploads
  if (!ctx.alive()) return;
  ctx.setTitle('');
  const s = ctx.site;

  const slides = photos.map((p, i) => h('figure', { class: 'slide' + (i === 0 ? ' on' : ''), 'aria-hidden': String(i !== 0) },
    photoImg(p, { sizes: '100vw', eager: i === 0 })));
  const caption = h('p', { class: 'slide-cap', 'aria-live': 'polite' });
  const dots = photos.length > 1 ? h('div', { class: 'dots', role: 'group', 'aria-label': 'Choose a photo' },
    photos.map((p, i) => h('button', { type: 'button', 'aria-label': `Show photo ${i + 1}: ${p.title}`, onclick: () => { show(i); restart(); } }))) : null;

  let cur = 0, timer = 0, paused = false;
  function show(i) {
    if (!slides.length) return;
    cur = (i + slides.length) % slides.length;
    slides.forEach((el, k) => { el.classList.toggle('on', k === cur); el.setAttribute('aria-hidden', String(k !== cur)); });
    if (dots) [...dots.children].forEach((b, k) => b.setAttribute('aria-current', String(k === cur)));
    const p = photos[cur];
    caption.textContent = p ? [p.title, p.location, p.year].filter(Boolean).join(' · ') : '';
  }
  const auto = () => slides.length > 1 && !reducedMotion() && !paused && !document.hidden;
  function restart() { clearInterval(timer); timer = setInterval(() => { if (auto()) show(cur + 1); }, INTERVAL); }

  const hero = h('section', { class: 'home', 'aria-label': 'Featured photographs' },
    h('div', { class: 'slides' }, slides.length ? slides : h('div', { class: 'slide on empty' })),
    h('div', { class: 'home-shade', 'aria-hidden': 'true' }),
    h('div', { class: 'home-text' },
      h('h1', {}, s.name),
      s.tagline ? h('p', { class: 'tagline' }, s.tagline) : null,
      h('a', { class: 'btn', href: '/gallery' }, 'View gallery')),
    h('div', { class: 'home-bar' }, caption, dots));
  hero.addEventListener('mouseenter', () => { paused = true; });
  hero.addEventListener('mouseleave', () => { paused = false; });
  hero.addEventListener('focusin', () => { paused = true; });
  hero.addEventListener('focusout', () => { paused = false; });

  root.replaceChildren(hero);
  show(0); restart();
  ctx.onLeave(() => clearInterval(timer));
}
