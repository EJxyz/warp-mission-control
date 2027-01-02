// Playback timeline: clock formatting, progress readout, animation loop,
// and transport / simulation-control button handlers.

import { sim, refs, appData } from './state.js';
import { renderStormList, updateSummary, renderPulses } from './panels.js';
import { isReal } from './model.js';
import { stepStorm, stepEmp } from './fluctuate.js';

export function timeText(s) {
  const m = Math.floor(s / 60), sec = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function updateTimeline() {
  document.getElementById('progress').style.width = (sim.missionTime / 360 * 100) + '%';
  document.getElementById('timeSlider').value = sim.missionTime;
  document.getElementById('timelineReadout').textContent = `${timeText(sim.missionTime)} / 06:00`;
}

function animate() {
  if (sim.playing && !sim.paused) {
    sim.missionTime = (sim.missionTime + .18 * sim.speed) % 360;
    const storms = appData.storms;
    // Only evolve SIMULATED storms — we never mutate real observed/forecast data.
    // stepStorm/stepEmp guard isReal() internally as a second line of defense.
    storms.forEach((s, i) => {
      if (isReal(s.provenance)) return;
      if (s.pulse !== undefined) s.pulse = Math.min(99, s.pulse + .006 * sim.speed);
      if (s.intensity !== undefined) s.intensity = Math.max(.08, s.intensity - .000035 * sim.speed * (i + 1));
      stepStorm(s, sim.speed); // fluctuate wind + class (simulated only)
    });
    // Fluctuate simulated EMP impacts, then refresh the Pulse Impact chart.
    appData.emps.forEach(p => stepEmp(p, sim.speed));
    const pulseChart = refs.pulseChart;
    if (pulseChart) {
      pulseChart.data.labels = appData.emps.map(p => p.id);
      pulseChart.data.datasets[0].data = appData.emps.map(p => p.impact);
      pulseChart.update('none');
    }
    // Advance the intensity chart, matching each dataset to its storm by id/label.
    const chart = refs.intensityChart;
    // The live chart holds recorded history; playback must not touch it.
    if (chart && !(appData.meta && appData.meta.lastGoodAt)) {
      chart.data.datasets.forEach((d, i) => {
        const s = storms.find(x => x.id === d.label);
        const base = s && s.intensity !== undefined ? s.intensity : (d.data[d.data.length - 1] || .05);
        d.data.push(Math.max(.05, base + Math.sin(performance.now() / 900 + i) * .016));
        d.data.shift();
      });
      chart.update('none');
    }
    // Real alerts don't change during playback, so only redraw for simulated ones.
    if (storms.some(s => !isReal(s.provenance))) { renderStormList(); updateSummary(); }
    updateTimeline();
  }
  requestAnimationFrame(animate);
}

export function initTimeline() {
  const $ = id => document.getElementById(id);
  $('timeSlider').oninput = e => { sim.missionTime = +e.target.value; updateTimeline(); };
  const syncPlay = () => {
    const running = sim.playing && !sim.paused;
    $('playBtn').textContent = running ? 'Ⅱ' : '▶';
    $('playBtn').setAttribute('aria-label', running ? 'Pause playback' : 'Play playback');
    $('pauseBtn').textContent = running ? 'Ⅱ Pause' : '▶ Play';
    $('pauseBtn').setAttribute('aria-pressed', String(running));
  };
  const togglePlay = () => {
    if (sim.playing && !sim.paused) sim.paused = true;
    else { sim.playing = true; sim.paused = false; }
    syncPlay();
  };
  $('playBtn').onclick = togglePlay;
  $('backBtn').onclick = () => { sim.missionTime = Math.max(0, sim.missionTime - 20); updateTimeline(); };
  $('fwdBtn').onclick = () => { sim.missionTime = Math.min(360, sim.missionTime + 20); updateTimeline(); };
  $('pauseBtn').onclick = togglePlay;
  $('stepBtn').onclick = () => {
    sim.missionTime = Math.min(360, sim.missionTime + 10);
    appData.storms.forEach(s => { if (!isReal(s.provenance) && s.intensity !== undefined) s.intensity = Math.max(.08, s.intensity - .01); });
    appData.emps.forEach(p => stepEmp(p, sim.speed));
    const chart = refs.intensityChart;
    if (chart && !appData.meta.lastGoodAt) {
      chart.data.datasets.forEach(d => {
        const storm = appData.storms.find(s => s.id === d.label);
        if (storm && Number.isFinite(storm.intensity)) { d.data.shift(); d.data.push(storm.intensity); }
      });
      chart.update('none');
    }
    if (refs.pulseChart) {
      refs.pulseChart.data.datasets[0].data = appData.emps.map(p => p.impact);
      refs.pulseChart.update('none');
    }
    updateTimeline(); renderStormList(); updateSummary(); renderPulses();
  };
  $('resetBtn').onclick = () => location.reload();
  $('speed').oninput = e => { sim.speed = +e.target.value; $('speedLabel').textContent = sim.speed.toFixed(1) + 'x'; };
  syncPlay();
  animate();
}

