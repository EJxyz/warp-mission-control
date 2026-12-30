import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookupZip } from '../js/local.js';
import { adaptAlert } from '../js/sources/nws.js';
import { arrange } from '../js/listing.js';
import { STATES } from '../js/states.js';

test('a ZIP code becomes a position, and bad ones explain why', async () => {
  const ok = async () => ({ ok: true, status: 200, json: async () => ({ places: [{ 'place name': 'Beverly Hills', latitude: '34.0901', longitude: '-118.4065' }] }) });
  assert.deepEqual(await lookupZip('90210', ok), { lat: 34.0901, lng: -118.4065, label: '90210 Beverly Hills' });
  await assert.rejects(lookupZip('9021', ok), /5-digit/);
  await assert.rejects(lookupZip('00000', async () => ({ ok: false, status: 404 })), /found/);
});

test('alerts can be viewed by state', () => {
  const s = adaptAlert({ geometry: { type: 'Point', coordinates: [-118, 34] }, properties: { event: 'Flood Watch', geocode: { UGC: ['CAZ383', 'CAC037', 'NVZ001'] } } }, 0);
  assert.deepEqual(s.states, ['CA', 'NV']);
  assert.equal(arrange([s], { state: 'CA' }).length, 1);
  assert.equal(arrange([s], { state: 'TX' }).length, 0);
  assert.equal(STATES.CA[0], 'California');
});
