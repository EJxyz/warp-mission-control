import { test } from 'node:test';
import assert from 'node:assert/strict';
import { radarUrl, loadPointAlerts, alertsHtml } from '../js/local.js';

test('radar tiles are re-requested every five minutes', () => {
  assert.notEqual(radarUrl(0), radarUrl(300000));
  assert.equal(radarUrl(0), radarUrl(299999));
});

test('location alerts include zone-wide ones, skip cancels and escape text', async () => {
  const fetchFn = async () => ({ ok: true, json: async () => ({ features: [
    { properties: { event: 'Flood Watch', headline: '<img>', messageType: 'Update' }, geometry: null },
    { properties: { event: 'Old', messageType: 'Cancel' } }] }) });
  const alerts = await loadPointAlerts(34, -118, fetchFn);
  assert.deepEqual(alerts.map(a => a.event), ['Flood Watch']);
  assert.ok(!alertsHtml(alerts).includes('<img>'));
  assert.match(alertsHtml([]), /no active alerts/);
});
