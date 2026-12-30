import test from 'node:test';
import assert from 'node:assert/strict';
import { adaptAlert, classifyType } from '../js/sources/nws.js';
import { arrange } from '../js/listing.js';

const gale = adaptAlert({ properties: {
  event: 'Gale Warning', severity: 'Moderate', senderName: 'NWS Los Angeles/Oxnard CA',
  geocode: { UGC: ['PZZ645'] }
} }, 0, [34.5, -121]);

test('offshore wind warnings are mapped', () => {
  assert.equal(gale.type, 'Wind');
  assert.equal(classifyType('Storm Warning'), 'Wind');
  assert.equal(classifyType('Tropical Storm Warning'), 'Hurricane');
});

test('offshore warnings show under the state and the marine filter', () => {
  assert.equal(arrange([gale], { state: 'CA' }).length, 1);
  assert.equal(arrange([gale], { filter: 'marine' }).length, 1);
});
