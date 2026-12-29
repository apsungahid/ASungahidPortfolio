// Full-screen photo viewer: previous / next, arrow keys, swipe, Escape to close. Photos are never cropped here.
// It opens by growing the photo out of its tile (a fade with reduce motion on), and has a bigger view: the photo
// fills the screen without its words. Stepping between photos is used a lot, so it does not animate; the photos
// on either side are fetched ahead instead.
import { h, photoImg, exposure, shutter, iconSwap, reducedMotion } from './util.js';
import { growFrom, stageFocus } from './motion.js';

let box = null, list = [], idx = 0, opener = null, touchX = null, ghost = null, openTimer = 0;

function build() {
  box = h('div', { class: 'lb', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo viewer', hidden: true },
    h('div', { class: 'lb-stage' }),
    h('button', { type: 'button', class: 'lb-btn lb-prev', 'aria-label': 'Previous photo', onclick: () => go(-1) }, '‹'),
    h('button', { type: 'button', class: 'lb-btn lb-next', 'aria-label': 'Next photo', onclick: () => go(1) }, '›'),
    h('button', { type: 'button', class: 'lb-close', 'aria-label': 'Close viewer', onclick: closeLightbox }, '×'),
    h('button', { type: 'button', class: 'lb-big', 'aria-expanded': 'false', onclick: () => setBig(!box.classList.contains('big')) }, iconSwap('expand', 'shrink')),
    h('div', { class: 'lb-cap' }));
  setBig(false);
  box.addEventListener('click', e => { if (e.target === box || e.target.classList.contains('lb-stage')) closeLightbox();
    else if (e.target.classList.contains('lb-img')) setBig(!box.classList.contains('big')); });
  box.addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', e => { if (touchX == null) return; const dx = e.changedTouches[0].clientX - touchX; touchX = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); });
  document.addEventListener('keydown', e => {
    if (box.hidden) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Tab') { // keep focus inside the viewer
      const f = [...box.querySelectorAll('button:not([hidden])')]; const i = f.indexOf(document.activeElement);
      e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  });
  document.body.append(box);
}

// The bigger view on or off. The photo grows or shrinks between the two sizes.
function setBig(on) {
  if (ghost) endOpening();
  const img = box.querySelector('.lb-img'), from = img && !box.hidden ? img.getBoundingClientRect() : null;
  box.classList.toggle('big', on);
  const b = box.querySelector('.lb-big');
  b.setAttribute('aria-expanded', String(on)); b.title = on ? 'Smaller view' : 'Bigger view'; b.setAttribute('aria-label', b.title);
  if (from && from.width && !reducedMotion()) growFrom(img, from, img.getBoundingClientRect(), 240);
}

// Grows a copy of the tile's picture (already loaded) to where the photo will be, while the large one loads.
function grow(from) {
  const src = from && (from.matches?.('img') ? from : from.querySelector?.('img')), p = list[idx];
  if (reducedMotion() || !src || !src.naturalWidth) return;
  const a = src.getBoundingClientRect(), stage = box.querySelector('.lb-stage'), s = stage.getBoundingClientRect(), css = getComputedStyle(stage);
  if (!a.width || Math.abs(a.width / a.height / (p.width / p.height) - 1) > .05) return; // a cropped thumbnail would stretch: fade instead
  const pad = k => parseFloat(css['padding' + k]);
  const areaW = s.width - pad('Left') - pad('Right'), areaH = s.height - pad('Top') - pad('Bottom');
  const k = Math.min(areaW / p.width, Math.min(areaH, window.innerHeight - 140) / p.height), w = p.width * k, ht = p.height * k;
  const to = { left: s.left + pad('Left') + (areaW - w) / 2, top: s.top + pad('Top') + (areaH - ht) / 2, width: w, height: ht };
  const g = ghost = h('img', { class: 'lb-grow', src: src.currentSrc || src.src, alt: '' });
  Object.assign(g.style, { left: to.left + 'px', top: to.top + 'px', width: w + 'px', height: ht + 'px' });
  box.classList.add('growing'); box.append(g);
  const big = box.querySelector('.lb-img');
  const ready = big.complete ? Promise.resolve() : new Promise(r => { big.addEventListener('load', r); big.addEventListener('error', r); });
  const grown = Promise.race([growFrom(g, a, to).finished.catch(() => {}), new Promise(r => setTimeout(r, 600))]); // never waits on a stalled animation
  Promise.all([grown, ready]).then(() => { if (ghost === g) dropGhost(); });
}
function dropGhost() { if (ghost) { ghost.remove(); ghost = null; } box.classList.remove('growing'); }
function endOpening() { clearTimeout(openTimer); dropGhost(); box.classList.remove('opening'); }

function paint() {
  const p = list[idx];
  const img = photoImg(p, { sizes: '100vw', eager: true, cls: 'lb-img' }), wait = shutter();
  box.querySelector('.lb-stage').replaceChildren(img);
  const slow = setTimeout(() => box.querySelector('.lb-stage').prepend(wait), 250); // only when it takes a moment
  const done = () => { clearTimeout(slow); wait.remove(); };
  if (img.tagName !== 'IMG' || img.complete) done(); else { img.addEventListener('load', done); img.addEventListener('error', done); }
  box.querySelector('.lb-cap').replaceChildren(...[h('b', {}, p.title), p.caption ? h('span', {}, p.caption) : null,
    h('span', { class: 'lb-meta' }, [exposure(p.exif), p.location, p.year, list.length > 1 ? `${idx + 1} / ${list.length}` : ''].filter(Boolean).join(' · '))].filter(Boolean));
  box.querySelector('.lb-prev').hidden = box.querySelector('.lb-next').hidden = list.length < 2;
  // The photos on either side, so the next step feels instant.
  const ahead = () => { if (!box.hidden && list[idx] === p) for (const d of [1, -1]) { const n = list[(idx + d + list.length) % list.length]; if (n !== p) photoImg(n, { sizes: '100vw', eager: true }); } };
  if (img.tagName === 'IMG' && !img.complete) img.addEventListener('load', ahead); else ahead();
}
function go(d) { endOpening(); idx = (idx + d + list.length) % list.length; paint(); }

export function openLightbox(photos, i, from) {
  if (!box) build();
  list = photos; idx = i; opener = from || document.activeElement;
  endOpening(); setBig(false);
  box.hidden = false; box.classList.add('opening'); document.body.classList.add('lb-on');
  paint(); grow(from);
  openTimer = setTimeout(() => box.classList.remove('opening'), 600);
  stageFocus(box.querySelector('.lb-close'), 420);
}
export function closeLightbox() {
  if (!box || box.hidden) return;
  endOpening(); setBig(false);
  box.hidden = true; document.body.classList.remove('lb-on');
  if (opener && opener.isConnected) opener.focus();
}
