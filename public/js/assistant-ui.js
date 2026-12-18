// Assistant drawer: mode tabs, input forms, live output, save and export.
// Reads portfolio data only through the store; never touches gallery rendering.
import { h, $, debounce, copyText, saveFile, toast, slug, today, ratioLabel } from './util.js';
import { state, onChange, getPhoto, savePlan, deletePlan, localPlans, importLocalPlans } from './store.js';
import { A, onAssistant, setOpen, setMode, setInput, setInputs, toggleCtx, clearCtx } from './assistant-state.js';
import * as E from './engine.js';

const MODES = [
  { id: 'plan', tab: 'Plan', full: 'Shoot and lighting planner', blurb: 'Call sheet, two-light diagram, gobo notes and camera settings.' },
  { id: 'gear', tab: 'Gear', full: 'Gear and crop check', blurb: 'Body and lens pairing, teleconverter and stabilisation caveats, clipping risk.' },
  { id: 'cull', tab: 'Caption', full: 'Culling and captioning', blurb: 'Alt text, captions and series notes for the photos you attach.' },
  { id: 'quote', tab: 'Quote', full: 'Client and quote helper', blurb: 'Scope, price and follow-up emails from an enquiry.' }
];
const opts = o => Object.entries(o);
const siteNow = () => ({ ...state.site, _series: state.series });

function fieldSpecs(mode) {
  if (mode === 'plan') return [
    { k: 'type', label: 'Shoot type', type: 'select', options: opts(E.TYPES) },
    { k: 'date', label: 'Date', type: 'date' },
    { k: 'call', label: 'Call time', type: 'time' },
    { k: 'location', label: 'Location', type: 'text', ph: 'Studio, venue or field site' },
    { k: 'brief', label: 'Brief', type: 'textarea', ph: 'Subject, mood, deliverables' },
    { k: 'setup', label: 'Lighting', type: 'select', options: [['flash', 'Studio flash'], ['mixed', 'Flash with ambient'], ['natural', 'Natural light only']], show: i => i.type !== 'wildlife' },
    { k: 'light', label: 'Ambient light', type: 'select', options: opts(Object.fromEntries(Object.entries(E.LIGHTS).map(([k, v]) => [k, v.label]))) },
    { k: 'action', label: 'Subject action', type: 'select', options: [['perched', 'Perched or resting'], ['walking', 'Walking or grazing'], ['flight', 'In flight'], ['fast', 'Fast flight or strike']], show: i => i.type === 'wildlife' },
    { k: 'focal', label: 'Focal length (mm)', type: 'number', min: 8, max: 1200, step: 1 },
    { k: 'aperture', label: 'Aperture override (f/)', type: 'number', min: 1, max: 32, step: 0.1, ph: 'Auto' },
    { k: 'scheme', label: 'Lighting scheme', type: 'select', options: [['auto', 'Automatic for this shoot'], ...E.SCHEME_OPTIONS], show: i => i.type !== 'wildlife' },
    { k: 'gobo', label: 'Gobo', type: 'select', options: E.GOBO_OPTIONS, show: i => i.type !== 'wildlife' },
    { k: 'crew', label: 'Crew', type: 'text' }
  ];
  if (mode === 'gear') {
    const g = kind => state.gear.filter(x => x.kind === kind);
    return [
      { k: 'body', label: 'Camera body', type: 'select', options: g('body').map(x => [x.id, `${x.name} (${x.mount}, ${x.mp} MP)`]) },
      { k: 'lens', label: 'Lens', type: 'select', options: g('lens').map(x => [x.id, `${x.name} (${x.mount})`]) },
      { k: 'tc', label: 'Teleconverter', type: 'select', options: [['0', 'None'], ...g('tc').map(x => [x.id, x.name])] },
      { k: 'subject', label: 'Subject', type: 'select', options: opts(E.GEAR_SUBJECTS) },
      { k: 'light', label: 'Light', type: 'select', options: opts(E.GEAR_LIGHTS) },
      { k: 'crop', label: 'Planned crop, % of frame kept', type: 'number', min: 5, max: 100, step: 5 },
      { k: 'tripod', label: 'Shooting on a rigid tripod', type: 'checkbox' }
    ];
  }
  if (mode === 'cull') return [
    { k: 'tone', label: 'Caption tone', type: 'select', options: [['plain', 'Plain, for search'], ['editorial', 'Editorial, with a note'], ['technical', 'Technical, with settings']] },
    { k: 'keywords', label: 'Keywords per photo', type: 'number', min: 3, max: 15, step: 1 },
    { k: 'useLocation', label: 'Mention location', type: 'checkbox' }
  ];
  return [
    ...(state.role === 'admin' && state.inquiries.length ? [{ k: 'inquiryId', label: 'Load an enquiry', type: 'select', options: [['', 'Choose…'], ...state.inquiries.map(q => [q.id, `${q.name}, ${q.type}, ${q.date || 'no date'}`])] }] : []),
    { k: 'name', label: 'Client name', type: 'text' }, { k: 'email', label: 'Client email', type: 'email' },
    { k: 'date', label: 'Shoot date', type: 'date' },
    { k: 'type', label: 'Shoot type', type: 'select', options: state.site.rates.map(r => [r.key, r.label]) },
    { k: 'hours', label: 'Hours on location', type: 'number', min: 1, max: 24, step: 1 },
    { k: 'images', label: 'Edited images', type: 'number', min: 1, max: 400, step: 1 },
    { k: 'usage', label: 'Usage licence', type: 'select', options: state.site.usage.map(u => [u.key, u.label]) },
    { k: 'travel', label: 'Travel', type: 'select', options: state.site.travel.map(t => [t.key, t.label]) },
    { k: 'notes', label: 'Notes for the scope', type: 'textarea' }
  ];
}

function effective(mode) {
  const inp = E.withDefaults(mode, A.inputs[mode]);
  if (mode === 'gear') {
    if (!state.gear.some(g => g.id === inp.body)) inp.body = (state.gear.find(g => g.kind === 'body') || {}).id || '';
    if (!state.gear.some(g => g.id === inp.lens)) inp.lens = (state.gear.find(g => g.kind === 'lens') || {}).id || '';
  }
  if (mode === 'quote') { if (!state.site.rates.some(r => r.key === inp.type)) inp.type = state.site.rates[0].key; if (!state.site.usage.some(r => r.key === inp.usage)) inp.usage = state.site.usage[0].key; if (!state.site.travel.some(r => r.key === inp.travel)) inp.travel = state.site.travel[0].key; }
  return inp;
}

let root, formEl, outEl, ctxEl, actEl, tabsEl, savedEl, cur = null;

function buildField(mode, f, inp) {
  const id = `as-${mode}-${f.k}`, v = inp[f.k];
  const on = () => {
    let val = f.type === 'checkbox' ? el.checked : f.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value;
    if (mode === 'quote' && f.k === 'inquiryId') return loadInquiry(val);
    setInput(mode, f.k, val);
  };
  let el;
  if (f.type === 'select') el = h('select', { id, onchange: on }, f.options.map(([val, lab]) => h('option', { value: val, selected: String(v) === String(val) }, lab)));
  else if (f.type === 'textarea') el = h('textarea', { id, rows: 3, placeholder: f.ph || '', oninput: on }, '');
  else if (f.type === 'checkbox') { el = h('input', { id, type: 'checkbox', onchange: on }); el.checked = !!v; }
  else { el = h('input', { id, type: f.type, placeholder: f.ph || '', min: f.min, max: f.max, step: f.step, oninput: on }); }
  if (f.type === 'textarea' || (f.type !== 'select' && f.type !== 'checkbox')) el.value = v ?? '';
  const row = h('div', { class: 'f' + (f.type === 'checkbox' ? ' f-check' : ''), 'data-k': f.k }, f.type === 'checkbox' ? [el, h('label', { for: id }, f.label)] : [h('label', { for: id }, f.label), el]);
  return row;
}

function applyVisibility(mode) {
  const specs = fieldSpecs(mode), inp = effective(mode);
  specs.forEach(f => { const row = formEl.querySelector(`[data-k="${f.k}"]`); if (row) row.hidden = f.show ? !f.show(inp) : false; });
}

function buildForm() {
  const mode = A.mode, inp = effective(mode), m = MODES.find(x => x.id === mode);
  formEl.dataset.mode = mode;
  formEl.replaceChildren(h('p', { class: 'as-blurb' }, m.blurb), h('div', { class: 'as-fields' }, fieldSpecs(mode).map(f => buildField(mode, f, inp))));
  applyVisibility(mode);
}

export function quoteFromInquiry(q) {
  setInputs('quote', { inquiryId: q.id, name: q.name, email: q.email, date: q.date || '', type: q.type, hours: q.hours, images: q.images, usage: q.usage, travel: q.travel || 'local', notes: [q.location && 'Location: ' + q.location, q.message].filter(Boolean).join('. ') }, true);
  setMode('quote'); setOpen(true);
}
function loadInquiry(id) {
  const q = state.inquiries.find(x => x.id === id);
  if (!q) return setInputs('quote', { inquiryId: '' }, true);
  quoteFromInquiry(q);
}

// ---------- output ----------
const copyBtn = (text, label = 'Copy') => h('button', { type: 'button', class: 'btn-s', onclick: () => copyText(text) }, label);
const chip = (txt, kind) => h('span', { class: 'chip ' + (kind || '') }, txt);
function block(label, text) { return h('div', { class: 'copyrow' }, h('div', {}, h('span', { class: 'k' }, label), h('p', {}, text)), copyBtn(text)); }
function table(head, rows) { return h('div', { class: 'tbl' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', {}, c))))))); }

function outPlan() {
  const r = E.planShoot(effective('plan')), box = h('div', { class: 'as-out' });
  box.append(h('h3', {}, r.title), h('dl', { class: 'meta' }, ['date', 'call', 'location', 'crew', 'brief'].flatMap(k => [h('dt', {}, k), h('dd', {}, String(r.header[k]))])));
  box.append(h('h4', {}, 'Call sheet'), table(['Time', 'What', 'Who'], r.schedule.map(x => [x.time, x.item, x.who])));
  box.append(h('h4', {}, 'Shot list'), h('ol', { class: 'plain' }, r.shots.map(s => h('li', {}, s))));
  const dg = h('div', { class: 'diagram' }); dg.innerHTML = r.diagram;
  box.append(h('h4', {}, 'Lighting: ' + r.scheme.name), dg, h('ul', { class: 'lights' }, r.lights.map(l => h('li', {}, h('b', {}, `${l.id} ${l.role}. `), `${l.mod}. ${l.dist >= 99 ? 'Natural source' : l.dist + ' m'}, ${Math.abs(l.ang)}°${l.ang > 0 ? ' camera-left' : l.ang < 0 ? ' camera-right' : ' on axis'}. ${l.power}. ${l.note}`))));
  box.append(h('p', { class: 'note' }, h('b', {}, 'Gobo and shadows. '), r.goboNote));
  box.append(h('h4', {}, 'Camera settings'), table(['Setting', 'Value', 'Why'], r.settings.map(x => [x.param, h('b', {}, x.value), x.why])));
  if (r.warn.length) box.append(h('ul', { class: 'warns' }, r.warn.map(w => h('li', {}, w))));
  cur = { title: r.title, markdown: r.markdown, data: r.data }; return box;
}
function outGear() {
  const r = E.checkGear(effective('gear'), state.gear), box = h('div', { class: 'as-out' });
  if (r.incomplete) { box.append(h('p', { class: 'note' }, r.markdown)); cur = null; return box; }
  box.append(h('h3', {}, r.verdict), h('p', { class: 'sub' }, `${r.body.name} with ${r.lens.name}${r.tc ? ' and ' + r.tc.name : ''}`));
  const lab = { ok: 'OK', warn: 'Caution', fail: 'Problem', info: 'Note' };
  box.append(h('ul', { class: 'checks' }, r.checks.map(c => h('li', { class: 'ck ' + c.status }, chip(lab[c.status], c.status), h('div', {}, h('b', {}, c.title), h('p', {}, c.detail))))));
  cur = { title: `Gear check: ${r.body.name} + ${r.lens.name}`, markdown: r.markdown, data: r.data }; return box;
}
function outCull() {
  const photos = A.ctx.map(getPhoto).filter(Boolean), box = h('div', { class: 'as-out' });
  if (!photos.length) { box.append(h('p', { class: 'note' }, 'Attach photos with the + button on any gallery tile or in the lightbox, or add one from the list above. Captions are drafted from each photo’s own title, notes and EXIF, so edit the alt text to say what is visible.')); cur = null; return box; }
  const r = E.draftCaptions(photos, effective('cull'), siteNow());
  r.items.forEach(i => box.append(h('article', { class: 'cap' }, h('header', {}, h('h4', {}, i.title), chip(i.call, i.call === 'Keep' ? 'ok' : 'warn'), chip(`${i.ratio} ${i.orientation}`), i.lockCrop ? chip('crop locked') : null),
    block('Alt text', i.alt), block('Caption', i.caption), block('SEO title', i.seoTitle), block('Keywords', i.keywords.join(', ')), block('File name', i.filename),
    i.notes.map(n => h('p', { class: 'note' }, n)), i.flags.length ? h('ul', { class: 'warns' }, i.flags.map(f => h('li', {}, f))) : null)));
  box.append(h('h4', {}, 'Series notes'), r.seriesNotes.map(s => { const sr = state.series.find(x => x.id === s.series); return h('p', { class: 'note' }, h('b', {}, (sr ? sr.title : 'Unassigned') + '. '), s.note); }));
  cur = { title: `Captions for ${photos.length} photo${photos.length > 1 ? 's' : ''}`, markdown: r.markdown, data: r.data }; return box;
}
function outQuote() {
  const r = E.draftQuote(effective('quote'), state.site), cur$ = r.currency, box = h('div', { class: 'as-out' });
  box.append(h('h3', {}, `${cur$}${r.total.toLocaleString('en-US')}`), h('p', { class: 'sub' }, `Deposit ${cur$}${r.deposit.toLocaleString('en-US')}${r.deliver ? ' · delivery by ' + r.deliver : ''}${r.rush ? ' · short-notice surcharge applied' : ''}`));
  box.append(table(['Line', 'Amount'], [...r.lines.map(l => [l.label, cur$ + Math.round(l.amount).toLocaleString('en-US')]), [h('b', {}, 'Total'), h('b', {}, cur$ + r.total.toLocaleString('en-US'))]]));
  box.append(h('h4', {}, 'Scope draft'), h('pre', { class: 'scope' }, r.scope), copyBtn(r.scope, 'Copy scope'));
  box.append(h('h4', {}, 'Follow-up emails'), ...Object.entries(r.emails).map(([k, m]) => h('details', { class: 'mail' }, h('summary', {}, k[0].toUpperCase() + k.slice(1), h('span', {}, m.subject)), h('pre', {}, m.body), copyBtn(`Subject: ${m.subject}\n\n${m.body}`, 'Copy email'))));
  cur = { title: `Quote for ${effective('quote').name || 'client'}`, markdown: r.markdown, data: r.data }; return box;
}

const renderOutput = () => {
  const keepScroll = $('#as-scroll') ? $('#as-scroll').scrollTop : 0;
  outEl.replaceChildren({ plan: outPlan, gear: outGear, cull: outCull, quote: outQuote }[A.mode]());
  renderActions(); if ($('#as-scroll')) $('#as-scroll').scrollTop = keepScroll;
};
const renderOutputSoon = debounce(renderOutput, 140);

// ---------- context tray, actions, saved ----------
function renderCtx() {
  const photos = A.ctx.map(getPhoto).filter(Boolean), add = h('select', { id: 'as-add', 'aria-label': 'Attach a portfolio photo', onchange: e => { if (e.target.value) toggleCtx(e.target.value); } },
    h('option', { value: '' }, 'Attach a photo…'), state.photos.filter(p => !A.ctx.includes(p.id)).map(p => h('option', { value: p.id }, `${p.title} (${p.category})`)));
  ctxEl.replaceChildren(h('div', { class: 'ctx-h' }, h('span', { class: 'k' }, `Reference photos ${photos.length ? '(' + photos.length + ')' : ''}`), photos.length ? h('button', { type: 'button', class: 'btn-s', onclick: clearCtx }, 'Clear') : null),
    h('div', { class: 'ctx-chips' }, photos.map(p => h('span', { class: 'ref' }, p.title, h('button', { type: 'button', 'aria-label': 'Remove ' + p.title, onclick: () => toggleCtx(p.id) }, '×'))), add));
}

function references() { return A.ctx.map(getPhoto).filter(Boolean); }
function exportMd() {
  const refs = references(), tail = refs.length ? ['', '## Reference photos', '', ...refs.map(p => `- ${p.title} (${p.category}, ${ratioLabel(p.aspectRatio)}${p.lockCrop ? ', crop locked' : ''})${p.exif && p.exif.camera ? ': ' + p.exif.camera + ', ' + p.exif.lens + ', ' + p.exif.focal + ' mm f/' + p.exif.aperture + ' ' + p.exif.shutter + ' s ISO ' + p.exif.iso : ''}`)] : [];
  return cur.markdown + '\n' + tail.join('\n') + '\n';
}
function exportJson() {
  return JSON.stringify({ mode: A.mode, title: cur.title, createdAt: new Date().toISOString(), inputs: effective(A.mode), output: cur.data, references: references().map(p => ({ id: p.id, title: p.title, category: p.category, categories: p.categories || [p.category], aspectRatio: p.aspectRatio, lockCrop: !!p.lockCrop, exif: p.exif || null, notes: p.notes || '' })) }, null, 2);
}

const PROMPTS = {
  plan: 'You are a working photographer’s planning assistant. Read this shoot plan and list the five most likely problems or omissions (safety, light, permits, backups, timing), each in one sentence. Do not rewrite the plan.',
  gear: 'You are a camera technician. Read this gear check and add up to four practical tips for testing the pairing before the shoot. Do not contradict the findings.',
  cull: 'Rewrite the alt text and caption for each photo so they read naturally. Alt text must stay under 125 characters. Use only facts present in the text. Do not invent what the image shows. Return a plain list, one block per photo.',
  quote: 'Tighten the four follow-up emails so they are warm and brief. Keep every date, number and name exactly as given. Return the four emails, each with a Subject line.'
};
// Plain text a photographer can paste into any AI chat. No keys or network calls from the browser.
const asPrompt = () => `${PROMPTS[A.mode]}\n\n---\n${exportMd().slice(0, 12000)}`;

function renderActions() {
  const dis = !cur;
  actEl.replaceChildren(
    h('button', { type: 'button', class: 'btn', disabled: dis, onclick: async () => { try { await savePlan({ title: cur.title, mode: A.mode, inputs: effective(A.mode), markdown: exportMd(), data: cur.data, refs: A.ctx }); toast(state.role === 'admin' ? 'Saved to your plans' : 'Saved in this browser'); } catch (e) { toast((e && e.message) || 'Could not save. Try again.'); } } }, 'Save'),
    h('button', { type: 'button', class: 'btn-s', disabled: dis, onclick: () => copyText(exportMd()) }, 'Copy Markdown'),
    h('button', { type: 'button', class: 'btn-s', disabled: dis, onclick: () => saveFile(`${slug(cur.title) || 'plan'}.md`, exportMd()) }, 'Export .md'),
    h('button', { type: 'button', class: 'btn-s', disabled: dis, onclick: () => saveFile(`${slug(cur.title) || 'plan'}.json`, exportJson()) }, 'Export .json'),
    h('button', { type: 'button', class: 'btn-s', disabled: dis, title: 'Copies an instruction plus this output, ready to paste into an AI chat', onclick: () => copyText(asPrompt()) }, 'Copy as prompt'));
}

function openPlan(p) { A.ctx = (p.refs || []).filter(id => getPhoto(id)); setInputs(p.mode, p.inputs || {}, true); setMode(p.mode); }
function renderSaved() {
  const plans = state.plans, admin = state.role === 'admin', local = admin ? localPlans() : [];
  savedEl.replaceChildren(h('details', { open: local.length ? true : null }, h('summary', {}, `Saved plans (${plans.length})`),
    local.length ? h('div', { class: 'banner' }, h('p', {}, `${local.length} plan${local.length > 1 ? 's were' : ' was'} saved in this browser before you signed in.`),
      h('button', { type: 'button', class: 'btn-s', onclick: async () => { try { const n = await importLocalPlans(); toast(`Moved ${n} plan${n === 1 ? '' : 's'} to your account`); } catch (e) { toast((e && e.message) || 'Could not move the plans.'); } } }, 'Move to my account')) : null,
    plans.length ? h('ul', { class: 'saved' }, plans.map(p => h('li', {}, h('div', {}, h('b', {}, p.title), h('span', {}, `${(MODES.find(m => m.id === p.mode) || {}).tab || p.mode} · ${String(p.updatedAt || '').slice(0, 10)}${p.refs && p.refs.length ? ` · ${p.refs.length} reference photo${p.refs.length > 1 ? 's' : ''}` : ''}`)),
      h('button', { type: 'button', class: 'btn-s', onclick: () => openPlan(p) }, 'Open'),
      h('button', { type: 'button', class: 'btn-s', onclick: () => saveFile(`${slug(p.title) || 'plan'}.md`, p.markdown || '') }, '.md'),
      h('button', { type: 'button', class: 'btn-s', 'aria-label': 'Delete ' + p.title, onclick: async () => { try { await deletePlan(p.id); toast('Deleted'); } catch (e) { toast((e && e.message) || 'Could not delete.'); } } }, 'Delete')))) : h('p', { class: 'note' }, admin ? 'Plans you save are kept in your database and appear on every device you sign in from.' : 'Plans you save are kept in this browser only.')));
}
export { openPlan };

function renderTabs() {
  tabsEl.replaceChildren(...MODES.map(m => h('button', { type: 'button', role: 'tab', id: 'tab-' + m.id, 'aria-selected': String(A.mode === m.id), title: m.full, onclick: () => setMode(m.id) }, m.tab)));
  $('#as-title').textContent = MODES.find(m => m.id === A.mode).full;
}

function applyOpen() {
  document.body.classList.toggle('as-open', A.open); root.setAttribute('aria-hidden', String(!A.open));
  root.inert = !A.open;
  const nav = $('#nav-assistant'); if (nav) nav.setAttribute('aria-pressed', String(A.open));
}

let sig = '';
export function mountAssistant(el) {
  root = el;
  root.innerHTML = '';
  tabsEl = h('div', { class: 'as-tabs', role: 'tablist', 'aria-label': 'Assistant mode' });
  formEl = h('div', { class: 'as-form' }); outEl = h('div', { class: 'as-output', 'aria-live': 'polite' }); ctxEl = h('div', { class: 'as-ctx' }); actEl = h('div', { class: 'as-actions' }); savedEl = h('div', { class: 'as-saved' });
  root.append(h('header', { class: 'as-head' }, h('div', {}, h('span', { class: 'k' }, 'Photography assistant'), h('h2', { id: 'as-title' }, '')), h('button', { type: 'button', class: 'x', 'aria-label': 'Close assistant', onclick: () => setOpen(false) }, '×')),
    tabsEl, ctxEl, h('div', { id: 'as-scroll', class: 'as-scroll' }, formEl, outEl, savedEl), actEl);
  renderTabs(); renderCtx(); buildForm(); renderOutput(); renderSaved(); applyOpen();
  onAssistant(kind => {
    if (kind === 'open') return applyOpen();
    if (kind === 'mode') { renderTabs(); buildForm(); renderOutput(); return; }
    if (kind === 'ctx') { renderCtx(); renderOutput(); return; }
    if (kind === 'form') { renderTabs(); buildForm(); renderCtx(); renderOutput(); return; }
    applyVisibility(A.mode); renderOutputSoon();
  });
  onChange(() => {
    const s = JSON.stringify([state.gear.map(g => g.id + g.name), state.site.rates, state.site.usage, state.site.travel, state.role, state.inquiries.map(q => q.id)]);
    if (s !== sig) { sig = s; if (!root.contains(document.activeElement) || !formEl.contains(document.activeElement)) buildForm(); }
    renderCtx(); renderSaved(); renderOutputSoon();
  });
}
export function openAssistant(mode) { if (mode) setMode(mode); setOpen(true); }
