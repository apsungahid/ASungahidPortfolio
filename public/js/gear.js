// Gear & Rates page: the kit list, price cards, licensing and delivery terms.
import { h, money } from './util.js';
import { state } from './store.js';
import { openAssistant } from './assistant-ui.js';

const tbl = (head, rows) => h('div', { class: 'tbl' }, h('table', {}, h('thead', {}, h('tr', {}, head.map(x => h('th', {}, x)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map(c => h('td', {}, c)))))));

export function renderGear(root) {
  const S = state.site, cur = S.currency || '$', g = k => state.gear.filter(x => x.kind === k);
  const bodies = g('body'), lenses = g('lens'), tcs = g('tc');
  root.replaceChildren(
    h('div', { class: 'sec-h' }, h('h1', { class: 'h2' }, 'Gear and rates'), h('p', { class: 'k' }, 'What goes in the bag, and what a day costs')),
    h('section', { class: 'two' },
      h('div', {}, h('h3', {}, 'Kit'),
        h('p', { class: 'note' }, state.usingSample.gear ? 'Sample kit. The photographer replaces these in Studio, and the assistant’s gear check reads from the same list.' : 'This is the live kit list. The assistant’s gear check reads from it.'),
        h('h4', {}, 'Bodies'), tbl(['Body', 'Mount', 'Sensor', 'Stabilised'], bodies.map(b => [h('b', {}, b.name), b.mount, `${b.sensor}, ${b.mp} MP`, b.ibis ? 'In body' : 'No'])),
        h('h4', {}, 'Lenses'), tbl(['Lens', 'Mount', 'Range', 'Teleconverters'], lenses.map(l => [h('b', {}, l.name), l.mount, `${l.fMin === l.fMax ? l.fMin : l.fMin + '–' + l.fMax} mm, f/${l.apWide}${l.apWide !== l.apTele ? '–' + l.apTele : ''}${l.oss ? ', stabilised' : ''}`, (l.tc || []).length ? l.tc.map(x => x + '×').join(', ') : 'None'])),
        tcs.length ? [h('h4', {}, 'Teleconverters'), tbl(['Name', 'Light lost'], tcs.map(t => [h('b', {}, t.name), t.factor === 1.4 ? '1 stop' : t.factor === 2 ? '2 stops' : '—']))] : null,
        h('div', { class: 'cta' }, h('button', { type: 'button', class: 'btn-s', onclick: () => openAssistant('gear') }, 'Check a body and lens pairing'))),
      h('div', {}, h('h3', {}, 'Rates'),
        h('div', { class: 'rates' }, S.rates.map(r => h('article', { class: 'rate' }, h('p', { class: 'k' }, r.label), h('p', { class: 'price' }, money(r.base, cur)), h('p', {}, `Includes up to ${r.baseHours} hours and ${r.baseImages} edited images.`), h('p', { class: 'k' }, `Extra hour ${money(r.hour, cur)} · extra image ${money(r.image, cur)}`), h('p', { class: 'note' }, r.note)))),
        h('h4', {}, 'Licensing'), tbl(['Use', 'Multiplier'], S.usage.map(u => [u.label, u.mult === 1 ? 'Included' : '× ' + u.mult])),
        h('h4', {}, 'Travel'), tbl(['Distance', 'Fee'], S.travel.map(t => [t.label, t.fee ? money(t.fee, cur) : 'None'])),
        h('p', { class: 'note' }, `A ${S.depositPct}% deposit holds the date. Bookings inside 14 days add ${S.rushPct}%. Galleries are delivered within ${S.turnaroundDays} working days.`),
        h('div', { class: 'cta' }, h('button', { type: 'button', class: 'btn', onclick: () => openAssistant('quote') }, 'Estimate a quote'), h('a', { class: 'btn-s', href: '#inquire' }, 'Send an enquiry')))));
}
