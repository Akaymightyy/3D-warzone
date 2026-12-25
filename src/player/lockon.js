/**
 * Zombie lock-on. Press LOCK (touch button / Q) to lock the zombie closest to
 * your crosshair; the view then glides onto its torso so your shots land.
 * A bracket follows the target on screen. Dragging the look area still nudges
 * the aim (assist weakens while you steer). Press LOCK again to release.
 * The lock drops when the zombie dies (it then picks the next one), leaves
 * range, or stays hidden behind cover.
 *
 * The BLACK DRAGON locks too: it counts as a target while alive, the bracket
 * tracks its head (head hits deal x2), and it can be acquired from much
 * further out than street zombies — it enters the arena from ~110 m away.
 */
import * as THREE from 'three';

const RANGE = 55;          // m, can acquire (zombies)
const KEEP_RANGE = 70;     // m, drop beyond this (zombies)
const DRAGON_RANGE = 150;  // m, can acquire the dragon (it enters from ~110 m)
const DRAGON_KEEP = 170;   // m, drop the dragon beyond this
const CONE = 0.75;         // rad (~43 deg) half-angle for acquiring
const RATE = 13;           // how fast the view glides onto the target
const DEAD = 3;            // ZombieManager STATE.DEAD
const HOSTILE_DEAD = 5;    // Hostiles STATE.DEAD

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class LockOn {
  constructor({ camera, controls, game, weapon, hud }) {
    this.camera = camera; this.controls = controls; this.game = game;
    this.weapon = weapon; this.hud = hud;
    this.target = null;
    this.blockT = 0; this.losT = 0; this.manualT = -1e9;
    this._eye = new THREE.Vector3(); this._aim = new THREE.Vector3();
    this._fwd = new THREE.Vector3(); this._v = new THREE.Vector3();
    this._ray = new THREE.Raycaster();

    // notice manual look input so the assist can ease off while you steer
    const orig = controls._lookDelta.bind(controls);
    controls._lookDelta = (dx, dy) => { this.manualT = performance.now(); orig(dx, dy); };

    this.el = document.createElement('div');
    this.el.className = 'lockmark hidden';
    this.el.innerHTML = '<i></i><i></i><i></i><i></i><b></b><span class="lk-hp"><u></u></span>';
    hud.root.appendChild(this.el);
    this.lbl = this.el.querySelector('b');
    this.hpBar = this.el.querySelector('u');
    this.btn = document.getElementById('btnLock');
    this.toast = null;
  }

  _aimPoint(z, out) {
    if (z.isDragon) return z.ref.lockPoint(out);     // the dragon's head centre, world space
    // enemy soldiers ride the same path: aim at the chest (pos.y is foot level)
    if (z.rank) return out.set(z.pos.x, z.pos.y + 1.35, z.pos.z);
    return out.set(z.pos.x, 1.1, z.pos.z);
  }

  /** pseudo-target wrapper so the dragon rides the same lock/update/marker
   *  path as zombies; hp/maxHp stay live via getters (the boss bleeds down). */
  _dragonTarget(dr) {
    return { isDragon: true, ref: dr, active: true, state: 1,
      get hp() { return dr.hp; }, get maxHp() { return dr.maxHp; } };
  }

  _visible(z, dist) {
    this._aimPoint(z, this._aim);
    const d = this._v.copy(this._aim).sub(this._eye).normalize();
    this._ray.set(this._eye, d);
    this._ray.far = Math.max(0.1, dist - 0.8);
    if (this.weapon.shootables.length === 0) return true;
    // solid meshes only — sprites (muzzle flash, blood) crash Sprite.raycast
    const solids = [];
    for (const s of this.weapon.shootables) {
      if (s.isMesh) { solids.push(s); continue; }
      s.traverse((n) => { if (n.isMesh) solids.push(n); });
    }
    return this._ray.intersectObjects(solids, false).length === 0;
  }

  _acquire(cone = CONE) {
    this.camera.getWorldPosition(this._eye);
    this.camera.getWorldDirection(this._fwd);
    const list = [];
    for (const z of this.game.zombieTargets()) {
      if (z.state === DEAD) continue;
      this._aimPoint(z, this._aim);
      const d = this._v.copy(this._aim).sub(this._eye);
      const dist = d.length();
      if (dist > RANGE || dist < 0.5) continue;
      const ang = Math.acos(THREE.MathUtils.clamp(d.normalize().dot(this._fwd), -1, 1));
      if (ang > cone) continue;
      list.push({ z, dist, score: ang + dist * 0.004 });
    }
    // enemy soldiers lock like zombies (SOLDIER COMBAT) — aiming assist
    // glides onto the chest so the shots connect
    for (const h of this.game.hostileTargets?.() || []) {
      if (h.state === HOSTILE_DEAD) continue;
      this._aimPoint(h, this._aim);
      const d = this._v.copy(this._aim).sub(this._eye);
      const dist = d.length();
      if (dist > RANGE || dist < 0.5) continue;
      const ang = Math.acos(THREE.MathUtils.clamp(d.normalize().dot(this._fwd), -1, 1));
      if (ang > cone) continue;
      list.push({ z: h, dist, score: ang + dist * 0.004 - 0.1 });   // slight priority: they shoot back
    }
    const dr = this._dragonCandidate(cone);
    if (dr) list.push(dr);
    list.sort((a, b) => a.score - b.score);
    for (const c of list.slice(0, 4)) if (this._visible(c.z, c.dist)) return c.z;
    return null;
  }

  /** the BLACK DRAGON counts too — it orbits at ~36 m and dives in from
   *  ~110 m, so it gets its own (much longer) acquire range, and beats the
   *  street crowd when both are in the cone (score bonus). */
  _dragonCandidate(cone) {
    const dr = this.game.dragon;
    if (!dr || !dr.alive || dr.dying || !dr.loaded) return null;
    this._aimPoint(this._dragonTarget(dr), this._aim);
    const d = this._v.copy(this._aim).sub(this._eye);
    const dist = d.length();
    if (dist > DRAGON_RANGE || dist < 0.5) return null;
    const ang = Math.acos(THREE.MathUtils.clamp(d.normalize().dot(this._fwd), -1, 1));
    if (ang > cone) return null;
    return { z: this._dragonTarget(dr), dist, score: ang + dist * 0.004 - 0.35 };
  }

  toggle() {
    if (this.target) { this.clear(); return; }
    const z = this._acquire();
    if (z) { this.target = z; this.blockT = 0; this.losT = 0; this._sync(); }
    else this._flash('NO TARGET');
  }

  clear() {
    this.target = null;
    this.el.classList.add('hidden');
    this._sync();
  }

  _sync() { this.btn && this.btn.classList.toggle('active', !!this.target); }

  _flash(msg) {
    if (!this.btn) return;
    const old = this.btn.textContent;
    this.btn.textContent = msg === 'NO TARGET' ? 'NONE' : msg;
    clearTimeout(this.toast);
    this.toast = setTimeout(() => { this.btn.textContent = 'LOCK'; }, 700);
    void old;
  }

  update(dt) {
    const g = this.game;
    if (g.dead || g.paused || g.mode !== 'walk') { if (this.target) this.clear(); return; }
    let z = this.target;
    if (!z) return;

    this.camera.getWorldPosition(this._eye);
    const gone = z.isDragon ? (!z.ref.alive || z.ref.dying)
      : z.rank ? (z.state === HOSTILE_DEAD)
      : (!z.active || z.state === DEAD);
    if (gone) {                                   // killed: roll onto the next one
      const next = this._acquire(1.0);
      if (!next) { this.clear(); return; }
      this.target = z = next; this.blockT = 0;
    }
    this._aimPoint(z, this._aim);
    const to = this._v.copy(this._aim).sub(this._eye);
    const dist = to.length();
    if (dist > (z.isDragon ? DRAGON_KEEP : KEEP_RANGE)) { this.clear(); return; }

    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.25;
      this.blockT = this._visible(z, dist) ? 0 : this.blockT + 0.25;
      if (this.blockT > 1.5) { this.clear(); return; }
    }

    // glide the view onto the torso
    const wantYaw = Math.atan2(-to.x, -to.z);
    const wantPitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    const steering = performance.now() - this.manualT < 180;
    const k = 1 - Math.exp(-RATE * dt * (steering ? 0.3 : 1));
    const c = this.controls;
    c.yaw += wrap(wantYaw - c.yaw) * k;
    c.pitch += (wantPitch - c.pitch) * k;

    this._marker(z, dist);
  }

  _marker(z, dist) {
    const v = this._v.copy(this._aim).project(this.camera);
    let x = v.x, y = v.y, edge = false;
    if (v.z > 1) { x = -x; y = -1; edge = true; }          // behind us
    if (Math.abs(x) > 0.94 || Math.abs(y) > 0.9) {
      const s = Math.max(Math.abs(x) / 0.94, Math.abs(y) / 0.9);
      x /= s; y /= s; edge = true;
    }
    const w = window.innerWidth, h = window.innerHeight;
    this.el.style.transform = `translate(${((x + 1) / 2) * w}px, ${((1 - y) / 2) * h}px) translate(-50%, -50%)`;
    this.el.classList.toggle('edge', edge);
    this.el.classList.remove('hidden');
    this.lbl.textContent = `${Math.round(dist)}m`;
    this.hpBar.style.width = `${Math.max(0, Math.min(1, z.hp / (z.maxHp || 1))) * 100}%`;
  }
}
