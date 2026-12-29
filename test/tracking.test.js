import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMotion, adaptAlert } from '../js/sources/nws.js';
import { mergeRefresh, createLabeller } from '../js/live.js';
import { arrange, ago } from '../js/listing.js';

const motion = t => `2026-12-29T${t}:00-00:00...storm...270DEG...30KT...35.0,-98.0`;
const feature = (t, areaDesc = 'A') => ({ geometry: { type: 'Polygon', coordinates: [[[-98, 35], [-97, 35], [-97, 36], [-98, 35]]] },
  properties: { id: t, event: 'Tornado Warning', severity: 'Extreme', areaDesc, sent: `2026-12-29T${t}:00Z`,
    parameters: { eventMotionDescription: [motion(t)], VTEC: ['/O.CON.KOUN.TO.W.0001.x/'], maxWindGust: ['70 MPH'] } } });

test('motion bearing is flipped into a heading', () => {
  const m = parseMotion(motion('12:00'));
  assert.equal(m.headingDeg, 90);
  const s = adaptAlert(feature('12:00'), 0);
  assert.equal(s.heading, 'E');
  assert.equal(s.speed, 35);
  assert.equal(s.wind, 70);
  assert.ok(s.proj[3][1] > s.lng);
  assert.equal(parseMotion('garbage'), null);
});

test('a line of storms uses the mean point', () => {
  const m = parseMotion('t...storm...180DEG...10KT...35,-98 37,-96');
  assert.deepEqual([m.lat, m.lng, m.headingDeg], [36, -97, 0]);
});

test('a trail builds up across updates, even if counties change', () => {
  const label = createLabeller();
  const res = f => ({ storms: [adaptAlert(f, 0)], emps: [], meta: { mode: 'nws', degraded: false } });
  const a = mergeRefresh(null, res(feature('12:00')), { label, now: 1 });
  const b = mergeRefresh(a, res(feature('12:05', 'B')), { label, now: 2 });
  assert.equal(b.storms[0].id, 'TOR-1');
  assert.equal(b.storms[0].track.length, 2);
  assert.equal(b.added, 0);
});

test('list sorting, filtering and ages', () => {
  const s = [{ type: 'Tornado', intensity: .5, sentAt: '2026-12-29T10:00:00Z', lat: 40, lng: -90 },
    { type: 'Storm', intensity: .9, sentAt: '2026-12-29T09:00:00Z', lat: 30, lng: -90 }];
  assert.equal(arrange(s)[0], s[0]);
  assert.equal(arrange(s, { sort: 'severe' })[0], s[1]);
  assert.equal(arrange(s, { sort: 'near', here: { lat: 31, lng: -90 } })[0], s[1]);
  assert.equal(arrange(s, { filter: 'tornado' }).length, 1);
  assert.equal(ago('2026-12-29T10:00:00Z', Date.parse('2026-12-29T11:05:00Z')), '1 h 5 min ago');
});
