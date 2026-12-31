// NWS / NOAA source adapter (https://www.weather.gov/documentation/services-web-api).
//
// Fetches ACTIVE ALERTS from api.weather.gov and adapts storm-relevant alerts
// into normalized OBSERVED storm entities. US-only (NWS jurisdiction).
//
// Verified against a real /alerts/active feature (Sep 2026): properties carry
// event/severity/certainty/urgency/headline/areaDesc/effective/expires/senderName
// exactly as mapped below; geometry is a GeoJSON Polygon of [lng,lat] rings.
//
// Notes / limitations:
// - `User-Agent` is a forbidden header for browser fetch(), so the custom UA we
//   pass is dropped in-browser (the browser sends its own, which NWS accepts).
//   It only takes effect in non-browser callers. We rely on Accept: application/geo+json.
// - The `limit` query param is NOT supported by /alerts/active (returns 400) — we
//   never send it and instead cap results client-side.
// - Many alerts have null geometry (they reference forecast zones, not polygons).
//   Those are skipped for map placement but could be resolved via /zones later.
// - This is alerts data, not hurricane track vectors — no synthetic track/proj here.
//   Live hurricane positions + tracks come from the NHC source (sources/nhc.js).

import { STATES } from '../states.js';
import { makeStorm, Provenance } from '../model.js';
import { synthTrack } from './nhc.js';
import { resolveZones, zonePosition } from './zones.js';

const KT_TO_MPH = 1.15078;
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

// Parse "<time>...storm...250DEG...19KT...34.65,-102.78[ lat,lng ...]".
// The bearing is where the storm is coming FROM, so the heading is flipped.
// Several points describe a line of storms; their mean is used as its position.
export function parseMotion(text) {
  const m = /^(.+?)\.\.\.[^.]+\.\.\.(\d{1,3})DEG\.\.\.(\d{1,3})KT\.\.\.(.+)$/.exec(String(text || '').trim());
  if (!m) return null;
  const pts = m[4].trim().split(/\s+/).map(p => p.split(',').map(Number))
    .filter(p => p.length === 2 && p.every(Number.isFinite));
  if (!pts.length) return null;
  const mean = i => +(pts.reduce((a, p) => a + p[i], 0) / pts.length).toFixed(3);
  return { at: m[1], headingDeg: (Number(m[2]) + 180) % 360, kt: Number(m[3]), lat: mean(0), lng: mean(1) };
}

// Watches and most warnings give gust speeds only in their wording, e.g.
// "gusts up to 65 mph" or "gusts of 40 kt". Returns the highest, in mph.
export function gustFromText(text = '') {
  const found = [...String(text).matchAll(/\bgust(?:s|ing)?\b[^.;]*?(\d{2,3})\s*(mph|kt|knots)\b/gi)]
    .map(m => Math.round(Number(m[1]) * (m[2].toLowerCase() === 'mph' ? 1 : KT_TO_MPH)));
  return found.length ? Math.max(...found) : undefined;
}

// Storm movement and hazard details, only where NWS actually reports them.
function tracking(params = {}) {
  const first = k => Array.isArray(params[k]) ? params[k][0] : undefined;
  const out = {};
  const gust = parseInt(first('maxWindGust'), 10);
  if (gust > 0) out.wind = gust;
  const hail = parseFloat(first('maxHailSize'));
  if (hail > 0) out.hail = hail;
  if (first('tornadoDetection')) out.detection = first('tornadoDetection');
  const mo = parseMotion(first('eventMotionDescription'));
  if (mo) {
    out.lat = mo.lat; out.lng = mo.lng; out.motionAt = mo.at;
    out.speed = Math.round(mo.kt * KT_TO_MPH);
    if (mo.kt > 0) {
      out.heading = COMPASS[Math.round(mo.headingDeg / 22.5) % 16];
      // Next hour in 15-minute steps, assuming the motion holds.
      out.proj = synthTrack(mo.lat, mo.lng, mo.headingDeg, mo.kt, 4, .25);
      out.trackApprox = true;
    }
  }
  return out;
}

const BASE = 'https://api.weather.gov';

// Alert `event` strings we treat as storm systems worth mapping.
export const STORM_EVENTS = [
  'Tornado Warning', 'Tornado Watch',
  'Severe Thunderstorm Warning', 'Severe Thunderstorm Watch',
  'Hurricane Warning', 'Hurricane Watch',
  'Tropical Storm Warning', 'Tropical Storm Watch',
  'Storm Surge Warning', 'Storm Surge Watch',
  'Special Marine Warning', 'Storm Warning', 'Gale Warning', 'Flash Flood Warning',
  'Flood Warning', 'Flood Watch',
  'High Wind Warning', 'High Wind Watch',
  'Winter Storm Warning', 'Winter Storm Watch', 'Blizzard Warning'
];

// Map NWS severity → a 0..1 intensity proxy + a display color.
const SEVERITY = {
  Extreme:  { intensity: 0.95, color: '#ff4b4b' },
  Severe:   { intensity: 0.78, color: '#ff9e2f' },
  Moderate: { intensity: 0.55, color: '#ffd64a' },
  Minor:    { intensity: 0.35, color: '#38e0ff' },
  Unknown:  { intensity: 0.30, color: '#a8becb' }
};

// Classify the coarse storm "type" from the event text (for icon selection).
export function classifyType(event = '') {
  if (/Hurricane|Tropical|Surge/i.test(event)) return 'Hurricane';
  if (/Tornado/i.test(event)) return 'Tornado';
  if (/Flood/i.test(event)) return 'Flood';
  if (/High Wind|^(Storm|Gale) Warning$/i.test(event)) return 'Wind';
  if (/Winter|Blizzard/i.test(event)) return 'Winter';
  return 'Storm';
}

// Compute a representative [lat, lng] from GeoJSON geometry (mean of the first
// ring's vertices). NWS coordinates are [lng, lat]. Handles Polygon, MultiPolygon
// and Point; returns null for anything unmappable (e.g. zone-only alerts).
export function centroid(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'Point' && Array.isArray(geometry.coordinates)) {
    const [lng, lat] = geometry.coordinates;
    return Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : null;
  }
  let ring = null;
  if (geometry.type === 'Polygon') ring = geometry.coordinates && geometry.coordinates[0];
  else if (geometry.type === 'MultiPolygon') ring = geometry.coordinates && geometry.coordinates[0] && geometry.coordinates[0][0];
  if (!Array.isArray(ring) || !ring.length) return null;
  // GeoJSON rings are closed (last vertex duplicates the first); drop it so the
  // mean isn't skewed toward that point.
  const pts = (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1])
    ? ring.slice(0, -1) : ring;
  let sx = 0, sy = 0, n = 0;
  for (const c of pts) {
    if (!Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    sx += c[0]; sy += c[1]; n++;
  }
  return n ? [sy / n, sx / n] : null;
}

// State codes come from the zone/county ids, e.g. "CAZ383" -> CA. Offshore zones
// (e.g. "PZZ645") name no state, so use the issuing office's: "... Oxnard CA".
function statesOf(p) {
  const codes = ((p.geocode && p.geocode.UGC) || []).map(u => u.slice(0, 2));
  const office = / ([A-Z]{2})$/.exec(p.senderName || '');
  if (office && STATES[office[1]] && codes.some(c => !STATES[c])) codes.push(office[1]);
  return [...new Set(codes)];
}

export function adaptAlert(feature, i, zonePos = null) {
  const p = feature.properties || {};
  if (!STORM_EVENTS.includes(p.event)) return null;
  const own = centroid(feature.geometry);
  const pos = own || zonePos;
  if (!pos) return null; // no polygon, and its zone isn't looked up yet
  const sev = SEVERITY[p.severity] || SEVERITY.Unknown;
  return makeStorm({
    id: p.id || feature.id || `NWS-${i}`,
    // Warnings describe current conditions (observed); watches are forward-looking.
    provenance: /Watch/i.test(p.event) ? Provenance.FORECAST : Provenance.OBSERVED,
    lat: +pos[0].toFixed(3),
    lng: +pos[1].toFixed(3),
    source: 'NWS',
    // State codes come from the zone/county ids, e.g. "CAZ383" -> CA.
    states: statesOf(p),
    approxPos: !own, // placed at the first affected zone, not a warning polygon
    type: classifyType(p.event),
    event: p.event,
    cat: p.severity || 'Unknown',
    severity: p.severity,
    certainty: p.certainty,
    urgency: p.urgency,
    messageType: p.messageType,
    vtec: p.parameters && p.parameters.VTEC && p.parameters.VTEC[0],
    headline: p.headline,
    areaDesc: p.areaDesc,
    effective: p.effective,
    onset: p.onset,
    expires: p.expires,
    ends: p.ends,
    senderName: p.senderName,
    response: p.response,
    instruction: p.instruction,
    intensity: sev.intensity,
    color: sev.color,
    sentAt: p.sent || p.effective,
    wind: gustFromText(p.description),
    ...tracking(p.parameters), // a measured max gust replaces the wording's
    // The real warning-area polygon (GeoJSON geometry, [lng,lat] rings). Drawn on
    // the map and used for the population-in-harm's-way estimate. The centroid
    // (lat/lng above) is kept only as a label/marker anchor.
    alertGeometry: feature.geometry
    // `wind` (max gust), `heading`, `speed` and `proj` exist only when NWS
    // reports them. UI must tolerate these being undefined.
  });
}

/**
 * Load active storm-relevant alerts from NWS.
 * @param {object} [opts]
 * @param {string} [opts.area]      two-letter US state/marine code to scope results
 * @param {number} [opts.max=200]   client-side cap on mapped storms (API has no `limit`)
 * @param {number} [opts.timeoutMs=12000]
 */
export async function load({ area, max = 600, timeoutMs = 12000 } = {}) {
  // No message_type filter: ongoing warnings are re-issued as "Update" messages,
  // and filtering to "Alert" would hide them. Cancellations are dropped below.
  const params = new URLSearchParams({ status: 'actual' });
  if (area) params.set('area', area);
  const url = `${BASE}/alerts/active?${params.toString()}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      headers: {
        'Accept': 'application/geo+json'
        // NOTE: intentionally not setting User-Agent — it's a forbidden header in
        // browser fetch() and would be dropped. Browsers send their own UA, which
        // NWS accepts. (A non-browser caller may add one.)
      },
      signal: ctrl.signal
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`NWS HTTP ${res.status}`);
  const geo = await res.json();
  const features = Array.isArray(geo.features) ? geo.features : [];
  const wanted = features.filter(f => f.properties && f.properties.messageType !== 'Cancel'
    && STORM_EVENTS.includes(f.properties.event));
  const zoneOnly = wanted.filter(f => !centroid(f.geometry));
  // Offshore wind zones go last so they never delay land alerts.
  const offshore = f => /^(Storm|Gale) Warning$/.test(f.properties.event);
  await resolveZones([...zoneOnly].sort((a, b) => offshore(a) - offshore(b)));
  const storms = wanted
    .map((f, i) => adaptAlert(f, i, zonePosition(f))).filter(Boolean)
    .sort((a, b) => b.intensity - a.intensity) // cap drops the least severe
    .slice(0, max);
  return {
    storms,
    emps: [], // NWS has no EMP concept — EMP is always simulated (see model.js)
    meta: {
      source: 'NWS',
      fetchedAt: new Date().toISOString(),
      totalAlerts: features.length,
      mappedStorms: storms.length,
      // Zone-based alerts (many watches, hurricane warnings) carry no shape.
      unmapped: zoneOnly.filter(f => !zonePosition(f)).length,
      note: 'Live NWS active alerts (US only). Watches shown as forecast, warnings as observed.'
    }
  };
}

export const info = { id: 'nws', label: 'NWS active alerts (live, US)', real: true };
