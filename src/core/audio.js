/**
 * WebAudio SFX — everything synthesized, zero audio files.
 * gunshot / bolt cycle / reload / hit thud / ambient storm wind.
 */
export class AudioFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this._windGain = null;
  }

  /** must be called from a user gesture (tap/click) */
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(this.ctx.destination);
    this._makeNoiseBuffer();
    this._startWind();
  }

  _makeNoiseBuffer() {
    const len = this.ctx.sampleRate * 1.2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  }

  _startWind() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    const g = this.ctx.createGain();
    g.gain.value = 0.05;
    // slow gust LFO
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.025;
    lfo.connect(lfoGain); lfoGain.connect(g.gain);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(); lfo.start();
    this._windGain = g;
  }

  _noiseBurst({ dur = 0.3, freq = 800, q = 0.7, gain = 0.9, type = 'lowpass', decay = 6 } = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
    // punchy low thump
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.12);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(gain * 0.8, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(og); og.connect(this.master);
    osc.start(t); osc.stop(t + 0.2);
  }

  _click(freq = 1900, dur = 0.05, gain = 0.25) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  gunshot() { this._noiseBurst({ dur: 0.34, freq: 950, gain: 1.0 }); }
  boltBack() { this._click(1500, 0.06, 0.3); setTimeout(() => this._click(2100, 0.05, 0.22), 130); }
  reloadClack() {
    this._click(900, 0.07, 0.3);
    setTimeout(() => this._click(1300, 0.06, 0.25), 420);
    setTimeout(() => this._click(1700, 0.05, 0.28), 1200);
  }
  hitThud() { this._noiseBurst({ dur: 0.12, freq: 420, gain: 0.35 }); }

  /* -------------------------------------------- outbreak additions */
  dryClick() { this._click(2400, 0.035, 0.18); }

  rifleAuto() { this._noiseBurst({ dur: 0.16, freq: 1150, gain: 0.75 }); }

  rpgLaunch() {
    this._noiseBurst({ dur: 0.5, freq: 500, gain: 0.9, type: 'lowpass' });
    const t = this.ctx?.currentTime;
    if (t === undefined) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, t);
    osc.frequency.exponentialRampToValueAtTime(70, t + 0.5);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.6);
  }

  explosion() {
    this._noiseBurst({ dur: 1.1, freq: 300, gain: 1.3, decay: 3 });
    this._noiseBurst({ dur: 0.5, freq: 1600, gain: 0.5, type: 'bandpass' });
  }

  headshot() { this._click(3200, 0.05, 0.3); this._noiseBurst({ dur: 0.1, freq: 2200, gain: 0.3, type: 'highpass' }); }
  zombieScream() { this.zombieGroan(0.5, 1.9); }
  hitFlesh() { this._noiseBurst({ dur: 0.14, freq: 300, gain: 0.5, type: 'lowpass' }); }

  zombieGroan(gain = 0.5, pitch = 1.0, pan = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const base = (62 + Math.random() * 30) * pitch;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.linearRampToValueAtTime(base * 0.7, t + 0.8);
    // growl formant
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 2.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    // vibrato
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const lg = this.ctx.createGain();
    lg.gain.value = 9;
    lfo.connect(lg); lg.connect(osc.frequency);
    osc.connect(f); f.connect(g);
    if (pan && this.ctx.createStereoPanner) {
      const sp = this.ctx.createStereoPanner();
      sp.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(sp); sp.connect(this.master);
    } else g.connect(this.master);
    osc.start(t); lfo.start(t);
    osc.stop(t + 1); lfo.stop(t + 1);
  }

  /** soft footstep: dull noise tap (run = harder, brighter) */
  footstep(run = false) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = (run ? 260 : 190) * (0.9 + Math.random() * 0.25); f.Q.value = 0.9;
    const g = this.ctx.createGain();
    const v = run ? 0.32 : 0.2;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.8); src.stop(t + 0.12);
  }

  /** low-health heartbeat: lub-dub */
  heartbeat() {
    if (!this.ctx) return;
    const beat = (delay, gain) => {
      const t = this.ctx.currentTime + delay;
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(70, t);
      o.frequency.exponentialRampToValueAtTime(38, t + 0.13);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + 0.2);
    };
    beat(0, 0.55); beat(0.2, 0.4);
  }

  zombieDeath() { this.zombieGroan(0.55, 0.72); }

  pickupBlip() {
    this._click(880, 0.07, 0.3);
    setTimeout(() => this._click(1320, 0.09, 0.3), 90);
  }

  hurtGrunt() { this.zombieGroan(0.4, 1.8); }

  crashThud() { this._noiseBurst({ dur: 0.3, freq: 260, gain: 0.8 }); }
  roadkillThud() { this._noiseBurst({ dur: 0.22, freq: 200, gain: 0.9 }); }

  /* ----------------------------- engine loop (driving) */
  engineStart() {
    if (!this.ctx || this._engine) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 320;
    const g = this.ctx.createGain();
    g.gain.value = 0.0;
    g.gain.linearRampToValueAtTime(0.12, this.ctx.currentTime + 0.4);
    osc.connect(lp); lp.connect(g); g.connect(this.master);
    osc.start();
    this._engine = { osc, g, lp };
  }
  engineSpeed(k) {
    if (!this._engine) return;
    this._engine.osc.frequency.value = 48 + k * 90;
    this._engine.g.gain.value = 0.08 + k * 0.1;
  }
  engineStop() {
    if (!this._engine) return;
    const { osc, g } = this._engine;
    g.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.3);
    setTimeout(() => { try { osc.stop(); } catch (e) { /* already stopped */ } }, 350);
    this._engine = null;
  }
}
