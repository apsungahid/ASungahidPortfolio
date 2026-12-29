// /map: where the photographs were taken. Positions are rounded to about 1 km by the server, so photos from
// the same spot are one place. Each pin is a photo; places too close to tell apart at the current zoom share
// one pin with a count. Clicking a shared pin zooms in, a place with several photos lists them, and a single
// photo opens in the viewer. "Filter by category": nothing ticked shows every photo.
import { h, api, photoImg, plural, reducedMotion } from './util.js';
import { openLightbox } from './lightbox.js';
import { loadLeaflet, makeMap } from './map-util.js';

const SIZE = 48, APART = 58; // pin width, and the least distance between two pins (px)
const placeName = place => place.photos.find(p => p.location)?.location;
const onPress = (marker, fn) => marker.on('click', fn).on('keypress', e => { if (e.originalEvent.key === 'Enter') fn(); });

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
    h('header', { class: 'map-head' }, h('div', {}, h('p', { class: 'kicker' }, 'Map'), h('h1', {}, 'Where light stood still, through my lens')), filter, count),
    box));

  const map = makeMap(L, box, { center: [12, 122], zoom: 5 });
  const layer = L.layerGroup().addTo(map);
  ctx.onLeave(() => map.remove());

  let places = [];

  function draw(fit) {
    const shown = located.filter(p => !chosen.size || p.categories.some(c => chosen.has(c)));
    const byPlace = new Map();
    for (const p of shown) { const k = p.geo.lat + ',' + p.geo.lng; if (!byPlace.has(k)) byPlace.set(k, { at: [p.geo.lat, p.geo.lng], photos: [] }); byPlace.get(k).photos.push(p); }
    places = [...byPlace.values()].sort((x, y) => y.photos.length - x.photos.length);
    count.textContent = shown.length ? `${plural(shown.length, 'photo')} in ${plural(places.length, 'place')}` : 'No photos with a location in these categories.';
    if (places.length && (fit || chosen.size)) map.fitBounds(places.map(p => p.at), { paddingTopLeft: [50, 85], paddingBottomRight: [50, 30], maxZoom: 11, animate: false } /* pins stand above their point */);
    pins();
  }

  // One pin per group of places that would overlap at this zoom. A group sits on its biggest place, so
  // pins are always at least APART pixels from each other.
  function pins() {
    const inside = box.contains(document.activeElement);
    layer.clearLayers();
    const groups = [];
    for (const place of places) {
      const px = map.project(place.at);
      const near = groups.find(g => Math.hypot(g.px.x - px.x, g.px.y - px.y) < APART);
      if (near) near.places.push(place); else groups.push({ px, places: [place] });
    }
    for (const g of groups) addPin(g.places);
    if (inside && !box.contains(document.activeElement)) box.focus({ preventScroll: true }); // the focused pin is gone
  }

  function addPin(group) {
    const photos = group.flatMap(g => g.photos), names = group.map(placeName).filter(Boolean);
    const label = photos.length === 1 ? [photos[0].title, names[0]].filter(Boolean).join(', ')
      : group.length > 1 ? `${plural(photos.length, 'photo')} in ${group.length} places; zoom in`
        : (names[0] ? names[0] + ': ' : '') + plural(photos.length, 'photo');
    const marker = L.marker(group[0].at, {
      icon: L.divIcon({
        html: h('span', { class: 'map-photo' + (photos.length > 1 ? ' many' : '') }, photoImg(photos[0], { sizes: '48px', alt: '', eager: true }), photos.length > 1 ? h('b', {}, String(photos.length)) : null),
        className: 'map-pin-wrap', iconSize: [SIZE, SIZE + 7], iconAnchor: [SIZE / 2, SIZE + 7], popupAnchor: [0, -SIZE - 4]
      }), title: label, keyboard: true, riseOnHover: true
    }).addTo(layer);
    const el = marker.getElement();
    el.setAttribute('aria-label', label);

    if (photos.length === 1) return onPress(marker, () => openLightbox(photos, 0, el));
    const closer = Math.min(map.getMaxZoom(), Math.max(map.getZoom() + 1, map.getBoundsZoom(L.latLngBounds(group.map(g => g.at)), false, L.point(70, 70))));
    if (group.length > 1 && closer > map.getZoom()) return onPress(marker, () => map.setView(L.latLngBounds(group.map(g => g.at)).getCenter(), closer, { animate: !reducedMotion() }));
    marker.bindPopup(photoList(photos, names[0]), { maxWidth: 320, minWidth: 220 });
  }

  function photoList(photos, where) {
    return h('div', { class: 'map-pop' }, where ? h('b', {}, where) : null, h('small', {}, plural(photos.length, 'photo')),
      h('div', { class: 'map-pop-grid' }, photos.slice(0, 12).map((p, i) => h('button', { type: 'button', class: 'map-pop-i', 'aria-label': 'View ' + p.title, onclick: e => openLightbox(photos, i, e.currentTarget) },
        photoImg(p, { sizes: '90px', alt: '' })))),
      photos.length > 12 ? h('small', {}, `and ${photos.length - 12} more: open one to browse them all`) : null);
  }

  map.on('zoomend', pins);
  draw(true);
}
