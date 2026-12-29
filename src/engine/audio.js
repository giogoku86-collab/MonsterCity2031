/**
 * Procedural WebAudio sound engine — no external assets needed.
 * Creates wind ambience, a night drone, weapon hits, growls and UI blips.
 */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.ready = false;
    this.muted = false;
    this.volume = 0.55;
    this.noiseBuffer = null;
    this.ambient = null;
    this.nightGain = null;
    this.dayGain = null;
    this._lastGrowl = 0;
  }

  /** Must be called from a user gesture (mobile autoplay policy). */
  start() {
    if (this.ready) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);
      this.ready = true;
      this.buildNoise();
      this.buildAmbience();
    } catch (err) {
      this.ready = false;
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : this.volume;
  }

  setNight(f) {
    if (!this.ready || !this.dayGain || !this.nightGain) return;
    const t = this.ctx.currentTime;
    this.dayGain.gain.setTargetAtTime(0.16 * (1 - f * 0.6), t, 0.8);
    this.nightGain.gain.setTargetAtTime(0.05 + f * 0.16, t, 1.0);
  }

  buildNoise() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // slightly brown-ish noise for a natural wind bed
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2 + white * 0.25;
    }
    this.noiseBuffer = buf;
  }

  buildAmbience() {
    const ctx = this.ctx;

    // ---- Day wind: filtered noise with a slowly moving filter
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.6;
    const dayGain = ctx.createGain();
    dayGain.gain.value = 0.16;
    wind.connect(windFilter).connect(dayGain).connect(this.master);
    wind.start();

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.08;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain).connect(windFilter.frequency);
    lfo.start();

    // ---- Night drone: two detuned saws through a lowpass
    const nightGain = ctx.createGain();
    nightGain.gain.value = 0.05;
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 260;
    droneFilter.Q.value = 3;
    droneFilter.connect(nightGain).connect(this.master);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 55;
    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.value = 55.9;
    osc1.connect(droneFilter);
    osc2.connect(droneFilter);
    osc1.start();
    osc2.start();

    const trem = ctx.createOscillator();
    trem.frequency.value = 0.13;
    const tremGain = ctx.createGain();
    tremGain.gain.value = 0.035;
    trem.connect(tremGain).connect(nightGain.gain);
    trem.start();

    this.dayGain = dayGain;
    this.nightGain = nightGain;
    this.ambient = { wind, dayGain, nightGain };
  }

  /* ------------------------------------------------------------ helpers */

  _noiseBurst({ duration = 0.15, freq = 800, q = 1, type = 'bandpass', gain = 0.4, sweepTo = null, delay = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 1;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t0);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t0 + duration);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + duration + 0.05);
    return { src, g };
  }

  _tone({ freq = 440, freqTo = null, duration = 0.2, type = 'sine', gain = 0.25, delay = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t0 + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.05);
  }

  /* ------------------------------------------------------------ sfx */

  playUI() {
    this._tone({ freq: 640, duration: 0.07, type: 'triangle', gain: 0.16 });
  }

  playStep() {
    this._noiseBurst({ duration: 0.07, freq: 260, q: 1.4, gain: 0.12, sweepTo: 120 });
  }

  playShot() {
    this._noiseBurst({ duration: 0.16, freq: 2200, q: 0.7, type: 'highpass', gain: 0.5, sweepTo: 700 });
    this._tone({ freq: 130, freqTo: 45, duration: 0.22, type: 'square', gain: 0.28 });
  }

  playMelee() {
    this._noiseBurst({ duration: 0.16, freq: 900, q: 1.6, gain: 0.22, sweepTo: 300 });
  }

  playHit() {
    this._tone({ freq: 190, freqTo: 60, duration: 0.16, type: 'triangle', gain: 0.3 });
    this._noiseBurst({ duration: 0.1, freq: 500, q: 1, gain: 0.2 });
  }

  playHurt() {
    this._noiseBurst({ duration: 0.22, freq: 380, q: 1.1, gain: 0.3, sweepTo: 150 });
    this._tone({ freq: 320, freqTo: 120, duration: 0.25, type: 'sawtooth', gain: 0.16 });
  }

  playGrowl(volume = 0.4, pitch = 1) {
    const now = performance.now();
    if (now - this._lastGrowl < 450) return;
    this._lastGrowl = now;
    const v = Math.min(0.6, Math.max(0.05, volume));
    this._noiseBurst({ duration: 0.55, freq: 180 * pitch, q: 4, gain: v, sweepTo: 90 * pitch });
    this._tone({ freq: 70 * pitch, freqTo: 42 * pitch, duration: 0.6, type: 'sawtooth', gain: v * 0.7 });
  }

  playMonsterRoar() {
    const v = 0.55;
    this._noiseBurst({ duration: 1.1, freq: 220, q: 3, gain: v, sweepTo: 70 });
    this._tone({ freq: 90, freqTo: 34, duration: 1.2, type: 'sawtooth', gain: v * 0.8 });
    this._tone({ freq: 140, freqTo: 52, duration: 0.9, type: 'square', gain: v * 0.35, delay: 0.1 });
  }

  playDeath() {
    this._noiseBurst({ duration: 0.5, freq: 260, q: 2, gain: 0.32, sweepTo: 80 });
    this._tone({ freq: 160, freqTo: 50, duration: 0.5, type: 'sawtooth', gain: 0.22 });
  }

  playPickup() {
    this._tone({ freq: 880, duration: 0.09, type: 'triangle', gain: 0.22 });
    this._tone({ freq: 1320, duration: 0.12, type: 'triangle', gain: 0.18, delay: 0.08 });
  }

  playEat() {
    this._tone({ freq: 420, freqTo: 620, duration: 0.18, type: 'sine', gain: 0.2 });
  }

  playObjective() {
    this._tone({ freq: 660, duration: 0.12, type: 'triangle', gain: 0.24 });
    this._tone({ freq: 990, duration: 0.16, type: 'triangle', gain: 0.22, delay: 0.1 });
    this._tone({ freq: 1320, duration: 0.22, type: 'triangle', gain: 0.2, delay: 0.2 });
  }

  playMissionComplete() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, i) => this._tone({ freq: f, duration: 0.5, type: 'triangle', gain: 0.26, delay: i * 0.13 }));
  }

  playMissionFail() {
    const notes = [392, 330, 262, 196];
    notes.forEach((f, i) => this._tone({ freq: f, duration: 0.7, type: 'sawtooth', gain: 0.2, delay: i * 0.16 }));
  }

  playAlarm() {
    this._tone({ freq: 880, freqTo: 440, duration: 0.4, type: 'square', gain: 0.14 });
    this._tone({ freq: 440, freqTo: 880, duration: 0.4, type: 'square', gain: 0.14, delay: 0.4 });
  }

  playCineSting() {
    this._tone({ freq: 55, duration: 2.4, type: 'sawtooth', gain: 0.16 });
    this._tone({ freq: 82.5, duration: 2.4, type: 'triangle', gain: 0.12 });
    this._noiseBurst({ duration: 1.6, freq: 300, q: 1, gain: 0.12, sweepTo: 120 });
  }
}
