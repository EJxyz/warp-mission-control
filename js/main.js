// App entry point: loads normalized data, then initializes modules in order.

import { appData, config, sim } from './state.js';
import { load } from './datasource.js';
import { initModal } from './modal.js';
import { initMap, drawObjects, applyToggles, showFacilities } from './map.js';
import { initCharts, rebuildCharts, recordHistory, clearHistory } from './charts.js';
import { initCalm, syncMode } from './calm.js';
import { initLayers } from './layers.js';
import { initLocal, updateRadar, markCovering, refreshMyAlerts } from './local.js';
import { createPoller, createLabeller, mergeRefresh } from './live.js';
import { renderStormList, updateSummary, renderPulses, renderThumbs, initListControls } from './panels.js';
import { initTimeline } from './timeline.js';
import { initNav, refreshWorkspace } from './nav.js';
import { setPopulationSource } from './population.js';
import { makeCensusSource } from './sources/census.js';

// On-screen live-data panel: source picker, freshness, refresh button.
function statusEl() {
  let el = document.getElementById('sourceStatus');
  if (!el) {
    el = document.createElement('div');
    el.id = 'sourceStatus';
    el.className = 'source-status';
    el.innerHTML = `<div class="live-controls">
        <select id="modeSelect" aria-label="Data source">
          <option value="both">Live weather + EMP sim</option>
          <option value="nws">Live weather only</option>
          <option value="mock">Concept demo</option>
        </select>
        <button class="btn" id="refreshBtn">↻ Refresh</button>
        <button class="btn" id="myAreaBtn">📍 Use my location</button>
      </div>
      <div id="sourceMsg" role="status"></div>
      <div id="sourceAge"></div>`;
    document.querySelector('.map-wrap').appendChild(el);
    el.querySelector('#modeSelect').value = config.mode;
    el.querySelector('#modeSelect').onchange = e => window.WARP.setMode(e.target.value);
    el.querySelector('#refreshBtn').onclick = () => poller.run();
  }
  return el;
}

function updateAge() {
  const at = appData.meta && appData.meta.lastGoodAt;
  const el = document.getElementById('sourceAge');
  if (!el) return;
  const btn = document.getElementById('refreshBtn');
  btn.disabled = poller.busy;
  if (config.mode === 'mock') { el.textContent = ''; return; }
  if (poller.busy) { el.textContent = 'Checking for new alerts…'; return; }
  const next = poller.nextAt ? ` · next check in ${Math.max(0, Math.ceil((poller.nextAt - Date.now()) / 1000))}s` : '';
  el.textContent = (at ? `Updated ${Math.round((Date.now() - at) / 1000)}s ago` : 'Not updated yet') + next;
}

// Surface data-source status BOTH in the Mode telemetry and as an on-screen
// notice, so users are never misled about what is (and isn't) being shown —
// e.g. that tropical cyclones are parked, or that a live source failed.
function setSourceNotice(meta) {
  const modeEl = document.querySelector('.telemetry .metric:last-child b');
  if (modeEl) {
    modeEl.textContent = meta.degraded ? 'Fallback' : (meta.mode === 'mock' ? 'Concept' : (meta.partial ? 'Live (partial)' : 'Live'));
  }

  if (modeEl && meta.stale) modeEl.textContent = 'Stale';

  const el = statusEl();
  const src = meta.sources || {};
  let tone = 'ok', msg = '';

  if (meta.mode === 'mock') {
    tone = 'sim';
    msg = 'Concept data (simulated) — not real weather.';
  } else if (meta.degraded) {
    tone = 'warn';
    msg = `Live data unavailable — showing concept data. (${meta.error || 'unknown error'})`;
  } else {
    const parts = [];
    if (src.nws && !src.nws.error) parts.push(`NWS alerts: ${src.nws.mappedStorms ?? '?'} storms`);
    if (src.nws && src.nws.unmapped) parts.push(`${src.nws.unmapped} more not placed yet`);
    if (src.nws && src.nws.error) { tone = 'warn'; parts.push(`NWS failed (${src.nws.error})`); }
    if (src.nhc && src.nhc.parked) { tone = tone === 'ok' ? 'info' : tone; parts.push('NHC cyclones parked (needs proxy)'); }
    else if (src.nhc && src.nhc.error) { tone = 'warn'; parts.push(`NHC failed (${src.nhc.error})`); }
    else if (src.nhc && !src.nhc.error) parts.push(`NHC cyclones: ${src.nhc.mappedStorms ?? '?'}`);
    msg = 'Live · ' + (parts.join(' · ') || 'no active storms');
  }

  if (meta.stale) {
    tone = 'warn';
    msg = `Refresh failed (${meta.error || 'unknown error'}). Showing the last alerts received.`;
  }
  el.querySelector('#sourceMsg').textContent = msg;
  el.dataset.tone = tone;

  // Console mirrors (useful for debugging / power users).
  if (meta.degraded) console.warn(`WARP data degraded — fallback. Reason: ${meta.error || 'unknown'}`);
  else if (meta.partial) console.warn('WARP live data partial — a source failed:', src);
  console.info('WARP data source:', meta.mode, meta);
}

// Your deployed Cloudflare Worker (see proxy/README.md). Paste its URL here to
// turn on hurricane tracks for every visitor.
const NHC_PROXY_URL = 'https://warp-nhc-proxy.sparkling-snow-33f5.workers.dev/';

// Netlify serves NHC through a same-origin rewrite (see _redirects), so no
// separate proxy is needed there.
function defaultNhcUrl() {
  return /\.netlify\.app$/.test(location.hostname) ? '/api/nhc' : NHC_PROXY_URL || null;
}

async function boot() {
  try { const mode = sessionStorage.getItem('warpDataMode'); if (['mock','nws','both'].includes(mode)) config.mode = mode; } catch (e) {}
  config.nhcProxyUrl = defaultNhcUrl();
  // 0. Restore a previously-set NHC proxy URL so live cyclones persist across reloads.
  try {
    const saved = localStorage.getItem('warpNhcProxy');
    if (saved) config.nhcProxyUrl = saved;
  } catch (e) { /* localStorage unavailable — ignore */ }

  // 1. First load from the configured source (never throws).
  statusEl().querySelector('#sourceMsg').textContent = 'Loading…';
  await fetchAndMerge();
  setSourceNotice(appData.meta);

  // 2. Modal (used by everything else via events).
  initModal();

  // 3. Map + markers/layers (creates refs.map; drawObjects renders entities).
  initMap();

  // 4. Panels (storm list, summary, EMP manager, imagery thumbnails).
  initListControls();
  initLocal();
  renderStormList();
  updateSummary();
  renderPulses();
  renderThumbs();

  // 5. Deck charts (must exist before the animation loop references them).
  initCharts();

  // 6. Timeline / transport controls + animation loop.
  initTimeline();

  // 7. Navigation (tabs, mode strip, scenario buttons).
  initNav();
  initCalm();
  initLayers(); // after initNav, so its buttons aren't treated as view tabs

  // 8. Life-safety disclaimer: shown by default; dismissal is remembered, but it
  // re-appears each new browser session (sessionStorage, not permanent) so it is
  // never permanently silenced.
  const disc = document.getElementById('safetyDisclaimer');
  const dismiss = document.getElementById('safetyDismiss');
  if (disc && dismiss) {
    if (sessionStorage.getItem('warpSafetyDismissed') === '1') disc.classList.add('hidden');
    dismiss.addEventListener('click', () => { disc.classList.add('hidden'); try { sessionStorage.setItem('warpSafetyDismissed', '1'); } catch (e) {} });
  }

  // 9. Clock: real UTC with live data, scripted time in the concept demo.
  const clockLabel = document.querySelector('.telemetry .metric span');
  setInterval(() => {
    const live = config.mode !== 'mock';
    const d = live ? new Date() : new Date(Date.UTC(2025, 4, 20, 14, 35, 22 + Math.floor(performance.now() / 1000)));
    clockLabel.textContent = live ? 'UTC Time' : 'Simulation Time';
    document.getElementById('simClock').textContent = d.toISOString().slice(11, 19) + ' UTC';
    updateAge();
  }, 1000);

  // 10. Keep live data fresh; catch up when the tab or network returns.
  poller.start();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poller.resume(); });
  window.addEventListener('online', () => poller.run());
}

const label = createLabeller();
let lastLoadAt = 0;

async function fetchAndMerge() {
  const mode = config.mode;
  const result = await load(mode, { nhcProxyUrl: config.nhcProxyUrl });
  if (mode !== config.mode) return fetchAndMerge(); // source changed mid-request
  const prev = lastLoadAt ? appData : null;
  if (prev && prev.meta.mode !== mode) clearHistory();
  const merged = mergeRefresh(prev, result, { label });
  appData.storms = merged.storms;
  appData.emps = merged.emps;
  appData.meta = merged.meta;
  if (merged.meta.lastGoodAt && !merged.meta.stale) recordHistory(merged.storms.filter(s => s.provenance !== 'simulated').length);
  lastLoadAt = Date.now();
  return merged;
}

async function reload() {
  const { added } = await fetchAndMerge();
  setSourceNotice(appData.meta);
  if (added) document.getElementById('sourceMsg').textContent += ` · ${added} new alert${added === 1 ? '' : 's'}`;
  markCovering();
  drawObjects();
  applyToggles();
  syncMode();
  updateRadar();
  refreshMyAlerts();
  const selected = appData.storms.find(s => s.id === sim.selected);
  if (selected && selected._facilities) showFacilities(selected._facilities.facilities);
  rebuildCharts();
  renderStormList();
  updateSummary();
  renderPulses();
  refreshWorkspace();
  return appData.meta;
}

// The concept demo is static, so polling it does nothing.
const poller = createPoller(() => (config.mode === 'mock' && appData.meta.mode === 'mock' ? null : reload()), {
  isHidden: () => document.hidden
});

boot();

// Console API (the on-screen picker covers the common case):
//   WARP.setMode('nws'); WARP.setMode('both'); WARP.setMode('mock');
//   WARP.setNhcProxy('https://your-proxy/CurrentStorms.json');
// Clear cached exposure so a new population/facilities source recomputes.
function clearExposureCache() {
  for (const s of appData.storms) { delete s._popEstimate; delete s._facilities; }
}

window.WARP = {
  async setMode(mode) {
    if (!['mock','nws','both'].includes(mode)) return appData.meta;
    config.mode = mode;
    try { sessionStorage.setItem('warpDataMode', mode); } catch (e) {}
    const select = document.getElementById('modeSelect');
    if (select) select.value = mode;
    await poller.run();
    return appData.meta;
  },
  // Enable NHC tropical cyclones by pointing at a CORS-enabled proxy (see proxy/).
  // The URL is remembered across reloads (localStorage). Pass null to disable.
  async setNhcProxy(url) {
    config.nhcProxyUrl = url || defaultNhcUrl();
    try {
      if (url) localStorage.setItem('warpNhcProxy', url);
      else localStorage.removeItem('warpNhcProxy');
    } catch (e) { /* localStorage unavailable — session-only */ }
    await poller.run();
    return appData.meta;
  },
  // Switch the population estimator to the real US Census-backed source (browser,
  // no backend). Pass false to revert to the placeholder. Clears cached estimates
  // so open/next inspectors + triage recompute with the new source.
  useCensusPopulation(on = true) {
    setPopulationSource(on ? makeCensusSource() : null);
    clearExposureCache();
    renderStormList();
    return on ? 'Census population source enabled (US only; county area-weighted estimate).'
              : 'Reverted to placeholder population estimator.';
  },
  get data() { return appData; },
  get config() { return config; }
};

