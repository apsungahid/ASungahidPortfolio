// Shared map helpers (public Map page and the admin's location picker). Leaflet is loaded on demand
// from /vendor/leaflet; map tiles come through our own server (/api/tiles), which holds the MapTiler key.
let leaflet = null;

export async function loadLeaflet() {
  if (!document.querySelector('link[data-leaflet]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; css.dataset.leaflet = '';
    document.head.append(css);
  }
  leaflet ??= import('/vendor/leaflet/leaflet-src.esm.js');
  return leaflet;
}

// A map in `el` with our tiles and the attribution MapTiler and OpenStreetMap require.
export function makeMap(L, el, opts = {}) {
  const map = L.map(el, { worldCopyJump: true, minZoom: 2, maxZoom: 18, ...opts });
  L.tileLayer('/api/tiles/{z}/{x}/{y}{r}.png', {
    maxZoom: 18, tileSize: 256,
    attribution: '<a href="https://www.maptiler.com/copyright/" target="_blank" rel="noopener">© MapTiler</a> <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>'
  }).addTo(map);
  return map;
}
