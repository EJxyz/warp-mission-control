// Tests for the situation-report builder (pure function).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildReportHtml } from '../js/report.js';

const FIXED = '2026-09-14T12:00:00Z';

// A small appData with one real alert (with cached exposure), one simulated
// storm, and one EMP source.
function sampleData() {
  return {
    storms: [
      {
        id: 'NWS-1', provenance: 'observed', event: 'Tornado Warning', type: 'Tornado',
        severity: 'Extreme', urgency: 'Immediate', certainty: 'Observed',
        areaDesc: 'Cleveland County, OK', headline: 'Tornado Warning until 8:45 PM',
        color: '#ff4b4b', lat: 35.2, lng: -97.4,
        _popEstimate: { people: 123456, approximate: true },
        _facilities: { source: 'OpenStreetMap', summary: { total: 3, byType: { hospital: 1, school: 2 }, breakdown: [
          { type: 'hospital', label: 'Hospital', count: 1 }, { type: 'school', label: 'School', count: 2 }
        ] } }
      },
      { id: 'SIM-1', provenance: 'simulated', type: 'Hurricane', severity: 'Severe', color: '#20bfff', lat: 29, lng: -90 }
    ],
    emps: [{ id: 'P1', provenance: 'simulated', lat: 34, lng: -113 }],
    meta: { mode: 'nws', degraded: false, partial: false }
  };
}

test('buildReportHtml returns a complete standalone HTML document', () => {
  const html = buildReportHtml(sampleData(), { now: FIXED });
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<\/html>\s*$/);
  assert.match(html, /<style>/); // self-contained styling
});

test('report includes the life-safety disclaimer and timestamp', () => {
  const html = buildReportHtml(sampleData(), { now: FIXED });
  assert.match(html, /not an official warning system/i);
  assert.match(html, /2026-09-14 12:00:00 UTC/);
});

test('report shows data source and real/simulated counts', () => {
  const html = buildReportHtml(sampleData(), { now: FIXED });
  assert.match(html, /Live NWS/);
  assert.match(html, /1 real/);
  assert.match(html, /1 simulated/);
  assert.match(html, /EMP sources<\/b> 1/);
});

test('report lists the real alert with estimated people (labeled) and facilities', () => {
  const html = buildReportHtml(sampleData(), { now: FIXED });
  assert.match(html, /NWS-1/);
  assert.match(html, /Tornado Warning/);
  assert.match(html, /≈ 123,456 \(estimated\)/); // people labeled estimated
  assert.match(html, /1 × Hospital/);
  assert.match(html, /2 × School/);
});

test('report escapes untrusted alert text (no raw injection)', () => {
  const d = sampleData();
  d.storms[0].headline = 'Danger <script>alert(1)</script>';
  const html = buildReportHtml(d, { now: FIXED });
  assert.ok(!html.includes('<script>alert(1)</script>'), 'raw script must be escaped');
  assert.match(html, /&lt;script&gt;/);
});

test('report handles empty / mock data gracefully', () => {
  const html = buildReportHtml({ storms: [], emps: [], meta: { mode: 'mock' } }, { now: FIXED });
  assert.match(html, /Concept \(mock\)/);
  assert.match(html, /No live \(observed\/forecast\) alerts/);
  assert.match(html, /not an official warning system/i);
});

test('degraded data source is surfaced in the report', () => {
  const d = sampleData();
  d.meta = { mode: 'nws', degraded: true, error: 'network' };
  const html = buildReportHtml(d, { now: FIXED });
  assert.match(html, /DEGRADED/);
});

test('concept report includes storm details, pulse summary and scenario', () => {
  const d = sampleData();
  d.storms = [{id:'H1',provenance:'simulated',type:'Hurricane',cat:'CAT 3',wind:125,intensity:0.75,pulse:10}];
  d.emps = [{id:'P1',provenance:'simulated',power:'Medium',impact:63}];
  d.meta = {mode:'mock'};
  const html = buildReportHtml(d, {now:FIXED, scenario:'Gulf Track', missionTime:17});
  for (const expected of ['H1','CAT 3','75%','P1','63%','Gulf Track','17 simulated seconds','research concept only','Print / Save as PDF','Download HTML report']) assert.ok(html.includes(expected), expected);
  assert.ok(!html.includes('Live alerts ranked by exposure'));
});
test('hybrid report separates live alerts and hypothetical sources', () => {
  const d = sampleData();
  d.meta = {mode:'both'};
  const html = buildReportHtml(d, {now:FIXED});
  assert.match(html,/Live alerts ranked by exposure/);
  assert.match(html,/Hypothetical simulation results/);
  assert.match(html,/SIM-1/);
  assert.match(html,/Simulated pulse summary/);
  assert.match(html,/P1/);
});
test('live-only report omits simulated results and discloses incomplete exposure', () => {
  const d = sampleData();
  d.storms = [d.storms[0]];
  delete d.storms[0]._facilities;
  d.emps = [];
  d.meta = {mode:'nws',stale:true,lastGoodAt:Date.parse(FIXED)};
  const html = buildReportHtml(d, {now:FIXED});
  assert.match(html,/1 of 1 records have incomplete/);
  assert.match(html,/Live weather data is stale/);
  assert.match(html,/2026-09-14T12:00:00.000Z/);
  assert.ok(!html.includes('Hypothetical simulation results'));
});
