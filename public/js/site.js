// Public site entry: loads the site details, paints header and footer, and routes by address.
// Pages: /  (home slideshow), /gallery (albums), /gallery/<album> (one album), /about, /contact
// (shown once saved in the admin). Anything else: not found.
import { h, $, api } from './util.js';
import { renderHome } from './home.js';
import { renderGallery, renderAlbum } from './gallery.js';
import { renderAbout, renderContact } from './pages.js';
import { closeLightbox } from './lightbox.js';

const ROUTES = [
  [/^\/$/, renderHome, 'home'],
  [/^\/gallery\/?$/, renderGallery, 'gallery'],
  [/^\/gallery\/([a-z0-9-]+)\/?$/, renderAlbum, 'gallery'],
  [/^\/about\/?$/, renderAbout, 'about'],
  [/^\/contact\/?$/, renderContact, 'contact']
];
const NAV = [['/', 'Home', 'home'], ['/gallery', 'Gallery', 'gallery'], ['/about', 'About', 'about'], ['/contact', 'Contact', 'contact']];
const DEFAULT_SITE = { name: 'Apsungahid Stories', tagline: '', email: null, phone: null, location: null, social: {} };
const ctx = { site: DEFAULT_SITE, pages: [], setTitle, leave: [] };
let navId = 0;

function setTitle(page) { document.title = page ? `${page} · ${ctx.site.name}` : ctx.site.name; }

function paintChrome() {
  const s = ctx.site;
  $('#brand').textContent = s.name;
  const saved = new Set(ctx.pages.map(p => p.slug)); // About and Contact appear once saved in the admin
  $('#nav').replaceChildren(...NAV.filter(([, , k]) => k === 'home' || k === 'gallery' || saved.has(k)).map(([href, label, k]) => h('a', { href, 'data-sec': k }, label)));
  const links = [['Instagram', s.social.instagram], ['Facebook', s.social.facebook]].filter(([, u]) => u);
  $('#foot').replaceChildren(
    h('p', {}, `© ${new Date().getFullYear()} ${s.name}. All photographs are copyrighted.`),
    h('div', { class: 'foot-links' }, links.map(([l, u]) => h('a', { href: u, rel: 'noopener', target: '_blank' }, l)),
      s.email ? h('a', { href: 'mailto:' + s.email }, s.email) : null));
}

function notFound(root) {
  setTitle('Page not found');
  root.replaceChildren(h('section', { class: 'empty-page' }, h('h1', {}, 'Page not found'),
    h('p', {}, 'That page does not exist, or it has moved.'), h('a', { class: 'btn', href: '/gallery' }, 'Go to the gallery')));
}

async function route() {
  const id = ++navId;
  closeLightbox();
  ctx.leave.splice(0).forEach(f => f());
  setMenu(false);
  const root = $('#main'), path = location.pathname;
  let section = '';
  const hit = ROUTES.map(([re, view, sec]) => [path.match(re), view, sec]).find(([m]) => m);
  document.body.classList.toggle('is-home', !!hit && hit[2] === 'home');
  document.querySelectorAll('.nav a').forEach(a => {
    if (hit && a.dataset.sec === hit[2]) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (!hit) return notFound(root);
  const [m, view] = hit; section = hit[2];
  root.setAttribute('aria-busy', 'true');
  try {
    await view(root, { ...ctx, alive: () => id === navId, onLeave: f => ctx.leave.push(f) }, ...m.slice(1));
  } catch (e) {
    if (id !== navId) return;
    if (e.status === 404) notFound(root);
    else root.replaceChildren(h('section', { class: 'empty-page' }, h('h1', {}, 'Something went wrong'), h('p', {}, e.message || 'Please try again.')));
  } finally { if (id === navId) root.removeAttribute('aria-busy'); }
  return section;
}

// Same-site links change the page without a full reload.
document.addEventListener('click', e => {
  const a = e.target.closest('a[href]');
  if (!a || a.target || a.hasAttribute('download') || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || /^\/(admin|api|media)(\/|$)/.test(u.pathname)) return;
  if (u.pathname === location.pathname && u.hash) return; // in-page anchor, e.g. "Skip to content"
  e.preventDefault();
  if (u.pathname + u.search !== location.pathname + location.search) history.pushState(null, '', u.pathname + u.search);
  window.scrollTo({ top: 0 });
  route().then(() => $('#main').focus({ preventScroll: true }));
});
window.addEventListener('popstate', route);

// Phone menu: the button shows and hides the links.
function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('#menu-btn').setAttribute('aria-expanded', String(open));
  $('#menu-btn').textContent = open ? 'Close' : 'Menu';
}
$('#menu-btn').addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { setMenu(false); $('#menu-btn').focus(); } });

async function boot() {
  const [s, pages] = await Promise.all([api('/api/site').catch(() => null), api('/api/pages').catch(() => [])]);
  if (s) ctx.site = { ...DEFAULT_SITE, ...s, social: s.social || {} };
  ctx.pages = pages;
  paintChrome();
  route();
}
boot();
