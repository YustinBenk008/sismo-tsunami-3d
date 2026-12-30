import './styles.css';
import { CITIES, getCityById } from './data/cities.js';
import { SeismicTsunamiEngine } from './physics/seismicEngine.js';
import { Simulator3D } from './scene/simulator3D.js';
import { SeismicSoundEngine } from './audio/soundEngine.js';
import { SeismographRenderer } from './ui/seismograph.js';
import { TectonicMapRenderer } from './ui/tectonicMap.js';

const engine = new SeismicTsunamiEngine();
const sound = new SeismicSoundEngine();
const sim3D = new Simulator3D(document.getElementById('viewport-3d'));
const seismograph = new SeismographRenderer(document.getElementById('seismograph-canvas'));

// Referencias DOM
const elCitySelect = document.getElementById('city-select');
const elCityChips = document.getElementById('city-chips');
const elCityMeta = document.getElementById('city-meta');
const elCityCoords = document.getElementById('city-coords');
const elCitySubtitle = document.getElementById('active-city-subtitle');
const elPresetList = document.getElementById('preset-list');

const elInputMag = document.getElementById('input-mag');
const elInputDepth = document.getElementById('input-depth');
const elInputDist = document.getElementById('input-dist');
const elValMag = document.getElementById('val-mag');
const elValDepth = document.getElementById('val-depth');
const elValDist = document.getElementById('val-dist');

const elAlertBanner = document.getElementById('alert-banner');
const elAlertText = document.getElementById('alert-text');
const elStatusDot = document.getElementById('status-dot');
const elSimClock = document.getElementById('sim-clock');

const elKpiPga = document.getElementById('kpi-pga');
const elKpiMmi = document.getElementById('kpi-mmi');
const elKpiWave = document.getElementById('kpi-wave');
const elKpiWaveMax = document.getElementById('kpi-wave-max');
const elKpiRunup = document.getElementById('kpi-runup');
const elKpiEta = document.getElementById('kpi-eta');
const elKpiFlood = document.getElementById('kpi-flood');
const elKpiPhase = document.getElementById('kpi-phase');
const elKpiDamage = document.getElementById('kpi-damage');
const elKpiLandslide = document.getElementById('kpi-landslide');
const elKpiRupture = document.getElementById('kpi-rupture');
const elKpiSlip = document.getElementById('kpi-slip');
const elEvacAgency = document.getElementById('evac-agency');
const elEvacNote = document.getElementById('evac-note');

const elBtnTrigger = document.getElementById('btn-trigger');
const elBtnPause = document.getElementById('btn-pause');
const elBtnReset = document.getElementById('btn-reset');
const elSpeedSelect = document.getElementById('speed-select');
const elBtnAudio = document.getElementById('btn-audio');
const elAudioLabel = document.getElementById('audio-label');
const elBtnTime = document.getElementById('btn-time');
const elTimeLabel = document.getElementById('time-label');
const elBtnToggleHud = document.getElementById('btn-toggle-hud');
const elToggleWaves = document.getElementById('toggle-waves');
const elToggleHazard = document.getElementById('toggle-hazard');
const elHazardLegend = document.getElementById('hazard-legend');

const elMapModal = document.getElementById('map-modal');
const elBtnOpenMap = document.getElementById('btn-open-map');
const elBtnCloseMap = document.getElementById('btn-close-map');

let activeCity = CITIES[0];
let timeModes = [
  { id: 'day', label: '☀️ Día' },
  { id: 'sunset', label: '🌅 Atardecer' },
  { id: 'night', label: '🌙 Noche' },
];
let timeModeIdx = 0;

const tectonicMap = new TectonicMapRenderer(
  document.getElementById('tectonic-map-canvas'),
  (cityId) => {
    selectCity(cityId);
    elMapModal.classList.remove('open');
  },
);

// Poblar selector y chips de ciudades
function initCityUI() {
  elCitySelect.innerHTML = '';
  elCityChips.innerHTML = '';

  for (const city of CITIES) {
    const opt = document.createElement('option');
    opt.value = city.id;
    opt.textContent = `${city.name} (${city.country})`;
    elCitySelect.appendChild(opt);
  }

  // Chips rápidos destacando Costa Verde (Perú) y 3 íconos mundiales
  const featured = ['costa-verde', 'sendai', 'valparaiso', 'san-francisco', 'banda-aceh', 'lisboa'];
  for (const id of featured) {
    const city = getCityById(id);
    const chip = document.createElement('button');
    chip.className = 'city-chip';
    chip.dataset.cityId = city.id;
    chip.textContent = city.id === 'costa-verde' ? '★ Costa Verde' : city.name.split('/')[0].trim();
    chip.addEventListener('click', () => selectCity(city.id));
    elCityChips.appendChild(chip);
  }

  elCitySelect.addEventListener('change', (e) => selectCity(e.target.value));
}

function formatCoords(lat, lon) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
}

function syncSlidersToParams(params) {
  elInputMag.value = params.magnitude;
  elInputDepth.value = params.depthKm;
  elInputDist.value = params.distanceKm;
  elValMag.textContent = `${Number(params.magnitude).toFixed(1)} Mw`;
  elValDepth.textContent = `${Math.round(params.depthKm)} km`;
  elValDist.textContent = `${Math.round(params.distanceKm)} km`;

  document.querySelectorAll('#fault-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.fault === params.faultType);
  });

  document.querySelectorAll('#tide-group .seg-btn').forEach((btn) => {
    const tVal = Number(btn.dataset.tide);
    btn.classList.toggle('active', Math.abs(tVal - params.tideOffsetM) < 0.35);
  });
}

function renderPresets(city) {
  elPresetList.innerHTML = '';
  for (const p of city.presets) {
    const btn = document.createElement('button');
    btn.className = 'preset-btn';
    btn.innerHTML = `
      <div class="preset-btn-title">${p.label}</div>
      <div class="preset-btn-desc">${p.description}</div>
    `;
    btn.addEventListener('click', () => {
      applyParams({
        magnitude: p.magnitude,
        depthKm: p.depthKm,
        distanceKm: p.distanceKm,
        faultType: p.faultType,
        tideOffsetM: p.tideOffsetM,
      });
      triggerSimulation();
    });
    elPresetList.appendChild(btn);
  }
}

function selectCity(cityId) {
  activeCity = getCityById(cityId);
  elCitySelect.value = activeCity.id;

  document.querySelectorAll('.city-chip').forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.cityId === activeCity.id);
  });

  elCityCoords.textContent = formatCoords(activeCity.coords.lat, activeCity.coords.lon);
  elCitySubtitle.textContent = `${activeCity.name}, ${activeCity.country} · ${activeCity.region}`;
  elCityMeta.innerHTML = `<strong>Falla:</strong> ${activeCity.tectonicZone}<br/><strong>Suelo:</strong> ${activeCity.soilType}`;
  elEvacAgency.textContent = `Protocolo · ${activeCity.agency}`;
  elEvacNote.textContent = activeCity.evacuationNote;

  engine.reset();
  engine.configure(activeCity, activeCity.defaultScenario);
  syncSlidersToParams(engine.params);
  renderPresets(activeCity);
  sound.resetAlert();

  sim3D.loadCity(activeCity);
  tectonicMap.setActiveCity(activeCity.id);

  document.querySelectorAll('[data-cam]').forEach((b) => {
    b.classList.toggle('active', b.dataset.cam === 'aerial');
  });

  elBtnPause.textContent = '⏸ Pausar';
  updateTelemetryUI(engine.getSnapshot());
}

function applyParams(partial) {
  engine.configure(activeCity, partial);
  syncSlidersToParams(engine.params);
  updateTelemetryUI(engine.getSnapshot());
}

function triggerSimulation() {
  sound.init();
  sound.resetAlert();
  sim3D.resetCityState();
  engine.configure(activeCity, engine.params);
  engine.trigger();
  elBtnPause.textContent = '⏸ Pausar';
}

function resetSimulation() {
  engine.reset();
  engine.configure(activeCity, engine.params);
  sound.resetAlert();
  sim3D.resetCityState();
  elBtnPause.textContent = '⏸ Pausar';
  updateTelemetryUI(engine.getSnapshot());
}

// Eventos de controles
elInputMag.addEventListener('input', (e) => applyParams({ magnitude: Number(e.target.value) }));
elInputDepth.addEventListener('input', (e) => applyParams({ depthKm: Number(e.target.value) }));
elInputDist.addEventListener('input', (e) => applyParams({ distanceKm: Number(e.target.value) }));

document.querySelectorAll('#fault-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => applyParams({ faultType: btn.dataset.fault }));
});

document.querySelectorAll('#tide-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => applyParams({ tideOffsetM: Number(btn.dataset.tide) }));
});

elBtnTrigger.addEventListener('click', triggerSimulation);
elBtnReset.addEventListener('click', resetSimulation);

elBtnPause.addEventListener('click', () => {
  if (!engine.active) return;
  engine.paused = !engine.paused;
  elBtnPause.textContent = engine.paused ? '▶ Reanudar' : '⏸ Pausar';
});

elSpeedSelect.addEventListener('change', (e) => {
  engine.speed = Number(e.target.value) || 1.0;
});

elBtnAudio.addEventListener('click', () => {
  sound.init();
  const next = !sound.enabled;
  sound.setEnabled(next);
  elBtnAudio.classList.toggle('active', next);
  elAudioLabel.textContent = next ? '🔊 Audio' : '🔇 Silencio';
});

elBtnTime.addEventListener('click', () => {
  timeModeIdx = (timeModeIdx + 1) % timeModes.length;
  const mode = timeModes[timeModeIdx];
  elTimeLabel.textContent = mode.label;
  sim3D.setTimeOfDay(mode.id);
});

elBtnToggleHud.addEventListener('click', () => {
  document.body.classList.toggle('hud-collapsed');
});

document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const cam = btn.dataset.cam;
    document.querySelectorAll('[data-cam]').forEach((b) => b.classList.toggle('active', b === btn));
    sim3D.setCameraPreset(cam, false);
  });
});

elToggleWaves.addEventListener('click', () => {
  const next = !sim3D.showWaves;
  sim3D.setShowWaves(next);
  elToggleWaves.classList.toggle('active', next);
});

elToggleHazard.addEventListener('click', () => {
  const next = !sim3D.showHazardMap;
  sim3D.applyHazardMap(next);
  elToggleHazard.classList.toggle('active', next);
  elHazardLegend.classList.toggle('visible', next);
});

elBtnOpenMap.addEventListener('click', () => {
  elMapModal.classList.add('open');
});
elBtnCloseMap.addEventListener('click', () => {
  elMapModal.classList.remove('open');
});
elMapModal.addEventListener('click', (e) => {
  if (e.target === elMapModal) elMapModal.classList.remove('open');
});

window.addEventListener('resize', () => seismograph.resize());

const PHASE_LABELS = {
  normal: 'Estable',
  alerta: 'Alerta de Tsunami',
  sismo: 'Sacudida Sísmica',
  retiro: 'Retiro del Mar (Drawdown)',
  impacto: 'Impacto 1ª Ola',
  oleada2: 'Impacto 2ª Ola Mayor',
  resaca: 'Resaca y Corrientes',
};

function updateTelemetryUI(snap) {
  const d = snap.derived;
  elSimClock.textContent = `T+${snap.simTime.toFixed(1)}s`;

  const displayPga = snap.active ? snap.peakObservedPga : d.pgaG;
  elKpiPga.textContent = `${displayPga.toFixed(2)} g`;
  elKpiMmi.textContent = `Mercalli ${d.mmiRoman} (${d.mmiDesc})`;

  const waveNow = snap.currentSeaLevelM;
  elKpiWave.textContent = `${waveNow >= 0 ? '+' : ''}${waveNow.toFixed(1)} m`;
  elKpiWaveMax.textContent = d.hasTsunamiThreat
    ? `Est. costa: ${d.coastalWaveHeightM.toFixed(1)} m`
    : 'Sin tsunami mayor';

  elKpiRunup.textContent = d.hasTsunamiThreat ? `${d.runUpM.toFixed(1)} m` : '0.0 m';
  elKpiEta.textContent = d.hasTsunamiThreat
    ? snap.active && snap.etaRemainingS > 0.2
      ? `Arribo sim: ${snap.etaRemainingS.toFixed(0)}s (Real ~${Math.round(d.realTsunamiEtaMin)}m)`
      : `ETA real: ~${Math.round(d.realTsunamiEtaMin)} min`
    : 'Amenaza baja';

  elKpiFlood.textContent = `${snap.floodAreaKm2.toFixed(1)} km²`;
  elKpiPhase.textContent =
    snap.tsunamiActive && Math.abs(snap.currentFlowSpeedMs) > 0.5
      ? `Flujo: ${Math.abs(snap.currentFlowSpeedMs).toFixed(1)} m/s`
      : `Fase: ${PHASE_LABELS[snap.tsunamiPhase] || 'Normal'}`;

  const dmgPct = Math.round(snap.damagedBuildingsRatio * 100);
  elKpiDamage.textContent = `${dmgPct}%`;
  elKpiDamage.className = `kpi-value ${dmgPct > 45 ? 'danger' : dmgPct > 15 ? 'warn' : ''}`;

  const liqPct = Math.round(snap.liquefactionIndex * 100);
  if (activeCity.hasLandslides && snap.landslideIntensity > 0.25) {
    elKpiLandslide.textContent = `¡DERRUMBES! · Licuef. ${liqPct}%`;
  } else if (liqPct > 20) {
    elKpiLandslide.textContent = `Licuefacción: ${liqPct}%`;
  } else {
    const bCount = sim3D.buildings ? sim3D.buildings.length : 0;
    elKpiLandslide.textContent = `${bCount} edificios monitoreados`;
  }

  elKpiRupture.textContent = `${Math.round(d.ruptureLengthKm)} km`;
  elKpiSlip.textContent = `Desliz.: ${d.averageSlipM.toFixed(1)} m${snap.aftershockCount > 0 ? ` · ${snap.aftershockCount} répl.` : ''}`;

  // Banner superior de estado y alerta
  elAlertBanner.className = 'alert-banner';
  if (!snap.active) {
    elAlertBanner.classList.add('state-calm');
    elAlertText.textContent = `Listo · ${activeCity.name} (Est. Mw ${d.Mw.toFixed(1)} · Ola ${d.coastalWaveHeightM.toFixed(1)} m)`;
    elStatusDot.style.background = '#22c55e';
    elStatusDot.style.boxShadow = '0 0 12px #22c55e';
  } else if (snap.aftershockActive) {
    elAlertBanner.classList.add('state-quake');
    elAlertText.textContent = `⚡ RÉPLICA SÍSMICA EN CURSO (#${snap.aftershockCount}) · ESTRUCTURAS INESTABLES`;
    elStatusDot.style.background = '#ff4733';
    elStatusDot.style.boxShadow = '0 0 14px #ff4733';
  } else if (snap.tsunamiPhase === 'impacto' || snap.tsunamiPhase === 'oleada2') {
    elAlertBanner.classList.add('state-tsunami');
    elAlertText.textContent = `🌊 IMPACTO DE TSUNAMI (${waveNow.toFixed(1)} m · ${Math.abs(snap.currentFlowSpeedMs).toFixed(0)} m/s) · EVACUAR >+${activeCity.safeElevationM} m`;
    elStatusDot.style.background = '#ff4733';
    elStatusDot.style.boxShadow = '0 0 14px #ff4733';
  } else if (snap.tsunamiPhase === 'retiro') {
    elAlertBanner.classList.add('state-drawdown');
    elAlertText.textContent = `⚠️ RETIRO DEL MAR (${waveNow.toFixed(1)} m) · OLA DE ${d.coastalWaveHeightM.toFixed(1)} m INMINENTE (${snap.etaRemainingS.toFixed(0)}s)`;
    elStatusDot.style.background = '#38e4ff';
    elStatusDot.style.boxShadow = '0 0 14px #38e4ff';
  } else if (snap.sWaveArrived) {
    elAlertBanner.classList.add('state-quake');
    elAlertText.textContent = `🔴 TERREMOTO Mw ${d.Mw.toFixed(1)} · MERCALLI ${d.mmiRoman} (${snap.peakObservedPga.toFixed(2)} g)${d.hasTsunamiThreat ? ' · ALERTA DE TSUNAMI' : ''}`;
    elStatusDot.style.background = '#ff4733';
    elStatusDot.style.boxShadow = '0 0 14px #ff4733';
  } else if (snap.pWaveArrived) {
    elAlertBanner.classList.add('state-pwave');
    elAlertText.textContent = `⚡ ONDA P DETECTADA · SACUDIDA PRINCIPAL EN SEGUNDOS`;
    elStatusDot.style.background = '#fbbf24';
    elStatusDot.style.boxShadow = '0 0 14px #fbbf24';
  } else {
    elAlertBanner.classList.add('state-pwave');
    elAlertText.textContent = `⚡ RUPTURA EN FOSA (${d.Mw.toFixed(1)} Mw) · ONDAS SÍSMICAS EN CAMINO`;
    elStatusDot.style.background = '#fbbf24';
    elStatusDot.style.boxShadow = '0 0 14px #fbbf24';
  }
}

// Bucle principal de animación 60 FPS
let lastTs = performance.now();
let uiTick = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTs) / 1000);
  lastTs = now;

  const snap = engine.step(dt);
  sim3D.update(dt, engine, snap);
  sound.update(snap);
  seismograph.draw(engine, snap);

  if (elMapModal.classList.contains('open')) {
    tectonicMap.draw(now * 0.001, snap.active);
  }

  uiTick += dt;
  if (uiTick >= 0.1) {
    uiTick = 0;
    updateTelemetryUI(snap);
  }
}

// Inicialización en Costa Verde (Lima, Perú)
initCityUI();
selectCity('costa-verde');
requestAnimationFrame(animate);
