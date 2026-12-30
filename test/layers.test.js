import test from 'node:test';
import assert from 'node:assert/strict';
import { windGrid, windUrl } from '../js/layers.js';

test('wind points stay inside the visible map', () => {
  const pts = windGrid({ south: 30, west: -130, north: 45, east: -110 });
  assert.equal(pts.length, 30);
  assert.ok(pts.every(([la, lo]) => la > 30 && la < 45 && lo > -130 && lo < -110));
  assert.match(windUrl(pts), /wind_speed_unit=mph/);
});
