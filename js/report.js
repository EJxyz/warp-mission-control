// Situation Report — a self-contained, printable summary of the current picture.
//
// buildReportHtml(appData) returns a COMPLETE standalone HTML document string
// (its own styles inline) so it can be opened in a new window and printed / saved
// as PDF with no dependencies. It is a pure function of appData for testability.
//
// HONESTY: the report carries the same discipline as the app — a life-safety
// disclaimer, explicit "estimated" labels on the population figure, and the data
// source / provenance so a reader knows exactly what they're looking at.

import { rankAlerts, MAX_SCORE } from './triage.js';
import { isReal, PROVENANCE_META } from './model.js';

// Escape untrusted text (alert headlines/areas come from an external API).
function esc(v) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const dash = v => (v === undefined || v === null || v === '') ? '—' : esc(v);
const num = n => (n === undefined || n === null) ? '—' : Number(n).toLocaleString('en-US');

function sourceLabel(meta = {}) {
  const m = meta.mode;
  const base = m === 'nws' ? 'Live NWS' : m === 'both' ? 'Live NWS + concept EMP' : 'Concept (mock)';
  if (meta.degraded) return base + ' — DEGRADED (fallback to concept data)';
  if (meta.partial) return base + ' — partial (a live source was unavailable)';
  return base;
}

function facilitiesText(entity) {
  const f = entity._facilities;
  if (!f || !f.summary) return '—';
  if (!f.summary.total) return 'none found (OpenStreetMap)';
  return f.summary.breakdown.map(b => `${b.count} × ${esc(b.label)}`).join(', ') + ` (source: ${esc(f.source)})`;
}

function peopleText(entity) {
  const p = entity._popEstimate;
  if (!p || p.people == null) return 'unknown';
  return `≈ ${num(p.people)} (estimated)`;
}

const REPORT_CSS = `
  :root{color-scheme:light}
  *{box-sizing:border-box}
  body{margin:0;padding:28px 32px;font:13px/1.5 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111;background:#fff}
  h1{font-size:20px;margin:0 0 2px}
  h2{font-size:15px;margin:26px 0 8px;border-bottom:2px solid #222;padding-bottom:4px}
  .muted{color:#555}
  .disclaimer{margin:14px 0;padding:10px 12px;border:1px solid #c47f1a;border-left:5px solid #c47f1a;background:#fff7ec;border-radius:5px;font-size:12px}
  .meta{margin:6px 0 0;font-size:12px}
  .meta b{display:inline-block;min-width:110px;color:#333}
  table{width:100%;border-collapse:collapse;margin:8px 0;font-size:12px}
  th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top}
  th{background:#f2f2f2}
  .num{text-align:right;font-variant-numeric:tabular-nums}
  .sim{color:#7a4fd0;font-weight:700}
  .alert-card{border:1px solid #ddd;border-radius:6px;padding:10px 12px;margin:10px 0;page-break-inside:avoid}
  .alert-card h3{margin:0 0 4px;font-size:14px}
  .kv{margin:2px 0}.kv b{display:inline-block;min-width:150px;color:#333}
  .est{color:#b26b00;font-weight:700}
  footer{margin-top:28px;padding-top:10px;border-top:1px solid #ccc;color:#666;font-size:11px}
  .toolbar{display:flex;gap:10px;margin:0 0 20px}.toolbar button{background:#073b53;color:white;border:0;border-radius:5px;padding:9px 14px;font-weight:700;cursor:pointer}
  .sim-disclaimer{border-left:4px solid #7a4fd0;background:#f6f1ff;padding:9px 12px;margin:12px 0}
  thead{display:table-header-group}tr{break-inside:avoid}
  @media screen and (max-width:640px){body{padding:16px;font-size:13px}.toolbar{flex-wrap:wrap}.toolbar button{min-height:44px;flex:1 1 140px}.meta b,.kv b{min-width:0;display:block}table{display:block;max-width:100%;overflow-x:auto}.alert-card{overflow-wrap:anywhere}}
  @media print{body{padding:0}a{color:#000;text-decoration:none}.toolbar{display:none}}
`;

/**
 * Build the full standalone situation-report HTML document.
 * @param {object} appData  { storms, emps, meta }
 * @param {object} [opts]    { now } to inject a fixed timestamp (tests)
 * @returns {string} complete HTML document
 */
export function buildReportHtml(appData = {}, opts = {}) {
  const storms = Array.isArray(appData.storms) ? appData.storms : [];
  const emps = Array.isArray(appData.emps) ? appData.emps : [];
  const meta = appData.meta || {};
  const now = opts.now ? new Date(opts.now) : new Date();
  const ts = now.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  const realStorms = storms.filter(s => isReal(s.provenance));
  const simulated = storms.filter(s => !isReal(s.provenance));
  const simStorms = simulated.length;
  const pct = v => Number.isFinite(v) ? Math.round(v * 100) + '%' : '—';
  const impact = v => Number.isFinite(v) ? Math.round(v) + '%' : '—';
  const simRows = simulated.map(e => `<tr><td><b>${dash(e.id)}</b></td><td>${dash(e.type)}</td><td>${dash(e.cat || e.ef)}</td><td class="num">${dash(e.wind)}</td><td>${dash(e.heading)} / ${dash(e.speed)}</td><td class="num">${pct(e.intensity)}</td><td class="num">${impact(e.pulse)}</td></tr>`).join('');
  const empRows = emps.map(e => `<tr><td><b>${dash(e.id)}</b></td><td>${dash(e.power)}</td><td class="num">${impact(e.impact)}</td><td>SIM — hypothetical</td></tr>`).join('');
  const missingExposure = realStorms.filter(e => !e._popEstimate || e._popEstimate.people == null || !e._facilities || !e._facilities.summary).length;
  const rawTime = meta.lastGoodAt || meta.fetchedAt;
  const dataTime = rawTime ? new Date(rawTime) : null;
  const dataTimestamp = dataTime && Number.isFinite(dataTime.getTime()) ? dataTime.toISOString() : rawTime;
  const scenario = opts.scenario || 'Not specified';
  const missionTime = Number.isFinite(opts.missionTime) ? Math.floor(opts.missionTime) + ' simulated seconds' : '—';
  const ranked = rankAlerts(realStorms);

  // Ranked summary table (real alerts).
  const rankRows = ranked.length
    ? ranked.map((r, i) => {
        const e = r.entity;
        return `<tr>
          <td class="num">${i + 1}</td>
          <td><b>${dash(e.id)}</b><br><span class="muted">${dash(e.event || e.type)}</span></td>
          <td>${dash(e.severity)}</td>
          <td>${dash((PROVENANCE_META[e.provenance] || {}).label)}</td>
          <td class="num">${e._popEstimate && e._popEstimate.people != null ? '≈ ' + num(e._popEstimate.people) : '—'}</td>
          <td class="num">${e._facilities && e._facilities.summary ? e._facilities.summary.total : '—'}</td>
          <td class="num"><b>${r.score}</b> / ${MAX_SCORE}</td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="7" class="muted">No live (observed/forecast) alerts.</td></tr>`;

  // Per-alert detail cards.
  const detailCards = ranked.map((r, i) => {
    const e = r.entity;
    return `<div class="alert-card">
      <h3>#${i + 1} · ${dash(e.id)} — ${dash(e.event || e.type)}</h3>
      <div class="kv"><b>Provenance</b> ${dash((PROVENANCE_META[e.provenance] || {}).label)}</div>
      <div class="kv"><b>Severity / Urgency</b> ${dash(e.severity)} / ${dash(e.urgency)}</div>
      <div class="kv"><b>Area</b> ${dash(e.areaDesc)}</div>
      ${e.headline ? `<div class="kv"><b>Headline</b> ${esc(e.headline)}</div>` : ''}
      <div class="kv"><b>People in area</b> <span class="est">${peopleText(e)}</span></div>
      <div class="kv"><b>Critical facilities</b> ${facilitiesText(e)}</div>
      <div class="kv"><b>Exposure score</b> ${r.score} / ${MAX_SCORE}</div>
    </div>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WARP Situation Report — ${ts}</title><style>${REPORT_CSS}</style></head>
<body>
  <div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button><button id="downloadReport">Download HTML report</button></div>
  <h1>WARP Situation Report</h1>
  <div class="meta muted">Generated ${ts}</div>
  <div class="meta"><b>Data source</b> ${esc(sourceLabel(meta))}</div>
  <div class="meta"><b>Data timestamp</b> ${dash(dataTimestamp)}</div>
  ${meta.stale ? '<div class="disclaimer">Live weather data is stale; this report uses the last available data.</div>' : ''}
  ${meta.note ? `<div class="meta muted">${esc(meta.note)}</div>` : ''}
  <div class="meta"><b>Report scope</b> All loaded records (not limited to the dashboard filter)</div>

  <div class="disclaimer">
    <b>⚠ Situational-awareness aid — not an official warning system.</b>
    Data may be delayed, incomplete, or estimated, and the absence of an alert here does not mean an area is safe.
    People-in-area figures are <b>rough estimates</b>, not authoritative counts. For life-safety decisions rely on the
    National Weather Service (weather.gov) and local emergency management.
  </div>

  <h2>Summary</h2>
  <div class="meta"><b>Active alerts</b> ${storms.length} (${realStorms.length} real, <span class="sim">${simStorms} simulated</span>)</div>
  <div class="meta"><b>EMP sources</b> ${emps.length} (all simulated)</div>

  ${realStorms.length ? `<h2>Live alerts ranked by exposure</h2>
  <div class="muted">${missingExposure} of ${realStorms.length} records have incomplete population or facility estimates. Rankings use available cached estimates; missing values are unknown and may lower the score.</div>` : '<h2>Live weather</h2><p class="muted">No live (observed/forecast) alerts are included in this snapshot. This does not establish safe conditions.</p>'}
  ${realStorms.length ? `
  <table>
    <thead><tr><th>#</th><th>Alert</th><th>Severity</th><th>Origin</th><th>People (est.)</th><th>Facilities</th><th>Score</th></tr></thead>
    <tbody>${rankRows}</tbody>
  </table>
  <div class="muted" style="font-size:11px">Score is a transparent prioritization aid (max ${MAX_SCORE}), not an official risk index. People figures are estimates.</div>

  ${detailCards ? `<h2>Alert detail</h2>${detailCards}` : ''}` : ''}
  ${simStorms || emps.length || meta.mode === 'mock' ? `<h2>Hypothetical simulation results</h2>
  <div class="sim-disclaimer"><b>SIM — research concept only.</b> EMP impact and exposure values are illustrative model outputs, not measured weather effects, probabilities of success, or evidence that EMP can mitigate a storm.</div>
  <div class="meta"><b>Scenario</b> ${esc(scenario)} (selected scenario label)</div>
  <div class="meta"><b>Playback time</b> ${esc(missionTime)}</div>
  <div class="meta"><b>Simulated storms</b> ${simStorms}</div>
  ${simStorms ? `<table><thead><tr><th>Storm ID</th><th>Type</th><th>Class</th><th>Wind (mph)</th><th>Heading / speed</th><th>Model intensity</th><th>Model exposure</th></tr></thead><tbody>${simRows}</tbody></table>` : '<p class="muted">No synthetic storm records in this mode. Live alerts are never reported as simulated mitigation results.</p>'}
  <h2>Simulated pulse summary</h2>
  ${emps.length ? `<table><thead><tr><th>Source ID</th><th>Model power label</th><th>Illustrative impact</th><th>Origin</th></tr></thead><tbody>${empRows}</tbody></table>` : '<p class="muted">No simulated pulse sources in this snapshot.</p>'}
  ` : ''}

  <footer>WARP Mission Control — concept / research build. Real (observed/forecast) and simulated data are kept separate; simulated items are labeled. This report reflects the app state at generation time only.</footer>
  <script>
  document.getElementById('downloadReport').addEventListener('click', function () {
    const blob = new Blob(['<!DOCTYPE html>\\n' + document.documentElement.outerHTML], {type:'text/html'});
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = 'WARP-Situation-Report-' + new Date().toISOString().replace(/[:.]/g,'-') + '.html';
    a.click(); setTimeout(function(){URL.revokeObjectURL(url)}, 60000);
  });
  </script>
</body></html>`;
}

