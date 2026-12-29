import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertKey, createLabeller, mergeRefresh, createPoller } from '../js/live.js';

const NOW = Date.parse('2026-12-29T12:00:00Z');
const later = '2026-12-29T13:00:00Z';
const geo = { type: 'Polygon', coordinates: [] };
const alert = (id, extra = {}) => ({ id, source: 'NWS', provenance: 'observed', event: 'Tornado Warning', areaDesc: 'A', intensity: .9, expires: later, alertGeometry: geo, ...extra });
const result = (storms, meta = {}) => ({ storms, emps: [], meta: { mode: 'nws', degraded: false, ...meta } });
const first = storms => mergeRefresh(null, result(storms), { now: NOW });

test('an updated alert keeps its short label', () => {
  const label = createLabeller();
  const vtec = '/O.NEW.KTLX.TO.W.0012.261229T1200Z-261229T1300Z/';
  const a = label(alert('urn:1', { vtec }));
  const b = label(alert('urn:2', { vtec: vtec.replace('NEW', 'CON') }));
  assert.equal(a.id, 'TOR-1');
  assert.equal(b.id, 'TOR-1');
  assert.equal(b.alertId, 'urn:2');
  assert.equal(label(alert('urn:3')).id, 'TOR-2');
  assert.notEqual(alertKey(alert('x', { vtec })), alertKey(alert('x', { vtec, areaDesc: 'B' })));
});

test('a failed refresh keeps the last real alerts and marks them stale', () => {
  const prev = first([alert('a'), alert('b', { expires: '2026-12-29T12:01:00Z' })]);
  const out = mergeRefresh(prev, result([{ id: 'H1', provenance: 'simulated' }], { degraded: true, error: 'offline' }), { now: NOW + 120000 });
  assert.deepEqual(out.storms.map(s => s.id), ['a']); // ended alert dropped, no mock data
  assert.equal(out.meta.stale, true);
  assert.equal(out.meta.lastGoodAt, NOW);
});

test('new alerts are counted and cached exposure survives', () => {
  const prev = first([alert('a')]);
  prev.storms[0]._popEstimate = { people: 5 };
  const out = mergeRefresh(prev, result([alert('a'), alert('c')]), { now: NOW + 60000 });
  assert.equal(out.added, 1);
  assert.equal(out.storms.find(s => s.id === 'a')._popEstimate.people, 5);
});

test('a partial failure keeps the failed source storms', () => {
  const prev = first([alert('a'), alert('n', { source: 'NHC', expires: undefined })]);
  const out = mergeRefresh(prev, result([alert('a')], { partial: true, sources: { nhc: { error: 'x' } } }), { now: NOW });
  assert.deepEqual(out.storms.map(s => s.id).sort(), ['a', 'n']);
});

test('switching mode replaces everything', () => {
  const prev = first([alert('a')]);
  const out = mergeRefresh(prev, { storms: [], emps: ['e'], meta: { mode: 'both', degraded: false } }, { now: NOW });
  assert.deepEqual(out.storms, []);
  assert.deepEqual(out.emps, ['e']);
});

test('poller never overlaps runs and pauses while hidden', async () => {
  let calls = 0, hidden = false, queued = null, t = 0, release;
  const p = createPoller(() => { calls++; return new Promise(r => { release = r; }); }, {
    intervalMs: 100, isHidden: () => hidden, now: () => t,
    setTimer: fn => { queued = fn; return 1; }, clearTimer: () => {}
  });
  const run = p.run();
  p.run();
  await Promise.resolve();
  assert.equal(calls, 1);
  release(); await run;
  hidden = true; queued();
  assert.equal(calls, 1);
  hidden = false; t = 500; p.resume();
  await Promise.resolve();
  assert.equal(calls, 2);
  release();
});
