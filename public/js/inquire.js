// Booking form: validation is a pure function so it can be tested; the view only renders it.
import { h, $, socialLinks, today, addDaysISO, copyText, money, longDate } from './util.js';
import { state, submitInquiry } from './store.js';
import { draftQuote } from './engine.js';
import { validateInquiry, BUDGETS } from './inquiry-rules.js';

export { validateInquiry, BUDGETS };

export const inquiryDraft = { v: null };
// `website` is a honeypot: hidden from people, filled in by naive bots, discarded by the server.
const blank = site => ({ website: '', name: '', email: '', phone: '', type: site.rates[0].key, date: '', altDate: '', location: '', hours: site.rates[0].baseHours, images: site.rates[0].baseImages, usage: site.usage[1] ? site.usage[1].key : site.usage[0].key, travel: site.travel[0].key, budget: '', message: '', consent: false });

export function renderInquire(root, hotDraft) {
  const S = state.site;
  if (!inquiryDraft.v || !S.rates.some(r => r.key === inquiryDraft.v.type)) inquiryDraft.v = { ...blank(S), ...(hotDraft || {}) };
  const v = inquiryDraft.v, errs = {};
  const status = h('div', { class: 'form-status', role: 'status', 'aria-live': 'polite' }), est = h('p', { class: 'est' });
  const updateEst = () => {
    const q = draftQuote({ ...v, name: v.name }, S);
    est.replaceChildren(h('span', { class: 'k' }, 'Rough estimate'), h('b', {}, money(q.total, S.currency || '$')), h('span', { class: 'note' }, ` ${q.rush ? 'Includes the short-notice surcharge. ' : ''}A starting point from the published rates. A final quote follows within two working days.`));
  };
  const fieldErr = k => { const m = $(`#q-${k}-err`), el = $(`#q-${k}`); if (!m || !el) return; m.textContent = errs[k] || ''; if (errs[k]) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); };
  const checkOne = k => { const all = validateInquiry(v, S); if (all[k]) errs[k] = all[k]; else delete errs[k]; fieldErr(k); };
  function F(k, label, kind, o = {}) {
    const id = 'q-' + k;
    let el;
    if (kind === 'select') el = h('select', { id, 'aria-describedby': id + '-err', onchange: e => { v[k] = e.target.value; if (k === 'type') { const r = S.rates.find(x => x.key === v.type); if (r) { v.hours = r.baseHours; v.images = r.baseImages; $('#q-hours').value = v.hours; $('#q-images').value = v.images; } } checkOne(k); updateEst(); } }, o.options.map(([val, lab]) => h('option', { value: val, selected: String(v[k]) === String(val) }, lab)));
    else if (kind === 'textarea') { el = h('textarea', { id, rows: 5, maxlength: 1500, placeholder: o.ph || '', 'aria-describedby': id + '-err', oninput: e => { v[k] = e.target.value; } , onblur: () => checkOne(k) }); el.value = v[k] || ''; }
    else if (kind === 'checkbox') { el = h('input', { id, type: 'checkbox', 'aria-describedby': id + '-err', onchange: e => { v[k] = e.target.checked; checkOne(k); } }); el.checked = !!v[k]; return h('div', { class: 'f f-check wide' }, el, h('label', { for: id }, label), h('p', { class: 'err', id: id + '-err' })); }
    else { el = h('input', { id, type: kind, placeholder: o.ph || '', min: o.min, max: o.max, step: o.step, autocomplete: o.ac || 'off', 'aria-describedby': id + '-err', oninput: e => { v[k] = e.target.value; if (k === 'date' || k === 'hours' || k === 'images') updateEst(); }, onblur: () => checkOne(k) }); el.value = v[k] ?? ''; if (kind === 'date') el.min = addDaysISO(today(), 1); }
    return h('div', { class: 'f' + (o.wide ? ' wide' : '') }, h('label', { for: id }, label + (o.opt ? ' (optional)' : '')), el, h('p', { class: 'err', id: id + '-err' }));
  }
  const form = h('form', { class: 'inq', novalidate: true, onsubmit: async e => {
    e.preventDefault();
    const all = validateInquiry(v, S); Object.keys(errs).forEach(k => delete errs[k]); Object.assign(errs, all);
    ['name', 'email', 'phone', 'type', 'date', 'altDate', 'location', 'hours', 'images', 'usage', 'travel', 'message', 'consent'].forEach(fieldErr);
    const first = Object.keys(all)[0];
    if (first) { status.textContent = `Fix ${Object.keys(all).length} field${Object.keys(all).length > 1 ? 's' : ''} and send again.`; const el = $('#q-' + first); el && el.focus(); return; }
    const btn = $('#q-send'); btn.disabled = true; status.textContent = 'Sending…';
    const payload = { ...v, name: v.name.trim(), email: v.email.trim(), phone: v.phone.trim(), location: v.location.trim(), message: v.message.trim(), hours: +v.hours, images: +v.images };
    payload.consent = true; payload.website = ($('#q-website') || {}).value || '';
    const res = await submitInquiry(payload);
    btn.disabled = false; status.textContent = '';
    if (!res.ok && res.reason === 'invalid' && res.field && $('#q-' + res.field)) {
      errs[res.field] = res.error; fieldErr(res.field); status.textContent = res.error; $('#q-' + res.field).focus(); return;
    }
    showResult(root, res, payload);
  } },
    h('div', { class: 'grid2' },
      F('name', 'Your name', 'text', { ac: 'name' }), F('email', 'Email', 'email', { ac: 'email', ph: 'name@example.com' }), F('phone', 'Phone', 'tel', { opt: true, ac: 'tel' }),
      F('type', 'Type of shoot', 'select', { options: S.rates.map(r => [r.key, r.label]) }),
      F('date', 'Preferred date', 'date'), F('altDate', 'Backup date', 'date', { opt: true }),
      F('location', 'Where is the shoot?', 'text', { wide: true, ph: 'City, venue or field site' }),
      F('hours', 'Hours needed', 'number', { min: 1, max: 24, step: 1 }), F('images', 'Edited images wanted', 'number', { min: 1, max: 400, step: 1 }),
      F('usage', 'How will the images be used?', 'select', { options: S.usage.map(u => [u.key, u.label]) }), F('travel', 'Travel', 'select', { options: S.travel.map(t => [t.key, t.label]) }),
      F('budget', 'Budget', 'select', { opt: true, options: BUDGETS }),
      F('message', 'Tell me about the shoot', 'textarea', { wide: true, ph: 'Who or what is being photographed, the mood you want, any deadline' }),
      F('consent', 'I am happy to be contacted about this enquiry by email.', 'checkbox'),
      h('div', { class: 'hp', 'aria-hidden': 'true' }, h('label', { for: 'q-website' }, 'Leave this empty'), h('input', { id: 'q-website', name: 'website', type: 'text', tabindex: '-1', autocomplete: 'off' }))),
    est, h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'btn', id: 'q-send' }, 'Send enquiry'), status));
  root.replaceChildren(h('div', { class: 'sec-h' }, h('h1', { class: 'h2' }, 'Inquire'), h('p', { class: 'k' }, 'Replies within two working days')),
    h('div', { class: 'two inq-wrap' }, form, h('aside', { class: 'inq-side' }, h('h3', {}, 'What happens next'), h('ol', { class: 'plain' }, h('li', {}, 'I read your enquiry and check the date.'), h('li', {}, 'You get a scope and fixed quote by email.'), h('li', {}, `A ${S.depositPct}% deposit holds the date.`), h('li', {}, 'I send a call sheet two days before the shoot.')), h('p', { class: 'note' }, 'Your details are visible to the photographer only.'), h('h4', {}, 'Elsewhere'), socialLinks(S, 'soc col'))));
  updateEst();
}

function showResult(root, res, payload) {
  const S = state.site, first = payload.name.split(/\s+/)[0];
  const summary = [`Name: ${payload.name}`, `Email: ${payload.email}`, payload.phone ? `Phone: ${payload.phone}` : null, `Shoot: ${(S.rates.find(r => r.key === payload.type) || {}).label}`, `Date: ${longDate(payload.date)}`, payload.altDate ? `Backup date: ${longDate(payload.altDate)}` : null, `Location: ${payload.location}`, `Hours: ${payload.hours}; images: ${payload.images}`, `Usage: ${(S.usage.find(u => u.key === payload.usage) || {}).label}`, `Travel: ${(S.travel.find(u => u.key === payload.travel) || {}).label}`, payload.budget ? `Budget: ${payload.budget}` : null, '', payload.message].filter(x => x !== null).join('\n');
  if (res.ok) {
    inquiryDraft.v = null;
    root.replaceChildren(h('section', { class: 'done' }, h('p', { class: 'k' }, 'Enquiry sent'), h('h1', { class: 'h2' }, `Thank you, ${first}.`), h('p', {}, 'Your enquiry is with the photographer. Expect a reply within two working days.'), h('p', { class: 'k' }, 'Reference ' + res.entry.id + ' · keep it for your records'), h('pre', { class: 'scope' }, summary), h('button', { type: 'button', class: 'btn-s', onclick: () => renderInquire(root) }, 'Send another')));
  } else {
    const why = res.reason === 'rate' ? res.error : res.reason === 'invalid' ? res.error : 'The form could not reach the server just now.';
    root.replaceChildren(h('section', { class: 'done' }, h('p', { class: 'k' }, 'Not sent yet'), h('h1', { class: 'h2' }, 'Your enquiry did not go through.'),
      h('p', {}, why + (S.email ? ' Your answers are below. Copy them and email them to ' + S.email + '.' : ' Your answers are below; copy them so nothing is lost.')), h('pre', { class: 'scope' }, summary),
      h('div', { class: 'cta' }, h('button', { type: 'button', class: 'btn', onclick: () => copyText(`To: ${S.email}\nSubject: Shoot enquiry from ${payload.name}\n\n${summary}`) }, 'Copy as email'), h('button', { type: 'button', class: 'btn-s', onclick: () => renderInquire(root, payload) }, 'Back to the form'))));
  }
  window.scrollTo({ top: 0 });
}
