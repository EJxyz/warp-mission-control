// Live Doppler radar and alerts for the user's own location.

import { refs, config } from './state.js';
import { showModal } from './modal.js';

// NEXRAD base reflectivity mosaic from the Iowa Environmental Mesonet (US only).
const RADAR_URL = 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png';

let radar = null, marker = null, here = null;

// A new query string every 5 minutes makes the browser fetch the newer scan.
export const radarUrl = (now = Date.now()) => `${RADAR_URL}?t=${Math.floor(now / 300000)}`;

export const pointAlertsUrl = (lat, lng) =>
  `https://api.weather.gov/alerts/active?point=${lat.toFixed(3)},${lng.toFixed(3)}`;

const esc = v => String(v || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function updateRadar() {
  const box = document.getElementById('radarToggle');
  if (!refs.map || !box) return;
  const on = box.checked && config.mode !== 'mock';
  if (!on) { if (radar) radar.remove(); return; }
  if (!radar) radar = L.tileLayer(radarUrl(), { opacity: .65, zIndex: 5, attribution: 'Radar: NOAA NEXRAD via Iowa Environmental Mesonet' });
  else if (radar._url !== radarUrl()) radar.setUrl(radarUrl());
  if (!refs.map.hasLayer(radar)) radar.addTo(refs.map);
}

// Includes zone-wide alerts (such as flood watches) that have no map shape.
export async function loadPointAlerts(lat, lng, fetchFn = fetch) {
  const res = await fetchFn(pointAlertsUrl(lat, lng), { headers: { Accept: 'application/geo+json' } });
  if (!res.ok) throw new Error(`NWS HTTP ${res.status}`);
  const json = await res.json();
  return (json.features || []).map(f => f.properties).filter(p => p && p.messageType !== 'Cancel');
}

export function alertsHtml(alerts) {
  if (!alerts.length) return '<div class="note">NWS lists no active alerts for your location right now. Conditions can change.</div>';
  return alerts.map(p => {
    const until = p.ends || p.expires;
    return `<div class="note"><b>${esc(p.event)}</b><br>${until ? 'Until ' + esc(new Date(until).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })) + '<br>' : ''}<small>${esc(p.headline)}</small>${p.instruction ? '<br>' + esc(p.instruction) : ''}</div>`;
  }).join('');
}

async function showHere() {
  refs.map.setView([here.lat, here.lng], 7);
  if (!marker) marker = L.circleMarker([here.lat, here.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1e90ff', fillOpacity: 1 }).bindTooltip('You').addTo(refs.map);
  else marker.setLatLng([here.lat, here.lng]);
  document.getElementById('map').scrollIntoView({ block: 'nearest' });
  showModal('Alerts for my area', '<div class="note">Checking with NWS…</div>', 320, 120);
  let html;
  try { html = alertsHtml(await loadPointAlerts(here.lat, here.lng)); }
  catch { html = '<div class="note">Couldn’t reach NWS. Check weather.gov directly.</div>'; }
  document.getElementById('modalBody').innerHTML = html;
}

export function initLocal() {
  document.getElementById('radarToggle').onchange = updateRadar;
  document.getElementById('myAreaBtn').onclick = () => {
    const fail = () => showModal('My area', '<div class="note">Your location is unavailable. Allow location access, or check weather.gov.</div>', 320, 120);
    if (!navigator.geolocation) return fail();
    navigator.geolocation.getCurrentPosition(p => {
      here = { lat: p.coords.latitude, lng: p.coords.longitude };
      showHere();
    }, fail, { timeout: 10000 });
  };
  updateRadar();
}
