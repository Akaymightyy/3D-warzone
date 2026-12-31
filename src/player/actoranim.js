/**
 * ACTOR ANIMATION STATE MACHINE — plays the baked retargeted clips from
 * public/anims/<rig>.json (tools/bake) on a live actor, driven by REAL
 * gameplay state: ground speed picks idle/walk/run/sprint, damage picks
 * hit reactions / knockdowns, combat picks attacks, death picks the death
 * clip. Nothing here is random decoration.
 *
 * - smooth crossfades on every transition (0.08-0.24 s)
 * - movement synchronisation: each locomotion clip carries its authored
 *   speed (m/s) from the bake, so timeScale = real speed / authored speed
 *   keeps the feet planted under the body (no sliding, no snapping)
 * - one-shots (attack / hit / knock / getup / die) clamp when finished
 *   and report back through onDone so AI can resume or chain
 * - graceful fallback: when the JSON is missing the caller keeps its
 *   legacy animation path (mixer from the GLB's own clips / procedural)
 */
import * as THREE from 'three';
import { loadRigClips } from './animlib.js';

/** bones owned by the upper-body shooting layer (the locomotion layer keeps
 *  hips + legs; during a shot this layer overrides spine + arms + head so
 *  soldiers can run and shoot at the same time without their legs freezing) */
const UPPER_RX = /clavicle|upperarm|forearm|hand|spine|neck|head/i;

/** one-shot states that OWN the arms: while one plays, the per-frame hand
 *  re-seater (aimArms) must stand down, or it cancels the clip's hand motion
 *  (the reload hand would never reach the pouch, the knife arm never swings).
 *  The caller blends the hands back onto the weapon when the weight returns. */
const ARMS_OWN = new Set(['reload', 'pistol_reload', 'draw', 'pistol_draw',
  'knife_slash', 'throw', 'hit', 'hit2', 'die', 'die2', 'die3', 'climb', 'roll']);

/** upper-body variant of a baked clip: only the spine/arm/head tracks */
function upperClip(clip) {
  const tracks = clip.tracks.filter((t) => UPPER_RX.test(t.name));
  return new THREE.AnimationClip(clip.name + '|up', clip.duration, tracks);
}

/** states where a missing class clip may fall back to the shared one (legs only) */
const LOCO_STATES = new Set(['idle', 'walk', 'run', 'sprint', 'cwalk', 'cidle', 'walkl', 'walkr', 'walkb',
  'runl', 'runr', 'runb', 'walkfl', 'walkfr', 'runfl', 'runfr']);

const CLASS_ALIAS = { shotgun: { idle: 'aim' }, rpg: { idle: 'aim', cidle: 'kneel' },   // rpg: shouldered carry, kneel when crouched still (s_rpg_kneel, baked from the launcher pack)
  // pistol: the rig carries NO rifle, so every locomotion clip that would put
  // rifle-carry arms on a pistol body resolves to the baked pistol walk
  // (s_pistol_walk) — correct stance beats directional variety
  pistol: { sprint: 'walk', run: 'walk', runl: 'walk', runr: 'walk', runb: 'walk', walkl: 'walk', walkr: 'walk', walkb: 'walk' } };

export class ActorAnim {
  /**
   * @param root   the model the tracks target (bone names resolved inside)
   * @param rig    rig key: zombie_a | zombie_b | zombie_c | military_male_03 |
   *               business_male_01 | army_frank
   * @param kind   'z' (z_* clips) or 's' (s_* clips)
   */
  constructor(root, rig, kind) {
    this.k = kind;
    this.root = root;
    this.mixer = null;
    this.clips = null;
    this.meta = null;
    this.cur = null;
    this.curName = '';
    this._finT = 0;
    this._finCb = null;
    this._loco = '';
    this._locoTs = 1;
    // upper-body shooting layer (lazy: a second mixer whose actions only
    // bind spine/arm/head bones — it overrides those bones while the main
    // mixer keeps driving the legs, so shooting blends over any locomotion)
    this.uMixer = null;
    this.uAction = null;
    this._uClips = null;
    this._uT = 0;
    this._uHold = false;
    // 1 = hands may be re-seated on the weapon every frame (default);
    // 0 = an arms-owning one-shot is playing, the clip owns the hands.
    // Ramp in fast, out slower so the hands glide back onto the grips.
    this.armIKW = 1;
    this.ready = loadRigClips(rig).then((lib) => {
      if (!lib || !Object.keys(lib.clips).length) return null;
      this.mixer = new THREE.AnimationMixer(root);
      this.clips = lib.clips;
      this.meta = lib.meta;
      return this;
    }).catch(() => null);
  }

  get ok() { return !!this.mixer; }
  get busy() { return this._finT > 0; }        // a one-shot is still playing
  /** the UPPER-body layer is mid one-shot (shootMove) — do not stomp it with aimHold */
  get uBusy() { return this._uT > 0 && !this._uHold; }
  has(state) { const c = this.clips && this.clips[this._name(state)]; return !!c && !(c.duration < 0.05); }   // 0-duration bake stubs (army_frank diagonals) count as missing, so the picker falls back to a real clip instead of freezing the pose
  /** clip name for a state. With a weapon class set, a class-specific clip `s_<class>_<state>` wins when it was
   *  baked (MotionSmith pistol / shotgun clips); otherwise the shared rifle clip plays. CLASS_ALIAS maps a state
   *  to another class clip (the shotgun carries in its shouldered 'aim' pose while standing).
   *  LOCOMOTION states fall back to the shared clip when the rig has no class variant — every rig walks, and the
   *  per-frame hand re-seater re-grips the arms onto the actual weapon, so the shared legs + corrected arms read
   *  as a proper class walk (this is what keeps pistol bodies walking on rigs whose bake lacks s_pistol_walk). */
  _name(state) {
    const c = this.cls;
    if (c && this.clips) {
      const st = (CLASS_ALIAS[c] && CLASS_ALIAS[c][state]) || state;
      const cn = `${this.k}_${c}_${st}`;
      if (this.clips[cn]) return cn;
      if (LOCO_STATES.has(state)) return `${this.k}_${st}`;   // legs are weapon-agnostic; the re-seater owns the arms
    }
    return `${this.k}_${state}`;
  }
  /** weapon class: 'pistol' | 'shotgun' | ... ('rifle'/'' = shared clips). Takes effect on the next play(). */
  setClass(c) { this.cls = c && c !== 'rifle' ? c : ''; this._loco = ''; }
  _meta(state) { return this.meta[this._name(state)] || {}; }

  /** hard reset (recycle/respawn): drop the one-shot and stand idle */
  reset() {
    if (!this.mixer) return;
    if (this.cur) { this.cur.stop(); this.cur = null; }
    this._dieHold = 0;
    this.curName = '';
    this._loco = '';
    this._finT = 0;
    this._finCb = null;
    this.stopUpper();
    this.armIKW = 1;
    this.play('idle', { fade: 0 });
  }

  /** end the upper-body shot (release spine/arms back to the main mixer) */
  stopUpper() {
    if (this.uAction) { this.uAction.stop(); this.uAction = null; }
    this._uT = 0;
    this._uHold = false;
    this._uFlinch = 0;
  }

  /**
   * Play a state with a crossfade.
   * opts: { fade, once, timeScale, onDone }
   */
  play(state, opts = {}) {
    const name = this._name(state);
    if (!this.mixer || !this.clips[name]) return false;
    const a = this.mixer.clipAction(this.clips[name]);
    if (this.cur === a && !opts.force) {
      a.timeScale = opts.timeScale ?? a.timeScale;
      return true;
    }
    const fade = opts.fade ?? 0.18;
    this._dieHold = 0;
    a.reset();
    if (opts.once) { a.setLoop(THREE.LoopOnce, 0); a.clampWhenFinished = true; }
    a.timeScale = opts.timeScale ?? 1;
    a.play();
    if (this.cur && this.cur !== a) a.crossFadeFrom(this.cur, fade, true);
    this.cur = a;
    this.curName = name;
    // a one-shot (or external state) desyncs the locomotion picker — clearing
    // _loco forces the next locomotion() call to re-pick and crossfade back,
    // so actors never stay frozen in a finished attack / hit pose
    this._loco = '';
    const dur = this.meta[name].dur || a.getClip().duration;
    this._finT = opts.once ? dur / a.timeScale : 0;
    this._finCb = opts.onDone || null;
    return true;
  }

  /**
   * Locomotion picker from the REAL ground speed (m/s). Band thresholds are
   * caller-tunable (zombies lumber: run above 1.7 m/s; soldiers sprint).
   * Smooths timeScale so speed changes lean the stride instead of snapping.
   */
  locomotion(speed, opts = {}) {
    if (!this.mixer || this.busy) return this.curName;
    let st, ts = 1;
    if (opts.crouch) {
      st = speed > 0.35 && this.has('cwalk') ? 'cwalk' : 'cidle';
      if (st === 'cwalk') ts = THREE.MathUtils.clamp(speed / (this._meta('cwalk').speed || 1.1), 0.45, 1.7);
    } else {
      // hysteresis: speed jitter around a band edge must not flip the clip (idle<->walk, walk<->run) every frame
      const cur = this._loco || '';
      const was = /^(walk|run|sprint)/.exec(cur.replace(/^s_(pistol_|shotgun_|rpg_)?/, ''))?.[1] || (cur === 'walk' || cur === 'run' || cur === 'sprint' ? cur : '');
      const walkTop = (opts.walkTop ?? 2.4) + (was === 'walk' ? 0.3 : was ? -0.3 : 0);
      const runTop = (opts.runTop ?? 5.2) + (was === 'run' ? 0.3 : was === 'sprint' ? -0.3 : 0);
      if (speed < (was ? 0.2 : 0.35)) { st = 'idle'; }
      else if (speed <= walkTop && this.has('walk')) {
        st = 'walk'; ts = speed / (this._meta('walk').speed || 1.5);
      } else if (speed <= runTop && this.has('run')) {
        st = 'run'; ts = speed / (opts.runSpeed || this._meta('run').speed || 4);
      } else if (this.has('sprint')) {
        st = 'sprint'; ts = speed / (this._meta('sprint').speed || 5.5);
      } else if (this.has('run')) {
        st = 'run'; ts = speed / (opts.runSpeed || this._meta('run').speed || 4);
      } else {
        st = this.has('walk') ? 'walk' : 'idle';
        ts = st === 'walk' ? speed / (this._meta('walk').speed || 1.5) : 1;
      }
      // strafing / backpedalling / diagonals (players): pick the directional clip from the velocity split
      if ((st === 'walk' || st === 'run') && opts.vf !== undefined) {
        const vf = opts.vf, vr = opts.vr || 0;
        let dir = '';
        const side = Math.abs(vr) > 0.35 * speed;
        if (vf > 0.35 * speed && side && this.has(st + (vr > 0 ? 'fr' : 'fl'))) dir = vr > 0 ? 'fr' : 'fl';   // 45-degree diagonals when both axes pull (rigs that carry them)
        if (!dir) {
          // rigs without diagonal clips keep the classic strafe/backpedal picks
          if (Math.abs(vr) > Math.abs(vf) * 0.9) dir = vr > 0 ? 'r' : 'l';
          else if (vf < -0.3) dir = 'b';
        }
        if (dir && this.has(st + dir)) {
          const m = this._meta(st + dir).speed || this._meta(st).speed || 3;
          st = st + dir; ts = speed / m;
        }
      }
      ts = THREE.MathUtils.clamp(ts, 0.45, 1.7);
    }
    if (st !== this._loco) {
      this.play(st, { fade: this._loco ? 0.22 : 0.05, timeScale: ts });
      this._loco = st;
      this._locoTs = ts;
    } else {
      // keep the stride glued to the ground speed
      this._locoTs = THREE.MathUtils.lerp(this._locoTs, ts, 0.1);
      if (this.cur) this.cur.timeScale = this._locoTs;
    }
    return st;
  }

  /** random combat strike (zombies): claw / claw / swipe / bite */
  strike() {
    const pool = ['claw', 'claw', 'swipe', 'bite'].filter((s) => this.has(s));
    if (!pool.length) return false;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return this.play(pick, {
      once: true, fade: 0.12,
      timeScale: pick === 'claw' ? 1.35 : pick === 'swipe' ? 1.15 : 1
    });
  }

  /** soldier fires the rifle (one-shot; the stance/locomotion resumes after) */
  shoot() {
    if (!this.has('shoot')) return false;
    return this.play('shoot', { once: true, fade: 0.06, timeScale: 1.2 });
  }

  /**
   * soldier fires while moving: the s_shoot clip plays on the UPPER body
   * only (spine + arms + head) while the locomotion layer keeps driving the
   * legs — run, sprint, strafe and crouch all keep their stride under the
   * shot. Safe to call every trigger pull; the layer self-releases at the
   * end of the clip. aimArms re-seats the hands on the rifle afterwards.
   */
  shootMove(timeScale = 1.2) {
    if (!this.mixer || !this.has('shoot')) return false;
    if (!this.uMixer) {
      this.uMixer = new THREE.AnimationMixer(this.root);
      this._uClips = new Map();
    }
    this._uHold = false;                     // a one-shot replaces a held aim layer
    let c = this._uClips.get('shoot');
    if (!c) { c = upperClip(this.clips[this._name('shoot')]); this._uClips.set('shoot', c); }
    if (this.uAction) this.uAction.stop();
    this.uAction = this.uMixer.clipAction(c);
    this.uAction.reset();
    this.uAction.setLoop(THREE.LoopOnce, 0);
    this.uAction.clampWhenFinished = true;
    this.uAction.timeScale = timeScale;
    this.uAction.play();
    this._uT = c.duration / timeScale + 0.06;
    return true;
  }

  /**
   * held ADS stance: while `on`, the weapon-class aim clip plays on the UPPER
   * body (spine + arms + head) over the current locomotion — the soldier can
   * strafe / crouch-walk while keeping the weapon shouldered. Off releases
   * the layer back to the main mixer. Standing aim uses the full-body clip
   * through the state machine instead (the caller plays 'aim').
   */
  aimHold(on) {
    if (!this.mixer || !this.has('aim')) return false;
    if (!on) { this._uHold = false; if (this.uAction) { this.stopUpper(); } return true; }
    if (this._uHold && this.uAction) return true;
    if (!this.uMixer) { this.uMixer = new THREE.AnimationMixer(this.root); this._uClips = new Map(); }
    let c = this._uClips.get('aim');
    if (!c) { c = upperClip(this.clips[this._name('aim')]); this._uClips.set('aim', c); }
    if (this.uAction) this.uAction.stop();
    this.uAction = this.uMixer.clipAction(c);
    this.uAction.reset();
    this.uAction.setLoop(THREE.LoopRepeat, Infinity);
    this.uAction.timeScale = 1;
    this.uAction.play();
    this._uT = Infinity;
    this._uHold = true;
    return true;
  }

  /** grenade throw: full-body one-shot (s_throw, retargeted from the pack) */
  nade() {
    if (!this.has('throw')) return false;
    return this.play('throw', { once: true, fade: 0.12, timeScale: 1.6 });
  }

  /** jump: take-off one-shot, then the airborne loop until land() */
  jump() {
    if (!this.has('jump')) return false;
    return this.play('jump', { once: true, fade: 0.08, timeScale: 1.9, force: true,
      onDone: () => { if (this.has('air')) this.play('air', { fade: 0.15 }); } });
  }
  /** touch down: short landing absorb, then locomotion resumes */
  land() {
    if (!this.has('land')) return false;
    return this.play('land', { once: true, fade: 0.07, timeScale: 2.6, force: true });
  }

  /** mantle over a low prop (one-shot; the caller carries the body across) */
  climb(timeScale = 0.7) {
    if (!this.has('climb')) return false;
    return this.play('climb', { once: true, fade: 0.1, timeScale, force: true });
  }

  /** soldier magazine reload (one-shot; the caller plants the feet while it plays).
   *  Variants: s_reload + baked s_pistol_reload2/3 pick randomly when present. */
  reload() {
    if (!this.has('reload')) return false;
    const pool = ['reload', 'reload2', 'reload3'].filter((s) => this.has(s));
    if (pool.length > 1) return this.play(pool[Math.floor(Math.random() * pool.length)], { once: true, fade: 0.15 });
    return this.play('reload', { once: true, fade: 0.15 });
  }

  /** hit reaction; heavy = knocked off the feet, then gets back up.
   *  Light hits may interrupt a strike (feedback first) but never a
   *  knockdown/getup/death. Soldiers just flinch — a flinch never interrupts
   *  shoot / reload / death one-shots. */
  hurt(heavy = false) {
    if (!this.mixer) return false;
    if (this.k === 's') {
      if (this.busy || !this.has('hit')) return false;
      const pick = Math.random() < 0.5 && this.has('hit2') ? 'hit2' : 'hit';
      // moving: flinch on the UPPER body only, so the legs keep their stride
      // (a full-body hit clip froze a running soldier's feet, then snapped them back)
      if (/^s_(pistol_|shotgun_|rpg_)?(walk|run|sprint|cwalk)/.test(this.curName)) return this._upperOnce(pick, 1.15);
      return this.play(pick, { once: true, fade: 0.08 });
    }
    const strikes = ['claw', 'swipe', 'bite'].map((s) => this._name(s));
    if (this.busy && !heavy && !strikes.includes(this.curName)) return false;
    if (heavy && this.has('knock')) {
      return this.play('knock', {
        once: true, fade: 0.1,
        onDone: () => { if (this.has('getup')) this.play('getup', { once: true, fade: 0.18 }); }
      });
    }
    const opts = ['hit', 'hithead'].filter((s) => this.has(s));
    if (!opts.length) return false;
    const pick = opts[Math.floor(Math.random() * opts.length)];
    return this.play(pick, { once: true, fade: 0.08 });
  }

  /** one-shot on the upper body layer (spine + arms + head) over the running locomotion */
  _upperOnce(state, timeScale = 1) {
    if (!this.mixer || !this.has(state)) return false;
    if (!this.uMixer) { this.uMixer = new THREE.AnimationMixer(this.root); this._uClips = new Map(); }
    const key = this._name(state);
    let c = this._uClips.get(key);
    if (!c) { c = upperClip(this.clips[key]); this._uClips.set(key, c); }
    this._uHold = false;
    if (this.uAction) this.uAction.stop();
    this.uAction = this.uMixer.clipAction(c);
    this.uAction.reset();
    this.uAction.setLoop(THREE.LoopOnce, 0);
    this.uAction.clampWhenFinished = true;
    this.uAction.timeScale = timeScale;
    this.uAction.play();
    this._uT = c.duration / timeScale + 0.06;
    this._uFlinch = this._uT;               // arms belong to the clip until it ends
    return true;
  }

  /** death: play once and clamp (caller keeps the corpse pose).
   *  Soldiers get a random pick from die / die2 / die3. Weapon-class rigs
   *  (pistol / shotgun / rpg) have no s_<class>_die bake — fall back to the
   *  shared death clips so a classed body is never left standing in its last
   *  living pose when killed (remote avatars carry any weapon class). */
  die() {
    if (!this.mixer) return false;
    this.stopUpper();               // the death clip owns the whole body
    this._loco = '';
    if (this.k === 's') {
      let pool = ['die', 'die2', 'die3'].filter((s) => this.has(s));
      if (!pool.length) pool = ['die', 'die2', 'die3'].filter((s) => !!this.clips[`${this.k}_${s}`]);
      if (!pool.length) return false;
      const ok = this.play(pool[Math.floor(Math.random() * pool.length)], { once: true, fade: 0.14 });
      if (ok) this._armDieHold();
      return ok;
    }
    if (!this.has('die')) return false;
    const ok = this.play('die', { once: true, fade: 0.14, timeScale: 1.05 });
    if (ok) this._armDieHold();
    return ok;
  }

  /** Some baked death clips (s_die) end on a key that snaps the hips back to the
   *  STANDING pose, so the corpse collapsed and then popped upright again.
   *  Detect that (last hip key is nearer the first key than the one before it)
   *  and hold the clip on its last good key instead of letting it run out. */
  _armDieHold() {
    this._dieHold = 0;
    const clip = this.cur?.getClip();
    // rig-agnostic: Mixamo ("Hips") and Bip01 ("Pelvis") bodies both carry a root quaternion track
    const hp = clip?.tracks.find((tr) => /(hips|pelvis)[^.]*\.quaternion$/i.test(tr.name));
    if (!hp || hp.times.length < 3) return;
    const n = hp.times.length, v = hp.values;
    const dot = (a, b) => Math.abs(v[a * 4] * v[b * 4] + v[a * 4 + 1] * v[b * 4 + 1] + v[a * 4 + 2] * v[b * 4 + 2] + v[a * 4 + 3] * v[b * 4 + 3]);
    // the closing key matches the opening (standing) key while the key before it is far from it
    if (dot(n - 1, 0) > 0.98 && dot(n - 2, 0) < 0.9) this._dieHold = hp.times[n - 2];
  }

  /** advance the mixer; fires one-shot onDone callbacks.
   *  Order matters: the main (locomotion) mixer runs first, the upper-body
   *  layer second — during a shot the spine/arms end up in the shooting pose
   *  while the legs never stop their stride. */
  update(dt) {
    if (this.mixer) {
      if (this._finT > 0) {
        this._finT -= dt;
        if (this._finT <= 0) {
          const cb = this._finCb;
          this._finCb = null;
          if (cb) cb(this.curName);
        }
      }
      if (this._dieHold && this.cur && this.cur.time + dt * this.cur.timeScale * this.mixer.timeScale >= this._dieHold) {
        this.cur.time = this._dieHold; this.cur.paused = true; this._dieHold = 0;   // corpse stays down
      }
      this.mixer.update(dt);
    }
    if (this.uMixer) {
      if (this._uT > 0 && !this._uHold) {
        this._uT -= dt;
        if (this._uT <= 0) this.stopUpper();
      }
      this.uMixer.update(dt);
    }
    // hand-IK weight: hands follow the clip while it owns the arms, then
    // glide back onto the weapon when locomotion resumes (callers read
    // anim.armIKW and pass it into body.userData.aimArms(w))
    // curName is the full clip name (s_reload / s_pistol_reload / z_hit...) —
    // strip the s_/z_ rig prefix before matching the state list
    const raw = this.curName.replace(/^[sz]_/, '');
    // the baked RPG launcher clips (aim/shoot/reload/kneel) animate BOTH hands
    // around the tube — the re-seater must stand down for them or it yanks the
    // support hand off the baked fire/reload pose. Locomotion/idle keep the
    // per-frame seat so the left hand rides the tube while walking/running.
    // kneel stays OUT of the stand-down list: the baked clip kneels the legs
    // but its hand placement does not match the posed launcher — with the
    // re-seater active the arms stay gripped on the tube while kneeling
    // (measured live: hand-gun gaps 0.69/0.39 m floating -> 0.03/0.23 gripped)
    const rpgBaked = this.cls === 'rpg' && /^rpg_(aim|shoot|reload)/.test(raw);
    if (this._uFlinch > 0) { this._uFlinch -= dt; if (this._uT <= 0) this._uFlinch = 0; }
    // every baked reload variant owns the arms (reload / reload2 / reload3 and
    // their pistol_ class forms): the mag-out -> pouch -> seat choreography is
    // IN the clip, and the per-frame re-seater used to flatten those hands back
    // onto the grip (s_pistol_reload2/3 played but never actually reloaded)
    const reloadOwn = /^(pistol_)?reload/.test(raw);
    const target = ARMS_OWN.has(raw) || reloadOwn || this._uFlinch > 0 || rpgBaked ? 0 : 1;
    if (this.armIKW !== target) {
      this.armIKW += (target - this.armIKW) * Math.min(1, dt * (target === 0 ? 13 : 8));
      if (Math.abs(this.armIKW - target) < 0.02) this.armIKW = target;
    }
  }
}
