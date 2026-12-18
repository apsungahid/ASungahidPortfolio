// Small shared helpers: DOM builder, storage, clipboard, file export.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat(2)) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = (p = 'x') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
export const pad2 = n => String(n).padStart(2, '0');

export function lsGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }
export function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage may be unavailable */ } }

export function ratioLabel(r) {
  const c = [[3, 2], [2, 3], [4, 3], [3, 4], [5, 4], [4, 5], [1, 1], [16, 9], [9, 16], [7, 5], [5, 7], [21, 9]];
  let best = '', bd = 1e9;
  for (const [a, b] of c) { const d = Math.abs(a / b - r); if (d < bd) { bd = d; best = a + ':' + b; } }
  return bd < 0.02 ? best : r.toFixed(2) + ':1';
}

export function money(n, cur = '$') { return cur + Math.round(n).toLocaleString('en-US'); }
export function today() { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
export function addDaysISO(iso, n) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
export function daysUntil(iso) { return Math.round((new Date(iso + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5); }
export function longDate(iso) { if (!iso) return 'date to be confirmed'; return new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); }

let toastTimer;
export function toast(msg) {
  let t = $('#toast');
  if (!t) return;
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600);
}

export async function copyText(text, quiet) {
  try { await navigator.clipboard.writeText(text); if (!quiet) toast('Copied to clipboard'); return true; } catch { /* fall through */ }
  try {
    const ta = h('textarea'); Object.assign(ta.style, { position: 'fixed', opacity: '0', top: '0' }); ta.value = text; document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); if (ok && !quiet) toast('Copied to clipboard'); return ok;
  } catch { return false; }
}

const caps = {};
export function cap(name) {
  if (!caps[name]) caps[name] = (window.claude && window.claude.use ? window.claude.use(name) : Promise.resolve(null)).catch(() => null);
  return caps[name];
}

// Downloads text as a file through a Blob and a temporary link.
export function saveFile(filename, text) {
  const type = /\.json$/i.test(filename) ? 'application/json' : /\.md$/i.test(filename) ? 'text/markdown' : 'text/plain';
  try {
    const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
    const a = h('a', { href: url, download: filename }); a.hidden = true;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Saved ' + filename); return true;
  } catch { toast('Could not download the file'); return false; }
}

export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function socialLinks(site, cls = 'soc') {
  const s = site.social || {}, items = [['Instagram', s.instagram], ['Facebook page', s.facebook], ['Facebook', s.facebookShare]].filter(([, u]) => typeof u === 'string' && u.startsWith('https://'));
  return h('span', { class: cls }, items.map(([l, u]) => h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, l)));
}
