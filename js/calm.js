// "Calm" layout: the map leads, everything else is one tap away.
// All of it is scoped to body.calm, so Classic view is exactly the old screen.

import { refs, config } from './state.js';
import { applyToggles } from './map.js';
import { renderThumbs } from './panels.js';
import { toggleReplay, stopReplay, updateRadar } from './local.js';
import { updateLive } from './layers.js';

const KEY = 'warpLayout';
let previousMode;
const body = () => document.body;

function setBox(id, on) { document.getElementById(id).checked = on; }

// Decorative and simulated layers start hidden over live data in calm view.
function calmLayers(calm) {
  const live = config.mode !== 'mock';
  setBox('pulseToggle', !(calm && live));
  setBox('alleyToggle', !calm);
  applyToggles();
  const emp = document.getElementById('empBtn');
  emp.textContent = `⚙ EMP sim: ${document.getElementById('pulseToggle').checked ? 'on' : 'off'}`;
}

export function setLayout(calm) {
  body().classList.toggle('calm', calm);
  body().classList.remove('show-stats', 'show-layers', 'show-more', 'hide-list');
  try { localStorage.setItem(KEY, calm ? 'calm' : 'classic'); } catch (e) {}
  document.getElementById('layoutBtn').textContent = calm ? 'Classic view' : 'Calm view';
  document.querySelector('.nav').scrollLeft = 0;
  document.getElementById('listBtn').textContent = 'Hide storm list';
  document.getElementById('layersBtn').setAttribute('aria-expanded', 'false');
  calmLayers(calm);
  // Thumbnails can't paint while hidden, so draw them when Classic shows them.
  if (!calm) { document.getElementById('thumbs').innerHTML = ''; renderThumbs(); }
  setTimeout(() => refs.map.invalidateSize(), 50);
}

export function syncMode() {
  const changed = previousMode !== config.mode;
  body().dataset.mode = config.mode;
  if (changed && config.mode !== 'mock') { setBox('cloudToggle', false); setBox('lightningToggle', false); applyToggles(); }
  if (changed && body().classList.contains('calm')) calmLayers(true);
  previousMode = config.mode;
  updateLive();
}

function button(id, text, parent, onClick, cls = 'btn') {
  const b = document.createElement('button');
  b.id = id; b.type = 'button'; b.className = cls; b.textContent = text;
  b.onclick = onClick;
  parent.appendChild(b);
  return b;
}

export function initCalm() {
  const wrap = document.querySelector('.map-wrap');
  const nav = document.querySelector('.nav');
  button('moreBtn', 'More ▾', nav, () => body().classList.toggle('show-more'), 'tab calm-only');
  button('layoutBtn', 'Classic view', document.querySelector('.brand'), () => setLayout(!body().classList.contains('calm')), 'btn layout-btn');

  const tools = document.createElement('div');
  tools.className = 'calm-tools calm-only';
  wrap.appendChild(tools);
  button('layersBtn', '☰ Layers', tools, () => { const open = body().classList.toggle('show-layers'); document.getElementById('layersBtn').setAttribute('aria-expanded', String(open)); });
  button('empBtn', '⚙ EMP sim: off', tools, () => {
    const box = document.getElementById('pulseToggle');
    box.checked = !box.checked;
    applyToggles();
    document.getElementById('empBtn').textContent = `⚙ EMP sim: ${box.checked ? 'on' : 'off'}`;
  });
  document.getElementById('pulseToggle').addEventListener('change', () => {
    const on = document.getElementById('pulseToggle').checked;
    document.getElementById('empBtn').textContent = `⚙ EMP sim: ${on ? 'on' : 'off'}`;
  });
  button('listBtn', '‹ Storm list', tools, () => { const hidden = body().classList.toggle('hide-list'); document.getElementById('listBtn').textContent = hidden ? 'Show storm list' : 'Hide storm list'; setTimeout(() => refs.map.invalidateSize(), 50); });
  button('statsBtn', '📊 Stats', tools, () => {
    body().classList.toggle('show-stats');
    requestAnimationFrame(() => {
      refs.intensityChart?.resize();
      refs.pulseChart?.resize();
      window.dispatchEvent(new Event('resize'));
    });
  });

  const legend = document.createElement('div');
  legend.id = 'radarLegend';
  legend.className = 'radar-legend';
  legend.innerHTML = '<div><b>Doppler radar</b> · <span id="radarStamp">latest scan</span></div><div class="ramp"></div><div class="ramp-ends"><span>light</span><span>heavy</span></div>';
  wrap.appendChild(legend);
  button('radarPlay', '▶ Last hour', legend, toggleReplay);
  document.getElementById('radarToggle').addEventListener('change', e => { if (!e.target.checked) stopReplay(); });

  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  body().dataset.mode = config.mode;
  previousMode = config.mode;
  setLayout(saved !== 'classic');
  updateRadar();
}

