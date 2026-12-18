// Entry point: routing, navigation, and wiring. No business logic lives here.
import { $, h, socialLinks } from './util.js';
import { state, init, onChange } from './store.js';
import { mountAssistant, openAssistant } from './assistant-ui.js';
import { A, setOpen, exportState, importState } from './assistant-state.js';
import { renderWork, renderGalleries, setNavigate, closeLightbox } from './gallery.js';
import { renderGear } from './gear.js';
import { renderInquire, inquiryDraft } from './inquire.js';
import { renderStudio, studioBusy } from './studio.js';

const VIEWS = { work: renderWork, galleries: renderGalleries, 'gear-rates': renderGear, inquire: renderInquire, studio: renderStudio };
let cur = 'work', sig = '';
const view = () => $('#view');
const navigate = name => { if (location.hash === '#' + name) route(); else location.hash = name; };
setNavigate(navigate);

function paintChrome() {
  $('#brand').textContent = state.site.name;
  document.querySelectorAll('nav.main a').forEach(a => a.getAttribute('href') === '#' + cur ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const note = $('#db-note'); note.hidden = !state.dbNote; note.textContent = state.dbNote;
  $('#foot-note').textContent = state.usingSample.photos ? 'Photographs shown here are generated placeholders. The photographer replaces them in Studio.' : `© ${new Date().getFullYear()} ${state.site.name}. All photographs are copyrighted.`;
  $('#foot-mail').textContent = state.site.email;
  $('#foot-soc').replaceChildren(socialLinks(state.site));
}
function paint() {
  paintChrome();
  if (!state.loaded) { view().replaceChildren(h('p', { class: 'note loading', role: 'status' }, 'Loading…')); return; }
  (VIEWS[cur] || renderWork)(view());
}

function route() {
  closeLightbox();
  let name = location.hash.slice(1);
  if (name === 'assistant') { openAssistant(); history.replaceState(null, '', '#' + cur); return; }
  if (!VIEWS[name]) name = 'work';
  const changed = name !== cur; cur = name;
  if (changed || !view().firstChild) { window.scrollTo({ top: 0 }); }
  sig = signature(); paint();
  if (changed) { const v = view(); v.focus({ preventScroll: true }); }
}
const signature = () => JSON.stringify([state.site, state.series, state.photos.map(p => [p.id, p.title, p.lockCrop, p.aspectRatio, p.assetId, p.category, p.hero, p.tags, p.exif]), state.gear, state.role, state.usingSample, state.inquiries, cur === 'studio' ? state.plans.length : 0, state.assets, state.dbReady, state.loaded]);

function boot() {
  mountAssistant($('#assistant'));
  $('#nav-assistant').addEventListener('click', () => setOpen(!A.open));
  $('#as-fab').addEventListener('click', () => setOpen(true));
  $('#as-scrim').addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && A.open && !document.body.classList.contains('lb-on') && !$('.modal-back') && window.innerWidth < 1180) setOpen(false); });
  window.addEventListener('hashchange', route);
  onChange(() => {
    const s = signature(); if (s === sig) { paintChrome(); return; }
    const ae = document.activeElement, inForm = ae && view().contains(ae) && /INPUT|SELECT|TEXTAREA/.test(ae.tagName);
    if ((cur === 'inquire' && inForm) || (cur === 'studio' && (studioBusy() || inForm))) { paintChrome(); return; }
    sig = s; paint();
  });
  route(); init();
}

const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ a: exportState(), q: inquiryDraft.v }));
function start(d) { if (d && d.a) importState(d.a); if (d && d.q) inquiryDraft.v = d.q; boot(); }
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
