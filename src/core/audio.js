/**
 * WebAudio SFX — hybrid: small CC0 sample set (public/sfx/*.mp3) with
 * synthesized fallbacks for everything else.
 * gunshot / bolt cycle / reload / hit thud / impacts / footsteps /
 * zombie groans / robot servo / explosion / ambient storm wind.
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
    this._makeReverb();
    this._loadSamples();
  }

  /* ---------- real recorded samples (CC0), synth stays as fallback ---------- */
  _loadSamples() {
    this.buf = {};
    const names = [
      ...[1, 8, 9, 15, 16, 17, 18, 19, 20, 21, 23].map((n) => 'zg' + n),
      ...[2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 22, 24].map((n) => 'zh' + n),
      'roar02', 'roar04', 'roar05', 'gr01', 'gr02', 'gr03', 'gr04', 'gr05', 'hu01', 'hu03', 'hu05',
      'bolt1', 'bolt2', 'shotA', 'shotB', 'reload', 'lock', 'empty', 'boltcycle'
    ];
    for (const n of names) {
      fetch('/sfx/' + n + '.mp3').then((r) => r.arrayBuffer())
        .then((ab) => new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej)))
        .then((b) => { this.buf[n] = b; }).catch(() => {});
    }
  }
  _pick(prefix, list) {
    const have = list.filter((n) => this.buf && this.buf[prefix + n]);
    if (!have.length) return null;
    return prefix + have[(Math.random() * have.length) | 0];
  }
  _makeReverb() {
    // short outdoor tail: decaying noise impulse
    const len = Math.floor(this.ctx.sampleRate * 0.9);
    const ir = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.verb = this.ctx.createConvolver();
    this.verb.buffer = ir;
    this.verbGain = this.ctx.createGain();
    this.verbGain.gain.value = 0.5;
    this.verb.connect(this.verbGain); this.verbGain.connect(this.master);
  }
  /** play a decoded sample; returns false if not loaded yet */
  _play(name, { gain = 1, rate = 1, pan = 0, lp = 0, wet = 0, delay = 0 } = {}) {
    const b = this.buf && this.buf[name];
    if (!b || !this.ctx) return false;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = b; src.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = gain;
    let node = src;
    if (lp) { const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; node.connect(f); node = f; }
    node.connect(g);
    if (pan && this.ctx.createStereoPanner) {
      const sp = this.ctx.createStereoPanner(); sp.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(sp); sp.connect(this.master);
      if (wet) sp.connect(this.verb);
    } else {
      g.connect(this.master);
      if (wet) { const w = this.ctx.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.verb); }
    }
    src.start(t);
    return true;
  }
  /** heavy low "thump" under every shot so phone speakers still feel it */
  _boom(gain = 0.5, f0 = 110) {
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.2);
  }
  _shot(prefix, list, { gain, rate, boom, wet, lp, pan }) {
    const n = this._pick(prefix, list);
    if (!n) return false;
    this._play(n, { gain, rate: rate * (0.96 + Math.random() * 0.08), wet, lp, pan });
    this._boom(boom);
    return true;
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

  gunshot() {
    if (!this.ctx) return;
    if (this._shot('bolt', [1, 2], { gain: 1.0, rate: 0.97, boom: 0.7, wet: 0.35 })) return;
    this._noiseBurst({ dur: 0.34, freq: 950, gain: 1.0 });
  }
  /**
   * Distance-attenuated NPC gunshot (hostiles / allied soldiers). A rifle 40 m
   * out must not hit like the player's own muzzle: gain rolls off, the crack
   * darkens through a lowpass, the reverb tail dries up, and the shot is
   * stereo-panned toward its source. dist = metres to the listener,
   * pan = -1 (left) .. 1 (right), 0 = straight ahead / behind.
   */
  gunshotAt(dist, pan = 0) {
    if (!this.ctx) return;
    const d = Math.max(0, dist);
    const att = 1 / (1 + Math.pow(d / 16, 1.7));      // 1 at the muzzle, ~0.30 @ 22 m, ~0.13 @ 45 m, ~0.05 @ 90 m
    if (att < 0.045) return;                          // past earshot: honest silence instead of a flat crack
    const lp = Math.max(850, 15000 / (1 + d / 10));   // the crack loses its highs with range
    const wet = Math.max(0.1, 0.4 - d / 200);         // the tail dries up too
    if (this._shot('bolt', [1, 2], { gain: 1.05 * att, rate: 0.97, boom: 0.7 * att, wet, lp, pan })) return;
    this._noiseBurst({ dur: 0.34, freq: Math.max(480, 950 - d * 4), gain: 1.05 * att });
  }
  boltBack() {
    if (this._play('boltcycle', { gain: 0.8, rate: 1.0 })) return;
    this._click(1500, 0.06, 0.3); setTimeout(() => this._click(2100, 0.05, 0.22), 130);
  }
  reloadClack() {
    if (this._play('reload', { gain: 0.9 })) { this._play('lock', { gain: 0.9, delay: 1.0 }); return; }
    this._click(900, 0.07, 0.3);
    setTimeout(() => this._click(1300, 0.06, 0.25), 420);
    setTimeout(() => this._click(1700, 0.05, 0.28), 1200);
  }
  /** precise reload foley keys (Phase 1 T1): synced to the hand timeline */
  magOut() {   // empty mag leaves the well
    if (this._play('lock', { gain: 0.5, rate: 0.85 })) return;
    this._click(760, 0.05, 0.2);
  }
  magIn(gain = 0.65) {   // fresh mag seats into the well
    if (this._play('lock', { gain })) return;
    this._click(1250, 0.05, 0.24);
  }
  /** weapon draw rack for non-bolt guns (bolt rifle keeps boltBack) */
  drawRack() {
    this._noiseBurst({ dur: 0.1, freq: 1150, q: 1.1, gain: 0.16, type: 'bandpass', decay: 10 });
    this._click(1500, 0.04, 0.12);
  }
  /** pooled brass/hull casing hitting the ground (Phase 1 T5), panned to the eject side */
  casingTick() {
    if (this._play('boltcycle', { gain: 0.14, rate: 1.7, pan: 0.3, lp: 5200 })) return;
    this._click(2900, 0.03, 0.09);
  }
  magDrop() { this._noiseBurst({ dur: 0.07, freq: 3800, q: 2.2, gain: 0.22, type: 'bandpass', decay: 40 }); }
  slide() { this._noiseBurst({ dur: 0.55, freq: 900, q: 0.6, gain: 0.3, type: 'lowpass', decay: 4 }); }
  meleeSwish() { this._noiseBurst({ dur: 0.2, freq: 2600, q: 0.9, gain: 0.35, type: 'bandpass', decay: 9 }); }
  meleeHit() { this._noiseBurst({ dur: 0.14, freq: 700, gain: 0.7 }); this._click(1200, 0.04, 0.3); }
  hitThud() { this._noiseBurst({ dur: 0.12, freq: 420, gain: 0.35 }); }

  /** material-specific bullet impact (Phase 1 T6): one dispatcher, no per-surface
   *  branching at call sites. cls: 'concrete' | 'metal' | 'wood' | 'dirt'.
   *  dist = metres from the listener (attenuates + dulls like gunshotAt). */
  impactMaterial(cls, dist = 0) {
    const att = 1 / (1 + Math.pow(Math.max(0, dist) / 18, 1.6));
    if (att < 0.06) return;
    const pitch = 0.9 + Math.random() * 0.2;
    if (cls === 'metal') {
      // ring + slap: bright highpass crack and a mid metallic ping
      this._noiseBurst({ dur: 0.09, freq: 2600, gain: 0.3 * att, type: 'highpass' });
      this._click(620 * pitch, 0.08, 0.2 * att);
    } else if (cls === 'wood') {
      // dull fibrous thock, almost no ring
      this._noiseBurst({ dur: 0.1, freq: 620, gain: 0.5 * att, type: 'bandpass', q: 1.4, decay: 8 });
      this._click(340 * pitch, 0.06, 0.14 * att);
    } else if (cls === 'dirt') {
      // soft crumble: low, short, no click
      this._noiseBurst({ dur: 0.16, freq: 230, gain: 0.3 * att, type: 'lowpass', decay: 5 });
    } else {
      // concrete + everything unclassified: chip crack with a bright spall tick
      this._noiseBurst({ dur: 0.12, freq: 430, gain: 0.34 * att });
      this._click(2700 * pitch, 0.03, 0.1 * att);
    }
  }

  /* -------------------------------------------- outbreak additions */
  dryClick() { if (!this._play('empty', { gain: 0.7 })) this._click(2400, 0.035, 0.18); }

  pistolShot() {
    if (!this.ctx) return;
    if (this._shot('shot', ['B'], { gain: 0.8, rate: 1.22, boom: 0.3, wet: 0.2 })) return;
    this._noiseBurst({ dur: 0.12, freq: 1500, gain: 0.6 });
  }
  smgShot() {
    if (!this.ctx) return;
    if (this._shot('shot', ['A', 'B'], { gain: 0.8, rate: 1.1, boom: 0.3, wet: 0.2 })) return;
    this._noiseBurst({ dur: 0.1, freq: 1400, gain: 0.6 });
  }
  shotgunShot() {
    if (!this.ctx) return;
    if (this._shot('bolt', [1, 2], { gain: 1.15, rate: 0.72, boom: 1.0, wet: 0.4 })) return;
    this._noiseBurst({ dur: 0.4, freq: 700, gain: 1.0 });
  }
  rifleAuto() {
    if (!this.ctx) return;
    if (this._shot('shot', ['A', 'B'], { gain: 0.95, rate: 0.82, boom: 0.5, wet: 0.22 })) return;
    this._noiseBurst({ dur: 0.16, freq: 1150, gain: 0.75 });
  }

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

  /* -------------------------------------------- robotic combat additions */
  /** metallic hit on a robot (sparks ring + body thunk) */
  hitMetal() {
    this._noiseBurst({ dur: 0.09, freq: 2600, gain: 0.3, type: 'highpass' });
    this._click(620, 0.08, 0.2);
  }
  /** servo whine while a robot walks/detects */
  servo(pan = 0, gain = 0.16) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240 + Math.random() * 120, t);
    osc.frequency.linearRampToValueAtTime(180 + Math.random() * 90, t + 0.18);
    const g = this.ctx.createGain();
    const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(g);
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(this.master); }
    else g.connect(this.master);
    osc.start(t); osc.stop(t + 0.24);
  }
  /** plasma bolt fire + hit zap */
  robotZap() {
    this._click(1200, 0.14, 0.3);
    const t = this.ctx?.currentTime;
    if (t === undefined) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.16);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 0.2);
  }
  /** heavy mechanical slam (robot melee) */
  robotSlam() {
    this._noiseBurst({ dur: 0.22, freq: 300, gain: 0.7, type: 'lowpass' });
    this._click(140, 0.16, 0.4);
  }
  /** robot power-down on death */
  robotPowerDown() {
    const t = this.ctx?.currentTime;
    if (t === undefined) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.9);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.3, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + 1.05);
    this._noiseBurst({ dur: 0.5, freq: 900, gain: 0.3, type: 'bandpass' });
  }

  zombieScream() {
    const n = this._pick('roar', ['02', '04', '05']);
    if (n && this._play(n, { gain: 0.9, rate: 0.95 + Math.random() * 0.1, wet: 0.25 })) return;
    this.zombieGroan(0.5, 1.9);
  }
  /** distance-attenuated + panned scream (Phase 6): audible position, not a flat roar */
  zombieScreamAt(dist, pan = 0) {
    const att = 1 / (1 + Math.pow(Math.max(0, dist) / 14, 1.7));
    if (att < 0.05) return;
    const n = this._pick('roar', ['02', '04', '05']);
    if (n && this._play(n, {
      gain: 0.9 * att, rate: 0.95 + Math.random() * 0.1,
      lp: dist > 10 ? Math.max(600, 4500 - dist * 90) : 0, pan,
      wet: Math.max(0.15, 0.3 - dist / 220)
    })) return;
    this.zombieGroan(0.5 * att, 1.9, pan, dist);
  }
  /** BRUTE ALPHA: same roar samples, pitched down and wet for size */
  bossRoar() {
    const n = this._pick('roar', ['02', '04', '05']);
    if (n && this._play(n, { gain: 1, rate: 0.62, wet: 0.4 })) return;
    this.zombieGroan(0.9, 0.7);
  }
  zombieAttack(pan = 0) {
    const n = this._pick('gr', ['01', '02', '03', '04', '05']);
    if (!n || !this._play(n, { gain: 0.9, rate: 0.85 + Math.random() * 0.2, pan })) this.zombieGroan(0.4, 1.2, pan);
  }
  hitFlesh() {
    const n = this._pick('zh', [2, 3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 22, 24]);
    if (n && Math.random() < 0.6) this._play(n, { gain: 0.8, rate: 0.9 + Math.random() * 0.25 });
    this._noiseBurst({ dur: 0.14, freq: 300, gain: 0.5, type: 'lowpass' });
  }

  zombieGroan(gain = 0.5, pitch = 1.0, pan = 0, dist = 0) {
    if (!this.ctx) return;
    const n = this._pick('zg', [1, 8, 9, 15, 16, 17, 18, 19, 20, 21, 23]);
    if (n) {
      const rate = Math.max(0.82, Math.min(1.2, Math.pow(pitch, 0.4)));
      // far zombies are duller as well as quieter
      this._play(n, { gain: Math.min(1, gain * 1.5), rate, pan, lp: dist > 8 ? Math.max(700, 5000 - dist * 130) : 0, wet: dist > 12 ? 0.3 : 0 });
      return;
    }
    this._zombieGroanSynth(gain, pitch, pan);
  }

  _zombieGroanSynth(gain = 0.5, pitch = 1.0, pan = 0) {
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

  /** soft footstep: dull noise tap (run = harder, brighter).
   *  NPC callers pass dist (metres to the listener) + pan — far steps are
   *  quieter AND duller (Phase 6). The player calls it with defaults. */
  footstep(run = false, dist = 0, pan = 0) {
    if (!this.ctx) return;
    const v = (run ? 0.32 : 0.2) / (1 + Math.pow(Math.max(0, dist) / 9, 1.5));
    if (v < 0.012) return;                          // past earshot: no node, no step
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = (run ? 260 : 190) * (0.9 + Math.random() * 0.25); f.Q.value = 0.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    const lp = dist > 6 ? Math.max(500, 2400 - dist * 60) : 0;
    let node = src;
    if (lp) { f.frequency.value = Math.min(f.frequency.value, lp * 1.4); const lpf = this.ctx.createBiquadFilter(); lpf.type = 'lowpass'; lpf.frequency.value = lp; node.connect(lpf); node = lpf; }
    node.connect(f); f.connect(g);
    if (pan && this.ctx.createStereoPanner) {
      const sp = this.ctx.createStereoPanner(); sp.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(sp); sp.connect(this.master);
    } else g.connect(this.master);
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

  zombieDeath() {
    const n = this._pick('zg', [16, 17, 18, 21]);
    if (n && this._play(n, { gain: 0.95, rate: 0.9 + Math.random() * 0.1, wet: 0.2 })) return;
    this.zombieGroan(0.55, 0.72);
  }

  pickupBlip() {
    this._click(880, 0.07, 0.3);
    setTimeout(() => this._click(1320, 0.09, 0.3), 90);
  }

  /* ---------------------------------------- ADVANCED ENERGY SHIELD sounds */
  /** energy discharge: a bullet splashing against the barrier */
  shieldHit() {
    this._click(2400, 0.05, 0.18);
    this._noiseBurst({ dur: 0.13, freq: 1900, gain: 0.2, type: 'bandpass' });
  }
  /** heavy hit / shield collapse: descending power-down */
  shieldDown() {
    this._click(760, 0.16, 0.28);
    setTimeout(() => this._click(520, 0.2, 0.26), 110);
    setTimeout(() => this._click(340, 0.26, 0.22), 240);
    this._noiseBurst({ dur: 0.5, freq: 700, gain: 0.3, type: 'bandpass' });
  }
  /** shield fully recharged: rising two-note power-up */
  shieldUp() {
    this._click(660, 0.1, 0.24);
    setTimeout(() => this._click(990, 0.14, 0.26), 100);
    setTimeout(() => this._click(1320, 0.12, 0.16), 210);
  }

  /** short rising achievement chord (campaign cleared, big milestones) */
  fanfare() {
    for (const [f, ms] of [[523, 0], [659, 130], [784, 260], [1047, 420]]) {
      setTimeout(() => {
        this._click(f, 0.14, 0.3);
        this._click(f * 2, 0.12, 0.1);
      }, ms);
    }
  }

  /** dull body impact — NO voice (soldiers, players) */
  hitBody() {
    this._noiseBurst({ dur: 0.1, freq: 520, gain: 0.45, type: 'lowpass' });
    this._click(1500, 0.03, 0.18);
  }
  /** kill confirm: short two-tone chime so you know the target is down and can stop firing (no voice) */
  killConfirm() {
    this._click(1760, 0.07, 0.22);
    setTimeout(() => this._click(2350, 0.09, 0.2), 70);
  }
  /** a wounded soldier: short human grunt (same male samples as the player's), never a zombie sample */
  soldierHurt(dist = 0, pan = 0) {
    const n = this._pick('hu', ['01', '03', '05']);
    if (!n) return;
    this._play(n, { gain: Math.max(0.25, 0.75 - dist * 0.015), rate: 0.9 + Math.random() * 0.2, pan, lp: dist > 10 ? Math.max(900, 5000 - dist * 140) : 0 });
  }
  soldierDeath(dist = 0, pan = 0) {
    const n = this._pick('hu', ['01', '03', '05']);
    if (n) this._play(n, { gain: Math.max(0.3, 0.9 - dist * 0.015), rate: 0.78 + Math.random() * 0.1, pan, wet: dist > 12 ? 0.25 : 0.1, lp: dist > 10 ? Math.max(900, 5000 - dist * 140) : 0 });
    this._noiseBurst({ dur: 0.25, freq: 240, gain: 0.35, type: 'lowpass' });   // body hitting the ground
  }

  hurtGrunt() {
    const n = this._pick('hu', ['01', '03', '05']);
    if (n && this._play(n, { gain: 0.9 })) return;
    this.zombieGroan(0.4, 1.8);
  }

  whiz() { this._noiseBurst({ dur: 0.18, freq: 2400, gain: 0.35, type: 'bandpass', q: 3, decay: 7 }); }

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

  /* ----------------------------- helicopter rotor loop */
  /** looped rotor thump + turbine whine; gain follows distance to the player */
  rotorStart() {
    if (!this.ctx || this._rotor) return;
    const t = this.ctx.currentTime;
    // turbine: filtered sawtooth whine
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 340;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900;
    const og = this.ctx.createGain();
    og.gain.value = 0;
    // rotor thump: noise gated by an LFO "blade pass"
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise; src.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'lowpass'; bp.frequency.value = 240;
    const ng = this.ctx.createGain();
    ng.gain.value = 0;
    const lfo = this.ctx.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 11;          // blade-pass frequency
    const lg = this.ctx.createGain();
    lg.gain.value = 0;
    lfo.connect(lg); lg.connect(ng.gain);
    const master = this.ctx.createGain();
    master.gain.value = 0;
    osc.connect(lp); lp.connect(og); og.connect(master);
    src.connect(bp); bp.connect(ng); ng.connect(master);
    master.connect(this.master);
    osc.start(t); src.start(t); lfo.start(t);
    this._rotor = { osc, og, ng, lg, master, lfo };
  }
  /** k = 0..1 throttle; d = distance to the listener (loudness) */
  rotorSpeed(k, d = 0) {
    if (!this._rotor) return;
    const near = Math.max(0, 1 - d / 60);
    this._rotor.master.gain.value = (0.028 + k * 0.1) * near;
    this._rotor.osc.frequency.value = 300 + k * 120;
    this._rotor.lfo.frequency.value = 9 + k * 5;
    this._rotor.lg.gain.value = 0.04 + k * 0.16;
  }
  rotorStop() {
    if (!this._rotor) return;
    const { osc, src, lfo, master } = this._rotor;
    master.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.6);
    setTimeout(() => {
      try { osc.stop(); src.stop(); lfo.stop(); } catch (e) { /* stopped */ }
    }, 650);
    this._rotor = null;
  }
}
