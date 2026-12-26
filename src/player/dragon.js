/**
 * BLACK DRAGON — wave boss (every 10th wave, after the horde is down).
 * Model: "Black Dragon with Idle Animation" by 3DHaupt, CC-BY-NC-4.0 (see CREDITS.md).
 * The file only ships one idle clip, so everything else is procedural: it circles the player at
 * height, banks into the turn, and attacks with two moves you can dodge:
 *   FIREBALLS  — a volley of slow bolts aimed where you are going; they burst and leave fire on the ground
 *   FIRE BREATH — it drops low, a red strip marks the ground, then a stream of flame sweeps sideways
 * Bullets hit the head (x2), chest, belly, hips and wing roots via analytic spheres (see targets()).
 * Single-player / co-op host only. Wing flaps are not animated (no clip) — it glides.
 */
import * as THREE from 'three';

const V = THREE.Vector3;
const WINGSPAN = 18;           // metres
const ORBIT_R = 34;
const _a = new V(), _b = new V(), _c = new V();

const FIRE_VS = `
attribute float aSize; attribute float aAlpha; attribute float aHeat;
varying float vA; varying float vH;
void main(){
  vA = aAlpha; vH = aHeat;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * (320.0 / max(0.5, -mv.z));
  gl_Position = projectionMatrix * mv;
}`;
const FIRE_FS = `
varying float vA; varying float vH;
void main(){
  vec2 p = gl_PointCoord - 0.5; float d = length(p) * 2.0;
  if (d > 1.0) discard;
  float soft = pow(1.0 - d, 1.6);
  vec3 hot = vec3(1.0, 0.82, 0.38), mid = vec3(1.0, 0.38, 0.06), cold = vec3(0.35, 0.05, 0.02);
  vec3 c = vH > 0.5 ? mix(mid, hot, (vH - 0.5) * 2.0) : mix(cold, mid, vH * 2.0);
  gl_FragColor = vec4(c * (0.6 + soft), soft * vA);
}`;

export class Dragon {
  constructor({ scene, game, audio }) {
    this.scene = scene; this.game = game; this.audio = audio;
    this.root = new THREE.Group(); this.root.visible = false;
    scene.add(this.root);
    this.loaded = false; this.alive = false; this.state = 'idle';
    this.hp = 1; this.maxHp = 1; this.t = 0; this.bones = {};
    this.vel = new V(); this.yaw = 0; this.roll = 0; this.pitch = 0;
    this.orbitA = 0; this.orbitDir = 1;
    this.balls = []; this.patches = []; this.strip = null; this._pv = new V();
    this._buildFx();
  }

  async load(loader) {
    const g = await loader.loadAsync('/models/dragon.glb');
    const m = g.scene;
    m.traverse((o) => {
      if (o.name === 'Plane' || o.name === 'Plane_Material_0') o.visible = false;   // the sketchfab ground plane
      if (o.isBone) this.bones[o.name] = o;
      if (o.isMesh || o.isSkinnedMesh) {
        o.frustumCulled = false;
        for (const mt of [].concat(o.material || [])) {
          mt.transparent = mt.transparent && mt.opacity < 1;
          if (mt.color) mt.color.multiplyScalar(1.5);                       // the texture is almost black
          if (mt.emissive) mt.emissive.setHex(/eye/i.test(o.name) ? 0xff5a10 : 0x181316);
          if (/eye/i.test(o.name) && mt.emissive) mt.emissiveIntensity = 2;
          mt.needsUpdate = true;
        }
      }
    });
    this.holder = new THREE.Group(); this.holder.add(m); this.model = m;
    this.root.add(this.holder);
    // size from the real skinned mesh (the wing-tip bones sit far inside the membrane, so bones lie about the span)
    m.updateMatrixWorld(true);
    const box = new THREE.Box3();
    m.traverse((o) => {
      if (!o.isSkinnedMesh || !o.visible) return;
      o.skeleton.update(); o.computeBoundingBox();
      box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld));
    });
    const span = box.max.x - box.min.x;
    const k = span > 1e-3 ? WINGSPAN / span : 0.68;
    this.k = k; this.holder.scale.setScalar(k);
    this.mixer = new THREE.AnimationMixer(m);
    if (g.animations[0]) { const a = this.mixer.clipAction(g.animations[0]); a.timeScale = 1.6; a.play(); }
    this.loaded = true;
  }

  /* ------------------------------------------------------------------ fx */
  _buildFx() {
    const N = 420;
    this.P = { n: N, pos: new Float32Array(N * 3), size: new Float32Array(N), alpha: new Float32Array(N), heat: new Float32Array(N),
      vel: new Float32Array(N * 3), life: new Float32Array(N), max: new Float32Array(N), s0: new Float32Array(N), s1: new Float32Array(N), next: 0 };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.P.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.P.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.P.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aHeat', new THREE.BufferAttribute(this.P.heat, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({ vertexShader: FIRE_VS, fragmentShader: FIRE_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.points = new THREE.Points(geo, mat); this.points.frustumCulled = false;
    this.scene.add(this.points);
    for (let i = 0; i < N; i++) this.P.pos[i * 3 + 1] = -999;
    // ground strip that warns where the breath will land
    this.strip = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xff2a00, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.strip.rotation.x = -Math.PI / 2; this.strip.visible = false; this.strip.renderOrder = 5;
    this.scene.add(this.strip);
    this.light = { position: new V(), intensity: 0 };   // (no real light: a light that appears/disappears recompiles every material)
    this.ringGeo = new THREE.RingGeometry(0.2, 1, 24);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xff4a10, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    // shader warm-up: both materials get compiled on the first rendered frame (zero-size, off-screen) so the first fireball /
    // breath doesn't hitch while three compiles them
    this.strip.visible = true; this.strip.frustumCulled = false; this.strip.scale.set(0.001, 0.001, 1); this.strip.position.y = -999;
    const warm = new THREE.Mesh(this.ringGeo, this.ringMat); warm.position.y = -999; warm.scale.setScalar(0.001); warm.frustumCulled = false; this.scene.add(warm);
  }

  _emit(x, y, z, vx, vy, vz, life, s0, s1, heat) {
    const P = this.P, i = P.next; P.next = (i + 1) % P.n;
    P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z;
    P.vel[i * 3] = vx; P.vel[i * 3 + 1] = vy; P.vel[i * 3 + 2] = vz;
    P.life[i] = P.max[i] = life; P.s0[i] = s0; P.s1[i] = s1; P.heat[i] = heat;
    this._fxLive = true;
  }

  _tickFx(dt) {
    if (!this._fxLive) return;   // nothing burning: skip the loop and the buffer uploads
    const P = this.P;
    let live = false;
    for (let i = 0; i < P.n; i++) {
      if (P.life[i] <= 0) { P.alpha[i] = 0; P.size[i] = 0; continue; }
      live = true;
      P.life[i] -= dt;
      const u = 1 - Math.max(0, P.life[i]) / P.max[i];     // 0 -> 1 over the particle's life
      P.pos[i * 3] += P.vel[i * 3] * dt; P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt; P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
      P.vel[i * 3 + 1] += 1.2 * dt;                          // flames rise
      P.size[i] = P.s0[i] + (P.s1[i] - P.s0[i]) * u;
      P.alpha[i] = (1 - u) * (u < 0.1 ? u * 10 : 1);
      P.heat[i] = Math.max(0.05, P.heat[i] - dt * 0.9);
    }
    this._fxLive = live;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = g.attributes.aSize.needsUpdate = g.attributes.aAlpha.needsUpdate = g.attributes.aHeat.needsUpdate = true;
  }

  /* --------------------------------------------------------------- control */
  /** wave boss: enters from far away, circles, attacks */
  spawn(wave = 10) {
    if (!this.loaded) return false;
    const p = this.game.playerPos;
    this.maxHp = this.hp = Math.round(3200 + 450 * Math.max(0, wave / 10 - 1) * 2 + 300 * (wave / 10));
    this.alive = true; this.dying = false; this.state = 'enter'; this.t = 0; this.atkT = 4;
    const ang = Math.random() * Math.PI * 2;
    this.root.position.set(p.x + Math.cos(ang) * 110, 30, p.z + Math.sin(ang) * 110);
    this.orbitA = ang; this.orbitDir = Math.random() < 0.5 ? 1 : -1;
    this.center = new V(p.x, 0, p.z);
    this.vel.set(0, 0, 0); this.root.visible = true; this.root.rotation.set(0, 0, 0);
    this.enraged = false;
    this.game.onDragon?.({ type: 'spawn', hp: this.hp });
    this.audio.bossRoar();
    this._hud();
    return true;
  }

  _hud() { this.game.onDragonHp?.(this.alive ? this : null); }

  /** damage from bullets etc.; returns true when this hit killed it */
  damage(amount, head) {
    if (!this.alive || this.dying) return false;
    this.hp -= amount;
    if (!this.enraged && this.hp < this.maxHp * 0.5) { this.enraged = true; this.audio.bossRoar(); this.game.onDragon?.({ type: 'enrage' }); }
    if (this.hp <= 0) { this.hp = 0; this._die(); this._hud(); return true; }
    this._hud();
    return false;
  }

  _die() {
    this.dying = true; this.state = 'dying'; this.t = 0; this.balls.length = 0;
    this.strip.visible = false; this.audio.bossRoar(); this.audio.explosion();
  }

  /** spheres for bullet tests: [{ c, r, head }] in world space */
  targets() {
    if (!this.alive || !this.loaded || this.dying) return null;
    const k = this.k / 0.75, out = this._tg || (this._tg = []);
    out.length = 0;
    const add = (name, r, head = false) => {
      const b = this.bones[name]; if (!b) return;
      out.push({ c: b.getWorldPosition(new V()), r: r * k, head });
    };
    add('head_022', 1.15, true); add('ACT_neck_2_020', 0.95);
    add('breast_018', 1.8); add('paunch_017', 1.6); add('pelvic_1_016', 1.4);
    add('upper_arm_L_052', 1.5); add('upper_arm_R_054', 1.5);
    return out;
  }

  _mouth(out) {
    const b = this.bones.lower_lip_025 || this.bones.head_022;
    return b ? b.getWorldPosition(out) : out.copy(this.root.position);
  }

  /** lock-on aim point: the HEAD bone centre — head hits deal x2 damage and
   *  the centre of the skull sphere sits on this bone; the mouth (lip) is the
   *  lower edge of the head and makes long-range shots graze under. */
  lockPoint(out) {
    const b = this.bones.head_022;
    return b ? b.getWorldPosition(out) : this._mouth(out);
  }

  /* ---------------------------------------------------------------- update */
  update(dt, playerPos, playerAlive) {
    if (!this.loaded) return;
    this._tickFx(dt);
    this._tickPatches(dt, playerPos, playerAlive);
    if (!this.alive) { this.light.intensity = 0; return; }
    this.t += dt;
    if (!this._pp) this._pp = playerPos.clone();
    this._pv.lerp(_c.set((playerPos.x - this._pp.x) / Math.max(dt, 1e-3), 0, (playerPos.z - this._pp.z) / Math.max(dt, 1e-3)), Math.min(1, dt * 6));
    this._pp.copy(playerPos);
    this.mixer.update(dt * (this.enraged ? 1.4 : 1));
    const pos = this.root.position;
    const gy = playerPos.y - 1.7;                                   // ground under the player (flat approximation)
    this.center.x += (playerPos.x - this.center.x) * Math.min(1, dt * 0.6);
    this.center.z += (playerPos.z - this.center.z) * Math.min(1, dt * 0.6);
    const dx = playerPos.x - pos.x, dz = playerPos.z - pos.z;
    const toPlayerYaw = Math.atan2(dx, dz);                         // model faces +Z

    let wantY = gy + 11 + Math.sin(this.t * 0.9) * 1.4, speed = 13 * (this.enraged ? 1.25 : 1), face = toPlayerYaw;
    let target = null;

    if (this.state === 'enter') {
      this.orbitA += this.orbitDir * dt * 0.12;
      target = _a.set(this.center.x + Math.cos(this.orbitA) * ORBIT_R, 0, this.center.z + Math.sin(this.orbitA) * ORBIT_R);
      speed = 34;
      if (Math.hypot(target.x - pos.x, target.z - pos.z) < 8 && this.t > 2) { this.state = 'orbit'; this.audio.bossRoar(); }
    } else if (this.state === 'orbit') {
      this.orbitA += this.orbitDir * (speed / ORBIT_R) * dt;
      target = _a.set(this.center.x + Math.cos(this.orbitA) * ORBIT_R, 0, this.center.z + Math.sin(this.orbitA) * ORBIT_R);
      this.atkT -= dt;
      if (this.atkT <= 0 && playerAlive) this._pickAttack();
    } else if (this.state === 'volley') {
      this.sT += dt; speed = 3;
      target = _a.copy(pos); target.y = 0;
      this.light.position.copy(this._mouth(_b)); this.light.intensity = this.sT < 1 ? this.sT * 3 : 3;
      for (let i = 0; i < 2; i++) { this._mouth(_b); this._emit(_b.x, _b.y, _b.z, (Math.random() - 0.5) * 2, 1 + Math.random(), (Math.random() - 0.5) * 2, 0.5, 0.6, 2.2, 1); }
      this.fireT -= dt;
      if (this.sT > 1.0 && this.fireT <= 0 && this.shots > 0) { this._fireball(playerPos); this.shots--; this.fireT = this.enraged ? 0.38 : 0.55; }
      if (this.shots <= 0 && this.fireT <= 0) { this.state = 'orbit'; this.atkT = this.enraged ? 3.2 : 5.2; this.light.intensity = 0; }
    } else if (this.state === 'breath') {
      this.sT += dt; speed = 6;
      wantY = gy + (this.sT < 1.0 ? 11 - this.sT * 5 : 6);
      target = _a.copy(pos); target.y = 0;
      this._tickBreath(dt, playerPos, playerAlive);
    } else if (this.state === 'dying') {
      this._tickDying(dt, gy);
    }

    if (this.state !== 'dying') {
      // steer: smooth velocity toward the orbit point, face the player, bank into the turn
      if (target) {
        _c.set(target.x - pos.x, 0, target.z - pos.z);
        const d = _c.length();
        if (d > 0.5) _c.multiplyScalar(speed * Math.min(1, d / 6) / d); else _c.set(0, 0, 0);
        this.vel.x += (_c.x - this.vel.x) * Math.min(1, dt * 1.8);
        this.vel.z += (_c.z - this.vel.z) * Math.min(1, dt * 1.8);
      }
      pos.x += this.vel.x * dt; pos.z += this.vel.z * dt;
      pos.y += (wantY - pos.y) * Math.min(1, dt * 1.6);
      // yaw toward the player (shortest way), a little lag so it reads as heavy
      let dy = face - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * Math.min(1, dt * (this.state === 'enter' ? 1.5 : 2.4));
      const side = this.vel.x * Math.cos(this.yaw) - this.vel.z * Math.sin(this.yaw);   // lateral speed in the body frame
      this.roll += (THREE.MathUtils.clamp(-side * 0.035, -0.45, 0.45) - this.roll) * Math.min(1, dt * 2);
      this.pitch += ((this.state === 'breath' ? 0.28 : 0.06 * Math.sin(this.t * 1.3)) - this.pitch) * Math.min(1, dt * 2.5);
      this.root.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    }
    this.root.updateMatrixWorld(true);

    // damage: low fly-by / body slam is not modelled — only the attacks hurt
  }

  _pickAttack() {
    const r = Math.random();
    this.sT = 0;
    if (r < 0.62) { this.state = 'volley'; this.shots = this.enraged ? 5 : 3; this.fireT = 0; this.audio.bossRoar(); }
    else { this.state = 'breath'; this.bT = 0; this.locked = false; this.audio.bossRoar(); }
    this.atkT = 99;
  }

  /* ------------------------------------------------------------ fireballs */
  _fireball(playerPos) {
    const from = this._mouth(new V());
    // lead the player a little so strafing is what dodges it, not just walking away
    const lead = this._pv.clone().multiplyScalar(0.55);
    const aim = new V(playerPos.x + lead.x, playerPos.y - 0.7, playerPos.z + lead.z);
    const d = aim.sub(from); const dist = d.length();
    d.normalize();
    this.balls.push({ p: from, v: d.multiplyScalar(this.enraged ? 24 : 19), life: 4 });
    this.audio.explosion();
  }

  _burst(p, big = true) {
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 7;
      this._emit(p.x, p.y + 0.3, p.z, Math.cos(a) * s, 1 + Math.random() * 5, Math.sin(a) * s, 0.5 + Math.random() * 0.7, 1.2, 4.5, 1);
    }
    this.audio.explosion();
    this.patches.push({ x: p.x, y: p.y, z: p.z, life: 5.5, tick: 0, ring: null });
    const ring = new THREE.Mesh(this.ringGeo, this.ringMat); ring.rotation.x = -Math.PI / 2; ring.position.set(p.x, p.y + 0.06, p.z); ring.scale.setScalar(2.6); ring.renderOrder = 4;
    this.scene.add(ring); this.patches[this.patches.length - 1].ring = ring;
    const pp = this.game.playerPos;
    const d = Math.hypot(pp.x - p.x, (pp.y - 0.7) - p.y, pp.z - p.z);
    if (d < 3.4 && !this.game.dead) this.game.damagePlayer(Math.round(30 * (1 - d / 4.2)), { x: p.x, z: p.z }, 'melee');
  }

  _tickBalls(dt, playerPos) {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.life -= dt; b.p.addScaledVector(b.v, dt);
      this._emit(b.p.x, b.p.y, b.p.z, (Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5), 0.35, 2.2, 0.5, 0.9);
      this._emit(b.p.x, b.p.y, b.p.z, 0, 0, 0, 0.12, 3.4, 3.4, 1);
      this.light.position.copy(b.p); this.light.intensity = 3.5;
      const gy = playerPos.y - 1.7;
      const hitG = b.p.y <= gy + 0.4;
      const dP = Math.hypot(playerPos.x - b.p.x, (playerPos.y - 0.7) - b.p.y, playerPos.z - b.p.z);
      if (hitG || dP < 1.4 || b.life <= 0 || this._wallHit(b)) {
        this._burst(new V(b.p.x, Math.max(b.p.y, gy), b.p.z));
        this.balls.splice(i, 1);
      }
    }
    if (!this.balls.length && this.state !== 'volley') this.light.intensity = Math.max(0, this.light.intensity - dt * 20);
  }

  _wallHit(b) {
    // cheap solid test along the last step: use the weapon's solid targets only occasionally
    b.k = (b.k || 0) + 1;
    if (b.k % 3) return false;
    const w = this.game.weapon;
    if (!w?._solidTargets) return false;
    this._rc = this._rc || new THREE.Raycaster();
    _c.copy(b.v).normalize();
    this._rc.set(_a.copy(b.p).addScaledVector(_c, -0.8), _c); this._rc.far = 1.6;
    return this._rc.intersectObjects(w._solidTargets(), false).length > 0;
  }

  /* ----------------------------------------------------------------- breath */
  _tickBreath(dt, playerPos, playerAlive) {
    const gy = playerPos.y - 1.7;
    const TELE = 1.5, FIRE = 2.4;
    this._mouth(_b);
    if (this.sT < 1.0) {                                   // sink and aim
      this.lockX = playerPos.x; this.lockZ = playerPos.z;
    } else if (!this.locked) {
      this.locked = true;
      // the strip runs from under the dragon through the player's spot; the flame sweeps sideways across it
      this.sweep = new V(-(this.lockZ - this.root.position.z), 0, this.lockX - this.root.position.x).normalize().multiplyScalar(this.orbitDir);
    }
    const tt = this.sT - 1.0;
    if (this.locked) {
      const tx = this.lockX + this.sweep.x * (tt > TELE ? (tt - TELE) * 3.4 - 4 : -4);
      const tz = this.lockZ + this.sweep.z * (tt > TELE ? (tt - TELE) * 3.4 - 4 : -4);
      const sx = this.root.position.x, sz = this.root.position.z;
      const len = Math.hypot(tx - sx, tz - sz) + 6;
      const ang = Math.atan2(tx - sx, tz - sz);
      // warning strip (pulses while telegraphing, solid red while burning)
      this.strip.visible = tt < TELE + FIRE;
      this.strip.position.set((sx + tx) / 2, gy + 0.07, (sz + tz) / 2);
      this.strip.quaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)).premultiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), ang));
      this.strip.scale.set(4.4, len, 1);
      this.strip.material.opacity = tt < TELE ? 0.10 + 0.22 * Math.abs(Math.sin(tt * 9)) : 0.18;
      if (tt >= TELE && tt < TELE + FIRE) {
        // flame stream mouth -> sweep point
        for (let i = 0; i < 7; i++) {
          const u = Math.random();
          const px = _b.x + (tx - _b.x) * u, pz = _b.z + (tz - _b.z) * u, py = _b.y + (gy + 0.4 - _b.y) * Math.pow(u, 0.8);
          this._emit(px, py, pz, (Math.random() - 0.5) * 2.5, 0.8 + Math.random() * 1.5, (Math.random() - 0.5) * 2.5, 0.35 + Math.random() * 0.45, 1.2 + u * 2.2, 3.6 + u * 4, 1);
        }
        this.light.position.set(tx, gy + 1.5, tz); this.light.intensity = 4;
        this._burnT = (this._burnT || 0) - dt;
        if (this._burnT <= 0) {
          this._burnT = 0.25;
          // fire strip damage: player within 2.2 m of the segment on the ground
          const vx = tx - sx, vz = tz - sz, wx = playerPos.x - sx, wz = playerPos.z - sz;
          const t = THREE.MathUtils.clamp((wx * vx + wz * vz) / (vx * vx + vz * vz), 0, 1);
          const d = Math.hypot(wx - vx * t, wz - vz * t);
          if (d < 2.3 && !this.game.dead && playerPos.y - 1.7 < gy + 2.6) this.game.damagePlayer(this.enraged ? 17 : 13, { x: tx, z: tz }, 'explosion');
          this.patches.push({ x: tx, y: gy, z: tz, life: 3.2, tick: 0, ring: null, small: true });
        }
      } else this.light.intensity = Math.max(0, this.light.intensity - dt * 12);
      if (tt >= TELE + FIRE + 0.3) { this.strip.visible = false; this.state = 'orbit'; this.atkT = this.enraged ? 3.4 : 5.5; this.light.intensity = 0; }
    }
  }

  _tickPatches(dt, playerPos, playerAlive) {
    if (this.balls.length) this._tickBalls(dt, playerPos);
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const p = this.patches[i];
      p.life -= dt; p.tick -= dt;
      if (p.tick <= 0) {
        p.tick = 0.4;
        const r = p.small ? 1.4 : 2.3;
        for (let k = 0; k < (p.small ? 1 : 3); k++) {
          const a = Math.random() * Math.PI * 2, d = Math.random() * r;
          this._emit(p.x + Math.cos(a) * d, p.y + 0.2, p.z + Math.sin(a) * d, 0, 1.6 + Math.random(), 0, 0.7 + Math.random() * 0.5, 1.4, 0.6, 0.8);
        }
        if (!p.small && playerAlive && !this.game.dead) {
          const d = Math.hypot(playerPos.x - p.x, playerPos.z - p.z);
          if (d < 2.3 && playerPos.y - 1.7 < p.y + 1.8) this.game.damagePlayer(6, { x: p.x, z: p.z }, 'explosion');
        }
      }
      if (p.ring) { p.ring.material.opacity = 0.35 * Math.min(1, p.life / 2); }
      if (p.life <= 0) { if (p.ring) this.scene.remove(p.ring); this.patches.splice(i, 1); }
    }
  }

  /* ------------------------------------------------------------------ death */
  _tickDying(dt, gy) {
    const pos = this.root.position;
    this.vel.multiplyScalar(Math.max(0, 1 - dt * 1.5));
    pos.x += this.vel.x * dt; pos.z += this.vel.z * dt;
    pos.y += (gy + 1.5 - pos.y) * Math.min(1, dt * 0.9) - dt * 3;
    pos.y = Math.max(pos.y, gy + 1.2);
    this.pitch += (0.5 - this.pitch) * Math.min(1, dt * 1.2); this.roll += (0.7 - this.roll) * Math.min(1, dt * 1.2);
    this.root.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.mixer.timeScale = Math.max(0, 1 - this.t * 0.5);
    if (Math.random() < dt * 14) { const b = this.bones.breast_018; if (b) { b.getWorldPosition(_a); this._burst(new V(_a.x + (Math.random() - 0.5) * 6, _a.y, _a.z + (Math.random() - 0.5) * 6)); } }
    for (let i = 0; i < 3; i++) { this.bones.breast_018?.getWorldPosition(_a); this._emit(_a.x + (Math.random() - 0.5) * 4, _a.y, _a.z + (Math.random() - 0.5) * 4, 0, 3 + Math.random() * 3, 0, 1.2, 2, 6, 0.6); }
    if (this.t > 4.2) {
      this.alive = false; this.root.visible = false; this.dying = false; this.state = 'idle';
      this.game.onDragon?.({ type: 'dead' });
      this._hud();
    }
  }

  reset() {
    this.alive = false; this.dying = false; this.state = 'idle'; this.root.visible = false;
    this.balls.length = 0; this.strip.visible = false; this.light.intensity = 0;
    for (const p of this.patches) if (p.ring) this.scene.remove(p.ring);
    this.patches.length = 0;
    this.P.life.fill(0);
    this._hud();
  }
}
