// Entry point: routing, navigation, and wiring. No business logic lives here.
import { $, h, socialLinks } from './util.js';
import { state, init, onChange } from './store.js';
import { mountAssistant, openAssistant } from './assistant-ui.js';
import { A, setOpen } from './assistant-state.js';
import { renderWork, renderGalleries, setNavigate, closeLightbox } from './gallery.js';
import { renderGear } from './gear.js';
import { renderInquire } from './inquire.js';
import { renderStudio, studioBusy } from './studio.js';
import { FEATURES } from './features.js';

const VIEWS = { work: renderWork, galleries: renderGalleries, studio: renderStudio };
if (FEATURES.gearRates) VIEWS['gear-rates'] = renderGear;
if (FEATURES.inquire) VIEWS.inquire = renderInquire;
let cur = 'work', sig = '';
const view = () => $('#view');
const navigate = name => { if (location.hash === '#' + name) route(); else location.hash = name; };
setNavigate(navigate);

function paintChrome() {
  $('#brand').textContent = state.site.name;
  document.querySelectorAll('nav.main a').forEach(a => a.getAttribute('href') === '#' + cur ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const note = $('#db-note'); note.hidden = !state.dbNote; note.textContent = state.dbNote;
  $('#foot-note').textContent = state.usingSample.photos ? 'Photographs shown here are generated placeholders. The photographer replaces them in Studio.' : `© ${new Date().getFullYear()} ${state.site.name}. All photographs are copyrighted.`;
  const mail = $('#foot-mail'); mail.textContent = state.site.email;
  if (!FEATURES.inquire) { mail.hidden = !state.site.email; mail.href = state.site.email ? 'mailto:' + state.site.email : '#work'; }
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
  if (name === 'assistant' && FEATURES.assistant) { openAssistant(); history.replaceState(null, '', '#' + cur); return; }
  if (!VIEWS[name]) name = 'work';
  const changed = name !== cur; cur = name;
  if (changed || !view().firstChild) { window.scrollTo({ top: 0 }); }
  sig = signature(); paint();
  if (changed) { const v = view(); v.focus({ preventScroll: true }); }
}
const signature = () => JSON.stringify([state.site, state.series, state.photos.map(p => [p.id, p.title, p.lockCrop, p.aspectRatio, p.assetId, p.category, p.hero, p.tags, p.exif]), state.gear, state.role, state.usingSample, state.inquiries, cur === 'studio' ? state.plans.length : 0, state.dbReady, state.loaded]);

// Takes switched-off parts out of the page (see features.js); their files stay in the project.
function removeOffFeatures() {
  if (!FEATURES.gearRates) $('nav.main a[href="#gear-rates"]').remove();
  if (!FEATURES.inquire) $('nav.main a[href="#inquire"]').remove();
  if (!FEATURES.assistant) ['#nav-assistant', '#as-fab', '#as-scrim', '#assistant'].forEach(s => $(s).remove());
}

function boot() {
  removeOffFeatures();
  if (FEATURES.assistant) {
    mountAssistant($('#assistant'));
    $('#nav-assistant').addEventListener('click', () => setOpen(!A.open));
    $('#as-fab').addEventListener('click', () => setOpen(true));
    $('#as-scrim').addEventListener('click', () => setOpen(false));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && A.open && !document.body.classList.contains('lb-on') && !$('.modal-back') && window.innerWidth < 1180) setOpen(false); });
  }
  window.addEventListener('hashchange', route);
  onChange(() => {
    const s = signature(); if (s === sig) { paintChrome(); return; }
    const ae = document.activeElement, inForm = ae && view().contains(ae) && /INPUT|SELECT|TEXTAREA/.test(ae.tagName);
    if ((cur === 'inquire' && inForm) || (cur === 'studio' && (studioBusy() || inForm))) { paintChrome(); return; }
    sig = s; paint();
  });
  route(); init();
}

boot();
