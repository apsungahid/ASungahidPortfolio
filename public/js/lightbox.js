// Full-screen photo viewer: previous / next, arrow keys, swipe, Escape to close. Photos are never cropped here.
import { h, photoImg, exposure, shutter } from './util.js';

let box = null, list = [], idx = 0, opener = null, touchX = null;

function build() {
  box = h('div', { class: 'lb', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo viewer', hidden: true },
    h('div', { class: 'lb-stage' }),
    h('button', { type: 'button', class: 'lb-btn lb-prev', 'aria-label': 'Previous photo', onclick: () => go(-1) }, '‹'),
    h('button', { type: 'button', class: 'lb-btn lb-next', 'aria-label': 'Next photo', onclick: () => go(1) }, '›'),
    h('button', { type: 'button', class: 'lb-close', 'aria-label': 'Close viewer', onclick: closeLightbox }, '×'),
    h('div', { class: 'lb-cap' }));
  box.addEventListener('click', e => { if (e.target === box || e.target.classList.contains('lb-stage')) closeLightbox(); });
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

function paint() {
  const p = list[idx];
  const img = photoImg(p, { sizes: '100vw', eager: true, cls: 'lb-img' }), wait = shutter();
  box.querySelector('.lb-stage').replaceChildren(wait, img);
  const done = () => wait.remove();
  if (img.tagName !== 'IMG' || img.complete) done(); else { img.addEventListener('load', done); img.addEventListener('error', done); }
  box.querySelector('.lb-cap').replaceChildren(...[h('b', {}, p.title), p.caption ? h('span', {}, p.caption) : null,
    h('span', { class: 'lb-meta' }, [exposure(p.exif), p.location, p.year, list.length > 1 ? `${idx + 1} / ${list.length}` : ''].filter(Boolean).join(' · '))].filter(Boolean));
  box.querySelector('.lb-prev').hidden = box.querySelector('.lb-next').hidden = list.length < 2;
}
function go(d) { idx = (idx + d + list.length) % list.length; paint(); }

export function openLightbox(photos, i, from) {
  if (!box) build();
  list = photos; idx = i; opener = from || document.activeElement;
  paint(); box.hidden = false; document.body.classList.add('lb-on');
  box.querySelector('.lb-close').focus();
}
export function closeLightbox() {
  if (!box || box.hidden) return;
  box.hidden = true; document.body.classList.remove('lb-on');
  if (opener && opener.isConnected) opener.focus();
}
