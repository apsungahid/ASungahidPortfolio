// /map: where the photographs were taken. One pin per place (positions are rounded to about 1 km by the
// server, so photos from the same spot share a pin, with a count). Clicking a pin lists its photos;
// a photo opens in the viewer. "Filter by category": nothing ticked shows every photo.
import { h, api, photoImg, plural } from './util.js';
import { openLightbox } from './lightbox.js';
import { loadLeaflet, makeMap } from './map-util.js';

export async function renderMap(root, ctx) {
  const [all, cats, L] = await Promise.all([api('/api/photos'), api('/api/categories'), loadLeaflet()]);
  if (!ctx.alive()) return;
  ctx.setTitle('Map');
  const located = all.filter(p => p.geo);
  const used = cats.filter(c => located.some(p => p.categories.includes(c.name)));
  const chosen = new Set();

  const count = h('p', { class: 'map-count', 'aria-live': 'polite' });
  const filter = used.length ? h('details', { class: 'map-filter' },
    h('summary', {}, 'Filter by category'),
    h('fieldset', {}, h('legend', { class: 'sr-only' }, 'Show photos in these categories'),
      used.map(c => h('label', {}, h('input', { type: 'checkbox', value: c.name, onchange: e => { e.target.checked ? chosen.add(c.name) : chosen.delete(c.name); draw(false); } }), c.name)),
      h('button', { type: 'button', class: 'map-clear', onclick: () => { chosen.clear(); filter.querySelectorAll('input').forEach(i => { i.checked = false; }); draw(true); } }, 'Show all'))) : null;
  const box = h('div', { class: 'map-box', role: 'region', 'aria-label': 'Map of where the photos were taken' });
  root.replaceChildren(h('section', { class: 'map-page' },
    h('header', { class: 'map-head' }, h('div', {}, h('p', { class: 'kicker' }, 'Map'), h('h1', {}, 'Where the photographs were taken')), filter, count),
    box));

  const map = makeMap(L, box, { center: [12, 122], zoom: 5 });
  const layer = L.layerGroup().addTo(map);
  ctx.onLeave(() => map.remove());

  function draw(fit) {
    layer.clearLayers();
    const shown = located.filter(p => !chosen.size || p.categories.some(c => chosen.has(c)));
    const groups = new Map();
    for (const p of shown) { const k = p.geo.lat + ',' + p.geo.lng; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
    for (const photos of groups.values()) {
      const pin = h('span', { class: 'map-pin' }, photos.length > 1 ? String(photos.length) : '');
      const where = photos.find(p => p.location)?.location;
      const marker = L.marker([photos[0].geo.lat, photos[0].geo.lng], {
        icon: L.divIcon({ html: pin, className: 'map-pin-wrap', iconSize: [30, 30], iconAnchor: [15, 15] }),
        title: (where ? where + ': ' : '') + plural(photos.length, 'photo'), keyboard: true
      });
      const list = h('div', { class: 'map-pop' }, where ? h('b', {}, where) : null, h('small', {}, plural(photos.length, 'photo')),
        h('div', { class: 'map-pop-grid' }, photos.slice(0, 12).map((p, i) => h('button', { type: 'button', class: 'map-pop-i', 'aria-label': 'View ' + p.title, onclick: e => openLightbox(photos, i, e.currentTarget) },
          photoImg(p, { sizes: '90px', alt: '' })))),
        photos.length > 12 ? h('small', {}, `and ${photos.length - 12} more: open one to browse them all`) : null);
      marker.bindPopup(list, { maxWidth: 320, minWidth: 220 }).addTo(layer);
    }
    count.textContent = shown.length ? `${plural(shown.length, 'photo')} in ${plural(groups.size, 'place')}` : 'No photos with a location in these categories.';
    const pts = shown.map(p => [p.geo.lat, p.geo.lng]);
    if (pts.length && (fit || chosen.size)) map.fitBounds(pts, { padding: [50, 50], maxZoom: 11 });
  }
  draw(true);
}
