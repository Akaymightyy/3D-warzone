/**
 * ADVANCED ENERGY SHIELD — Iron Man-style personal force field.
 *
 * A translucent blue/cyan holo-barrier wrapped around every playable soldier.
 * Purely an ENERGY layer inside the existing damage flow — no new damage
 * system, no physical prop, nothing in the player's hands:
 *
 *   damagePlayer(dmg, src, kind)
 *     └─ shield.absorb(dmg, kind, src)   ← drains ENERGY first, spawns the
 *        └─ spill damage → kevlar plate → health   (ripple/flash FX at the
 *                                                   exact impact direction)
 *
 * Rules (as specified):
 *   - every soldier starts each deploy at 100% shield energy,
 *   - every hit drains energy (explosions drain x1.6), fully absorbed hits
 *     never touch kevlar or health — the soldier is NOT invincible: the pool
 *     is finite and spill damage continues into the old pipeline,
 *   - at 0% the shield collapses; attacks then hit health exactly as before,
 *   - recharge starts 5 s after the last hit (shared damage clock), runs at
 *     20%/s and restarts on any new damage,
 *   - authority: the shield is computed in exactly ONE place (absorb, on the
 *     client that owns the soldier — the same trust model as hp/kevlar).
 *     The broadcast value is display-only and can never WRITE to this state,
 *     so nothing can fake its own shield through the network. Hostile-drain
 *     and zombie-drain paths already funnel into damagePlayer on the victim.
 *
 * Visuals (one shader, two uses):
 *   - fresnel rim + slowly flowing triplanar HEX panelling + edge glow,
 *   - two impact slots: an expanding energy ring + a hot flash at the exact
 *     hit direction on the sphere,
 *   - sub-33% energy: cells start to die — per-cell flicker/crack + a global
 *     glitch stutter; collapse at 0% (fast fade), shimmer-sweep on restore,
 *   - a light orbiting particle shell whose density follows the energy.
 */

import * as THREE from 'three';

const MAX_EP = 100;
const REGEN_DELAY = 5;      // s of quiet before recharge begins
const REGEN_RATE = 20;      // % per second while recharging
const UPKEEP = 2.5;         // energy/s drained while switched ON (a combat tool, not a permanent bubble)
const EXPLOSION_MULT = 1.6; // explosions chew through the barrier

/* ------------------------------------------------------------ shaders */
const VERT = /* glsl */`
varying vec3 vLocal, vNormal, vWorld;
void main() {
  vLocal = normalize(position);
  vNormal = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */`
precision highp float;
uniform float uTime, uEnergy, uActive, uRestore, uRegen, uInside;
uniform vec3 uCam, uFwd;
uniform vec3 uHitDir[2];
uniform vec2 uHitAge[2];      // x = seconds since impact, y = strength
varying vec3 vLocal, vNormal, vWorld;

float hexDist(vec2 p) { p = abs(p); return max(dot(p, vec2(0.8660254, 0.5)), p.x); }

// hex grid cell: returns (edge glow, cell hash, interior mask)
vec3 hexLayer(vec2 p) {
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(p, r) - h;
  vec2 b = mod(p - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  float d = hexDist(gv);
  float edge = smoothstep(0.40, 0.48, d) * (1.0 - smoothstep(0.48, 0.55, d));
  vec2 id = (p - gv) / r;
  float hash = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5453);
  return vec3(edge, hash, smoothstep(0.10, 0.34, d));
}

void main() {
  // fresnel rim — brightest at grazing angles so the view centre stays clear
  vec3 V = normalize(uCam - vWorld);
  float ndv = abs(dot(V, normalize(vNormal)));
  float fres = pow(1.0 - ndv, 2.6);

  // triplanar hex panelling, drifting slowly
  vec3 an = abs(vLocal);
  vec2 huv = (an.x >= an.y && an.x >= an.z) ? vLocal.zy
           : (an.y >= an.z) ? vLocal.xz : vLocal.xy;
  vec3 hx = hexLayer(huv * 7.0 + vec2(uTime * 0.05, uTime * 0.021));

  // impact slots: expanding energy ring + hot flash at the hit point
  // face-on surface (looking straight through the shell) stays calm; energy pools at the rim
  float face = 0.28 + 0.72 * pow(1.0 - ndv, 1.2);
  float ripple = 0.0, flash = 0.0;
  for (int i = 0; i < 2; i++) {
    float str = uHitAge[i].y;
    if (str > 0.0) {
      float age = uHitAge[i].x;
      float ang = acos(clamp(dot(vLocal, uHitDir[i]), -1.0, 1.0));
      float ringR = age * 9.0;
      ripple += exp(-pow(abs(ang - ringR) * 5.5, 2.0)) * exp(-age * 3.0) * str;
      flash  += exp(-age * 8.5) * exp(-ang * ang * 20.0) * str * 1.1;
    }
  }

  ripple *= face; flash *= face;

  // low-energy trauma: dying cells flicker/crack, occasional full glitch
  float low = clamp(1.0 - uEnergy * 3.0, 0.0, 1.0);
  float flick = 0.55 + 0.45 * sin(uTime * (26.0 + hx.y * 42.0) + hx.y * 91.0);
  float damageMod = 1.0 - low * 0.6 * hx.z * step(1.0 - low * 0.8, hx.y) * flick;
  float glitch = 1.0 - low * 0.4 *
    step(0.93, fract(sin(floor(uTime * 13.0) * 91.7) * 43758.5453));

  // recharge feedback: shimmer sweep up the shell while it refills
  float sweep = exp(-abs((vLocal.y * 0.5 + 0.5) - (1.0 - uRestore)) * 10.0) * uRestore;

  float flow = 0.5 + 0.5 * sin(vLocal.x * 9.0 + uTime * 1.7) * sin(vLocal.z * 7.0 - uTime * 1.3);
  float a = uActive * (
    fres * (0.34 + 0.10 * flow) +
    hx.x * (0.15 + 0.12 * uRegen) +
    ripple * 0.9 +
    flash +
    sweep * 0.55
  );
  a *= damageMod * glitch;
  // FIRST PERSON (camera inside the bubble): the view centre must stay perfectly clear.
  // Fade the shell out around the look direction and cap its brightness so hits read
  // as light at the screen EDGES, never as a white-out.
  float centre = smoothstep(0.30, 0.88, dot(normalize(vWorld - uCam), uFwd));
  a *= 1.0 - centre * uInside;
  a = min(a, mix(0.7, 0.6, uInside));

  vec3 col = mix(vec3(0.16, 0.55, 1.0), vec3(0.45, 0.9, 1.0), fres);
  col = mix(col, vec3(0.85, 0.97, 1.0), clamp(flash + ripple * 0.45 + sweep, 0.0, 1.0));
  gl_FragColor = vec4(col * a, a);
}`;

const P_VERT = /* glsl */`
attribute float aPhase, aRand;
uniform float uTime, uActive, uEnergy, uRadius;
varying float vA;
void main() {
  float rot = uTime * (0.10 + aRand * 0.14) + aPhase;
  vec3 d = position;
  float c = cos(rot), s = sin(rot);
  d = vec3(d.x * c - d.z * s, d.y + 0.06 * sin(uTime * 1.6 + aPhase * 9.0), d.x * s + d.z * c);
  d = normalize(d) * uRadius * (1.0 + 0.02 * sin(uTime * 2.3 + aPhase * 13.0));
  vec4 mv = modelViewMatrix * vec4(d, 1.0);
  gl_PointSize = clamp((2.0 + aRand * 2.8) * (6.0 / max(1.0, -mv.z)), 1.5, 14.0) * clamp(uActive, 0.0, 1.0);   // px: small motes, never screen-filling blobs
  vA = uActive * (0.30 + 0.70 * (0.5 + 0.5 * sin(uTime * 2.8 + aPhase * 21.0)))
     * (0.30 + 0.70 * uEnergy);
  gl_Position = projectionMatrix * mv;
}`;

const P_FRAG = /* glsl */`
precision highp float;
varying float vA;
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float a = vA * smoothstep(0.5, 0.08, d);
  gl_FragColor = vec4(vec3(0.5, 0.9, 1.0) * a, a);
}`;

/* ------------------------------------------------------- visual rig */
/** A reusable shield bubble + particle shell. Attach to any soldier:
 *  scene (local player, world-aligned) or an avatar root (remote). */
export function makeShieldRig({ radius = 1.05, particles = 76 } = {}) {
  const group = new THREE.Group();
  group.name = 'energy-shield';

  const uniforms = {
    uTime: { value: 0 }, uEnergy: { value: 1 }, uActive: { value: 1 }, uInside: { value: 0 },
    uFwd: { value: new THREE.Vector3(0, 0, -1) },
    uRestore: { value: 0 }, uRegen: { value: 0 }, uRadius: { value: radius },
    uCam: { value: new THREE.Vector3() },
    uHitDir: { value: [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)] },
    uHitAge: { value: [new THREE.Vector2(99, 0), new THREE.Vector2(99, 0)] }
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, uniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  const geo = new THREE.SphereGeometry(radius, 40, 26);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  group.add(mesh);

  // orbiting energy motes (fibonacci sphere)
  const N = particles;
  const pos = new Float32Array(N * 3), phase = new Float32Array(N), rnd = new Float32Array(N);
  const GA = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(Math.max(0, 1 - y * y)), th = GA * i;
    pos[i * 3] = Math.cos(th) * r; pos[i * 3 + 1] = y; pos[i * 3 + 2] = Math.sin(th) * r;
    phase[i] = Math.random() * Math.PI * 2; rnd[i] = Math.random();
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pGeo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  pGeo.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
  const pMat = new THREE.ShaderMaterial({
    vertexShader: P_VERT, fragmentShader: P_FRAG, uniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  });
  const pts = new THREE.Points(pGeo, pMat);
  pts.frustumCulled = false;
  group.add(pts);

  let activeTarget = 1, restoreT = 0, regen = 0, enabled = true, energyOk = true;
  const retarget = () => { activeTarget = enabled && energyOk ? 1 : 0; };
  let slot = 0;

  return {
    group, mesh, pts, uniforms,

    /** 0..1 energy — drives flicker/crack and the collapse below 1% */
    setEnergy(frac) {
      const e = Math.max(0, Math.min(1, frac));
      uniforms.uEnergy.value = e;
      energyOk = e > 0.005; retarget();
    },

    /** force the shell visible/invisible instantly (deploy/respawn) */
    setActive(v) { uniforms.uActive.value = v; activeTarget = v; },

    /** manual switch: the barrier only exists while the soldier has it ON */
    setEnabled(v) { enabled = !!v; retarget(); },

    /** shimmer sweep after a full recharge */
    restore() { restoreT = 1; },

    setRegen(v) { regen = v; uniforms.uRegen.value = v; },

    /** camera sits INSIDE the bubble (first person): keep the view clear, drop the motes */
    setInside(v) { uniforms.uInside.value = v ? 1 : 0; pts.visible = !v; },

    /** impact at a rig-LOCAL direction (unit vector); strength ~ damage */
    impact(dir, strength = 1) {
      const i = slot++ % 2;
      uniforms.uHitDir.value[i].set(dir.x, dir.y, dir.z).normalize();
      uniforms.uHitAge.value[i].set(0, Math.max(0.3, Math.min(1.5, strength)));
    },

    update(dt, camWorld, camFwd) {
      uniforms.uTime.value += dt;
      if (camFwd) uniforms.uFwd.value.copy(camFwd);
      // collapse is fast (0.28s), rebuild is a touch slower (0.45s)
      const k = uniforms.uActive.value < activeTarget ? 2.4 : 3.8;
      uniforms.uActive.value += (activeTarget - uniforms.uActive.value) * Math.min(1, dt * k);
      group.visible = uniforms.uActive.value > 0.01 || activeTarget > 0;
      if (restoreT > 0) restoreT = Math.max(0, restoreT - dt / 1.15);
      uniforms.uRestore.value = restoreT;
      for (let i = 0; i < 2; i++) {
        const h = uniforms.uHitAge.value[i];
        if (h.y > 0) { h.x += dt; if (h.x > 1.6) h.y = 0; }
      }
      if (camWorld) uniforms.uCam.value.copy(camWorld);
    },

    dispose() {
      geo.dispose(); pGeo.dispose(); mat.dispose(); pMat.dispose();
    }
  };
}

/* --------------------------------------------------- game-side shield */
/** The local player's energy pool + bubble + HUD. One authority instance. */
export class Shield {
  /** @param ctx { game, hud, audio, scene, camera } */
  constructor(ctx) {
    this.game = ctx.game;
    this.hud = ctx.hud;
    this.audio = ctx.audio;
    this.camera = ctx.camera;
    this.ep = MAX_EP;
    this.down = false;
    this.regening = false;
    this._wasDown = false;
    this.on = false;            // MANUAL: the soldier switches the barrier on when a fight gets heavy
    this._toggleT = -9;
    this.srv = null;            // dm: server-owned energy target (null = local authority)
    this._v = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this.rig = makeShieldRig({ radius: 1.08, particles: ctx.quality === 'low' ? 36 : 76 });
    this.rig.setEnabled(false); this.rig.setActive(0);
    ctx.scene.add(this.rig.group);
    this.hud.setShield?.(100, 'off');
  }

  get frac() { return this.ep / MAX_EP; }

  /** fresh deploy / respawn */
  reset() {
    this.ep = MAX_EP;
    this.down = false;
    this.regening = false;
    this._wasDown = false;
    this.on = false;
    if (this.srv != null) this.srv = MAX_EP;
    this.rig.setEnergy(1);
    this.rig.setEnabled(false);
    this.rig.setActive(0);
    this.rig.setRegen(0);
    this.hud.setShield?.(100, 'off');
    this.hud.setShieldBtn?.(false);
  }

  /** HUD state for the current situation */
  _state() { return this.down ? (this.regening ? 'regen' : 'down') : this.on ? 'on' : (this.regening ? 'regen' : 'off'); }
  _showHud() { this.hud.setShield?.(Math.round(this.frac * 100), this._state()); this.hud.setShieldBtn?.(this.on); }

  /** the player's button / key. ON absorbs hits (and slowly drains); OFF lets it recharge. */
  toggle() {
    if (this.game.dead) return false;
    if (!this.on && (this.down || this.ep <= 0.5)) {
      this.hud.notify?.('SHIELD RECHARGING — NOT READY');
      return false;
    }
    this.on = !this.on;
    this._toggleT = performance.now();
    this.rig.setEnabled(this.on);
    if (this.on) { this.regening = false; this.rig.setRegen(0); this.audio?.shieldUp?.(); this.hud.notify?.('SHIELD ONLINE'); }
    else this.hud.notify?.('SHIELD OFF — RECHARGES WHEN UNDER FIRE STOPS');
    this._showHud();
    this.onToggle?.(this.on);           // dm: tell the server (it owns the energy there)
    return true;
  }

  /** FIRST damage filter: returns the damage that passes through to
   *  kevlar/health. `kind`: 'bullet' | 'melee' | 'explosion'. */
  absorb(dmg, kind = 'bullet', src = null) {
    if (!this.on || this.down || this.ep <= 0) return dmg;      // switched off / collapsed: full damage to health
    const mult = kind === 'explosion' ? EXPLOSION_MULT : 1;
    const need = dmg * mult;
    const used = Math.min(this.ep, need);
    this.ep -= used;
    const blocked = used / mult;

    this._hitFx(dmg, src);

    if (this.ep <= 0.01) this._collapse();
    else this._showHud();
    return Math.max(0, dmg - blocked);
  }

  /** impact ring + flash toward `src` (world x/z) — shared by local and server-driven hits */
  _hitFx(dmg, src) {
    const dir = this._v.set(0, 0, -1);
    if (src && Number.isFinite(src.x) && Number.isFinite(src.z)) {
      this.camera.getWorldPosition(this._camPos || (this._camPos = new THREE.Vector3()));
      dir.set(src.x - this._camPos.x, 0.2, src.z - this._camPos.z);
    }
    dir.normalize();
    this.rig.impact(dir, 0.35 + Math.min(1.1, dmg / 26));
    this.audio?.shieldHit?.();
    this.hud.shieldFlash?.();
  }

  _collapse() {
    this.ep = 0;
    this.down = true;
    this.on = false;
    this.regening = false;
    this.rig.setEnergy(0);            // collapse animation
    this.hud.setShieldBtn?.(false);
    this.audio?.shieldDown?.();
    this.hud.setShield?.(0, 'down');
    this.hud.notify?.('SHIELD DOWN');
  }

  /** DEATHMATCH: the server drained the shield and told me what is left.
   *  Energy is never computed here in dm — this only shows the verdict. */
  serverHit(sh, src, absorbed) {
    const left = Math.max(0, Math.min(MAX_EP, +sh || 0));
    this.srv = left;
    if (absorbed > 0 || left < this.ep - 0.5) this._hitFx(Math.max(absorbed || 0, this.ep - left), src);
    this.regening = false;
    if (left <= 0.01) { if (!this.down) this._collapse(); this.ep = 0; }
    else {
      this.ep = left;
      this.rig.setEnergy(this.down ? 0 : this.frac);
      this._showHud();
    }
  }

  /** leave server authority (left the dm room): the local pool takes over again */
  release() { this.srv = null; this._srvDown = false; }

  /** DEATHMATCH: follow the server's snapshot value (recharge happens there). */
  mirror(sh, down, on) {
    if (sh == null) return;
    if (on != null) this._srvOn = !!on;
    this.srv = Math.max(0, Math.min(MAX_EP, +sh));
    this._srvDown = !!down;
  }

  /** per-frame: follow the head, run the recharge clock, drive the visuals */
  update(dt) {
    const g = this.game;
    this.camera.getWorldPosition(this._v);
    // first person: bubble centred on the eye. third person: the camera sits outside
    // the body, so the bubble must follow the SOLDIER (eye minus ~0.75 m = chest)
    const tps = g.tps?.active && g.tps.root?.visible;
    this.rig.setInside(!tps);
    this.camera.getWorldDirection(this._f || (this._f = new THREE.Vector3()));
    if (tps && g.controls?.position) {
      this.rig.group.position.set(g.controls.position.x, g.controls.position.y - 0.75, g.controls.position.z);
    } else this.rig.group.position.copy(this._v);

    const since = g.survived - (g._lastHurtT ?? -99);

    if (this.srv != null) {
      // server-owned (dm): the server decides energy, ON/OFF and the recharge — only show it
      if (this._srvOn != null && performance.now() - this._toggleT > 700 && this._srvOn !== this.on) {
        this.on = this._srvOn; this.rig.setEnabled(this.on);          // e.g. upkeep ran dry
      }
      if (this.ep > this.srv + 0.05) {
        this.ep = this.srv;
        if (this.srv <= 0.01 && !this.down) this._collapse();
        else if (!this.down) this.rig.setEnergy(this.frac);
      } else if (this.ep < this.srv - 0.05) {
        if (!this.regening) { this.regening = true; if (this.down) this.hud.notify?.('SHIELD RECHARGING'); }
        this.ep = Math.min(this.srv, this.ep + 45 * dt);
        this.rig.setRegen(1);
        if (!this.down) this.rig.setEnergy(this.frac);
      } else if (this.regening) {
        this.regening = false;
        this.rig.setRegen(0);
      }
      if (this.down && this.ep >= MAX_EP - 0.05 && this._srvDown !== true) {
        this.down = false; this.rig.setEnergy(1);
        this.audio?.shieldUp?.();
        this.hud.notify?.('SHIELD READY — TAP SHIELD TO ENABLE');
      }
      this._syncHud();
      this.rig.update(dt, this._v, this._f);
      return;
    }

    if (this.on) {
      // ON: absorbs hits, costs a little energy to keep up, never recharges
      this.regening = false;
      this.rig.setRegen(0);
      this.ep = Math.max(0, this.ep - UPKEEP * dt);
      if (this.ep <= 0.01) this._collapse();
      else this.rig.setEnergy(this.frac);
    } else if (this.ep < MAX_EP && since > REGEN_DELAY) {
      // OFF: recharge begins after 5 s without damage and restarts on any new hit
      if (!this.regening) {
        this.regening = true;
        if (this.down) this.hud.notify?.('SHIELD RECHARGING');
      }
      this.ep = Math.min(MAX_EP, this.ep + REGEN_RATE * dt);
      this.rig.setRegen(1);
      if (this.ep >= MAX_EP) {
        this.rig.setRegen(0);
        this.regening = false;
        if (this.down) {                              // full restoration moment
          this.down = false;
          this.rig.setEnergy(1);
          this.audio?.shieldUp?.();
          this.hud.notify?.('SHIELD READY — TAP SHIELD TO ENABLE');
        }
      }
    } else if (this.regening && since <= REGEN_DELAY) {
      this.regening = false;                           // hit during recharge: interrupted
      this.rig.setRegen(0);
    }
    this._syncHud();
    this.rig.update(dt, this._v, this._f);
  }

  /** refresh the HUD only when the readout actually changed */
  _syncHud() {
    const pct = Math.round(this.frac * 100), st = this._state();
    if (pct !== this._hp || st !== this._hs) { this._hp = pct; this._hs = st; this._showHud(); }
  }
}
