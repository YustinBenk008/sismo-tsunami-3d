/**
 * Motor geofísico de sismos y tsunamis en tiempo real.
 * Calcula atenuación de aceleración (PGA/PGV), intensidad Mercalli Modificada (MMI),
 * tiempos de arribo de ondas P, S y superficiales, desplazamiento tectónico del lecho marino,
 * amplificación por someramiento (Ley de Green), retiro del mar (drawdown) y tren de olas.
 */

const FAULT_FACTORS = {
  subduction: { label: 'Subducción Megathrust', tsunamiFactor: 1.0, verticalSlipRatio: 0.72, pgaBoost: 1.05 },
  normal: { label: 'Falla Normal / Extensional', tsunamiFactor: 0.62, verticalSlipRatio: 0.55, pgaBoost: 0.96 },
  'strike-slip': { label: 'Desgarre / Transformante', tsunamiFactor: 0.14, verticalSlipRatio: 0.12, pgaBoost: 1.12 },
};

const MMI_ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const MMI_DESC = [
  'No percibido',
  'Muy débil',
  'Leve',
  'Moderado',
  'Poco fuerte',
  'Fuerte',
  'Muy fuerte',
  'Destructivo',
  'Muy destructivo',
  'Desastroso',
  'Muy desastroso',
  'Catastrófico',
];

export class SeismicTsunamiEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.active = false;
    this.paused = false;
    this.simTime = 0; // tiempo de simulación en segundos (acelerado para visualización cinemática)
    this.speed = 1.0;

    this.city = null;
    this.params = {
      magnitude: 8.8,
      depthKm: 28,
      distanceKm: 52,
      faultType: 'subduction',
      tideOffsetM: 0.4,
    };

    this.derived = this.computeDerived(this.params, { soilAmplification: 1.38, cliffHeightM: 68 });

    // Estado instantáneo
    this.accel = { x: 0, y: 0, z: 0, mag: 0 };
    this.peakObservedPga = 0;
    this.pWaveRadiusNorm = 0;
    this.sWaveRadiusNorm = 0;
    this.pWaveArrived = false;
    this.sWaveArrived = false;
    this.shakingIntensity = 0;

    // Estado del tsunami
    this.tsunamiActive = false;
    this.tsunamiPhase = 'normal'; // normal | alerta | retiro | impacto | oleada2 | resaca
    this.currentSeaLevelM = 0;
    this.maxObservedWaveM = 0;
    this.waveFrontX = -210; // Coordenada X en el espacio 3D (-210 océano profundo -> 0 línea de costa -> +210 tierra adentro)
    this.inundationReachX = 0;
    this.floodAreaKm2 = 0;
    this.damagedBuildingsRatio = 0;
    this.landslideIntensity = 0;
    this.blackoutFactor = 0;

    // Historial del sismógrafo (E-W, N-S, Z)
    this.historyLength = 240;
    this.traceEW = new Float32Array(this.historyLength);
    this.traceNS = new Float32Array(this.historyLength);
    this.traceZ = new Float32Array(this.historyLength);
    this.traceCursor = 0;
    this.sampleAccumulator = 0;
  }

  configure(city, params) {
    this.city = city;
    this.params = { ...this.params, ...params };
    this.derived = this.computeDerived(this.params, city);
    if (!this.active) {
      this.currentSeaLevelM = this.params.tideOffsetM;
    }
  }

  computeDerived(params, city) {
    const Mw = Math.max(5.0, Math.min(9.5, Number(params.magnitude)));
    const depthKm = Math.max(5, Math.min(120, Number(params.depthKm)));
    const distKm = Math.max(10, Math.min(250, Number(params.distanceKm)));
    const fault = FAULT_FACTORS[params.faultType] || FAULT_FACTORS.subduction;
    const soilAmp = city?.soilAmplification || 1.3;

    // Momento sísmico M0 (N·m) y energía radiada
    const logM0 = 1.5 * Mw + 9.1;
    const ruptureLengthKm = Math.pow(10, 0.59 * Mw - 2.44);
    const averageSlipM = Math.pow(10, 0.69 * Mw - 4.8);

    // Distancia hipocentral efectiva (con saturación de campo cercano por longitud de falla)
    const rHypo = Math.sqrt(distKm * distKm + depthKm * depthKm);
    const cSat = 0.35 * Math.sqrt(ruptureLengthKm);
    const rEff = Math.sqrt(rHypo * rHypo + cSat * cSat);

    // Ecuación empírica de atenuación PGA (en unidades de g)
    const log10Pga =
      -1.55 +
      0.52 * Mw -
      1.28 * Math.log10(rEff + 8) -
      0.0022 * rHypo +
      Math.log10(soilAmp * fault.pgaBoost);

    const pgaG = Math.max(0.004, Math.min(2.45, Math.pow(10, log10Pga)));
    const pgvCms = Math.min(260, pgaG * (78 + (Mw - 6.0) * 18));

    // Intensidad Mercalli Modificada (Worden et al. aproximado)
    let mmiFloat = 2.2 + 3.65 * Math.log10(Math.max(pgaG * 980, 1));
    mmiFloat = Math.max(1, Math.min(12, mmiFloat));
    const mmiIndex = Math.round(mmiFloat) - 1;

    // Duración de fase intensa de sacudida (en segundos reales)
    const realShakingDurationS = Math.min(180, Math.max(8, 3.2 * Math.pow(10, 0.38 * (Mw - 5.2))));

    // Tiempos reales de arribo sísmico (s)
    const realPArrivalS = rHypo / 6.3;
    const realSArrivalS = rHypo / 3.55;

    // Desplazamiento vertical del fondo marino y altura potencial de tsunami
    const depthAtten = Math.exp(-depthKm / 62);
    const distAtten = 1 / Math.pow(1 + distKm / 260, 0.35);
    const seaFloorUpliftM = Math.max(
      0,
      averageSlipM * fault.verticalSlipRatio * depthAtten * (Mw >= 6.5 ? 1.0 : Math.max(0, (Mw - 5.8) / 0.7)),
    );

    // Altura de ola en costa tras someramiento (Ley de Green: H_c ~ H_0 * (d0/dc)^0.25)
    let coastalWaveHeightM = 0;
    if (Mw >= 6.6 && fault.tsunamiFactor > 0.1) {
      const shoalingFactor = 3.2;
      coastalWaveHeightM = Math.min(
        34,
        seaFloorUpliftM * shoalingFactor * fault.tsunamiFactor * distAtten * 0.92,
      );
      if (coastalWaveHeightM < 0.4) coastalWaveHeightM = 0;
    }

    // Run-up máximo (elevación vertical que puede alcanzar al trepar la costa)
    const runUpM = coastalWaveHeightM > 0 ? coastalWaveHeightM * (city?.hasCliffs ? 1.32 : 1.48) : 0;

    // Retiro previo del mar (drawdown)
    const drawdownM = coastalWaveHeightM > 0.8 ? Math.min(7.5, coastalWaveHeightM * 0.34) : 0;

    // Tiempo real estimado de llegada del tsunami a la costa (minutos)
    // Velocidad promedio sobre plataforma continental y fosa (~350-550 km/h según profundidad)
    const avgTsunamiSpeedKmh = 380 + Math.min(260, distKm * 1.4);
    const realTsunamiEtaMin = (distKm / avgTsunamiSpeedKmh) * 60;

    // Línea de tiempo cinemática en la simulación 3D (comprimida para vivir todo el fenómeno en ~65s)
    const simPArrivalS = 1.6 + Math.min(3.0, distKm * 0.015);
    const simSArrivalS = simPArrivalS + 1.8 + Math.min(4.2, distKm * 0.025);
    const simShakeDurationS = Math.min(20, Math.max(6, 4.5 + (Mw - 5.5) * 3.6));
    const simDrawdownStartS = simSArrivalS + Math.min(9.0, simShakeDurationS * 0.55);
    const simTsunamiArrivalS = simDrawdownStartS + 7.5 + Math.min(5.5, distKm * 0.025);

    const hasTsunamiThreat = coastalWaveHeightM >= 1.0;

    return {
      Mw,
      logM0,
      ruptureLengthKm,
      averageSlipM,
      rHypo,
      pgaG,
      pgvCms,
      mmiFloat,
      mmiRoman: MMI_ROMAN[mmiIndex],
      mmiDesc: MMI_DESC[mmiIndex],
      realShakingDurationS,
      realPArrivalS,
      realSArrivalS,
      seaFloorUpliftM,
      coastalWaveHeightM,
      runUpM,
      drawdownM,
      realTsunamiEtaMin,
      hasTsunamiThreat,
      faultLabel: fault.label,
      simPArrivalS,
      simSArrivalS,
      simShakeDurationS,
      simDrawdownStartS,
      simTsunamiArrivalS,
    };
  }

  trigger() {
    this.active = true;
    this.paused = false;
    this.simTime = 0;
    this.peakObservedPga = 0;
    this.maxObservedWaveM = 0;
    this.pWaveRadiusNorm = 0;
    this.sWaveRadiusNorm = 0;
    this.pWaveArrived = false;
    this.sWaveArrived = false;
    this.shakingIntensity = 0;
    this.tsunamiActive = false;
    this.tsunamiPhase = 'alerta';
    this.waveFrontX = -210;
    this.inundationReachX = 0;
    this.floodAreaKm2 = 0;
    this.damagedBuildingsRatio = 0;
    this.landslideIntensity = 0;
    this.blackoutFactor = 0;
    this.traceEW.fill(0);
    this.traceNS.fill(0);
    this.traceZ.fill(0);
    this.derived = this.computeDerived(this.params, this.city);
  }

  step(rawDt) {
    const dt = Math.min(0.05, rawDt) * (this.paused ? 0 : this.speed);

    // Si no está activo, ruido sísmico microsísmico ambiental
    if (!this.active) {
      this.sampleAccumulator += rawDt;
      if (this.sampleAccumulator >= 1 / 30) {
        this.sampleAccumulator = 0;
        const t = performance.now() * 0.004;
        this.pushTrace(
          (Math.sin(t * 2.1) * 0.004 + (Math.random() - 0.5) * 0.006),
          (Math.cos(t * 1.7) * 0.004 + (Math.random() - 0.5) * 0.006),
          (Math.sin(t * 3.3) * 0.003 + (Math.random() - 0.5) * 0.005),
        );
      }
      return this.getSnapshot();
    }

    if (this.paused) return this.getSnapshot();

    this.simTime += dt;
    const t = this.simTime;
    const d = this.derived;

    // 1. Propagación radial de ondas P y S desde el epicentro offshore hasta la costa
    this.pWaveRadiusNorm = t / d.simPArrivalS;
    this.sWaveRadiusNorm = t / d.simSArrivalS;
    this.pWaveArrived = t >= d.simPArrivalS;
    this.sWaveArrived = t >= d.simSArrivalS;

    // 2. Acelerograma sintético 3 ejes (E-W, N-S, Z)
    let ax = 0;
    let ay = 0;
    let az = 0;

    if (this.pWaveArrived) {
      const tp = t - d.simPArrivalS;
      const pEnv = Math.exp(-tp * 0.35) * Math.min(1, tp * 2.5);
      const pAmp = d.pgaG * 0.28 * pEnv;
      az += pAmp * (Math.sin(tp * 46) * 0.65 + Math.sin(tp * 71) * 0.35);
      ax += pAmp * 0.35 * Math.sin(tp * 39 + 1.1);
      ay += pAmp * 0.35 * Math.cos(tp * 43 + 0.4);
    }

    if (this.sWaveArrived) {
      const ts = t - d.simSArrivalS;
      const dur = d.simShakeDurationS;
      // Envolvente de Husid (subida rápida, meseta intensa, cola exponencial)
      const rise = Math.min(1, ts / (dur * 0.16));
      const decay = ts > dur * 0.35 ? Math.exp(-(ts - dur * 0.35) / (dur * 0.34)) : 1.0;
      const sEnv = rise * decay;

      // Oscilación multi-frecuencia (S-wave + Rayleigh/Love)
      const sAmp = d.pgaG * sEnv;
      const hiFreq = Math.sin(ts * 24.5) * 0.5 + Math.sin(ts * 37.3 + 0.8) * 0.35 + (Math.random() - 0.5) * 0.45;
      const lowFreq = Math.sin(ts * 6.8) * 0.65 + Math.cos(ts * 4.3 + 1.2) * 0.4;
      const surfaceWeight = Math.min(1, ts / 3.5);

      ax += sAmp * (hiFreq * 0.65 + lowFreq * 0.55 * surfaceWeight);
      ay += sAmp * (Math.cos(ts * 21.7 + 0.6) * 0.55 + Math.sin(ts * 5.9 + 2.1) * 0.5 * surfaceWeight + (Math.random() - 0.5) * 0.35);
      az += sAmp * 0.58 * (Math.sin(ts * 29.4) * 0.55 + Math.sin(ts * 9.5) * 0.45);
    }

    const mag = Math.sqrt(ax * ax + ay * ay + az * az);
    this.accel = { x: ax, y: ay, z: az, mag };
    if (mag > this.peakObservedPga) this.peakObservedPga = mag;
    this.shakingIntensity = Math.min(1.6, mag / 0.55);

    // Derrumbes en acantilados (ej. Costa Verde) al superar 0.18g
    if (this.city?.hasLandslides && mag > 0.16) {
      this.landslideIntensity = Math.min(1.0, this.landslideIntensity + dt * (mag - 0.14) * 1.4);
    } else {
      this.landslideIntensity = Math.max(0, this.landslideIntensity - dt * 0.22);
    }

    // Apagón eléctrico urbano si PGA > 0.28g
    if (this.peakObservedPga > 0.28) {
      this.blackoutFactor = Math.min(0.88, this.blackoutFactor + dt * 0.28);
    }

    // Daño estructural acumulado por sacudida
    if (mag > 0.18) {
      const targetDamage = Math.min(0.85, Math.pow(Math.max(0, d.pgaG - 0.16) / 1.05, 1.35));
      this.damagedBuildingsRatio = Math.min(
        targetDamage,
        this.damagedBuildingsRatio + dt * (mag * 0.08),
      );
    }

    // 3. Dinámica del Tsunami (Retiro del mar -> Ola 1 -> Resaca -> Ola 2 principal -> Ola 3)
    const baseTide = this.params.tideOffsetM;
    if (d.hasTsunamiThreat) {
      const tDraw = d.simDrawdownStartS;
      const tImpact = d.simTsunamiArrivalS;

      if (t < tDraw) {
        this.tsunamiPhase = 'alerta';
        this.currentSeaLevelM = baseTide;
        this.waveFrontX = -210 + ((t / tImpact) * 165);
      } else {
        this.tsunamiActive = true;
        const dtTsunami = t - tImpact;

        // Perfil de onda multi-cresta en la costa
        // Retiro previo antes de tImpact
        const drawProgress = Math.max(0, Math.min(1, (t - tDraw) / (tImpact - tDraw)));
        const preDrawdown =
          t < tImpact + 2.5
            ? -d.drawdownM * Math.sin(drawProgress * Math.PI) * Math.exp(-Math.max(0, dtTsunami) * 0.7)
            : 0;

        // Tren de 3 olas tsunamigénicas (la 2ª ola suele ser tan o más alta en bahías como Lima/Tōhoku)
        const wave1 = this.solitaryBore(dtTsunami, 2.5, 5.2, d.coastalWaveHeightM * 0.92);
        const trough1 = -this.solitaryBore(dtTsunami, 11.5, 4.0, d.coastalWaveHeightM * 0.34);
        const wave2 = this.solitaryBore(dtTsunami, 19.5, 5.8, d.coastalWaveHeightM * 1.06);
        const trough2 = -this.solitaryBore(dtTsunami, 29.5, 4.6, d.coastalWaveHeightM * 0.25);
        const wave3 = this.solitaryBore(dtTsunami, 37.5, 6.2, d.coastalWaveHeightM * 0.62);

        const seiche =
          dtTsunami > 0
            ? Math.sin(dtTsunami * 0.42) * d.coastalWaveHeightM * 0.08 * Math.exp(-dtTsunami * 0.02)
            : 0;

        const etaCoast = preDrawdown + wave1 + trough1 + wave2 + trough2 + wave3 + seiche;
        this.currentSeaLevelM = baseTide + etaCoast;

        if (etaCoast > this.maxObservedWaveM) {
          this.maxObservedWaveM = etaCoast;
        }

        // Posición del frente de la ola principal en X (-210 océano -> 0 costa -> +120 tierra)
        if (dtTsunami < 0) {
          this.tsunamiPhase = 'retiro';
          this.waveFrontX = -55 + (1 + dtTsunami / (tImpact - tDraw)) * 55;
        } else if (dtTsunami < 10.5) {
          this.tsunamiPhase = 'impacto';
          this.waveFrontX = Math.min(130, dtTsunami * 11.5);
        } else if (dtTsunami < 16.5) {
          this.tsunamiPhase = 'resaca';
          this.waveFrontX = Math.max(-10, 110 - (dtTsunami - 10.5) * 14);
        } else if (dtTsunami < 28.5) {
          this.tsunamiPhase = 'oleada2';
          this.waveFrontX = Math.min(145, -10 + (dtTsunami - 16.5) * 12.5);
        } else {
          this.tsunamiPhase = 'resaca';
          this.waveFrontX = Math.max(0, 80 - (dtTsunami - 28.5) * 3.5);
        }

        // Alcance de inundación y área inundada
        const cliffLimiter = this.city?.hasCliffs ? 0.34 : 1.0;
        const currentReach = Math.max(0, etaCoast) * (this.city?.hasCliffs ? 3.2 : 11.5);
        this.inundationReachX = Math.max(this.inundationReachX * 0.996, currentReach);
        const km2Target = Math.min(
          28,
          Math.max(0, this.maxObservedWaveM) * 0.85 * cliffLimiter,
        );
        this.floodAreaKm2 = Math.max(this.floodAreaKm2, km2Target);

        // Daño hidrodinámico adicional a edificaciones costeras
        if (etaCoast > 2.2) {
          this.damagedBuildingsRatio = Math.min(
            0.96,
            this.damagedBuildingsRatio + dt * 0.012 * (etaCoast / 10),
          );
        }
      }
    } else {
      this.tsunamiPhase = t < d.simSArrivalS + d.simShakeDurationS ? 'sismo' : 'normal';
      this.currentSeaLevelM = baseTide + Math.sin(t * 0.9) * 0.15;
    }

    // 4. Registro de trazas del sismógrafo (~30 Hz)
    this.sampleAccumulator += rawDt;
    if (this.sampleAccumulator >= 1 / 30) {
      this.sampleAccumulator = 0;
      this.pushTrace(ax, ay, az);
    }

    return this.getSnapshot();
  }

  /**
   * Perfil asimétrico de ola solitaria / bore de tsunami (frente empinado, cola extendida)
   */
  solitaryBore(t, center, width, amplitude) {
    const dt = t - center;
    const sigma = dt < 0 ? width * 0.55 : width * 1.15;
    const u = dt / sigma;
    return amplitude * Math.exp(-u * u);
  }

  /**
   * Evalúa la elevación del agua (en metros reales, relativa a nivel medio 0)
   * en una coordenada del mundo 3D: x < 0 es océano abierto, x = 0 línea de playa, x > 0 tierra adentro.
   */
  evaluateTsunamiProfileAtX(x) {
    const baseTide = this.params.tideOffsetM;
    if (!this.active || !this.derived.hasTsunamiThreat) {
      return baseTide;
    }

    const d = this.derived;
    const t = this.simTime;
    const tDraw = d.simDrawdownStartS;
    const tImpact = d.simTsunamiArrivalS;

    // Velocidad de propagación en unidades de escena por segundo (en océano más rápido, en costa frena y se eleva)
    const cSpeed = x < 0 ? 18.0 : 9.5;
    const travelDelay = x / cSpeed; // x negativo llega antes, x positivo llega después
    const localT = t - travelDelay;
    const dtTsunami = localT - tImpact;

    // Factor de someramiento (Ley de Green): menor en mar profundo, máxima cresta al romper en x ≈ -25..+15
    const shoaling =
      x < -40
        ? 0.48 + 0.52 * Math.exp((x + 40) / 140)
        : x < 20
          ? 1.0 + 0.22 * Math.exp(-Math.pow((x + 8) / 26, 2))
          : Math.max(0.15, Math.exp(-(x - 20) / (this.city?.hasCliffs ? 32 : 95)));

    // Retiro previo (drawdown) cerca de la playa
    const drawProgress = Math.max(0, Math.min(1, (localT - tDraw) / Math.max(1, tImpact - tDraw)));
    const preDrawdown =
      localT >= tDraw && dtTsunami < 2.5
        ? -d.drawdownM * Math.sin(drawProgress * Math.PI) * Math.exp(-Math.max(0, dtTsunami) * 0.7) * Math.min(1, shoaling)
        : 0;

    const w1 = this.solitaryBore(dtTsunami, 2.5, 4.8, d.coastalWaveHeightM * 0.92);
    const tr1 = -this.solitaryBore(dtTsunami, 11.5, 4.0, d.coastalWaveHeightM * 0.34);
    const w2 = this.solitaryBore(dtTsunami, 19.5, 5.4, d.coastalWaveHeightM * 1.06);
    const tr2 = -this.solitaryBore(dtTsunami, 29.5, 4.5, d.coastalWaveHeightM * 0.25);
    const w3 = this.solitaryBore(dtTsunami, 37.5, 6.0, d.coastalWaveHeightM * 0.62);

    const eta = (preDrawdown + (w1 + tr1 + w2 + tr2 + w3) * shoaling);
    return baseTide + eta;
  }

  pushTrace(ew, ns, z) {
    this.traceEW[this.traceCursor] = ew;
    this.traceNS[this.traceCursor] = ns;
    this.traceZ[this.traceCursor] = z;
    this.traceCursor = (this.traceCursor + 1) % this.historyLength;
  }

  getSnapshot() {
    const d = this.derived;
    const etaRemainingS = Math.max(0, d.simTsunamiArrivalS - this.simTime);
    return {
      active: this.active,
      paused: this.paused,
      simTime: this.simTime,
      derived: d,
      accel: this.accel,
      peakObservedPga: this.peakObservedPga,
      shakingIntensity: this.shakingIntensity,
      pWaveRadiusNorm: this.pWaveRadiusNorm,
      sWaveRadiusNorm: this.sWaveRadiusNorm,
      pWaveArrived: this.pWaveArrived,
      sWaveArrived: this.sWaveArrived,
      tsunamiActive: this.tsunamiActive,
      tsunamiPhase: this.tsunamiPhase,
      currentSeaLevelM: this.currentSeaLevelM,
      maxObservedWaveM: this.maxObservedWaveM,
      etaRemainingS,
      floodAreaKm2: this.floodAreaKm2,
      damagedBuildingsRatio: this.damagedBuildingsRatio,
      landslideIntensity: this.landslideIntensity,
      blackoutFactor: this.blackoutFactor,
    };
  }
}
