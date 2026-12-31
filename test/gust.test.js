import test from 'node:test';
import assert from 'node:assert/strict';
import { gustFromText, adaptAlert } from '../js/sources/nws.js';

test('gust speed is read from alert wording', () => {
  assert.equal(gustFromText('West winds 30 to 40 mph with gusts of\n55 to 70 mph.'), 70);
  assert.equal(gustFromText('Winds gusting as high as 65 mph.'), 65);
  assert.equal(gustFromText('South winds with gusts up to 50 kt.'), 58);
  assert.equal(gustFromText('Heavy rain. Gusty winds. Speeds near 40 mph.'), undefined);
});

test('a reported max gust wins over the wording', () => {
  const s = adaptAlert({ geometry: { type: 'Point', coordinates: [-118, 34] }, properties: {
    event: 'Severe Thunderstorm Warning', description: 'Gusts up to 40 mph.', parameters: { maxWindGust: ['60 MPH'] }
  } }, 0);
  assert.equal(s.wind, 60);
});
