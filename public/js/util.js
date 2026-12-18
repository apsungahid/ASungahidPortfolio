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
