// Public site entry: loads the site details, paints header and footer, and routes by address.
// Pages: /  (home slideshow), /gallery (albums), /gallery/<album> (one album),
// /gallery/categories, /gallery/categories/<category>, /stories, /stories/<story>,
// /awards, /about, /contact. Stories, Awards, About and Contact appear in the menu once they have content.
// Anything else: not found.
import { h, $, api, icon, iconSwap, shutter, platformIcon } from './util.js';
import { platformName, linkText } from './platforms.js';
import { renderHome } from './home.js';
import { renderGallery, renderCategories, renderAlbum, renderCategory } from './gallery.js';
import { renderAbout, renderContact } from './pages.js';
import { renderStories, renderStory, renderAwards } from './stories.js';
import { closeLightbox } from './lightbox.js';
import { renderMap } from './map.js';
import { rubberBand } from './motion.js';

const ROUTES = [
  [/^\/$/, renderHome, 'home'],
  [/^\/gallery\/?$/, renderGallery, 'gallery'],
  [/^\/gallery\/categories\/?$/, renderCategories, 'gallery'], // before the album route
  [/^\/gallery\/categories\/([a-z0-9-]+)\/?$/, renderCategory, 'gallery'],
  [/^\/gallery\/([a-z0-9-]+)\/?$/, renderAlbum, 'gallery'],
  [/^\/stories\/?$/, renderStories, 'stories'],
  [/^\/stories\/([a-z0-9-]+)\/?$/, renderStory, 'stories'],
  [/^\/map\/?$/, renderMap, 'map'],
  [/^\/awards\/?$/, renderAwards, 'awards'],
  [/^\/about\/?$/, renderAbout, 'about'],
  [/^\/contact\/?$/, renderContact, 'contact']
];
const NAV = [['/', 'Home', 'home'], ['/gallery', 'Gallery', 'gallery'], ['/stories', 'Stories', 'stories'], ['/map', 'Map', 'map'], ['/awards', 'Awards', 'awards'], ['/about', 'About', 'about'], ['/contact', 'Contact', 'contact']];
const DEFAULT_SITE = { name: 'A. Sungahid Photography', tagline: '', email: null, phone: null, location: null, links: [] };
const ctx = { site: DEFAULT_SITE, menu: { pages: [], stories: false, awards: false, map: false, admin: false }, setTitle, leave: [] };
let navId = 0;

function setTitle(page) { document.title = page ? `${page} · ${ctx.site.name}` : ctx.site.name; }

function paintChrome() {
  const s = ctx.site;
  $('#brand').textContent = s.name;
const m = ctx.menu, show = k => k === 'home' || k === 'gallery' || (k === 'stories' && m.stories) || (k === 'awards' && m.awards) || (k === 'map' && m.map) || m.pages.includes(k);
  $('#nav').replaceChildren(...NAV.filter(([, , k]) => show(k)).map(([href, label, k]) => h('a', { href, 'data-sec': k }, label)),
    m.admin ? h('a', { href: '/admin', class: 'nav-admin', title: 'Shown while the site is in development' }, 'Admin') : null);
  $('#foot').replaceChildren(
    h('p', {}, `© ${new Date().getFullYear()} ${s.name}. All photographs are copyrighted.`),
    h('div', { class: 'foot-links' }, socialLinks(s),
      h('a', { class: 'foot-admin', href: '/admin' }, 'Admin')));
}

// The site's links and email as icon links (each named for screen readers, e.g. "Instagram: @name").
function socialLinks(s, cls = 'social') {
  const links = [...(s.links || []).map(l => [platformIcon(l.platform), linkText(l) === platformName(l.platform) ? linkText(l) : `${platformName(l.platform)}: ${linkText(l)}`, l.url]),
    ['email', 'Email ' + (s.email || ''), s.email && 'mailto:' + s.email]].filter(([, , u]) => u);
  if (!links.length) return null;
  return h('div', { class: cls }, links.map(([ic, label, u]) =>
    h('a', { href: u, 'aria-label': label.trim(), title: label.trim(), ...(u.startsWith('http') ? { rel: 'noopener', target: '_blank' } : {}) }, icon(ic))));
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
  document.body.classList.toggle('is-over', !!hit && (hit[2] === 'home' || hit[2] === 'gallery'));
  document.querySelectorAll('.nav a').forEach(a => {
    if (hit && a.dataset.sec === hit[2]) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  if (!hit) return notFound(root);
  const [m, view] = hit; section = hit[2];
  root.setAttribute('aria-busy', 'true');
  // Show the shutter only if the page takes a moment, so quick pages do not flicker.
  const slow = setTimeout(() => { if (id === navId) root.replaceChildren(shutter()); }, 250);
  try {
    await view(root, { ...ctx, alive: () => id === navId, onLeave: f => ctx.leave.push(f) }, ...m.slice(1));
  } catch (e) {
    if (id !== navId) return;
    if (e.status === 404) notFound(root);
    else root.replaceChildren(h('section', { class: 'empty-page' }, h('h1', {}, 'Something went wrong'), h('p', {}, e.message || 'Please try again.')));
  } finally { clearTimeout(slow); if (id === navId) root.removeAttribute('aria-busy'); }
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

// The photographs are copyrighted: no "Save image" menu or dragging on photos.
// (Not a lock: the served copies are web-sized and watermarked for that.)
document.addEventListener('contextmenu', e => { if (e.target.closest('img')) e.preventDefault(); });
document.addEventListener('dragstart', e => { if (e.target.closest('img')) e.preventDefault(); });

// Past the top or end of a page the page stretches a little and springs back (not on the home page, which
// does not scroll, and not behind the viewer or the open phone menu).
rubberBand($('#main'), () => ['is-home', 'lb-on', 'menu-open'].some(c => document.body.classList.contains(c)));

// Phone menu: the button shows and hides the links.
const menuWord = h('span', { class: 'menu-word' }, 'Menu');
$('#menu-btn').replaceChildren(iconSwap('menu', 'close', 16), menuWord);
function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('#menu-btn').setAttribute('aria-expanded', String(open));
  menuWord.textContent = open ? 'Close' : 'Menu';
}
$('#menu-btn').addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { setMenu(false); $('#menu-btn').focus(); } });

async function boot() {
  const [s, menu] = await Promise.all([api('/api/site').catch(() => null), api('/api/menu').catch(() => null)]);
  if (s) ctx.site = { ...DEFAULT_SITE, ...s, links: s.links || [] };
  if (menu) ctx.menu = menu;
  paintChrome();
  route();
}
boot();
