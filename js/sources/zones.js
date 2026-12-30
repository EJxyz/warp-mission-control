// Many watches and warnings name forecast zones instead of drawing a polygon.
// Look up the zone's shape so those alerts can still be placed and measured.

const cache = new Map();   // zone url -> [lat, lng]
const pending = new Map(); // zone url -> promise, so a zone is fetched once

// Mean of the vertices of the largest ring (skips small offshore islands).
export function zoneCenter(geometry) {
  if (!geometry) return null;
  if (geometry.type === 'GeometryCollection') return (geometry.geometries || []).map(zoneCenter).find(Boolean) || null;
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  const ring = polys.map(p => p[0] || []).sort((a, b) => b.length - a.length)[0];
  if (!ring || !ring.length) return null;
  const mean = i => +(ring.reduce((a, c) => a + c[i], 0) / ring.length).toFixed(3);
  return [mean(1), mean(0)];
}

export const zoneUrlOf = f => {
  const url = f && f.properties && (f.properties.affectedZones || [])[0];
  return typeof url === 'string' && url.startsWith('https://api.weather.gov/zones/') ? url : null;
};

export const zonePosition = f => cache.get(zoneUrlOf(f)) || null;

function lookup(url, fetchFn) {
  if (!pending.has(url)) {
    pending.set(url, fetchFn(url, { headers: { Accept: 'application/geo+json' } })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { const c = j && zoneCenter(j.geometry); if (c) cache.set(url, c); })
      .catch(() => {})
      .finally(() => pending.delete(url)));
  }
  return pending.get(url);
}

/**
 * Fill the cache for these alerts. Returns after `waitMs` at the latest; slower
 * lookups keep going and are picked up on the next refresh.
 */
export async function resolveZones(features, { fetchFn = fetch, limit = 150, concurrency = 6, waitMs = 5000 } = {}) {
  const queue = [...new Set(features.map(zoneUrlOf).filter(u => u && !cache.has(u)))].slice(0, limit);
  const worker = async () => { while (queue.length) await lookup(queue.shift(), fetchFn); };
  let timer;
  await Promise.race([
    Promise.all(Array.from({ length: concurrency }, worker)),
    new Promise(r => { timer = setTimeout(r, waitMs); })
  ]);
  clearTimeout(timer);
}
