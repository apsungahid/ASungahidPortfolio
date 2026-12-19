// Home: a dimmed collage of photos filling the screen, each at its own shape (portrait or landscape),
// with the site name, tagline and a "View gallery" button. Every 10 s one photo of the collage, chosen at random
// (each once per round), lifts out of the collage, grows on top at full brightness, and later drops
// back into its place as the next one rises. The photos chosen in Admin › Home slideshow fill the top of the
// collage (always on screen); gallery photos fill the rest. Any photo on screen may be enlarged.
// Hovering the enlarged photo pauses; clicking it opens the viewer; clicking a collage photo enlarges it.
// The grow and shrink play for everyone (owner's decision); with "reduce motion" on they are slower and
// gentler, and the collage does not drift (site.css).
import { h, api, photoImg, reducedMotion } from './util.js';
import { openLightbox } from './lightbox.js';

const INTERVAL = 10000;
// Keep in step with .spot's transform transition in site.css (slower with reduce motion).
const moveMs = () => (reducedMotion() ? 1700 : 1100);

const shuffle = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const columnsFor = w => (w >= 1200 ? 6 : w >= 900 ? 5 : w >= 600 ? 4 : 3);

export async function renderHome(root, ctx) {
  // The photos chosen in Admin › Home slideshow come first, so they sit in the top row(s) and are always on
  // screen; photos from the gallery (photos in an album) fill the rest. None chosen: gallery photos only.
  const [featured, all] = await Promise.all([api('/api/featured'), api('/api/photos')]);
  if (!ctx.alive()) return;
  ctx.setTitle('');
  const s = ctx.site;
  const chosen = new Set(featured.map(p => p.id));
  const pool = [...shuffle(featured), ...shuffle(all.filter(p => p.albumId && !chosen.has(p.id)))].slice(0, Math.max(40, featured.length));

  // Enough tiles to cover the screen (and the slow drift): every photo once, then repeats in mixed order.
  const W = window.innerWidth, H = window.innerHeight, cols = columnsFor(W);
  const avgTall = pool.length ? pool.reduce((n, p) => n + p.height / p.width, 0) / pool.length : 1;
  const want = Math.max(cols * (Math.ceil((H * 1.35) / ((W / cols) * avgTall)) + 1), pool.length);
  const order = [...pool];
  while (pool.length && order.length < want) order.push(...shuffle(pool));
  order.length = Math.min(order.length, want);

  const tiles = order.map(p => {
    const t = h('figure', { class: 'tile' }, photoImg(p, { sizes: `${Math.ceil(100 / cols)}vw`, alt: '' }));
    t.style.aspectRatio = `${p.width} / ${p.height}`;
    t.photo = p;
    return t;
  });
  const collage = h('div', { class: 'collage', 'aria-hidden': 'true' });
  // Masonry: each tile goes to the shortest column, in order, so the first tiles (the chosen photos) form the top row(s).
  function layout() {
    const n = columnsFor(window.innerWidth);
    const columns = Array.from({ length: n }, () => h('div', { class: 'col' })), height = new Array(n).fill(0);
    for (const t of tiles) {
      const k = height.indexOf(Math.min(...height));
      columns[k].append(t);
      height[k] += t.photo.height / t.photo.width;
    }
    collage.replaceChildren(...columns);
  }
  layout();
  const layer = h('div', { class: 'spot-layer' });
  const caption = h('p', { class: 'slide-cap', 'aria-live': 'polite' });
  const hero = h('section', { class: 'home' + (pool.length ? '' : ' empty'), 'aria-label': 'Featured photographs' },
    collage,
    h('div', { class: 'home-shade', 'aria-hidden': 'true' }),
    layer,
    h('div', { class: 'home-text' },
      h('h1', {}, s.name),
      s.tagline ? h('p', { class: 'tagline' }, s.tagline) : null,
      h('a', { class: 'btn', href: '/gallery' }, 'View gallery')),
    h('div', { class: 'home-bar' }, caption));

  // ---- geometry: boxes in the hero's own coordinates ----
  const rectIn = el => { const a = el.getBoundingClientRect(), b = hero.getBoundingClientRect(); return { left: a.left - b.left, top: a.top - b.top, width: a.width, height: a.height }; };
  // Where the enlarged photo goes: the right side on wide screens (the text is on the left), the upper half on phones.
  function target(p) {
    const w0 = hero.clientWidth, h0 = hero.clientHeight;
    const area = w0 >= 900 ? { x: w0 * 0.4, y: h0 * 0.13, w: w0 * 0.56, h: h0 * 0.76 } : { x: w0 * 0.06, y: h0 * 0.12, w: w0 * 0.88, h: h0 * 0.48 };
    const ratio = p.width / p.height;
    let w = area.w, ht = w / ratio;
    if (ht > area.h) { ht = area.h; w = ht * ratio; }
    return { left: area.x + (area.w - w) / 2, top: area.y + (area.h - ht) / 2, width: w, height: ht };
  }
  const place = (el, b) => Object.assign(el.style, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' });
  // The transform that makes an element placed at `to` look as if it were at `from`.
  const lookLike = (from, to) => `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
  const visible = t => { const r = rectIn(t); return r.top >= 0 && r.left >= 0 && r.top + r.height <= hero.clientHeight && r.left + r.width <= hero.clientWidth; };

  // ---- the enlarged photo ----
  let cur = null, timer = 0, paused = false, bag = [], busy = false;
  function dismiss(c) {
    const { fig, tile, box } = c;
    fig.classList.remove('up');
    if (!tile.isConnected) fig.style.opacity = '0';
    else fig.style.transform = lookLike(rectIn(tile), box); // shrinks back into its place, dimming as it goes
    setTimeout(() => { fig.remove(); tile.classList.remove('lifted'); }, moveMs());
  }
  async function spotlight(tile) {
    if (busy || (cur && cur.tile === tile)) return;
    busy = true;
    const p = tile.photo, box = target(p);
    const img = photoImg(p, { sizes: Math.ceil(box.width) + 'px', eager: true });
    await Promise.race([img.decode().catch(() => {}), new Promise(r => setTimeout(r, 4000))]); // ready before it moves
    busy = false;
    if (!ctx.alive()) return;
    const fig = h('figure', { class: 'spot', title: 'Open ' + p.title }, img);
    fig.addEventListener('click', () => { const i = pool.indexOf(p); openLightbox(i >= 0 ? pool : [p], Math.max(0, i), fig); });
    fig.addEventListener('mouseenter', () => { paused = true; });
    fig.addEventListener('mouseleave', () => { paused = false; });
    place(fig, box);
    fig.style.transform = lookLike(rectIn(tile), box); // starts exactly over its collage tile
    if (cur) dismiss(cur);
    layer.append(fig);
    void fig.offsetWidth; // start from the tile, then animate to the box
    fig.classList.add('up');
    fig.style.transform = ''; // grows into its place
    tile.classList.add('lifted');
    cur = { fig, tile, box, p };
    caption.textContent = [p.title, p.location, p.year].filter(Boolean).join(' · ');
  }
  // The next featured photo (random order, each once per round) that has a tile fully on screen.
  function next() {
    for (let tries = 0; tries < pool.length * 2 + 2; tries++) {
      if (!bag.length) bag = shuffle(pool);
      const p = bag.pop();
      if (cur && cur.p.id === p.id && pool.length > 1) continue;
      const options = tiles.filter(t => t.photo.id === p.id && visible(t));
      if (options.length) return options[Math.floor(Math.random() * options.length)];
    }
    return tiles.find(t => visible(t) && t !== (cur && cur.tile)) || null;
  }
  function schedule(ms = INTERVAL) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (paused || document.hidden) return schedule(1000);
      const t = next();
      if (t) spotlight(t);
      schedule();
    }, ms);
  }
  collage.addEventListener('click', e => { const t = e.target.closest('.tile'); if (t) { spotlight(t); schedule(); } });
  collage.style.pointerEvents = 'auto';
  const onResize = () => { if (cur) { cur.box = target(cur.p); place(cur.fig, cur.box); } if (columnsFor(window.innerWidth) !== collage.children.length) layout(); };
  window.addEventListener('resize', onResize);

  root.replaceChildren(hero);
  if (pool.length) schedule(1200);
  ctx.onLeave(() => { clearTimeout(timer); window.removeEventListener('resize', onResize); });
}
