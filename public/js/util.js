// Small shared helpers for the public site and the admin. No dependencies.

// Builds an element. attrs: plain attributes, `class`, `on<event>` handlers; null/false values are skipped.
// Children may be nodes, strings, numbers, arrays, or null (skipped). Text is always inserted as text, never HTML.
export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat(3)) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}
export const $ = (sel, root = document) => root.querySelector(sel);

// JSON fetch. Throws an Error with the server's message when the answer is not OK.
export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const opts = { method, headers: { Accept: 'application/json', ...headers }, credentials: 'same-origin' };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  const res = await fetch(path, opts);
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) { const e = new Error((data && data.error) || `Request failed (${res.status}).`); e.status = res.status; throw e; }
  return data;
}

// A responsive <img> for a photo from the API. Crop-locked photos get the "whole" class (never cropped).
export function photoImg(p, { sizes = '100vw', cls = '', alt, eager = false } = {}) {
  if (!p || !p.media) return h('span', { class: ('ph ' + cls).trim(), role: 'img', 'aria-label': alt ?? (p ? p.title : 'Photo') });
  const im = h('img', {
    src: p.media.src, srcset: p.media.srcset, sizes, alt: alt ?? (p.alt || p.title),
    class: (cls + (p.lockCrop ? ' whole' : '')).trim() || null,
    loading: eager ? 'eager' : 'lazy', decoding: 'async', width: p.width, height: p.height
  });
  return im;
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// "f/5.6 · 1/2000s · ISO 3200" from a photo's EXIF, or '' when none of them is known.
export function exposure(x = {}) {
  const ap = x.aperture != null && x.aperture !== '' ? (String(x.aperture).startsWith('f/') ? x.aperture : 'f/' + x.aperture) : '';
  const sh = x.shutter ? String(x.shutter).replace(/\s*s$/, '') + 's' : '';
  const iso = x.iso ? 'ISO ' + String(x.iso).replace(/^ISO\s*/i, '') : '';
  return [ap, sh, iso].filter(Boolean).join(' · ');
}

// ---- icons and the loading shutter (built as SVG elements, never from HTML strings) ----
const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs, ...kids) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
const ICONS = {
  instagram: () => [svgEl('rect', { x: 3, y: 3, width: 18, height: 18, rx: 5 }), svgEl('circle', { cx: 12, cy: 12, r: 4.2 }),
    svgEl('circle', { cx: 17.3, cy: 6.7, r: 1.1, fill: 'currentColor', stroke: 'none' })],
  facebook: () => [svgEl('path', { d: 'M13.5 21v-7.5h2.6l.4-3h-3V8.6c0-.9.3-1.5 1.5-1.5h1.6V4.4c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H8v3h2.4V21z', fill: 'currentColor', stroke: 'none' })],
  email: () => [svgEl('rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }), svgEl('path', { d: 'm3.5 6.5 8.5 6.5 8.5-6.5' })],
  phone: () => [svgEl('path', { d: 'M6.6 3.5h3l1.5 4-2 1.3a11 11 0 0 0 6.1 6.1l1.3-2 4 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2z' })]
};
// A small line icon; decorative, so the link or button around it must carry the name.
export function icon(name, size = 20) {
  return svgEl('svg', { class: 'icon', viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' }, ...ICONS[name]());
}

// The loading indicator: a camera's aperture blades turning. Announced as "Loading" to screen readers.
export function shutter(label = 'Loading') {
  const blades = [[14.31, 8, 20.05, 17.94], [9.69, 8, 21.17, 8], [7.38, 12, 13.12, 2.06], [9.69, 16, 3.95, 6.06], [14.31, 16, 2.83, 16], [16.62, 12, 10.88, 21.94]]
    .map(([x1, y1, x2, y2]) => svgEl('line', { x1, y1, x2, y2 }));
  return h('div', { class: 'shutter', role: 'status' },
    svgEl('svg', { viewBox: '0 0 24 24', width: 44, height: 44, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.2, 'stroke-linecap': 'round', 'aria-hidden': 'true', focusable: 'false' },
      svgEl('circle', { cx: 12, cy: 12, r: 10 }), ...blades),
    h('span', { class: 'shutter-label' }, label));
}
