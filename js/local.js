// Live Doppler radar and alerts for the user's own location.

import { refs, config, sim, appData } from './state.js';
import { renderStormList } from './panels.js';
import { showModal } from './modal.js';
import { STATES } from './states.js';

// NEXRAD base reflectivity mosaic from the Iowa Environmental Mesonet (US only).
const RADAR_URL = 'https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/nexrad-n0q-900913/{z}/{x}/{y}.png';

let radar = null, marker = null, here = null;

// A new query string every 5 minutes makes the browser fetch the newer scan.
export const radarUrl = (now = Date.now()) => `${RADAR_URL}?t=${Math.floor(now / 300000)}`;

export const pointAlertsUrl = (lat, lng) =>
  `https://api.weather.gov/alerts/active?point=${lat.toFixed(3)},${lng.toFixed(3)}`;

const esc = v => String(v || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Frames for the replay: minutes before the latest scan.
export const FRAMES = [50, 40, 30, 20, 10, 0];
export const frameUrl = (min, now = Date.now()) => min
  ? radarUrl(now).replace('nexrad-n0q-900913/', `nexrad-n0q-900913-m${String(min).padStart(2, '0')}m/`)
  : radarUrl(now);

let replay = null;

function stamp(text) {
  const el = document.getElementById('radarStamp');
  if (el) el.textContent = text;
}

export function stopReplay() {
  if (!replay) return;
  clearInterval(replay);
  replay = null;
  if (radar) radar.setUrl(radarUrl());
  stamp('latest scan');
  const btn = document.getElementById('radarPlay');
  if (btn) btn.textContent = '▶ Last hour';
}

export function toggleReplay() {
  if (replay) return stopReplay();
  if (!radar || !refs.map.hasLayer(radar)) return;
  let i = 0;
  const step = () => {
    const min = FRAMES[i++ % FRAMES.length];
    radar.setUrl(frameUrl(min));
    stamp(min ? `${min} min earlier` : 'latest scan');
  };
  step();
  replay = setInterval(step, 900);
  document.getElementById('radarPlay').textContent = '■ Stop';
}

export function updateRadar() {
  const box = document.getElementById('radarToggle');
  if (!refs.map || !box) return;
  const on = box.checked && config.mode !== 'mock';
  const legend = document.getElementById('radarLegend');
  if (legend) legend.hidden = !on;
  if (!on) { stopReplay(); if (radar) radar.remove(); return; }
  if (!radar) radar = L.tileLayer(radarUrl(), { opacity: .65, zIndex: 5, attribution: 'Radar: NOAA NEXRAD via Iowa Environmental Mesonet' });
  else if (!replay && radar._url !== radarUrl()) radar.setUrl(radarUrl());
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

const KEY = 'warpUseLocation';
const ZIP_KEY = 'warpZip';
let zipLabel = ''; // set while the area comes from a typed ZIP instead of GPS

export async function lookupZip(zip, fetchFn = fetch) {
  if (!/^\d{5}$/.test(zip)) throw new Error('Enter a 5-digit ZIP code.');
  const res = await fetchFn(`https://api.zippopotam.us/us/${zip}`);
  if (res.status === 404) throw new Error(`ZIP ${zip} wasn’t found.`);
  if (!res.ok) throw new Error('ZIP lookup is unavailable. Try again.');
  const place = ((await res.json()).places || [])[0];
  const lat = Number(place && place.latitude), lng = Number(place && place.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new Error(`ZIP ${zip} has no location.`);
  return { lat, lng, label: `${zip} ${place['place name']}` };
}

async function useZip(zip) {
  const msg = document.getElementById('zipMsg');
  msg.textContent = 'Looking up…';
  try {
    const found = await lookupZip(zip);
    stopLocation();
    zipLabel = found.label;
    try { localStorage.setItem(ZIP_KEY, zip); } catch (e) {}
    document.getElementById('zipInput').value = zip;
    place({ coords: { latitude: found.lat, longitude: found.lng } });
    msg.textContent = '';
  } catch (e) {
    msg.textContent = e instanceof TypeError ? 'ZIP lookup is unavailable. Try again.' : e.message;
  }
}

function viewState(code) {
  sim.state = code;
  if (code) {
    const [, south, west, north, east] = STATES[code];
    refs.map.fitBounds([[south, west], [north, east]]);
  } else if (here) refs.map.setView([here.lat, here.lng], 6);
  else refs.map.fitBounds([[6, -130], [61, -50]]);
  renderStormList();
}
let watch = null, lastCheck = 0, mine = [];

export const myAlerts = () => mine;

function banner(html, tone = '') {
  const el = document.getElementById('areaBanner');
  if (!el) return;
  el.innerHTML = html;
  el.dataset.tone = tone;
}

// Mark the listed storms whose alert covers the user.
export function markCovering() {
  const ids = new Set(mine.map(p => p.id));
  appData.storms.forEach(s => { s.coversMe = ids.has(s.alertId); });
}

const areaName = () => (zipLabel ? esc(zipLabel) : 'Your area');

export async function refreshMyAlerts() {
  if (!here) return;
  lastCheck = Date.now();
  const at = here;
  try {
    const found = await loadPointAlerts(at.lat, at.lng);
    if (here !== at) return; // the area changed while we were waiting
    mine = found;
    banner(mine.length
      ? `<b>⚠ ${areaName()} · ${mine.map(p => esc(p.event)).filter((v, i, all) => all.indexOf(v) === i).join(' · ')}</b><br><small>Tap for details and safety steps</small>`
      : `<b>${areaName()}:</b> no active NWS alerts right now<br><small>Conditions can change. Tap for details.</small>`, mine.length ? 'alert' : 'clear');
  } catch {
    if (here !== at) return;
    banner('<b>Couldn’t check your area.</b><br><small>Check weather.gov directly.</small>', 'alert');
  }
  markCovering();
  renderStormList();
}

function place(position) {
  const first = !here;
  const moved = here && (Math.abs(here.lat - position.coords.latitude) > .02 || Math.abs(here.lng - position.coords.longitude) > .02);
  here = { lat: position.coords.latitude, lng: position.coords.longitude };
  sim.here = here;
  if (!marker) marker = L.circleMarker([here.lat, here.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1e90ff', fillOpacity: 1 }).bindTooltip(zipLabel ? 'ZIP area' : 'You').addTo(refs.map);
  else marker.setLatLng([here.lat, here.lng]);
  if (first) {
    sim.sort = 'near';
    document.getElementById('sortSelect').value = 'near';
    refs.map.setView([here.lat, here.lng], 6);
    if (!zipLabel) document.getElementById('myAreaBtn').textContent = '📍 Centre on me';
    sim.state = '';
    document.getElementById('stateSelect').value = '';
    renderStormList();
  }
  if (first || moved || Date.now() - lastCheck > 60000) refreshMyAlerts();
}

function failed() {
  if (here) return;
  stopLocation();
  banner('<b>Location is off.</b><br><small>Allow location access, then tap “Use my location”.</small>', 'alert');
}

export function startLocation() {
  if (!navigator.geolocation) return failed();
  if (zipLabel) stopLocation(); // switch from the typed ZIP to GPS
  if (watch !== null) { if (here) { refs.map.setView([here.lat, here.lng], 7); } return; }
  try { localStorage.setItem(KEY, '1'); } catch (e) {}
  watch = navigator.geolocation.watchPosition(place, failed, { maximumAge: 60000, timeout: 15000 });
}

export function stopLocation() {
  if (watch !== null) navigator.geolocation.clearWatch(watch);
  watch = null; here = null; sim.here = null; mine = []; zipLabel = '';
  try { localStorage.removeItem(ZIP_KEY); } catch (e) {}
  if (marker) { marker.remove(); marker = null; }
  if (sim.sort === 'near') { sim.sort = 'latest'; document.getElementById('sortSelect').value = 'latest'; }
  try { localStorage.removeItem(KEY); } catch (e) {}
  const btn = document.getElementById('myAreaBtn');
  if (btn) btn.textContent = '📍 Use my location';
  banner('');
  markCovering();
  renderStormList();
}

export function initLocal() {
  document.getElementById('radarToggle').onchange = () => updateRadar();
  const btn = document.getElementById('myAreaBtn');
  btn.textContent = '📍 Use my location';
  btn.onclick = startLocation;
  document.getElementById('areaBanner').onclick = () => {
    if (!here) return;
    showModal('Alerts for my area', alertsHtml(mine) + '<button class="btn" id="stopLoc">Stop using my location</button>', 320, 120);
    document.getElementById('stopLoc').onclick = () => { document.getElementById('modalClose').click(); stopLocation(); };
  };
  document.getElementById('zipForm').onsubmit = e => {
    e.preventDefault();
    useZip(document.getElementById('zipInput').value.trim());
  };
  const states = document.getElementById('stateSelect');
  Object.entries(STATES).forEach(([code, [name]]) => states.add(new Option(name, code)));
  states.onchange = () => viewState(states.value);
  // Returning visitors get the area they chose last time.
  try {
    const zip = localStorage.getItem(ZIP_KEY);
    if (zip) useZip(zip);
    else if (localStorage.getItem(KEY) === '1') startLocation();
  } catch (e) {}
  updateRadar();
}
