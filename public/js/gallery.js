// Portfolio rendering: Work, Galleries, lightbox. Never crops a frame: every tile keeps
// the photo's own aspect ratio, and lockCrop frames stay uncropped even in the uniform grid.
import { h, $, ratioLabel, lsGet, lsSet, pad2, clamp } from './util.js';
import { state, photoSrc, getSeries, categories, photoCats } from './store.js';
import { drawArt } from './art.js';
import { hasCtx, toggleCtx, onAssistant } from './assistant-state.js';
import { FEATURES } from './features.js';

export const gstate = { cat: 'All', tag: '', series: '', layout: lsGet('pf.layout2', 'carousel'), exif: lsGet('pf.exif', false) };
let navigate = () => {};
export const setNavigate = f => { navigate = f; };

const frameNo = (p, i) => pad2(i + 1) + (p.lockCrop ? 'L' : 'A');

export function media(p, long = 640, alt) {
  const src = photoSrc(p), r = p.aspectRatio || 1.5;
  if (src) { const im = h('img', { src, alt: alt || p.title, loading: 'lazy', decoding: 'async' }); im.style.aspectRatio = String(r); return im; }
  const cv = h('canvas', { role: 'img', 'aria-label': alt || p.title }); drawArt(cv, p.art, r, long); cv.style.aspectRatio = String(r); return cv;
}

export const exifText = p => { const e = p.exif || {}; return [e.camera, e.lens, e.focal && e.focal + ' mm', e.aperture && 'f/' + e.aperture, e.shutter && e.shutter + ' s', e.iso && 'ISO ' + e.iso, e.wb].filter(Boolean).join(' · '); };

function attachBtn(p) {
  if (!FEATURES.assistant) return null;
  const b = h('button', { type: 'button', class: 'attach', 'aria-pressed': String(hasCtx(p.id)), title: 'Attach to the assistant as reference', 'aria-label': 'Attach ' + p.title + ' to the assistant', onclick: e => { e.stopPropagation(); toggleCtx(p.id); } }, hasCtx(p.id) ? '✓' : '+');
  b.dataset.pid = p.id; return b;
}
onAssistant(kind => {
  if (kind !== 'ctx' && kind !== 'form') return;
  document.querySelectorAll('.attach').forEach(b => { const on = hasCtx(b.dataset.pid); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '✓' : '+'; });
  const lb = $('#lb-attach'); if (lb && lb.dataset.pid) { const on = hasCtx(lb.dataset.pid); lb.setAttribute('aria-pressed', String(on)); lb.textContent = on ? 'Attached to assistant' : 'Attach to assistant'; }
});

function tile(p, list, i, uniform) {
  const fig = h('figure', { class: 'tile' + (p.lockCrop ? ' locked' : '') + (uniform ? ' uni' : '') });
  const btn = h('button', { type: 'button', class: 'tile-open', 'aria-label': `Open ${p.title}`, onclick: () => openLightbox(list, i) }, h('span', { class: 'mat' }, media(p, uniform ? 520 : 640)));
  fig.append(btn, attachBtn(p), h('figcaption', {}, h('span', { class: 'fn' }, '▸ ' + frameNo(p, i)), h('span', { class: 'ti' }, p.title), p.lockCrop ? h('span', { class: 'lock', title: 'Crop locked: shown uncropped everywhere' }, 'Crop locked') : null,
    gstate.exif ? h('span', { class: 'ex' }, exifText(p) || 'No metadata') : null));
  return fig;
}

// ---------- Work ----------
export function renderWork(root) {
  const photos = state.photos, hero = photos.find(p => p.hero) || photos.find(p => p.lockCrop) || photos[0];
  const frag = [];
  if (hero) {
    frag.push(h('section', { class: 'hero' }, h('div', { class: 'hero-text' }, h('p', { class: 'k' }, state.site.location), h('h1', {}, state.site.name), h('p', { class: 'lede' }, state.site.tagline),
      h('div', { class: 'cta' }, h('a', { class: 'btn', href: '#galleries' }, 'See the galleries'), FEATURES.inquire ? h('a', { class: 'btn-s', href: '#inquire' }, 'Book a shoot') : null)),
      h('figure', { class: 'hero-fig' }, h('button', { type: 'button', class: 'tile-open', 'aria-label': 'Open ' + hero.title, onclick: () => openLightbox(photos, photos.indexOf(hero)) }, media(hero, 1400)),
        h('figcaption', {}, h('span', { class: 'fn' }, '▸ 01L'), h('span', {}, hero.title + ', ' + (hero.location || '') + ', ' + hero.year), h('span', { class: 'ex' }, exifText(hero))))));
  }
  const nSample = state.usingSample.photos;
  frag.push(h('section', { class: 'series-list' }, h('div', { class: 'sec-h' }, h('h2', {}, 'Series'), h('p', { class: 'k' }, `${state.series.length} bodies of work · ${photos.length} frames${nSample ? ' · placeholder images' : ''}`)),
    state.series.map((s, si) => {
      const ps = photos.filter(p => p.series === s.id);
      return h('article', { class: 'series' }, h('div', { class: 'sr-meta' }, h('span', { class: 'sr-no' }, pad2(si + 1)), h('div', {}, h('h3', {}, s.title), h('p', { class: 'k' }, [s.category, s.year, `${ps.length} frames`].filter(Boolean).join(' · ')), h('p', {}, s.blurb), h('button', { type: 'button', class: 'link', onclick: () => { Object.assign(gstate, { cat: 'All', tag: '', series: s.id }); navigate('galleries'); } }, 'View series →'))),
        h('div', { class: 'strip' }, ps.slice(0, 4).map(p => h('button', { type: 'button', class: 'tile-open strip-i', 'aria-label': 'Open ' + p.title, onclick: () => openLightbox(photos, photos.indexOf(p)) }, media(p, 420)))));
    })));
  root.replaceChildren(...frag);
}

// ---------- Carousel ----------
function slide(p, list, i) {
  const f = h('figure', { class: 'slide' + (p.lockCrop ? ' locked' : '') });
  f.style.setProperty('--r', String(p.aspectRatio || 1.5));
  const s = getSeries(p.series);
  f.append(h('p', { class: 'slide-k' }, [s && s.title, p.location].filter(Boolean).join(' · ') || photoCats(p).join(' / ')),
    h('div', { class: 'mat-wrap' }, h('button', { type: 'button', class: 'tile-open', 'aria-label': `Open ${p.title}`, onclick: () => openLightbox(list, i) }, media(p, 900)), attachBtn(p)),
    h('figcaption', {}, h('span', { class: 'fn' }, '▸ ' + frameNo(p, i)), h('span', { class: 'ti' }, p.title), p.lockCrop ? h('span', { class: 'lock', title: 'Crop locked: shown uncropped everywhere' }, 'Crop locked') : null, gstate.exif ? h('span', { class: 'ex' }, exifText(p) || 'No metadata') : null));
  return f;
}

function carousel(list, label) {
  const track = h('div', { class: 'car-track', tabindex: '0', role: 'group', 'aria-roledescription': 'carousel', 'aria-label': label });
  const sL = h('span', { class: 'spacer', 'aria-hidden': 'true' }), sR = h('span', { class: 'spacer', 'aria-hidden': 'true' });
  const slides = list.map((p, i) => slide(p, list, i));
  track.append(sL, ...slides, sR);
  const count = h('span', { class: 'car-count' });
  const prev = h('button', { type: 'button', class: 'car-btn', 'aria-label': 'Previous photo in ' + label }, '‹'), next = h('button', { type: 'button', class: 'car-btn', 'aria-label': 'Next photo in ' + label }, '›');
  let idx = 0, raf = 0;
  const fit = () => {
    const w = track.clientWidth; if (!w || !slides.length) return;
    sL.style.flexBasis = Math.max(12, (w - slides[0].offsetWidth) / 2) + 'px'; sR.style.flexBasis = Math.max(12, (w - slides[slides.length - 1].offsetWidth) / 2) + 'px';
  };
  const upd = () => {
    const c = track.scrollLeft + track.clientWidth / 2; let best = 0, bd = 1e9;
    slides.forEach((el, i) => { const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - c); if (d < bd) { bd = d; best = i; } });
    idx = best; slides.forEach((el, i) => el.classList.toggle('is-active', i === idx));
    count.textContent = slides.length ? `${pad2(idx + 1)} / ${pad2(slides.length)}` : '';
    prev.disabled = idx <= 0; next.disabled = idx >= slides.length - 1;
  };
  const go = d => { const t = slides[clamp(idx + d, 0, slides.length - 1)]; if (t) track.scrollTo({ left: t.offsetLeft + t.offsetWidth / 2 - track.clientWidth / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  prev.onclick = () => go(-1); next.onclick = () => go(1);
  track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(upd); }, { passive: true });
  track.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { e.preventDefault(); go(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); } });
  // mouse drag; touch uses native scrolling
  let down = null, moved = false;
  track.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse' || e.target.closest('.attach')) return; down = { x: e.clientX, l: track.scrollLeft }; moved = false; });
  window.addEventListener('pointermove', e => { if (!down || !track.isConnected) return; const dx = e.clientX - down.x; if (Math.abs(dx) > 6) { moved = true; track.classList.add('drag'); } if (moved) track.scrollLeft = down.l - dx; });
  window.addEventListener('pointerup', () => { if (down) { down = null; track.classList.remove('drag'); setTimeout(() => { moved = false; }, 0); } });
  track.addEventListener('click', e => { if (moved) { e.preventDefault(); e.stopPropagation(); } }, true);
  if (window.ResizeObserver) new ResizeObserver(() => { fit(); upd(); }).observe(track);
  requestAnimationFrame(() => { fit(); track.scrollLeft = 0; upd(); });
  return h('div', { class: 'car' }, track, h('div', { class: 'car-bar' }, prev, count, next));
}


// ---------- Category panels: the entry view, one tall panel per category ----------
function panels(all, setCat) {
  const cats = categories(), track = h('div', { class: 'pn-track', tabindex: '0', role: 'group', 'aria-roledescription': 'carousel', 'aria-label': 'Gallery categories' });
  cats.forEach(c => {
    const ps = all.filter(p => photoCats(p).includes(c)), lead = ps.find(p => !p.lockCrop) || ps[0];
    track.append(h('button', { type: 'button', class: 'pn', onclick: () => setCat(c), 'aria-label': `${c}, ${ps.length} photograph${ps.length === 1 ? '' : 's'}` },
      h('span', { class: 'pn-bg' + (lead && lead.lockCrop ? ' contain' : ''), 'aria-hidden': 'true' }, lead ? media(lead, 900, '') : null),
      h('span', { class: 'pn-txt' }, h('span', { class: 'pn-n' }, `${ps.length} photograph${ps.length === 1 ? '' : 's'}`), h('span', { class: 'pn-t' }, c))));
  });
  const prev = h('button', { type: 'button', class: 'car-btn', 'aria-label': 'Previous categories' }, '‹'), next = h('button', { type: 'button', class: 'car-btn', 'aria-label': 'Next categories' }, '›');
  const step = d => track.scrollBy({ left: d * (track.querySelector('.pn') ? track.querySelector('.pn').offsetWidth : 300), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  const upd = () => { prev.disabled = track.scrollLeft < 4; next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4; };
  prev.onclick = () => step(-1); next.onclick = () => step(1);
  track.addEventListener('scroll', () => requestAnimationFrame(upd), { passive: true });
  track.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } });
  requestAnimationFrame(upd);
  return h('section', { class: 'pn-wrap' }, track, h('div', { class: 'pn-nav' }, prev, next));
}

// ---------- Galleries ----------
export function renderGalleries(root) {
  const cats = ['All', ...categories()], all = state.photos;
  if (gstate.series && !getSeries(gstate.series)) gstate.series = '';
  if (!cats.includes(gstate.cat)) gstate.cat = 'All';
  const base = all.filter(p => (gstate.cat === 'All' || photoCats(p).includes(gstate.cat)) && (!gstate.series || p.series === gstate.series));
  const tagCount = {}; base.forEach(p => (p.tags || []).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1; }));
  const tags = Object.entries(tagCount).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 14).map(x => x[0]);
  if (gstate.tag && !all.some(p => (p.tags || []).includes(gstate.tag))) gstate.tag = '';
  const list = base.filter(p => !gstate.tag || (p.tags || []).includes(gstate.tag));
  const rerender = () => { renderGalleries(root); };
  const setCat = c => { gstate.cat = c; gstate.tag = ''; rerender(); window.scrollTo({ top: 0 }); };
  if (gstate.layout === 'carousel' && gstate.cat === 'All' && !gstate.series && !gstate.tag) {
    root.replaceChildren(panels(all, setCat), h('div', { class: 'pn-foot' }, h('p', { class: 'note' }, `${all.length} photographs in ${categories().length} categories. Choose one to open it.`), h('div', { class: 'seg', role: 'group', 'aria-label': 'Layout' }, [['carousel', 'Categories'], ['natural', 'All frames'], ['grid', 'Grid']].map(([m, l]) => h('button', { type: 'button', 'aria-pressed': String(gstate.layout === m), onclick: () => { gstate.layout = m; lsSet('pf.layout2', m); rerender(); } }, l)))));
    return;
  }
  const chipBtn = (label, on, fn) => h('button', { type: 'button', class: 'tag' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: fn }, label);
  // banner: a dimmed photo from the category, with its name set large
  const lead = list.find(p => !p.lockCrop) || list[0] || all[0];
  const hero = h('section', { class: 'g-hero' }, lead ? h('div', { class: 'g-bg', 'aria-hidden': 'true' }, media(lead, 900, '')) : null,
    h('div', { class: 'g-title' }, h('h1', {}, gstate.cat === 'All' ? 'Galleries' : gstate.cat), h('p', { class: 'k' }, `${list.length} frame${list.length === 1 ? '' : 's'}${gstate.series ? ' · ' + getSeries(gstate.series).title : ''}`),
      gstate.cat !== 'All' ? h('button', { type: 'button', class: 'outline', onclick: () => setCat('All') }, 'All galleries') : null));
  const tabs = h('div', { class: 'cat-tabs', role: 'tablist', 'aria-label': 'Gallery categories' }, cats.map(c => h('button', { type: 'button', role: 'tab', 'aria-selected': String(gstate.cat === c), onclick: () => setCat(c) }, c === 'All' ? 'All' : c, h('i', {}, c === 'All' ? all.length : all.filter(p => photoCats(p).includes(c)).length))));
  const seriesSel = h('select', { id: 'g-series', 'aria-label': 'Series', onchange: e => { gstate.series = e.target.value; rerender(); } }, h('option', { value: '' }, 'All series'), state.series.map(s => h('option', { value: s.id, selected: gstate.series === s.id }, s.title)));
  const LAY = [['carousel', 'Carousel', 'One row per category, swipe or use arrows'], ['natural', 'Natural', 'Every frame at its own ratio'], ['grid', 'Grid', 'Even tiles; crop-locked frames stay uncropped']];
  const tools = h('div', { class: 'tools' }, seriesSel,
    h('label', { class: 'tgl' }, h('input', { type: 'checkbox', id: 'g-exif', checked: gstate.exif ? true : null, onchange: e => { gstate.exif = e.target.checked; lsSet('pf.exif', gstate.exif); rerender(); } }), 'Show EXIF'),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Layout' }, LAY.map(([m, l, t]) => h('button', { type: 'button', 'aria-pressed': String(gstate.layout === m), title: t, onclick: () => { gstate.layout = m; lsSet('pf.layout2', m); rerender(); } }, l))));
  let body;
  if (!list.length) body = h('p', { class: 'empty' }, 'No frames match these filters.');
  else if (gstate.layout === 'carousel') {
    const groups = gstate.cat === 'All' ? categories().map(c => [c, list.filter(p => photoCats(p).includes(c))]).filter(g => g[1].length) : [[gstate.cat, list]];
    body = h('div', { class: 'car-wrap' }, groups.map(([c, ps]) => h('section', { class: 'car-sec' }, gstate.cat === 'All' ? h('header', { class: 'car-h' }, h('h2', {}, c), h('span', { class: 'k' }, `${ps.length} frames`), h('button', { type: 'button', class: 'link', onclick: () => setCat(c) }, 'Open category →')) : null, carousel(ps, c + ' gallery'))));
  } else body = h('div', { class: 'grid ' + (gstate.layout === 'grid' ? 'is-uniform' : 'is-natural') }, list.map((p, i) => tile(p, list, i, gstate.layout === 'grid')));
  root.replaceChildren(hero, tabs, h('div', { class: 'filters' }, h('div', { class: 'tags small', role: 'group', 'aria-label': 'Tags' }, tags.map(t => chipBtn('#' + t, gstate.tag === t, () => { gstate.tag = gstate.tag === t ? '' : t; rerender(); }))), tools), body);
}

// ---------- Lightbox ----------
let lb = null, lbList = [], lbIdx = 0, lbExif = lsGet('pf.lbexif', false), lastFocus = null;
export function openLightbox(list, idx) {
  lbList = list; lbIdx = idx; lastFocus = document.activeElement;
  if (!lb) {
    lb = h('div', { id: 'lb', class: 'lb', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo viewer' },
      h('div', { class: 'lb-top' }, h('span', { class: 'fn', id: 'lb-count' }), h('div', { class: 'lb-tools' },
        h('button', { type: 'button', id: 'lb-exif', class: 'btn-s', onclick: () => { lbExif = !lbExif; lsSet('pf.lbexif', lbExif); lbPaint(); } }, 'EXIF'),
        FEATURES.assistant ? h('button', { type: 'button', id: 'lb-attach', class: 'btn-s', onclick: e => { toggleCtx(e.currentTarget.dataset.pid); } }, 'Attach to assistant') : null,
        h('button', { type: 'button', class: 'btn-s', id: 'lb-close', onclick: closeLightbox, 'aria-label': 'Close viewer' }, 'Close'))),
      h('div', { class: 'lb-stage', id: 'lb-stage' }),
      h('button', { type: 'button', class: 'lb-nav prev', 'aria-label': 'Previous photo', onclick: () => lbGo(-1) }, '‹'), h('button', { type: 'button', class: 'lb-nav next', 'aria-label': 'Next photo', onclick: () => lbGo(1) }, '›'),
      h('div', { class: 'lb-cap', id: 'lb-cap' }));
    document.body.append(lb);
    let x0 = null; lb.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) lbGo(dx < 0 ? 1 : -1); x0 = null; });
    document.addEventListener('keydown', e => {
      if (!lb.classList.contains('on')) return;
      if (e.key === 'Escape') closeLightbox(); else if (e.key === 'ArrowRight') lbGo(1); else if (e.key === 'ArrowLeft') lbGo(-1); else if (e.key === 'e' || e.key === 'i') { lbExif = !lbExif; lsSet('pf.lbexif', lbExif); lbPaint(); }
      else if (e.key === 'Tab') { const f = [...lb.querySelectorAll('button')].filter(b => !b.disabled); if (!f.length) return; const first = f[0], last = f[f.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } }
    });
  }
  lb.classList.add('on'); document.body.classList.add('lb-on'); lbPaint(); $('#lb-close').focus();
}
export function closeLightbox() { if (!lb) return; lb.classList.remove('on'); document.body.classList.remove('lb-on'); if (lastFocus && lastFocus.focus) lastFocus.focus(); }
function lbGo(d) { lbIdx = (lbIdx + d + lbList.length) % lbList.length; lbPaint(); }
function lbPaint() {
  const p = lbList[lbIdx]; if (!p) return;
  const m = media(p, 1600); m.classList.add('lb-media');
  $('#lb-stage').replaceChildren(m);
  $('#lb-count').textContent = `▸ ${pad2(lbIdx + 1)} / ${pad2(lbList.length)}`;
  const at = $('#lb-attach');
  if (at) { at.dataset.pid = p.id; const on = hasCtx(p.id); at.setAttribute('aria-pressed', String(on)); at.textContent = on ? 'Attached to assistant' : 'Attach to assistant'; }
  const ex = $('#lb-exif'); ex.setAttribute('aria-pressed', String(lbExif));
  const s = getSeries(p.series), e = p.exif || {};
  $('#lb-cap').replaceChildren(h('div', {}, h('h2', {}, p.title), h('p', { class: 'k' }, [photoCats(p).join(' / '), s && s.title, p.location, p.year].filter(Boolean).join(' · '), ' · ', ratioLabel(p.aspectRatio || 1.5), p.lockCrop ? ' · crop locked' : '')),
    lbExif ? h('dl', { class: 'exif' }, [['Camera', e.camera], ['Lens', e.lens], ['Focal length', e.focal && e.focal + ' mm'], ['Aperture', e.aperture && 'f/' + e.aperture], ['Shutter', e.shutter && e.shutter + ' s'], ['ISO', e.iso], ['White balance', e.wb], ['Lighting', e.flash]].filter(r => r[1]).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))])) : null);
}
