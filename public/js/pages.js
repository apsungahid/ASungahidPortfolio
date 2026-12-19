// About and Contact: text and an optional photo, edited in the admin. Contact also lists the
// email, phone, location and social links from the site details.
import { h, api, photoImg, icon } from './util.js';

// Plain text to paragraphs: a blank line starts a new paragraph, a single line break stays a line break.
export function paragraphs(text) {
  return String(text || '').split(/\n\s*\n/).map(t => t.trim()).filter(Boolean)
    .map(t => h('p', {}, t.split('\n').flatMap((line, i) => (i ? [h('br'), line] : [line]))));
}
const handle = url => { try { const seg = new URL(url).pathname.split('/').filter(Boolean)[0]; return seg ? '@' + seg : url; } catch { return url; } };

function layout(p, kicker, extra) {
  return h('article', { class: 'page' + (p.photo ? '' : ' no-photo') },
    p.photo ? h('figure', { class: 'page-photo' }, photoImg(p.photo, { sizes: '(max-width: 860px) 100vw, 45vw', eager: true })) : null,
    h('div', { class: 'page-txt' },
      h('p', { class: 'kicker' }, kicker),
      h('h1', {}, p.title),
      p.intro ? h('p', { class: 'lead' }, p.intro) : null,
      extra,
      h('div', { class: 'prose' }, paragraphs(p.body))));
}

export async function renderAbout(root, ctx) {
  const p = await api('/api/pages/about');
  if (!ctx.alive()) return;
  ctx.setTitle(p.title);
  root.replaceChildren(layout(p, 'About'));
}

export async function renderContact(root, ctx) {
  const p = await api('/api/pages/contact');
  if (!ctx.alive()) return;
  ctx.setTitle(p.title);
  const s = ctx.site, soc = s.social || {};
  const rows = [
    s.email && ['Email', h('a', { class: 'with-icon', href: 'mailto:' + s.email }, icon('email'), s.email)],
    s.phone && ['Phone', h('a', { class: 'with-icon', href: 'tel:' + s.phone.replace(/[^+0-9]/g, '') }, icon('phone'), s.phone)],
    s.location && ['Based in', s.location],
    soc.instagram && ['Instagram', h('a', { class: 'with-icon', href: soc.instagram, target: '_blank', rel: 'noopener' }, icon('instagram'), handle(soc.instagram))],
    soc.facebook && ['Facebook', h('a', { class: 'with-icon', href: soc.facebook, target: '_blank', rel: 'noopener' }, icon('facebook'), 'Facebook page')]
  ].filter(Boolean);
  const list = rows.length ? h('dl', { class: 'contact' }, rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))) : null;
  root.replaceChildren(layout(p, 'Contact', list));
}
