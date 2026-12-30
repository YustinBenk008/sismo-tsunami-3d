/**
 * Motor geofísico avanzado de sismos, licuefacción, réplicas y tsunamis:
 * - Ecuación de atenuación GMPE (PGA, PGV, MMI I-XII)
 * - Espectro multi-frecuencia separado en onda P (alta freq), S (corte) y Rayleigh/Love (periodo largo)
 * - Índice dinámico de licuefacción del suelo en zonas costeras saturadas
 * - Réplicas automáticas (aftershocks) tras el evento principal
 * - Hidrodinámica de tsunami con someramiento (Ley de Green), amplificación por bahía,
 *   retiro previo (drawdown), velocidad horizontal de flujo (m/s) para arrastre de objetos y tren de 3 olas.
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
    this.simTime = 0;
    this.speed = 1.0;

    this.city = null;
    this.params = {
      magnitude: 8.8,
      depthKm: 28,
      distanceKm: 52,
      faultType: 'subduction',
      tideOffsetM: 0.4,
    };

    this.derived = this.computeDerived(this.params, {
      soilAmplification: 1.38,
      cliffHeightM: 68,
      bayAmplification: 1.15,
      liquefactionSusceptibility: 0.72,
    });

    // Aceleración 3 ejes separada en alta frecuencia (ondas P/S) y periodo largo (ondas superficiales)
    this.accel = { x: 0, y: 0, z: 0, mag: 0, lowFreqX: 0, lowFreqY: 0 };
    this.peakObservedPga = 0;
    this.pWaveRadiusNorm = 0;
    this.sWaveRadiusNorm = 0;
    this.pWaveArrived = false;
    this.sWaveArrived = false;
    this.shakingIntensity = 0;

    // Licuefacción y réplicas
    this.liquefactionIndex = 0; // 0..1
    this.aftershockActive = false;
    this.aftershockCount = 0;
    this.aftershockSchedule = [];

    // Tsunami e impacto
    this.tsunamiActive = false;
    this.tsunamiPhase = 'normal';
    this.currentSeaLevelM = 0;
    this.maxObservedWaveM = 0;
    this.currentFlowSpeedMs = 0;
    this.inundationReachX = 0;
    this.floodAreaKm2 = 0;
    this.damagedBuildingsRatio = 0;
    this.landslideIntensity = 0;
    this.blackoutFactor = 0;

    // Trazas del sismógrafo (E-W, N-S, Z)
    this.historyLength = 260;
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
    const soilAmp = city?.soilAmplification || 1.35;
    const bayAmp = city?.bayAmplification || 1.15;

    const logM0 = 1.5 * Mw + 9.1;
    const ruptureLengthKm = Math.pow(10, 0.59 * Mw - 2.44);
    const averageSlipM = Math.pow(10, 0.69 * Mw - 4.8);

    const rHypo = Math.sqrt(distKm * distKm + depthKm * depthKm);
    const cSat = 0.35 * Math.sqrt(ruptureLengthKm);
    const rEff = Math.sqrt(rHypo * rHypo + cSat * cSat);

    const log10Pga =
      -1.55 +
      0.52 * Mw -
      1.28 * Math.log10(rEff + 8) -
      0.0022 * rHypo +
      Math.log10(soilAmp * fault.pgaBoost);

    const pgaG = Math.max(0.004, Math.min(2.45, Math.pow(10, log10Pga)));
    const pgvCms = Math.min(280, pgaG * (82 + (Mw - 6.0) * 19));

    let mmiFloat = 2.2 + 3.65 * Math.log10(Math.max(pgaG * 980, 1));
    mmiFloat = Math.max(1, Math.min(12, mmiFloat));
    const mmiIndex = Math.round(mmiFloat) - 1;

    const realShakingDurationS = Math.min(195, Math.max(8, 3.2 * Math.pow(10, 0.38 * (Mw - 5.2))));
    const realPArrivalS = rHypo / 6.3;
    const realSArrivalS = rHypo / 3.55;

    const depthAtten = Math.exp(-depthKm / 62);
    const distAtten = 1 / Math.pow(1 + distKm / 260, 0.35);
    const seaFloorUpliftM = Math.max(
      0,
      averageSlipM * fault.verticalSlipRatio * depthAtten * (Mw >= 6.5 ? 1.0 : Math.max(0, (Mw - 5.8) / 0.7)),
    );

    let coastalWaveHeightM = 0;
    if (Mw >= 6.6 && fault.tsunamiFactor > 0.1) {
      const shoalingFactor = 3.15 * bayAmp;
      coastalWaveHeightM = Math.min(
        38,
        seaFloorUpliftM * shoalingFactor * fault.tsunamiFactor * distAtten * 0.85,
      );
      if (coastalWaveHeightM < 0.4) coastalWaveHeightM = 0;
    }

    const runUpM = coastalWaveHeightM > 0 ? coastalWaveHeightM * (city?.hasCliffs ? 1.32 : 1.52) : 0;
    const drawdownM = coastalWaveHeightM > 0.8 ? Math.min(8.5, coastalWaveHeightM * 0.35) : 0;
    const avgTsunamiSpeedKmh = 380 + Math.min(260, distKm * 1.4);
    const realTsunamiEtaMin = (distKm / avgTsunamiSpeedKmh) * 60;

    // Cronología cinemática adaptada a la escena de gran escala
    const simPArrivalS = 1.6 + Math.min(3.0, distKm * 0.014);
    const simSArrivalS = simPArrivalS + 1.8 + Math.min(4.0, distKm * 0.022);
    const simShakeDurationS = Math.min(22, Math.max(6.5, 4.8 + (Mw - 5.5) * 3.8));
    const simDrawdownStartS = simSArrivalS + Math.min(9.5, simShakeDurationS * 0.52);
    const simTsunamiArrivalS = simDrawdownStartS + 7.5 + Math.min(5.0, distKm * 0.022);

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
    this.currentFlowSpeedMs = 0;
    this.pWaveRadiusNorm = 0;
    this.sWaveRadiusNorm = 0;
    this.pWaveArrived = false;
    this.sWaveArrived = false;
    this.shakingIntensity = 0;
    this.liquefactionIndex = 0;
    this.aftershockActive = false;
    this.aftershockCount = 0;
    this.tsunamiActive = false;
    this.tsunamiPhase = 'alerta';
    this.inundationReachX = 0;
    this.floodAreaKm2 = 0;
    this.damagedBuildingsRatio = 0;
    this.landslideIntensity = 0;
    this.blackoutFactor = 0;
    this.traceEW.fill(0);
    this.traceNS.fill(0);
    this.traceZ.fill(0);
    this.derived = this.computeDerived(this.params, this.city);

    // Programar 2 réplicas realistas tras el evento principal si Mw >= 6.8
    const d = this.derived;
    this.aftershockSchedule =
      d.Mw >= 6.8
        ? [
            {
              start: d.simSArrivalS + d.simShakeDurationS + 14,
              dur: 5.5,
              scale: 0.34,
              counted: false,
            },
            {
              start: d.simSArrivalS + d.simShakeDurationS + 34,
              dur: 4.5,
              scale: 0.24,
              counted: false,
            },
          ]
        : [];
  }

  step(rawDt) {
    const dt = Math.min(0.05, rawDt) * (this.paused ? 0 : this.speed);

    if (!this.active) {
      this.sampleAccumulator += rawDt;
      if (this.sampleAccumulator >= 1 / 30) {
        this.sampleAccumulator = 0;
        const t = performance.now() * 0.004;
        this.pushTrace(
          Math.sin(t * 2.1) * 0.004 + (Math.random() - 0.5) * 0.006,
          Math.cos(t * 1.7) * 0.004 + (Math.random() - 0.5) * 0.006,
          Math.sin(t * 3.3) * 0.003 + (Math.random() - 0.5) * 0.005,
        );
      }
      return this.getSnapshot();
    }

    if (this.paused) return this.getSnapshot();

    this.simTime += dt;
    const t = this.simTime;
    const d = this.derived;

    this.pWaveRadiusNorm = t / d.simPArrivalS;
    this.sWaveRadiusNorm = t / d.simSArrivalS;
    this.pWaveArrived = t >= d.simPArrivalS;
    this.sWaveArrived = t >= d.simSArrivalS;

    // 1. Acelerograma multi-banda (P + S + Ondas Superficiales Rayleigh/Love + Réplicas)
    let ax = 0;
    let ay = 0;
    let az = 0;
    let lowFreqX = 0;
    let lowFreqY = 0;

    if (this.pWaveArrived) {
      const tp = t - d.simPArrivalS;
      const pEnv = Math.exp(-tp * 0.35) * Math.min(1, tp * 2.6);
      const pAmp = d.pgaG * 0.28 * pEnv;
      az += pAmp * (Math.sin(tp * 48) * 0.65 + Math.sin(tp * 73) * 0.35);
      ax += pAmp * 0.35 * Math.sin(tp * 41 + 1.1);
      ay += pAmp * 0.35 * Math.cos(tp * 45 + 0.4);
    }

    if (this.sWaveArrived) {
      const ts = t - d.simSArrivalS;
      const dur = d.simShakeDurationS;
      const rise = Math.min(1, ts / (dur * 0.15));
      const decay = ts > dur * 0.38 ? Math.exp(-(ts - dur * 0.38) / (dur * 0.32)) : 1.0;
      const sEnv = rise * decay;
      const sAmp = d.pgaG * sEnv;

      const hiX = Math.sin(ts * 25.5) * 0.48 + Math.sin(ts * 38.2 + 0.8) * 0.34 + (Math.random() - 0.5) * 0.42;
      const hiY = Math.cos(ts * 22.7 + 0.6) * 0.5 + (Math.random() - 0.5) * 0.38;
      const surfaceWeight = Math.min(1, ts / 3.2);
      const loX = (Math.sin(ts * 4.9) * 0.65 + Math.cos(ts * 2.8 + 1.1) * 0.45) * surfaceWeight;
      const loY = (Math.cos(ts * 4.4 + 0.5) * 0.6 + Math.sin(ts * 2.5 + 2.0) * 0.45) * surfaceWeight;

      lowFreqX = sAmp * loX;
      lowFreqY = sAmp * loY;

      ax += sAmp * hiX * 0.62 + lowFreqX * 0.62;
      ay += sAmp * hiY * 0.58 + lowFreqY * 0.58;
      az += sAmp * 0.56 * (Math.sin(ts * 30.2) * 0.55 + Math.sin(ts * 8.6) * 0.45);
    }

    // Réplicas sísmicas (aftershocks)
    this.aftershockActive = false;
    for (const af of this.aftershockSchedule) {
      if (t >= af.start && t <= af.start + af.dur) {
        if (!af.counted) {
          af.counted = true;
          this.aftershockCount++;
        }
        this.aftershockActive = true;
        const ta = t - af.start;
        const env = Math.sin((ta / af.dur) * Math.PI);
        const amp = d.pgaG * af.scale * env;
        ax += amp * Math.sin(ta * 28 + 0.5);
        ay += amp * Math.cos(ta * 24 + 1.2);
        az += amp * 0.6 * Math.sin(ta * 34);
        lowFreqX += amp * 0.45 * Math.sin(ta * 5.2);
        lowFreqY += amp * 0.45 * Math.cos(ta * 4.8);
      }
    }

    const mag = Math.sqrt(ax * ax + ay * ay + az * az);
    this.accel = { x: ax, y: ay, z: az, mag, lowFreqX, lowFreqY };
    if (mag > this.peakObservedPga) this.peakObservedPga = mag;
    this.shakingIntensity = Math.min(1.6, mag / 0.55);

    // 2. Licuefacción progresiva en suelos costeros saturados (PGA > 0.22g sostenido)
    const liqSusc = this.city?.liquefactionSusceptibility || 0.6;
    if (mag > 0.22) {
      this.liquefactionIndex = Math.min(1.0, this.liquefactionIndex + dt * (mag - 0.18) * 0.24 * liqSusc);
    }

    // 3. Derrumbes en acantilados (Costa Verde, Valparaíso, etc.)
    if (this.city?.hasLandslides && mag > 0.15) {
      this.landslideIntensity = Math.min(1.0, this.landslideIntensity + dt * (mag - 0.13) * 1.45);
    } else {
      this.landslideIntensity = Math.max(0, this.landslideIntensity - dt * 0.2);
    }

    // 4. Apagón eléctrico urbano progresivo
    if (this.peakObservedPga > 0.26) {
      this.blackoutFactor = Math.min(0.92, this.blackoutFactor + dt * 0.24);
    }

    // 5. Dinámica del Tsunami (Retiro -> 1ª Ola -> Resaca -> 2ª Ola Mayor -> 3ª Ola)
    const baseTide = this.params.tideOffsetM;
    if (d.hasTsunamiThreat) {
      const tDraw = d.simDrawdownStartS;
      const tImpact = d.simTsunamiArrivalS;

      if (t < tDraw) {
        this.tsunamiPhase = 'alerta';
        this.currentSeaLevelM = baseTide;
        this.currentFlowSpeedMs = 0;
      } else {
        this.tsunamiActive = true;
        const dtTsunami = t - tImpact;
        const etaNow = this.evaluateTsunamiProfileAtX(4, 0) - baseTide;
        const etaAhead = this.evaluateTsunamiProfileAtX(-8, 0) - baseTide;
        this.currentSeaLevelM = baseTide + etaNow;

        // Velocidad horizontal aproximada de bore (v ≈ sqrt(g * h) * dirección de flujo)
        const slopeDir = etaAhead - etaNow;
        this.currentFlowSpeedMs =
          Math.sign(slopeDir || 1) * Math.min(28, Math.sqrt(9.81 * Math.max(0, etaNow)) * 1.35);

        if (etaNow > this.maxObservedWaveM) this.maxObservedWaveM = etaNow;

        if (dtTsunami < 0) {
          this.tsunamiPhase = 'retiro';
        } else if (dtTsunami < 11.5) {
          this.tsunamiPhase = 'impacto';
        } else if (dtTsunami < 18.0) {
          this.tsunamiPhase = 'resaca';
        } else if (dtTsunami < 31.0) {
          this.tsunamiPhase = 'oleada2';
        } else {
          this.tsunamiPhase = 'resaca';
        }

        const cliffLimiter = this.city?.hasCliffs ? 0.42 : 1.0;
        const km2Target = Math.min(46, Math.max(0, this.maxObservedWaveM) * 1.35 * cliffLimiter);
        this.floodAreaKm2 = Math.max(this.floodAreaKm2, km2Target);
      }
    } else {
      this.tsunamiPhase = t < d.simSArrivalS + d.simShakeDurationS ? 'sismo' : 'normal';
      this.currentSeaLevelM = baseTide + Math.sin(t * 0.9) * 0.15;
      this.currentFlowSpeedMs = 0;
    }

    // 6. Trazas del sismógrafo (~30 Hz)
    this.sampleAccumulator += rawDt;
    if (this.sampleAccumulator >= 1 / 30) {
      this.sampleAccumulator = 0;
      this.pushTrace(ax, ay, az);
    }

    return this.getSnapshot();
  }

  solitaryBore(t, center, width, amplitude) {
    const dt = t - center;
    // Frente de ola muy empinado (bore hidráulico) y cola larga
    const sigma = dt < 0 ? width * 0.46 : width * 1.28;
    const u = dt / sigma;
    return amplitude * Math.exp(-u * u);
  }

  /**
   * Elevación del agua (metros reales) en función de X (mar < 0, costa = 0, tierra > 0)
   * y opcionalmente Z (amplificación en el centro de bahías como Acapulco, Valparaíso, Lisboa).
   */
  evaluateTsunamiProfileAtX(x, z = 0) {
    const baseTide = this.params.tideOffsetM;
    if (!this.active || !this.derived.hasTsunamiThreat) {
      return baseTide;
    }

    const d = this.derived;
    const t = this.simTime;
    const tDraw = d.simDrawdownStartS;
    const tImpact = d.simTsunamiArrivalS;

    // Velocidad de propagación ajustada al mundo de 720 u (más rápida en mar profundo, frena y se empina en costa)
    const cSpeed = x < 0 ? 34.0 : 16.5;
    const travelDelay = x / cSpeed;
    const localT = t - travelDelay;
    const dtTsunami = localT - tImpact;

    // Someramiento (Ley de Green): menor en mar profundo (-360), máxima cresta al romper en la costa (-35..+30)
    const shoaling =
      x < -65
        ? 0.42 + 0.58 * Math.exp((x + 65) / 210)
        : x < 35
          ? 1.0 + 0.25 * Math.exp(-Math.pow((x + 12) / 42, 2))
          : Math.max(0.16, Math.exp(-(x - 35) / (this.city?.hasCliffs ? 55 : 195)));

    // Enfoque por curvatura de bahía (mayor amplitud cerca del centro de la bahía z ≈ 0)
    const bayFocus = 1 + 0.14 * Math.exp(-Math.pow(z / 170, 2));

    const drawProgress = Math.max(0, Math.min(1, (localT - tDraw) / Math.max(1, tImpact - tDraw)));
    const preDrawdown =
      localT >= tDraw && dtTsunami < 2.8
        ? -d.drawdownM * Math.sin(drawProgress * Math.PI) * Math.exp(-Math.max(0, dtTsunami) * 0.65) * Math.min(1, shoaling)
        : 0;

    const w1 = this.solitaryBore(dtTsunami, 2.8, 5.2, d.coastalWaveHeightM * 0.92);
    const tr1 = -this.solitaryBore(dtTsunami, 12.8, 4.2, d.coastalWaveHeightM * 0.36);
    const w2 = this.solitaryBore(dtTsunami, 21.5, 5.8, d.coastalWaveHeightM * 1.08);
    const tr2 = -this.solitaryBore(dtTsunami, 32.5, 4.8, d.coastalWaveHeightM * 0.28);
    const w3 = this.solitaryBore(dtTsunami, 42.0, 6.4, d.coastalWaveHeightM * 0.65);

    const eta = (preDrawdown + (w1 + tr1 + w2 + tr2 + w3) * shoaling) * bayFocus;
    return baseTide + eta;
  }

  /**
   * Velocidad local de la corriente del tsunami en X (m/s) para arrastrar autos, contenedores y barcos
   */
  evaluateFlowVelocityAtX(x) {
    if (!this.active || !this.tsunamiActive) return 0;
    const hPrev = this.evaluateTsunamiProfileAtX(x - 6);
    const hNext = this.evaluateTsunamiProfileAtX(x + 6);
    const grad = (hPrev - hNext) / 12;
    const h = Math.max(0, (hPrev + hNext) * 0.5);
    return Math.max(-22, Math.min(28, grad * 32 + Math.sign(grad) * Math.sqrt(9.81 * h) * 0.45));
  }

  setDamageRatio(ratio) {
    this.damagedBuildingsRatio = Math.max(this.damagedBuildingsRatio, Math.min(1, ratio));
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
      liquefactionIndex: this.liquefactionIndex,
      aftershockActive: this.aftershockActive,
      aftershockCount: this.aftershockCount,
      pWaveRadiusNorm: this.pWaveRadiusNorm,
      sWaveRadiusNorm: this.sWaveRadiusNorm,
      pWaveArrived: this.pWaveArrived,
      sWaveArrived: this.sWaveArrived,
      tsunamiActive: this.tsunamiActive,
      tsunamiPhase: this.tsunamiPhase,
      currentSeaLevelM: this.currentSeaLevelM,
      maxObservedWaveM: this.maxObservedWaveM,
      currentFlowSpeedMs: this.currentFlowSpeedMs,
      etaRemainingS,
      floodAreaKm2: this.floodAreaKm2,
      damagedBuildingsRatio: this.damagedBuildingsRatio,
      landslideIntensity: this.landslideIntensity,
      blackoutFactor: this.blackoutFactor,
    };
  }
}
