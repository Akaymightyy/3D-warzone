/**
 * HOSTILE SOLDIERS — enemy military squads for SOLDIER COMBAT mode.
 *
 * The opposite number of src/player/soldiers.js: each enemy is the same
 * buildSoldier body (baked idle/walk/run/aim/shoot/reload/hit/die clips,
 * Locomotion rig fallback) re-dressed in a dark combat uniform with a red
 * contact marker, so friendlies (green marker) and hostiles read instantly
 * apart in a firefight.
 *
 * Training doctrine (nothing zombie-like):
 *   - detect the player with a vision cone + range + line of sight; gunshots
 *     and incoming fire put the whole squad on alert,
 *   - fire from cover, take cover when hurt, duck out of suppressive lines,
 *   - advance between tactical positions, one member flanks while the rest
 *     of the squad keeps pressure,
 *   - reload with a visible reload animation, never stand still forever,
 *   - die with the baked death fall (the pose clamps — no ragdoll glitch).
 *
 * Perf budget mirrors the allies: hard unit cap, staggered target scans,
 * distance-based update throttling, pooled tracers, zero allocations in
 * the hot path.
 */
import { wallDistance } from './ballistics.js';
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { isWalkable } from '../world/nav.js';
import { insideRect } from '../world/collide.js';
import { buildSoldier } from '../ui/opview.js';
import { walkStep, panTo, layDown, freezeWeapon } from './soldiers.js';
import { ActorAnim } from './actoranim.js';

const V = THREE.Vector3;
const STATE = { HOLD: 0, COMBAT: 1, ADVANCE: 2, COVER: 3, FLANK: 4, DEAD: 5 };

/** rank table — difficulty tiers re-scale hp/damage/speed at spawn */
export const RANKS = {
  grunt:   { hp: 95,  acc: 0.034, dmg: 7,  speed: 2.7, detect: 26, pay: 20,  mag: 10, cd: 1.15, name: 'RIFLEMAN' },
  regular: { hp: 135, acc: 0.024, dmg: 9,  speed: 3.0, detect: 30, pay: 30,  mag: 12, cd: 0.92, name: 'ARMY REGULAR' },
  veteran: { hp: 175, acc: 0.017, dmg: 11, speed: 3.4, detect: 34, pay: 45,  mag: 14, cd: 0.72, name: 'VETERAN' },
  elite:   { hp: 225, acc: 0.012, dmg: 13, speed: 3.7, detect: 38, pay: 70,  mag: 16, cd: 0.58, name: 'ELITE' },
  boss:    { hp: 620, acc: 0.011, dmg: 15, speed: 3.6, detect: 44, pay: 300, mag: 20, cd: 0.5,  name: 'FIELD COMMANDER' }
};

/**
 * combat roles — five trainable doctrines, mixed inside every squad so the
 * player meets a force that pushes, pins, flanks and holds, never fourteen
 * clones of the same behaviour. Rank still owns hp/damage; role owns how he
 * fights: when to close distance, when to hold, how much he flanks and
 * how long his trigger bursts run.
 */
export const ROLES = {
  rifleman: { label: 'RIFLEMAN',  advTo: 11, flank: 0.35, sprint: 1.0,  keepMin: 6,  keepMax: 15, burst: 2, sup: 0.5 },
  assault:  { label: 'ASSAULT',   advTo: 7,  flank: 0.2,  sprint: 1.42, keepMin: 3,  keepMax: 9,  burst: 3, sup: 0.25 },
  support:  { label: 'SUPPORT',   advTo: 16, flank: 0.12, sprint: 1.0,  keepMin: 12, keepMax: 24, burst: 5, sup: 0.85 },
  flanker:  { label: 'FLANKER',   advTo: 10, flank: 0.95, sprint: 1.35, keepMin: 5,  keepMax: 12, burst: 2, sup: 0.2 },
  marksman: { label: 'MARKSMAN',  advTo: 21, flank: 0.08, sprint: 1.0,  keepMin: 14, keepMax: 28, burst: 1, sup: 0.15 }
};
const ROLE_POOL = ['rifleman', 'rifleman', 'rifleman', 'assault', 'assault', 'support', 'flanker', 'marksman'];   // weighted draw

const MAX_HOSTILES = 14;     // perf budget (phones included)

/* pooled tracer streaks (same look as the allies — muzzle flash reads the same) */
function buildTracers(scene) {
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffc9a0, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const pool = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.035), mat.clone());
    m.visible = false;
    scene.add(m);
    pool.push({ m, life: 0 });
  }
  return pool;
}

export class Hostiles {
  /** @param ctx { scene, game, audio } */
  constructor(ctx) {
    this.calmT = 0;      // GET-READY grace: >0 = squads hold fire until you shoot
    this.scene = ctx.scene;
    this.game = ctx.game;
    this.audio = ctx.audio;
    this.squads = [];            // live hostiles
    this.tracers = buildTracers(this.scene);
    this._v = new V();
    this._v2 = new V();
    this._v3 = new V();
    this._ma = null; this._mb = null; this._mc = null;
    this._uid = 1;
    this.diffMult = 1;           // hp multiplier from the difficulty tier
    this.dmgMult = 1;            // damage multiplier from the difficulty tier
    this.onKilled = null;        // combat manager hook (objectives + rewards)
  }

  static _markTex() {
    if (Hostiles._mt) return Hostiles._mt;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.beginPath(); g.moveTo(32, 3); g.lineTo(60, 32); g.lineTo(32, 61); g.lineTo(4, 32); g.closePath();
    g.fillStyle = '#ff2a1c'; g.fill();
    g.lineWidth = 6; g.strokeStyle = '#ffffff'; g.stroke();
    g.fillStyle = '#fff'; g.fillRect(29, 16, 6, 20); g.fillRect(29, 41, 6, 6);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    return (Hostiles._mt = tex);
  }

  /* --------------------------------------------------------------- spawn */
  _makeBody(rank) {
    // enemy kit: the two full-rig bodies only, dressed in dark combat uniform
    return buildSoldier(rank === 'boss' ? 'frank' : (Math.random() < 0.5 ? 'military' : 'frank'),
      CONFIG.weapons.find((w) => w.file === 'gun_akm.glb') || CONFIG.weapons[0]);   // AK in every enemy hand
  }

  /** spawn one hostile; opts: { rank, hpMult } */
  async spawn(x, z, opts = {}) {
    const alive = this.squads.filter((s) => s.state !== STATE.DEAD).length;
    if (!opts.force && alive >= MAX_HOSTILES) return null;
    const rank = RANKS[opts.rank || 'regular'] || RANKS.regular;
    let body = null;
    try { body = await this._makeBody(rank); } catch { return null; }
    body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    // dark enemy uniform — clearly not a friendly patrol
    body.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const dye = (m) => {
        const c = m.clone();
        c.color?.multiply(new THREE.Color(0xc9a77c));   // tan-brown fatigues: reads against grey/green ground
        // self-lit so they never sink into shadow (no real lights in this game)
        if (c.emissive) {
          c.emissive.setRGB(0.42, 0.34, 0.24);
          if (c.map && !c.emissiveMap) c.emissiveMap = c.map;
        }
        return c;
      };
      // keep single materials single (an array without geometry groups renders nothing)
      o.material = Array.isArray(o.material) ? o.material.map(dye) : dye(o.material);
    });
    const hp = Math.round(rank.hp * this.diffMult * (opts.hpMult || 1));
    const role = ROLES[opts.role] ? opts.role
      : (opts.rank === 'boss' ? 'support' : ROLE_POOL[(Math.random() * ROLE_POOL.length) | 0]);
    const s = {
      id: this._uid++,
      body,
      pos: new V(x, 0, z),
      footY: 0,
      yaw: Math.random() * Math.PI * 2,
      hp,
      maxHp: hp,
      rank: opts.rank || 'regular',
      role,                          // rifleman | assault | support | flanker | marksman
      state: STATE.HOLD,
      post: new V(x, 0, z),          // the sector he starts holding
      moveTgt: null,
      target: null,                  // 'player' | ally soldier ref
      threat: null,                  // last known enemy position
      alertT: 0,                     // seconds of 360° awareness left
      scanCd: Math.random() * 0.5,
      shotCd: 1.2 + Math.random() * 0.8,
      mag: rank.mag,
      reloadT: 0,
      burst: 0,
      flanker: false,
      coverT: 0,
      hurtT: 0,
      deadT: 0,
      gSpeed: 0,
      anim: null,
      _useBaked: false,
      _flankCd: 6 + Math.random() * 6,
      _advanceCd: 4 + Math.random() * 5,
      _patrolT: 0.5 + Math.random() * 1.5,   // patrol clock (HOLD doctrine)
      _patrolX: 0, _patrolZ: 0,
      _scanT: 0, _scanDir: 1,                // head-scan while paused on patrol
      _noLosT: 0                             // how long the contact has been broken
    };
    body.position.set(x, 0, z);
    body.rotation.y = s.yaw + Math.PI;
    body.visible = true;
    this.scene.add(body);
    this.squads.push(s);
    // red contact marker above the head: constant screen size, visible through
    // cover edges and at any range
    const mark = new THREE.Sprite(new THREE.SpriteMaterial({
      map: Hostiles._markTex(), transparent: true, depthTest: false, depthWrite: false, fog: false }));
    mark.scale.set(0.05, 0.05, 1);
    mark.material.sizeAttenuation = false;
    mark.renderOrder = 999;
    mark.position.y = 2.3;
    mark.frustumCulled = false;
    body.add(mark);
    body.userData.mark = mark;
    // baked clip layer (same retargeted pack as the allies) replaces the
    // procedural rig once ready; the rig stays as fallback
    if (body.userData.animRig) {
      const anim = new ActorAnim(body, body.userData.animRig, 's');
      anim.setClass(body.userData.weaponClass || '');   // pistol / shotgun / rpg bodies play their OWN baked clips
      anim.ready.then((a) => { if (a && a.ok && s.state !== STATE.DEAD) s._useBaked = true; });   // never re-pose a body that already died procedurally
      s.anim = anim;
    }
    s._px = s._pz = null;          // strafe split: previous-position cache
    return s;
  }

  /** a squad: n hostiles spread around (x,z) in a loose wedge */
  async spawnSquad(n, x, z, rank = 'regular', opts = {}) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = (i / Math.max(1, n - 1)) * Math.PI * 2 + Math.random() * 0.6;
      const r = 2.5 + Math.random() * 4;
      const sx = x + Math.cos(a) * r, sz = z + Math.sin(a) * r;
      const s = await this.spawn(
        isWalkable(sx, sz) ? sx : x,
        isWalkable(sx, sz) ? sz : z,
        { rank: i === 0 && opts.leader ? 'elite' : rank, force: true }
      );
      if (s) out.push(s);
    }
    return out;
  }

  clear() {
    for (const s of this.squads) this.scene.remove(s.body);
    this.squads.length = 0;
    for (const t of this.tracers) { t.life = 0; t.m.visible = false; }
  }

  _distP(s) { const p = this.game.playerPos; return Math.hypot(p.x - s.pos.x, p.z - s.pos.z); }

  /** soft targets for the weapon's ray-sphere tests (same contract as zombies/robots) */
  targets() {
    return this.squads.filter((s) => s.state !== STATE.DEAD);
  }

  aliveCount() {
    return this.squads.reduce((n, s) => n + (s.state !== STATE.DEAD ? 1 : 0), 0);
  }

  /* --------------------------------------------------- damage + reactions */
  /** player/ally bullet landed: aggro, share with the squad, or die */
  damage(s, amount, point, head = false) {
    if (!s || s.state === STATE.DEAD) return false;
    s.hp -= amount * (head ? 1.7 : 1);
    s.hurtT = 0.5;
    if (s._useBaked && s.anim) s.anim.hurt(false);
    if (s.hp > 0 && Math.random() < 0.4 && performance.now() - (s._hurtV || 0) > 1400) {   // a human grunt, not a zombie one
      s._hurtV = performance.now();
      this.audio.soldierHurt?.(this._distP(s), panTo(this.game, s.pos.x, s.pos.z));
    }
    const src = point || this.game.playerPos;
    if (s.state !== STATE.COMBAT) s.state = STATE.COMBAT;
    s.alertT = Math.max(s.alertT, 9);
    s.threat = new V(src.x, 0, src.z);
    this._shareThreat(s, s.threat);
    if (s.hp <= 0) {
      s.hp = 0;
      s.state = STATE.DEAD;
      s.deadT = 0;
      s.flanker = false;
      if (s.body.userData.mark) s.body.userData.mark.visible = false;
      // baked fall + clamp; if there is no baked layer yet (or no death clip) the procedural rig falls
      // instead and OWNS the corpse — a dead soldier must never be left standing
      let fell = false;
      if (s._useBaked && s.anim) fell = !!s.anim.die();
      if (fell) freezeWeapon(s.body);   // the gun rides the hand through the fall — no rifle hanging in mid-air above the corpse
      if (!fell) { s._useBaked = false; s._deadProc = true; s.body.userData.rig?.setDown(true); }
      this.audio.soldierDeath?.(this._distP(s), panTo(this.game, s.pos.x, s.pos.z));
      this.onKilled?.(s);
      return true;
    }
    // badly hurt: break contact and reach cover
    if (s.hp < s.maxHp * 0.38 && s.state !== STATE.COVER) {
      s.state = STATE.COVER;
      s.coverT = 4.5;
    }
    return false;
  }

  /** squad radio: everyone within 26 m inherits the contact report */
  _shareThreat(from, pos) {
    for (const q of this.squads) {
      if (q === from || q.state === STATE.DEAD) continue;
      if (q.pos.distanceTo(from.pos) > 26) continue;
      q.threat = q.threat || pos.clone();
      q.alertT = Math.max(q.alertT, 7);
      if (q.state === STATE.HOLD) q.state = STATE.COMBAT;
    }
  }

  /** gunfire heard within earshot: squad stands to */
  alert(pos, range = 42) {
    for (const s of this.squads) {
      if (s.state === STATE.DEAD) continue;
      if (s.pos.distanceTo(pos) > range) continue;
      s.threat = s.threat || new V(pos.x, 0, pos.z);
      s.alertT = Math.max(s.alertT, 6);
      if (s.state === STATE.HOLD) s.state = STATE.COMBAT;
    }
  }

  /**
   * Near-miss suppression (Phase 2): the player's rounds slamming into cover
   * next to an enemy — or cracking past his ear — scare him. One near miss
   * flinches; sustained pressure (3 within a few seconds) breaks him off the
   * firing line into cover, exactly like being hurt does. Costs nothing:
   * the weapon already knows every impact point.
   * @returns how many soldiers the round suppressed
   */
  suppress(x, z, radius = 2.6) {
    let scared = 0;
    for (const s of this.squads) {
      if (s.state === STATE.DEAD) continue;
      if (Math.hypot(s.pos.x - x, s.pos.z - z) > radius) continue;
      scared++;
      s.alertT = Math.max(s.alertT, 4);
      if (!s.threat) s.threat = new V(x, 0, z);
      // pre-contact grace: the crack tells them where you are, no cover dive yet
      if (this.calmT > 0 && s.state === STATE.HOLD) continue;
      s.supT = (s.supT || 0) + 1;
      if (s.hurtT <= 0 && Math.random() < 0.3) {
        s.hurtT = 0.3;                              // a flinch, not a wound
        if (s._useBaked && s.anim) s.anim.hurt(false);
      }
      if (s.supT >= 3 && s.state !== STATE.COVER && s.state !== STATE.FLANK) {
        s.supT = 0;
        s.state = STATE.COVER;
        s.coverT = 2.2 + Math.random() * 1.6;
        s._coverSpot = null;
      }
    }
    return scared;
  }

  /* ------------------------------------------------------------- sensing */
  /** cheap 2D line-of-sight vs obstacle circles (ALL of them — the old
   *  24-check cap walked the array in insertion order, so a car/blocker that
   *  happened to sit past the cap never blocked vision and soldiers shot
   *  "through" it; the maths per circle is trivial, correctness first) */
  _losBlocked(a, b) {
    const obs = this.game.obstacles;
    const dx = b.x - a.x, dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1e-6;
    for (const o of obs) {
      if (o.rect) continue;
      const t = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.z - a.z) * dz) / len2));
      const cx = a.x + dx * t - o.x, cz = a.z + dz * t - o.z;
      if (cx * cx + cz * cz < o.r * o.r) return true;
    }
    return false;
  }

  /** vision cone + range + LOS. Once alerted (alertT > 0) he senses 360°. */
  _spotPlayer(s, rank) {
    const p = this.game.playerPos;
    const d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z);
    if (d > rank.detect) return false;
    if (s.alertT <= 0 && d > 10) {
      const to = Math.atan2(p.x - s.pos.x, p.z - s.pos.z);
      const dy = Math.abs(Math.atan2(Math.sin(to - s.yaw), Math.cos(to - s.yaw)));
      if (dy > 1.15) return false;                       // ~132° cone
    }
    if (this._losBlocked(this._v.set(s.pos.x, 1.4, s.pos.z), this._v2.set(p.x, 1.5, p.z))) return false;
    if (this.game.smokeBlocks?.(s.pos.x, s.pos.z, p.x, p.z)) return false;   // smoke grenade between us
    // real line of sight (walls, buildings, containers), refreshed ~3x a second per soldier
    const nowMs = performance.now();
    if (s._losAt === undefined || nowMs - s._losAt > 300 || d < 10) {   // real clock; always fresh when close
      s._losAt = nowMs;
      s._losOk = this.game.canReach ? this.game.canReach(s.pos.x, 1.5, s.pos.z, this._v2.set(p.x, 1.5, p.z)) : true;
    }
    return s._losOk;
  }

  /** pick the closest visible allied soldier (targets when the player is hidden) */
  _spotAlly(s) {
    let best = null, bd = rankDetect(s);
    for (const a of this.game.soldiers?.soldiers || []) {
      if (a.state === 5 /* Soldiers.STATE.DEAD */) continue;
      const d = Math.hypot(a.pos.x - s.pos.x, a.pos.z - s.pos.z);
      if (d > bd) continue;
      if (this._losBlocked(this._v.set(s.pos.x, 1.4, s.pos.z), this._v2.set(a.pos.x, 1.4, a.pos.z))) continue;
      best = a; bd = d;
    }
    return best;
  }

  /* ------------------------------------------------------------ shooting */
  _gunMuzzle(s, out) {
    const gun = s.body?.userData?.gunInfo?.gun;
    if (!gun) return out.set(s.pos.x + Math.sin(s.yaw) * 0.35, 1.42, s.pos.z + Math.cos(s.yaw) * 0.35);
    gun.updateWorldMatrix(true, true);
    let body = gun.userData._body;
    if (body === undefined) {
      let best = null, bl = 0;
      gun.traverse((o) => {
        if (!o.isMesh || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const sz = o.geometry.boundingBox.getSize(new V());
        const L = Math.max(sz.x, sz.y, sz.z);
        if (L > bl) { bl = L; best = { mesh: o, axis: sz.x >= sz.y && sz.x >= sz.z ? 0 : sz.y >= sz.z ? 1 : 2 }; }
      });
      body = gun.userData._body = best;
    }
    if (!body) return out.set(s.pos.x + Math.sin(s.yaw) * 0.35, 1.42, s.pos.z + Math.cos(s.yaw) * 0.35);
    const bb = body.mesh.geometry.boundingBox;
    const a = (this._ma ||= new V()).copy(bb.min), b = (this._mb ||= new V()).copy(bb.max);
    const ca = bb.getCenter(this._mc ||= new V());
    const A = body.axis === 0 ? 'x' : body.axis === 1 ? 'y' : 'z';
    a.copy(ca); a[A] = bb.min[A]; b.copy(ca); b[A] = bb.max[A];
    a.applyMatrix4(body.mesh.matrixWorld); b.applyMatrix4(body.mesh.matrixWorld);
    const da = Math.hypot(a.x - s.pos.x, a.z - s.pos.z), db = Math.hypot(b.x - s.pos.x, b.z - s.pos.z);
    return out.copy(da > db ? a : b);
  }

  /**
   * one aimed shot at the current target (player or ally).
   * The round is a REAL ray resolved by Ballistics: cover between muzzle and
   * target stops it (impact FX on the car/wall/sandbag), torso/head capsules
   * catch it when the line is clear, and the tracer ends exactly where the
   * round dies — the visual and the damage can never disagree.
   */
  _shoot(s, rank) {
    const tgt = s.target;
    if (!tgt) return;
    const isPlayer = tgt === 'player';
    const p = isPlayer ? this.game.playerPos : tgt.pos;
    const muzzle = this._gunMuzzle(s, this._v);
    // centre mass: chest of the target. When contact is broken the soldier
    // lays fire on the LAST KNOWN spot (suppression) — he never magically
    // tracks you through a wall; only a ray that physically reaches a
    // capsule can still hurt (walked into the line of fire = fair).
    const known = (isPlayer && s._fireLosOk === false) ? (s.threat || p) : p;
    const aimY = isPlayer ? Math.max(0.6, p.y - 0.7) : 1.1;
    const aim = this._v2.set(known.x, aimY, known.z);
    s._fireT = performance.now();                 // radar firing pulse
    // NPC fire: attenuates with range to the listener and pans to its source
    if (this.audio.gunshotAt) this.audio.gunshotAt(Math.hypot(s.pos.x - this.game.playerPos.x, s.pos.z - this.game.playerPos.z), panTo(this.game, s.pos.x, s.pos.z));
    else this.audio.gunshot?.();
    const B = this.game.ballistics;
    if (B) {
      const capsule = isPlayer
        ? { pos: p, eyeRel: true, crouch: !!this.game.controls?.crouched }
        : { pos: tgt.pos, footY: tgt.footY ?? (tgt.pos.y || 0), scale: 1 };
      const res = B.shot(muzzle, aim, rank.acc * 1.3, capsule);
      // the tracer ends exactly where the round died (cover, target or sky)
      this._tracer(muzzle, res.end);
      // far shots are less accurate: full accuracy inside 22 m, falling to 35 % at 110 m+
      const flight = res.t;
      const farMiss = flight > 22 && Math.random() > Math.max(0.35, 1 - (flight - 22) / 135);
      if (res.kind === 'hit') {
        if (isPlayer) {
          // sprinting / sliding makes you a hard target (no on-screen text, only a whoosh)
          const dc = this.game.dodgeChance?.() || 0;
          if (farMiss || (dc > 0 && Math.random() < dc)) { this.game.onDodge?.(); return; }
          const dmg = Math.max(1, Math.round(rank.dmg * this.dmgMult * 0.65
            * (0.85 + Math.random() * 0.3) * (flight > 30 ? 0.8 : 1)));
          this.game.damagePlayer(dmg, s.pos);
        } else if (!farMiss) {
          this.game.soldiers?.damage(tgt, Math.round(rank.dmg * this.dmgMult * 0.9), s.pos);
        }
      } else if (isPlayer && res.kind === 'miss') {
        // whizz-by: a round that flew past without touching a capsule
        const dx = aim.x - muzzle.x, dz = aim.z - muzzle.z;
        const l = Math.hypot(dx, dz) || 1;
        const ux = dx / l, uz = dz / l;
        const vx = p.x - muzzle.x, vz = p.z - muzzle.z;
        const t = vx * ux + vz * uz;
        if (t > 0.3) {
          const perp = Math.hypot(vx - ux * t, vz - uz * t);
          if (perp < 1.3) this.game.onDodge?.();   // the round cracked past the ear
        }
      }
    } else {
      // legacy fallback (ballistics not constructed yet — first frames only)
      const dir = aim.clone().sub(muzzle);
      const dist = dir.length(); dir.normalize();
      const spread = rank.acc * 1.3;
      dir.x += (Math.random() - 0.5) * spread;
      dir.y += (Math.random() - 0.5) * spread * 0.6;
      dir.z += (Math.random() - 0.5) * spread;
      dir.normalize();
      // the tracer stops at the first wall: no streaks drawn through buildings
      const wd = wallDistance(this.game.obstacles, muzzle.x, muzzle.y, muzzle.z, dir.x, dir.y, dir.z, Math.min(dist + 6, 60));
      this._tracer(muzzle, muzzle.clone().addScaledVector(dir, Math.min(dist + 6, 60, wd)));
      if (isPlayer && this.game.canReach(muzzle.x, muzzle.y, muzzle.z, aim)
          && this.game.canReach(s.pos.x, 1.5, s.pos.z, aim)) {
        const vx = p.x - muzzle.x, vz = p.z - muzzle.z;
        const t = vx * dir.x + vz * dir.z;
        if (t > 0.3 && t < 90) {
          const perp = Math.hypot(vx - dir.x * t, vz - dir.z * t);
          const farMiss = t > 22 && Math.random() > Math.max(0.35, 1 - (t - 22) / 135);
          if (perp < 0.62 && !farMiss) this.game.damagePlayer(rank.dmg, s.pos);
          else if (perp < 1.3) this.game.onDodge?.();
        }
      }
    }
  }

  _tracer(a, b) {
    if (this.game.muzzleFx) { const d = (this._fxd ||= new V()).copy(b).sub(a); if (d.lengthSq() > 0.01) this.game.muzzleFx.fire(a, d, 1); }
    const t = this.tracers.find((x) => x.life <= 0) || this.tracers[0];
    const len = a.distanceTo(b);
    if (len < 0.3) return;
    t.m.position.copy(a).add(b).multiplyScalar(0.5);
    t.m.scale.set(len, 1, 1);
    t.m.quaternion.setFromUnitVectors(new V(1, 0, 0), b.clone().sub(a).normalize());
    t.m.visible = true;
    t.m.material.opacity = 0.85;
    t.life = 0.07;
  }

  /* --------------------------------------------------------- cover / move */
  /** hop behind the nearest obstacle circle away from the threat */
  _pickCover(s) {
    const threat = s.threat || this.game.playerPos;
    let best = null, bq = Infinity;
    for (const o of this.game.obstacles) {
      if (o.rect || o.r > 3.4) continue;
      const away = (o.x - threat.x) * (o.x - s.pos.x) + (o.z - threat.z) * (o.z - s.pos.z);
      if (away <= 0) continue;
      const d = Math.hypot(o.x - s.pos.x, o.z - s.pos.z);
      if (d < 16 && d < bq) { bq = d; best = o; }
    }
    if (!best) return null;
    const dx = best.x - threat.x, dz = best.z - threat.z;
    const l = Math.hypot(dx, dz) || 1;
    const cx = best.x + (dx / l) * (best.r + 0.7), cz = best.z + (dz / l) * (best.r + 0.7);
    return isWalkable(cx, cz) && !insideRect(this.game.obstacles, cx, cz, 0.6)
      ? new V(cx, 0, cz) : null;
  }

  _step(s, tx, tz, speed, dt) {
    // walkStep drives the RECORD (s.pos / s.yaw) and slides along walls
    return walkStep(this, s, tx, tz, speed, dt, 0.42);
  }

  /* ------------------------------------------------------- co-op net sync */
  /** HOST: compact per-soldier states for the room stream (relayed ~1 Hz). */
  netSnapshot(max = 16) {
    const NAMES = ['hold', 'combat', 'advance', 'cover', 'flank', 'dead'];
    const out = [];
    for (const s of this.squads) {
      if (s.state === STATE.DEAD && s.deadT > 4) continue;   // let the fall play, then prune
      out.push({
        i: s.id, r: s.rank,
        x: +s.pos.x.toFixed(1), z: +s.pos.z.toFixed(1),
        y: +s.yaw.toFixed(1),
        st: s.state === STATE.DEAD ? 5 : (s.gSpeed > 3.2 ? 2 : s.gSpeed > 0.3 ? 1 : 0),
        hp: Math.max(0, Math.min(100, Math.round((s.hp / s.maxHp) * 100)))
      });
      if (out.length >= max) break;
    }
    return out;
  }

  /** CLIENT: mirror the host's squads (positions/hp/state; no local AI). */
  setRemote(on) {
    this._remote = !!on;
    if (on) this.clear();
  }

  applyNet(list) {
    if (!list) return;
    const seen = new Set();
    this._pending = this._pending || new Set();
    for (const q of list) {
      seen.add(q.i);
      let s = this.squads.find((x) => x.id === q.i);
      if (!s) {
        if (this._pending.has(q.i)) continue;            // body still building
        this._pending.add(q.i);
        // host says this soldier exists: build it lazily (async body)
        const rank = RANKS[q.r] ? q.r : 'regular';
        this.spawn(q.x, q.z, { rank, force: true }).then((ns) => {
          this._pending.delete(q.i);
          if (!ns) return;
          ns.id = q.i;                                   // adopt the host's identity
        }).catch(() => this._pending.delete(q.i));
        continue;
      }
      if (q.hp <= 0 && s.state !== STATE.DEAD) {
        s.hp = 0; s.state = STATE.DEAD; s.deadT = 0;
        if (s._useBaked && s.anim) { if (s.anim.die()) freezeWeapon(s.body); }
        else s.body.userData.rig?.setDown(true);
        continue;
      }
      if (s.state === STATE.DEAD) continue;
      s.pos.set(q.x, 0, q.z);
      s.yaw = q.y;
      s.body.position.set(q.x, 0, q.z);
      s.body.rotation.y = q.y + Math.PI;
      s.hp = (q.hp / 100) * s.maxHp;
      s.gSpeed = q.st === 2 ? 4 : q.st === 1 ? 3 : 0;
      s._netDrive = true;                        // clients drive anims from net speed
    }
    // host pruned them — retire local strays so nothing lingers
    for (const s of this.squads) {
      if (!seen.has(s.id) && s.state !== STATE.DEAD) {
        s.state = STATE.DEAD; s.deadT = 2;
        s.body.visible = false;
      }
    }
  }

  /* ----------------------------------------------------------- main loop */
  update(dt) {
    if (this.calmT > 0) this.calmT -= dt;
    const list = this.squads;
    if (!list.length) return;
    const p = this.game.playerPos;

    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        t.m.material.opacity = Math.max(0, t.life / 0.07) * 0.85;
        if (t.life <= 0) t.m.visible = false;
      }
    }

    // co-op client: bodies are driven by the host stream only
    const netDriven = !!this._remote;

    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const rig = s.body.userData.rig;
      const rank = RANKS[s.rank] || RANKS.regular;
      const distP = Math.hypot(s.pos.x - p.x, s.pos.z - p.z);

      if (s.state === STATE.DEAD) {
        s.deadT += dt;
        const sink = Math.min(0.25, Math.max(0, (s.deadT - 3) * 0.12));
        if (s.deadT > 14) { this.scene.remove(s.body); list.splice(i--, 1); continue; }
        if (s._useBaked && s.anim && !s._deadProc) { s.body.position.y = -sink; s.anim.update(distP > 60 ? dt * 0.5 : dt); }
        else { layDown(s, dt, sink); rig?.update(distP > 60 ? dt * 0.5 : dt, 0, 0); }   // procedural body: lay it flat
        continue;
      }

      // co-op client: the host's squad stream owns these bodies — no local AI
      if (netDriven) {
        if (s._useBaked && s.anim) s.anim.update(dt * 0.5);
        else rig?.update(dt * 0.5, 0, s.gSpeed > 3.2 ? 6.6 : s.gSpeed > 0.3 ? 3.2 : 0);
        continue;
      }

      // NO hard far cutoff: squads spawn 40-70 m out and must keep their
      // brains (hunt sweep, scans) at any range or they camp forever. The
      // skeleton update in the write section runs at half rate when far —
      // brains are cheap, skinned matrices are not (cap is 14 units).

      s.alertT = Math.max(0, s.alertT - dt);
      s.hurtT = Math.max(0, s.hurtT - dt);
      s.reloadT = Math.max(0, s.reloadT - dt);
      s._flankCd -= dt;
      s._advanceCd -= dt;

      /* ---- sensing (staggered) ---- */
      s.scanCd -= dt;
      if (s.scanCd <= 0) {
        s.scanCd = 0.4 + Math.random() * 0.2;
        // GET-READY grace: they haven't seen you yet — unless you open fire (alert())
        if (this.calmT > 0 && s.alertT <= 0 && !s.threat && distP > 9) { s.target = null; }
        else if (this._spotPlayer(s, rank)) {
          if (s.state === STATE.HOLD) s.state = STATE.COMBAT;
          if (s.state !== STATE.COVER) s.threat = new V(p.x, 0, p.z);
          s.target = 'player';
          s.alertT = Math.max(s.alertT, 5);
        } else {
          const ally = this._spotAlly(s);
          s.target = ally || (s.alertT > 0 ? 'player' : s.target && s.alertT > 0 ? s.target : null);
          if (ally && s.state === STATE.HOLD) s.state = STATE.COMBAT;
          // fighting an ALLY (your squad): remember where he is, so the advance / flank / investigate logic works for him too.
          // (Before, only a player contact set a threat position, so soldiers fighting allies stood still all fight.)
          if (ally && s.state !== STATE.COVER) (s.threat ||= new V()).set(ally.pos.x, 0, ally.pos.z);
        }
      }

      /* ---- shooting: raise the weapon, fire real bursts, respect the mag ---- */
      s.shotCd -= dt;
      // fresh line-of-fire verdict ~3x/s: aimed fire when the ray is clear,
      // blind suppression on the last known spot when it is not
      if (s.target) {
        s._fireLosT = (s._fireLosT ?? 0) - dt;
        if (s._fireLosT <= 0) {
          s._fireLosT = 0.3;
          const tp = s.target === 'player' ? p : s.target.pos;
          s._fireLosOk = this.game.canReach(s.pos.x, 1.5, s.pos.z, this._v3.set(tp.x, 1.4, tp.z));
          if (s._fireLosOk && this.game.smokeBlocks?.(s.pos.x, s.pos.z, tp.x, tp.z)) s._fireLosOk = false;   // blind fire into the smoke
        }
      }
      if (s.target && s.shotCd <= 0 && s.reloadT <= 0 && s.mag > 0) {
        const los = s._fireLosOk !== false;
        const tp = los ? (s.target === 'player' ? p : s.target.pos) : (s.threat || p);
        const ty = Math.atan2(tp.x - s.pos.x, tp.z - s.pos.z);
        let dy = ty - s.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const facing = Math.abs(dy) <= 0.3;
        if (!facing) { s.yaw += dy * Math.min(1, 7 * dt); s.shotCd = 0.08; }
        else {
          const role = ROLES[s.role] || ROLES.rifleman;
          s.yaw += dy * 0.6;
          const moving = s.gSpeed > 0.35;
          // fire while moving: the upper-body shot rides over the legs;
          // standing shots play the full-body clip
          if (s._useBaked && s.anim) {
            if (moving && s.anim.shootMove) s.anim.shootMove();
            else s.anim.shoot();
          }
          s.mag--;
          this._shoot(s, rank);
          if (s.mag <= 0) { s.mag = rank.mag; s.reloadT = 2.3; if (s._useBaked && s.anim) s.anim.reload(); }
          s.shotCd = rank.cd * (s.burst > 0 ? 0.28 : 1) * (los ? 1 : 1.8) * (0.85 + Math.random() * 0.3);
          // role-driven burst length; suppression bursts stretch with role.sup
          const roll = Math.random() < (s.rank === 'elite' || s.rank === 'boss' ? 0.5 : 0.22 + role.sup * 0.2);
          s.burst = s.burst > 0 ? s.burst - 1
            : (roll ? (los ? role.burst : Math.round(role.burst * role.sup) + 1) : 0);
        }
      } else if (s.target && s.mag <= 0 && s.reloadT <= 0) {
        s.mag = rank.mag; s.reloadT = 2.3;
        if (s._useBaked && s.anim) s.anim.reload();
      }

      /* ---- movement doctrine ---- */
      let moved = false, speed = rank.speed;
      const role = ROLES[s.role] || ROLES.rifleman;
      if (s.state === STATE.HOLD) {
        if (s.threat && s.alertT > 0) {
          // stand the post, face the last threat direction if any
          const ty = Math.atan2(s.threat.x - s.pos.x, s.threat.z - s.pos.z);
          let dy = ty - s.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          s.yaw += dy * Math.min(1, 3 * dt);
        } else {
          /* patrol doctrine: a soldier who has never made contact walks a
           * lazy loop around his post — pauses, scans, moves on. Never a
           * statue; never the same pattern twice (random ring + random
           * pause lengths per soldier). */
          s._patrolT -= dt;
          if (s._patrolX) {
            moved = this._step(s, s._patrolX, s._patrolZ, rank.speed * 0.55, dt);
            if (!moved || Math.hypot(s._patrolX - s.pos.x, s._patrolZ - s.pos.z) < 0.5) {
              s._patrolX = 0; s._patrolZ = 0;
              s._patrolT = 1.6 + Math.random() * 2.6;
              s._scanT = 2 + Math.random() * 1.5;
              s._scanDir = Math.random() < 0.5 ? 1 : -1;
            }
          } else if (s._scanT > 0) {
            s._scanT -= dt;
            s.yaw += s._scanDir * 1.1 * dt;          // look around while paused
          } else if (s._patrolT <= 0) {
            for (let pi = 0; pi < 6; pi++) {          // next patrol spot on a ring around the post
              const a = Math.random() * Math.PI * 2;
              const rr = 2.2 + Math.random() * 4;
              const px = s.post.x + Math.cos(a) * rr, pz = s.post.z + Math.sin(a) * rr;
              if (isWalkable(px, pz) && !insideRect(this.game.obstacles, px, pz, 0.6)) {
                s._patrolX = px; s._patrolZ = pz; break;
              }
            }
            if (!s._patrolX) s._patrolT = 2 + Math.random() * 2;
          }
          // hunting doctrine: the squad is the attacking force — sweep toward
          // the player's sector until contact (never camps forever)
          if (this.calmT > 0) { s._huntCd = Math.max(s._huntCd ?? 0, 2); } // no sweeping during grace
          s._huntCd = (s._huntCd ?? 2.5 + Math.random() * 3) - dt;
          if (s._huntCd <= 0) {
            s._huntCd = 5 + Math.random() * 4;
            const d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z);
            if (d > rank.detect * 0.55) {
              const k = (d - rank.detect * 0.5) / d;   // stop near sense range
              const tx = s.pos.x + (p.x - s.pos.x) * k;
              const tz = s.pos.z + (p.z - s.pos.z) * k;
              if (isWalkable(tx, tz)) { s.moveTgt = new V(tx, 0, tz); s.state = STATE.ADVANCE; s.hunting = true; }
            }
          }
        }
      } else if (s.state === STATE.COVER) {
        s.coverT -= dt;
        // top the magazine up behind the obstacle before re-engaging
        if (s.mag < rank.mag * 0.45 && s.reloadT <= 0 && s.mag > 0) {
          s.reloadT = 2.3;
          if (s._useBaked && s.anim) s.anim.reload();
        }
        if (!s._coverSpot) s._coverSpot = this._pickCover(s);
        if (s._coverSpot && s._coverSpot.distanceTo(s.pos) > 0.8) {
          moved = this._step(s, s._coverSpot.x, s._coverSpot.z, rank.speed * 1.25, dt);
        } else if (s.coverT <= 0) {
          s.state = STATE.COMBAT; s._coverSpot = null;
        } else {
          // crouched in cover, keep returning fire from behind the obstacle
          speed = 0;
        }
      } else if (s.state === STATE.FLANK) {
        // swing wide around the contact, then re-engage
        const fl = s._flankTgt;
        if (fl && Math.hypot(fl.x - s.pos.x, fl.z - s.pos.z) > 1.2) {
          moved = this._step(s, fl.x, fl.z, rank.speed * role.sprint, dt);
        } else {
          s.state = STATE.COMBAT; s.flanker = false; s._flankTgt = null;
        }
      } else if (s.state === STATE.ADVANCE || s.state === STATE.COMBAT) {
        const tgtPos = s.target === 'player' ? p : (s.target ? s.target.pos : s.threat);
        const contactD = tgtPos ? Math.hypot(tgtPos.x - s.pos.x, tgtPos.z - s.pos.z) : 99;
        // keep-distance roles (support/marksman) back off when the contact
        // closes inside their comfort band — they fight from range
        if (tgtPos && contactD < role.keepMin && s._fireLosOk !== false) {
          s._backCd = (s._backCd ?? 0) - dt;
          if (s._backCd <= 0) {
            s._backCd = 1.4;
            const ax = s.pos.x - tgtPos.x, az = s.pos.z - tgtPos.z;
            const al = Math.hypot(ax, az) || 1;
            const bx = s.pos.x + (ax / al) * (role.keepMax - contactD);
            const bz = s.pos.z + (az / al) * (role.keepMax - contactD);
            s.moveTgt = isWalkable(bx, bz) && !insideRect(this.game.obstacles, bx, bz, 0.6)
              ? new V(bx, 0, bz) : null;
          }
        }
        // broken contact for over a second: push to the LAST KNOWN spot and
        // search it (investigation, not magic tracking)
        s._noLosT = (s.target && s._fireLosOk === false) ? s._noLosT + dt : 0;
        if (s._noLosT > 1.2 && s.threat && !s.hunting) {
          if (!s.moveTgt || !s._investigating) {
            s.moveTgt = isWalkable(s.threat.x, s.threat.z)
              && !insideRect(this.game.obstacles, s.threat.x, s.threat.z, 0.6)
              ? new V(s.threat.x, 0, s.threat.z) : null;
            s._investigating = !!s.moveTgt;
            if (!s.moveTgt) s._noLosT = 0;           // unreachable spot: stop trying
          }
        } else if (s._advanceCd <= 0 && s.threat) {
          // pressure the contact: advance to a firing position per role range
          s._advanceCd = 4 + Math.random() * 5;
          if (contactD > role.advTo) {
            const k = (contactD - Math.max(6, role.advTo - 2)) / contactD;
            const tx = s.pos.x + (tgtPos.x - s.pos.x) * k;
            const tz = s.pos.z + (tgtPos.z - s.pos.z) * k;
            s.moveTgt = isWalkable(tx, tz) ? new V(tx, 0, tz) : null;
            s._investigating = false;
          } else s.moveTgt = null;
        }
        if (s.moveTgt && Math.hypot(s.moveTgt.x - s.pos.x, s.moveTgt.z - s.pos.z) > 0.9) {
          // short sprint bursts when the gap is long (assault closes fastest)
          const sprint = contactD > 16 ? role.sprint : 1.0;
          moved = this._step(s, s.moveTgt.x, s.moveTgt.z, rank.speed * sprint, dt);
        } else {
          s.moveTgt = null;
          if (s._investigating) {
            // arrived at the last known position: sweep the area, then hold
            s._investigating = false;
            s._scanT = 2.5; s._scanDir = Math.random() < 0.5 ? 1 : -1;
            s.state = STATE.HOLD;
            s._huntCd = 3 + Math.random() * 3;
          } else if (s.state === STATE.ADVANCE && s.hunting) {
            // hunt sweep arrived without contact: back to hold, re-hunt shortly
            s.state = STATE.HOLD; s._huntCd = 1.2 + Math.random();
          }
        }
        // squad radio: become the flanker when the pick lands on you
        if (s.flanker && !s._flankTgt && s.threat) {
          const side = Math.random() < 0.5 ? 1 : -1;
          const tx = s.threat.x + Math.cos(s.yaw + side * Math.PI / 2) * 8;
          const tz = s.threat.z + Math.sin(s.yaw + side * Math.PI / 2) * 8;
          s._flankTgt = isWalkable(tx, tz) ? new V(tx, 0, tz) : null;
          if (s._flankTgt) s.state = STATE.FLANK;
          else s.flanker = false;
        }
      }

      /* ---- squad flank pick (leader behaviour, cheap; trained flankers
       *      volunteer first, everyone else by role chance) ---- */
      if (s._flankCd <= 0 && s.state === STATE.COMBAT && s.threat) {
        s._flankCd = 8 + Math.random() * 6;
        let mate = null;
        for (const q of this.squads) {
          if (q === s || q.state !== STATE.COMBAT || q.flanker || q.pos.distanceTo(s.pos) > 24) continue;
          const qr = ROLES[q.role] || ROLES.rifleman;
          if (qr.flank > 0.6) { mate = q; break; }          // a trained flanker always takes the job
          if (!mate && Math.random() < qr.flank) mate = q;
        }
        if (mate) mate.flanker = true;
      }

      /* ---- keep the muzzle on the contact: stationary soldiers with a clear line turn to face the target
       *      even while the shot is cooling down or the weapon reloads (before: only when about to fire) ---- */
      if (s.target && !moved && s._fireLosOk !== false && s.state !== STATE.DEAD) {
        const tq = s.target === 'player' ? p : s.target.pos;
        let fy = Math.atan2(tq.x - s.pos.x, tq.z - s.pos.z) - s.yaw;
        fy = Math.atan2(Math.sin(fy), Math.cos(fy));
        s.yaw += fy * Math.min(1, 7 * dt);
      }

      /* ---- write transform + animation ---- */
      s.body.position.set(s.pos.x, 0, s.pos.z);
      s.body.rotation.y = s.yaw + Math.PI;    // rig faces -Z; yaw is +Z-forward
      const farAnim = distP > 55 ? dt * 0.5 : dt;   // skeleton LOD (brains stay full rate)
      if (s._useBaked && s.anim) {
        s.anim.update(farAnim);
        // velocity split (body space) feeds the directional strafe clips
        let vf = 0, vr = 0;
        if (s._px !== null && s._px !== undefined && dt > 0) {
          const mvx = s.pos.x - s._px, mvz = s.pos.z - s._pz;
          const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
          vf = (mvx * fx + mvz * fz) / dt;
          vr = (mvx * fz - mvz * fx) / dt;
        }
        s._px = s.pos.x; s._pz = s.pos.z;
        if (!s.anim.busy) {
          const g = moved ? speed : 0;
          const crouched = (s.state === STATE.COVER && speed === 0)
            || (s.role === 'marksman' && !moved && !!s.target && distP > 15 && s.reloadT <= 0);
          if (g < 0.35 && s.target && distP < 45 && s.reloadT <= 0 && !crouched) {
            s.anim.play('aim', { fade: 0.16 });
            s.anim.aimHold?.(false);
          } else {
            s.anim.locomotion(g, { crouch: crouched, walkTop: 2.4, runTop: 5.8, vf, vr });
            // advancing with a live contact: keep the weapon shouldered
            // (upper-body aim over the legs — never stomps a mid-play shot)
            if (!s.anim.uBusy) {
              s.anim.aimHold(!!(s.target && s._fireLosOk !== false && g >= 0.35 && distP < 45));
            }
          }
        }
        s.body.userData.aimArms?.(s.anim.armIKW);   // hands follow the clip while it owns the arms
      } else {
        rig?.update(dt, 0, moved ? (speed > 3.4 ? 6.8 : 3.2) : 0, speed > 3.4);
      }
      s.gSpeed = moved ? speed : 0;
    }
  }
}

/** per-rank detect distance (helper keeps _spotAlly readable) */
function rankDetect(s) {
  return (RANKS[s.rank] || RANKS.regular).detect;
}
