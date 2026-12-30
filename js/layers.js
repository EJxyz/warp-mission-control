// Live map layers: satellite, infrared, lightning, rain totals and wind.

import { refs, config } from './state.js';

const NOWCOAST = 'https://nowcoast.noaa.gov/geoserver';
const PRECIP = 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/q2-n1p-900913/{z}/{x}/{y}.png';
const WIND = 'https://api.open-meteo.com/v1/forecast';

// zIndex keeps satellite under rain, radar (5) and lightning.
export const IMAGE_LAYERS = {
  visibleToggle: { wms: 'satellite', layer: 'goes_visible_imagery', opacity: .7, z: 2 },
  infraredToggle: { wms: 'satellite', layer: 'goes_longwave_imagery', opacity: .6, z: 3 },
  precipToggle: { url: PRECIP, opacity: .65, z: 4 },
  strikeToggle: { wms: 'lightning_detection', layer: 'ldn_lightning_strike_density', opacity: .85, z: 6 }
};

// A new value every 5 minutes makes the browser fetch newer images.
const tick = (now = Date.now()) => Math.floor(now / 300000);

// Evenly spaced points across the visible map, away from its edges.
export function windGrid({ south, west, north, east }, cols = 6, rows = 5) {
  const at = (lo, hi, i, n) => +(lo + (hi - lo) * (i + .5) / n).toFixed(2);
  const s = Math.max(south, -80), n = Math.min(north, 80);
  const w = Math.max(west, -180), e = Math.min(east, 180);
  const points = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) points.push([at(s, n, r, rows), at(w, e, c, cols)]);
  return points;
}

export const windUrl = points => `${WIND}?latitude=${points.map(p => p[0]).join(',')}` +
  `&longitude=${points.map(p => p[1]).join(',')}&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=mph`;

const images = {};
let wind = [], windKey = '', windRun = 0, moveTimer = null;

const box = id => document.getElementById(id);
const wanted = id => !!box(id) && box(id).checked && config.mode !== 'mock';

function note(id, text) {
  const el = box(id) && box(id).closest('label').querySelector('.layer-note');
  if (el) el.textContent = text;
}

function makeImage(id) {
  const c = IMAGE_LAYERS[id];
  const options = { opacity: c.opacity, zIndex: c.z, attribution: c.wms ? 'NOAA nowCOAST' : 'MRMS via Iowa Environmental Mesonet' };
  const layer = c.url
    ? L.tileLayer(`${c.url}?t=${tick()}`, options)
    : L.tileLayer.wms(`${NOWCOAST}/${c.wms}/wms`, { ...options, layers: c.layer, format: 'image/png', transparent: true, _t: tick() });
  layer.on('tileerror', () => note(id, ' · not loading'));
  layer.on('tileload', () => note(id, ''));
  return layer;
}

function updateImage(id) {
  if (!wanted(id)) {
    if (images[id]) images[id].remove();
    note(id, '');
    return;
  }
  if (!images[id]) images[id] = makeImage(id);
  if (!refs.map.hasLayer(images[id])) images[id].addTo(refs.map);
}

function refreshImages() {
  for (const [id, layer] of Object.entries(images)) {
    if (!wanted(id)) continue;
    const c = IMAGE_LAYERS[id];
    if (c.url) layer.setUrl(`${c.url}?t=${tick()}`);
    else layer.setParams({ _t: tick() });
  }
}

function clearWind() {
  wind.forEach(m => m.remove());
  wind = [];
}

async function updateWind(force = false) {
  if (!wanted('windToggle')) { windRun++; windKey = ''; clearWind(); note('windToggle', ''); return; }
  const b = refs.map.getBounds();
  const points = windGrid({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
  const url = windUrl(points);
  if (!force && url === windKey) return;
  windKey = url;
  const run = ++windRun;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (run !== windRun) return; // the map moved or the layer was turned off
    clearWind();
    [].concat(json).forEach((r, i) => {
      const cur = r && r.current;
      if (!cur || !Number.isFinite(cur.wind_speed_10m) || !Number.isFinite(cur.wind_direction_10m)) return;
      // Direction is where the wind comes from; the arrow points where it goes.
      const html = `<span class="wind-arrow" style="transform:rotate(${cur.wind_direction_10m + 180}deg)">↑</span><span>${Math.round(cur.wind_speed_10m)}</span>`;
      wind.push(L.marker(points[i], { interactive: false, keyboard: false, icon: L.divIcon({ html, className: 'wind-mark', iconSize: [34, 30] }) }).addTo(refs.map));
    });
    note('windToggle', '');
  } catch (e) {
    if (run !== windRun) return;
    windKey = '';
    clearWind();
    note('windToggle', ' · not loading');
  }
}

export function updateLive() {
  if (!refs.map) return;
  Object.keys(IMAGE_LAYERS).forEach(updateImage);
  updateWind();
}

export function initLayers() {
  [...Object.keys(IMAGE_LAYERS), 'windToggle'].forEach(id => { box(id).onchange = updateLive; });
  refs.map.attributionControl.addAttribution('Wind: <a href="https://open-meteo.com/">Open-Meteo</a>');
  refs.map.on('moveend', () => { clearTimeout(moveTimer); moveTimer = setTimeout(updateWind, 700); });
  setInterval(() => { if (!document.hidden) { refreshImages(); updateWind(true); } }, 10 * 60000);
  updateLive();
}
