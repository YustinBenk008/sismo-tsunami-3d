/**
 * Sintetizador de audio procedural (Web Audio API, sin archivos externos):
 * - Retumbo sísmico subgrave modulado por la aceleración instantánea del suelo (PGA)
 * - Estruendo de derrumbes en acantilados / crujido estructural
 * - Oleaje oceánico que escala al rugido masivo del tsunami rompiendo
 * - Sirena de Alerta Temprana de Tsunami (estilo DHN / SISMATE / JMA)
 */

export class SeismicSoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.initialized = false;
    this.sirenTriggered = false;
    this.sirenTimer = 0;
  }

  init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.55 : 0;
      this.masterGain.connect(this.ctx.destination);

      // Buffer de ruido marrón/rosa de 3 segundos en bucle
      const bufferSize = this.ctx.sampleRate * 3;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = data[i];
        data[i] *= 2.8;
      }

      // Canal 1: Retumbo sísmico profundo (subgrave 25–95 Hz)
      this.quakeNoise = this.ctx.createBufferSource();
      this.quakeNoise.buffer = noiseBuffer;
      this.quakeNoise.loop = true;

      this.quakeFilter = this.ctx.createBiquadFilter();
      this.quakeFilter.type = 'lowpass';
      this.quakeFilter.frequency.value = 68;
      this.quakeFilter.Q.value = 2.4;

      this.quakeGain = this.ctx.createGain();
      this.quakeGain.gain.value = 0;

      this.quakeNoise.connect(this.quakeFilter);
      this.quakeFilter.connect(this.quakeGain);
      this.quakeGain.connect(this.masterGain);
      this.quakeNoise.start();

      // Oscilador sub-bajo tectónico (36 Hz)
      this.subOsc = this.ctx.createOscillator();
      this.subOsc.type = 'triangle';
      this.subOsc.frequency.value = 36;
      this.subGain = this.ctx.createGain();
      this.subGain.gain.value = 0;
      this.subOsc.connect(this.subGain);
      this.subGain.connect(this.masterGain);
      this.subOsc.start();

      // Canal 2: Rugido oceánico / tsunami (bandpass dinámico)
      this.oceanNoise = this.ctx.createBufferSource();
      this.oceanNoise.buffer = noiseBuffer;
      this.oceanNoise.loop = true;

      this.oceanFilter = this.ctx.createBiquadFilter();
      this.oceanFilter.type = 'bandpass';
      this.oceanFilter.frequency.value = 240;
      this.oceanFilter.Q.value = 0.7;

      this.oceanGain = this.ctx.createGain();
      this.oceanGain.gain.value = 0.04;

      this.oceanNoise.connect(this.oceanFilter);
      this.oceanFilter.connect(this.oceanGain);
      this.oceanGain.connect(this.masterGain);
      this.oceanNoise.start();

      // Canal 3: Derrumbes / escombros (frecuencia media-alta)
      this.rubbleNoise = this.ctx.createBufferSource();
      this.rubbleNoise.buffer = noiseBuffer;
      this.rubbleNoise.loop = true;

      this.rubbleFilter = this.ctx.createBiquadFilter();
      this.rubbleFilter.type = 'bandpass';
      this.rubbleFilter.frequency.value = 520;
      this.rubbleFilter.Q.value = 1.2;

      this.rubbleGain = this.ctx.createGain();
      this.rubbleGain.gain.value = 0;

      this.rubbleNoise.connect(this.rubbleFilter);
      this.rubbleFilter.connect(this.rubbleGain);
      this.rubbleGain.connect(this.masterGain);
      this.rubbleNoise.start();

      this.initialized = true;
    } catch {
      this.initialized = false;
    }
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (this.initialized && this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.55 : 0, this.ctx.currentTime, 0.08);
    }
  }

  resetAlert() {
    this.sirenTriggered = false;
  }

  /**
   * Reproduce un pulso corto y auténtico de sirena de alerta de tsunami (SISMATE / DHN)
   */
  playTsunamiAlertBurst() {
    if (!this.initialized || !this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    for (let i = 0; i < 3; i++) {
      const start = now + i * 1.15;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520, start);
      osc.frequency.linearRampToValueAtTime(780, start + 0.45);
      osc.frequency.linearRampToValueAtTime(520, start + 0.92);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1400;

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.12);
      gain.gain.setValueAtTime(0.14, start + 0.72);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.98);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 1.02);
    }
  }

  update(snapshot) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    const shake = snapshot.active && !snapshot.paused ? Math.min(1.2, snapshot.accel.mag * 1.65) : 0;
    this.quakeGain.gain.setTargetAtTime(shake * 0.72, now, 0.06);
    this.quakeFilter.frequency.setTargetAtTime(55 + shake * 85, now, 0.08);
    this.subGain.gain.setTargetAtTime(shake * 0.24, now, 0.06);
    this.subOsc.frequency.setTargetAtTime(30 + shake * 16, now, 0.08);

    // Derrumbes
    const rubble = snapshot.active && !snapshot.paused ? snapshot.landslideIntensity * 0.35 : 0;
    this.rubbleGain.gain.setTargetAtTime(rubble, now, 0.12);

    // Rugido del océano y del tsunami
    const waveAbs = snapshot.active ? Math.max(0, snapshot.currentSeaLevelM) : 0;
    const tsunamiBoost =
      snapshot.tsunamiPhase === 'impacto' || snapshot.tsunamiPhase === 'oleada2'
        ? Math.min(0.85, 0.14 + waveAbs * 0.042)
        : snapshot.tsunamiPhase === 'resaca'
          ? 0.25
          : 0.05;
    this.oceanGain.gain.setTargetAtTime(snapshot.paused ? 0.01 : tsunamiBoost, now, 0.2);
    this.oceanFilter.frequency.setTargetAtTime(220 + waveAbs * 34, now, 0.25);

    // Disparar sirena una vez al activarse la fase de retiro o alerta confirmada de tsunami
    if (
      snapshot.active &&
      snapshot.derived.hasTsunamiThreat &&
      snapshot.sWaveArrived &&
      !this.sirenTriggered
    ) {
      this.sirenTriggered = true;
      this.playTsunamiAlertBurst();
    }
  }
}
