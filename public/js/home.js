// Home: a full-screen slideshow of the featured photos (chosen and ordered in the admin),
// with the site name, tagline and a "View gallery" button on top. Every 10 s the next photo fades in
// while each photo slowly zooms and drifts (a Ken Burns effect); hovering or focusing pauses both.
import { h, api, photoImg } from './util.js';

const INTERVAL = 10000;
const FADE = 1800; // keep in step with .slide's opacity transition

export async function renderHome(root, ctx) {
  let photos = await api('/api/featured');
  if (!photos.length) photos = (await api('/api/photos')).slice(0, 6); // nothing featured yet: show the newest uploads
  if (!ctx.alive()) return;
  ctx.setTitle('');
  const s = ctx.site;

  const slides = photos.map((p, i) => h('figure', { class: 'slide kb' + (i % 4) + (i === 0 ? ' on' : ''), 'aria-hidden': String(i !== 0) },
    photoImg(p, { sizes: '100vw', eager: i === 0 })));
  const caption = h('p', { class: 'slide-cap', 'aria-live': 'polite' });
  const dots = photos.length > 1 ? h('div', { class: 'dots', role: 'group', 'aria-label': 'Choose a photo' },
    photos.map((p, i) => h('button', { type: 'button', 'aria-label': `Show photo ${i + 1}: ${p.title}`, onclick: () => { show(i); restart(); } }))) : null;

  let cur = 0, timer = 0, paused = false;
  function show(i) {
    if (!slides.length) return;
    const prev = cur;
    cur = (i + slides.length) % slides.length;
    slides.forEach((el, k) => {
      // The photo going out keeps its zoom while it fades, then resets.
      if (k === prev && k !== cur) { el.classList.add('was'); setTimeout(() => el.classList.remove('was'), FADE + 100); }
      if (k === cur) { el.classList.remove('was'); el.classList.remove('on'); void el.offsetWidth; } // restart the zoom
      el.classList.toggle('on', k === cur); el.setAttribute('aria-hidden', String(k !== cur));
    });
    if (dots) [...dots.children].forEach((b, k) => b.setAttribute('aria-current', String(k === cur)));
    const p = photos[cur];
    caption.textContent = p ? [p.title, p.location, p.year].filter(Boolean).join(' · ') : '';
  }
  // With "reduce motion" on (an OS setting) the photos still change, by a plain fade without the zoom (see site.css).
  const auto = () => slides.length > 1 && !paused && !document.hidden;
  function restart() { clearInterval(timer); timer = setInterval(() => { if (auto()) show(cur + 1); }, INTERVAL); }

  const hero = h('section', { class: 'home', 'aria-label': 'Featured photographs' },
    h('div', { class: 'slides' }, slides.length ? slides : h('div', { class: 'slide on empty' })),
    h('div', { class: 'home-shade', 'aria-hidden': 'true' }),
    h('div', { class: 'home-text' },
      h('h1', {}, s.name),
      s.tagline ? h('p', { class: 'tagline' }, s.tagline) : null,
      h('a', { class: 'btn', href: '/gallery' }, 'View gallery')),
    h('div', { class: 'home-bar' }, caption, dots));
  const pause = on => { paused = on; hero.classList.toggle('paused', on); if (!on) restart(); };
  hero.addEventListener('mouseenter', () => pause(true));
  hero.addEventListener('mouseleave', () => pause(false));
  hero.addEventListener('focusin', () => pause(true));
  hero.addEventListener('focusout', () => pause(false));

  root.replaceChildren(hero);
  show(0); restart();
  ctx.onLeave(() => clearInterval(timer));
}
