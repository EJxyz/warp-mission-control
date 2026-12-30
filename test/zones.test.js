import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zoneCenter, resolveZones, zonePosition } from '../js/sources/zones.js';
import { adaptAlert } from '../js/sources/nws.js';
import { arrange } from '../js/listing.js';
import { frameUrl } from '../js/local.js';

const url = 'https://api.weather.gov/zones/forecast/CAZ383';
const feature = { geometry: null, properties: { id: 'w', event: 'Flood Watch', severity: 'Severe', affectedZones: [url] } };

test('zone-only alerts are placed using their zone', async () => {
  let calls = 0;
  const fetchFn = async () => { calls++; return { ok: true, json: async () => ({ geometry: { type: 'Polygon', coordinates: [[[-119, 34], [-117, 34], [-117, 36], [-119, 36]]] } }) }; };
  await resolveZones([feature, feature], { fetchFn });
  await resolveZones([feature], { fetchFn });
  assert.equal(calls, 1);
  const s = adaptAlert(feature, 0, zonePosition(feature));
  assert.deepEqual([s.lat, s.lng, s.type, s.approxPos], [35, -118, 'Flood', true]);
});

test('a slow zone lookup does not hold up the refresh', async () => {
  const slow = { properties: { affectedZones: [url + 'X'] } };
  await resolveZones([slow], { fetchFn: () => new Promise(() => {}), waitMs: 10 });
  assert.equal(zonePosition(slow), null);
  assert.equal(zoneCenter(null), null);
});

test('alerts covering you sort first, then nearest', () => {
  const s = [{ id: 'near', lat: 34, lng: -118 }, { id: 'covers', lat: 40, lng: -100, coversMe: true }];
  assert.equal(arrange(s, { sort: 'near', here: { lat: 34, lng: -118 } })[0].id, 'covers');
});

test('replay frames use the older radar layers', () => {
  assert.match(frameUrl(10, 0), /900913-m10m\//);
  assert.match(frameUrl(0, 0), /900913\//);
});
