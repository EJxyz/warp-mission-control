// Near-real-time refresh: a polling loop plus the pure merge logic that keeps
// the screen stable between refreshes. No DOM access, so it is unit-testable.

import { isReal } from './model.js';

export const REFRESH_MS = 60000;

const CODES = {
  'Tornado Warning': 'TOR', 'Tornado Watch': 'TOA',
  'Severe Thunderstorm Warning': 'SVR', 'Severe Thunderstorm Watch': 'SVA',
  'Hurricane Warning': 'HUW', 'Hurricane Watch': 'HUA',
  'Tropical Storm Warning': 'TRW', 'Tropical Storm Watch': 'TRA',
  'Storm Surge Warning': 'SSW', 'Storm Surge Watch': 'SSA',
  'Special Marine Warning': 'SMW', 'Storm Warning': 'SRW', 'Gale Warning': 'GLW', 'Flash Flood Warning': 'FFW',
  'Flood Warning': 'FLW', 'Flood Watch': 'FLA',
  'High Wind Warning': 'HWW', 'High Wind Watch': 'HWA',
  'Winter Storm Warning': 'WSW', 'Winter Storm Watch': 'WSA', 'Blizzard Warning': 'BZW'
};

// Stable identity across alert updates: NWS issues a new id for every update,
// but the VTEC office/event/number stays the same for the life of the event.
export function alertKey(s) {
  const m = /\.([A-Z]{4}\.[A-Z]{2}\.[A-Z]\.\d{4})\./.exec(s.vtec || '');
  // One VTEC event can cover several alert areas, so the area is part of the key.
  // A tracked storm is one moving cell, so its county list may change.
  return m ? (s.motionAt ? m[1] : `${m[1]}|${s.areaDesc || ''}`) : String(s.alertId || s.id);
}

export function hasEnded(s, now = Date.now()) {
  const t = Date.parse(s.ends || s.expires || '');
  return Number.isFinite(t) && t <= now;
}

// Returns a function that swaps long NWS ids for short, stable labels (TOR-1).
export function createLabeller() {
  const labels = new Map();
  const counts = {};
  return function label(storm) {
    if (storm.source !== 'NWS') return storm;
    const key = alertKey(storm);
    if (!labels.has(key)) {
      const code = CODES[storm.event] || 'WX';
      counts[code] = (counts[code] || 0) + 1;
      labels.set(key, `${code}-${counts[code]}`);
    }
    return { ...storm, alertId: storm.alertId || storm.id, id: labels.get(key) };
  };
}

/**
 * Decide what to show after a refresh.
 * @param {object|null} prev  { storms, emps, meta } currently on screen
 * @param {object} next       result of datasource.load()
 * @returns {{storms, emps, meta, added: number}}
 */
export function mergeRefresh(prev, next, { label = s => s, now = Date.now() } = {}) {
  const hadLive = !!prev && prev.meta.mode === next.meta.mode && !!prev.meta.lastGoodAt;

  // A failed refresh must not replace real alerts with concept data.
  if (next.meta.degraded && hadLive) {
    return {
      storms: prev.storms.filter(s => !hasEnded(s, now)),
      emps: prev.emps,
      meta: { ...prev.meta, stale: true, error: next.meta.error },
      added: 0
    };
  }

  let storms = next.storms.map(label);

  // If only one live source failed, keep what it last reported.
  if (hadLive && next.meta.partial) {
    const failed = Object.entries(next.meta.sources || {})
      .filter(([, v]) => v && v.error).map(([k]) => k.toUpperCase());
    storms = storms.concat(prev.storms.filter(s => failed.includes(s.source) && !hasEnded(s, now)));
  }

  const before = new Map((prev ? prev.storms : []).map(s => [s.id, s]));
  storms = storms
    .filter(s => !isReal(s.provenance) || !hasEnded(s, now))
    .map(s => {
      const old = before.get(s.id);
      // Simulated storms keep their played-back / dragged state.
      if (old && !isReal(s.provenance)) return old;
      if (hadLive && isReal(s.provenance)) s.firstSeen = old ? old.firstSeen : now;
      // Trail of positions NWS has reported while this page has been open.
      if (s.motionAt) {
        const trail = old && old.track ? old.track : [];
        s.track = old && old.motionAt === s.motionAt ? trail : [...trail, [s.lat, s.lng]].slice(-30);
      }
      // Keep computed exposure while the warning area is unchanged.
      if (old && JSON.stringify(old.alertGeometry) === JSON.stringify(s.alertGeometry)) {
        if (old._popEstimate) s._popEstimate = old._popEstimate;
        if (old._facilities) s._facilities = old._facilities;
      }
      return s;
    })
    .sort((a, b) => (b.intensity || 0) - (a.intensity || 0));

  const live = next.meta.mode !== 'mock' && !next.meta.degraded;
  return {
    storms,
    emps: hadLive || (prev && prev.meta.mode === next.meta.mode) ? prev.emps : next.emps,
    meta: { ...next.meta, stale: false, lastGoodAt: live ? now : null },
    added: hadLive ? storms.filter(s => isReal(s.provenance) && !before.has(s.id)).length : 0
  };
}

/**
 * Repeatedly run `task`, never overlapping, pausing while the page is hidden.
 */
export function createPoller(task, {
  intervalMs = REFRESH_MS,
  isHidden = () => false,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = id => clearTimeout(id),
  now = () => Date.now()
} = {}) {
  let timer = null, running = null, nextAt = null, lastRun = 0;

  function schedule(ms) {
    clearTimer(timer);
    nextAt = now() + ms;
    timer = setTimer(tick, ms);
  }
  function tick() {
    if (isHidden()) { nextAt = null; return; } // resume() restarts it
    run();
  }
  function run() {
    if (running) return running;
    clearTimer(timer);
    nextAt = null;
    running = Promise.resolve()
      .then(task)
      .catch(err => console.warn('Refresh failed:', err && err.message))
      .finally(() => { running = null; lastRun = now(); schedule(intervalMs); });
    return running;
  }
  return {
    run,
    // Call once after the first load, so it isn't immediately repeated.
    start() { lastRun = now(); schedule(intervalMs); },
    // Call when the tab becomes visible or the network returns.
    resume() {
      if (now() - lastRun >= intervalMs) return run();
      schedule(intervalMs - (now() - lastRun));
    },
    get busy() { return !!running; },
    get nextAt() { return nextAt; }
  };
}
