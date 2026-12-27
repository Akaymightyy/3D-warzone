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
import { walkStep } from './soldiers.js';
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
    const s = {
      id: this._uid++,
      body,
      pos: new V(x, 0, z),
      footY: 0,
      yaw: Math.random() * Math.PI * 2,
      hp,
      maxHp: hp,
      rank: opts.rank || 'regular',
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
      _advanceCd: 4 + Math.random() * 5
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
      anim.ready.then((a) => { if (a && a.ok) s._useBaked = true; });
      s.anim = anim;
    }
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
      if (s._useBaked && s.anim) s.anim.die();          // baked fall + clamp
      else s.body.userData.rig?.setDown(true);
      this.audio.deathGrunt?.();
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

  /* ------------------------------------------------------------- sensing */
  /** cheap 2D line-of-sight vs obstacle circles (nearest 24) */
  _losBlocked(a, b) {
    const obs = this.game.obstacles;
    const dx = b.x - a.x, dz = b.z - a.z;
    const len2 = dx * dx + dz * dz || 1e-6;
    let checked = 0;
    for (const o of obs) {
      if (checked++ > 24) break;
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
    if (s.alertT <= 0 && d > 4) {
      const to = Math.atan2(p.x - s.pos.x, p.z - s.pos.z);
      const dy = Math.abs(Math.atan2(Math.sin(to - s.yaw), Math.cos(to - s.yaw)));
      if (dy > 1.15) return false;                       // ~132° cone
    }
    if (this._losBlocked(this._v.set(s.pos.x, 1.4, s.pos.z), this._v2.set(p.x, 1.5, p.z))) return false;
    // real line of sight (walls, buildings, containers), refreshed ~3x a second per soldier
    s._losT = (s._losT ?? 0) - 1 / 60;
    if (s._losT <= 0 || s._losOk === undefined) {
      s._losT = 0.33;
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

  /** one aimed shot at the current target (player or ally) with rank spread */
  _shoot(s, rank) {
    const tgt = s.target;
    if (!tgt) return;
    const isPlayer = tgt === 'player';
    const p = isPlayer ? this.game.playerPos : tgt.pos;
    const aimY = isPlayer ? (this.game.controls?.position?.y ?? 1.6) : 1.35;
    const muzzle = this._gunMuzzle(s, this._v);
    const aim = this._v2.set(p.x, aimY, p.z);
    const dir = aim.clone().sub(muzzle);
    const dist = dir.length();
    dir.normalize();
    const spread = rank.acc * 1.3;                 // a little wilder than before: you can win a firefight
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread * 0.6;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();
    this.audio.gunshot?.();
    // the tracer stops at the first wall: no streaks drawn through buildings
    const wd = wallDistance(this.game.obstacles, muzzle.x, muzzle.y, muzzle.z, dir.x, dir.y, dir.z, Math.min(dist + 6, 60));
    this._tracer(muzzle, muzzle.clone().addScaledVector(dir, Math.min(dist + 6, 60, wd)));
    if (isPlayer) {
      // ray-vs-player: perpendicular distance of the player from the ray
      const vx = p.x - muzzle.x, vy = aimY - muzzle.y, vz = p.z - muzzle.z;
      const t = vx * dir.x + vy * dir.y + vz * dir.z;
      // the round must clear the wall at the soldier's body AND at his muzzle (a muzzle poking through a wall must not shoot through it)
      if (t > 0.3 && t < 90 && this.game.canReach(muzzle.x, muzzle.y, muzzle.z, aim) && this.game.canReach(s.pos.x, 1.5, s.pos.z, aim)) {
        const perp = Math.hypot(vx - dir.x * t, vz - dir.z * t);
        // far shots are less accurate: full accuracy inside 22 m, falling to 35 % at 110 m+
        const farMiss = t > 22 && Math.random() > Math.max(0.35, 1 - (t - 22) / 135);
        if (perp < 0.62 && !farMiss) {                  // soldiers are smaller than zombies
          // sprinting / sliding makes you a hard target (no on-screen text, only a whoosh)
          const dc = this.game.dodgeChance?.() || 0;
          if (dc > 0 && Math.random() < dc) { this.game.onDodge?.(); }
          else {
            const dmg = Math.max(1, Math.round(rank.dmg * this.dmgMult * 0.65 * (0.85 + Math.random() * 0.3)));   // 0.65: enemy rounds were out-damaging yours
            this.game.damagePlayer(dmg, s.pos);
          }
        } else if (perp < 1.3) { this.game.onDodge?.(); }    // a round cracks past the ear: sound only
      }
    } else {
      // shot at an allied soldier (they can be hurt and killed)
      const t = (p.x - muzzle.x) * dir.x + (p.z - muzzle.z) * dir.z;
      if (t > 0.3 && wallDistance(this.game.obstacles, muzzle.x, muzzle.y, muzzle.z, dir.x, dir.y, dir.z, t) >= t - 0.3) {
        const perp = Math.hypot(p.x - muzzle.x - dir.x * t, p.z - muzzle.z - dir.z * t);
        if (perp < 0.7) this.game.soldiers?.damage(tgt, Math.round(rank.dmg * this.dmgMult * 0.9), s.pos);
      }
    }
  }

  _tracer(a, b) {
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
        if (s._useBaked && s.anim) s.anim.die();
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
        s.body.position.y = -Math.min(0.25, Math.max(0, (s.deadT - 3) * 0.12));
        if (s.deadT > 14) { this.scene.remove(s.body); list.splice(i--, 1); continue; }
        if (s._useBaked && s.anim) s.anim.update(distP > 60 ? dt * 0.5 : dt);
        else rig?.update(distP > 60 ? dt * 0.5 : dt, 0, 0);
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
        if (this.calmT > 0 && s.alertT <= 0 && !s.threat) { s.target = null; }
        else if (this._spotPlayer(s, rank)) {
          if (s.state === STATE.HOLD) s.state = STATE.COMBAT;
          if (s.state !== STATE.COVER) s.threat = new V(p.x, 0, p.z);
          s.target = 'player';
          s.alertT = Math.max(s.alertT, 5);
        } else {
          const ally = this._spotAlly(s);
          s.target = ally || (s.alertT > 0 ? 'player' : s.target && s.alertT > 0 ? s.target : null);
          if (ally && s.state === STATE.HOLD) s.state = STATE.COMBAT;
        }
      }

      /* ---- shooting ---- */
      s.shotCd -= dt;
      if (s.target && s.shotCd <= 0 && s.reloadT <= 0) {
        const tp = s.target === 'player' ? p : s.target.pos;
        const ty = Math.atan2(tp.x - s.pos.x, tp.z - s.pos.z);
        let dy = ty - s.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const facing = Math.abs(dy) <= 0.3;
        if (!facing) { s.yaw += dy * Math.min(1, 7 * dt); s.shotCd = 0.08; }
        else {
          s.yaw += dy * 0.6;
          if (s._useBaked && s.anim && s.gSpeed < 0.35) s.anim.shoot();
          s.mag--;
          this._shoot(s, rank);
          if (s.mag <= 0) { s.mag = rank.mag; s.reloadT = 2.3; if (s._useBaked && s.anim) s.anim.reload(); }
          s.shotCd = rank.cd * (s.burst > 0 ? 0.28 : 1) * (0.85 + Math.random() * 0.3);
          s.burst = s.burst > 0 ? s.burst - 1 : (Math.random() < (s.rank === 'elite' || s.rank === 'boss' ? 0.5 : 0.22) ? 2 : 0);
        }
      }

      /* ---- movement doctrine ---- */
      let moved = false, speed = rank.speed;
      if (s.state === STATE.HOLD) {
        // stand the post, face the last threat direction if any
        if (s.threat) {
          const ty = Math.atan2(s.threat.x - s.pos.x, s.threat.z - s.pos.z);
          let dy = ty - s.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          s.yaw += dy * Math.min(1, 3 * dt);
        } else {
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
          moved = this._step(s, fl.x, fl.z, rank.speed * 1.15, dt);
        } else {
          s.state = STATE.COMBAT; s.flanker = false; s._flankTgt = null;
        }
      } else if (s.state === STATE.ADVANCE || s.state === STATE.COMBAT) {
        // pressure the contact: advance to a firing position ~12 m out
        if (s._advanceCd <= 0 && s.threat) {
          s._advanceCd = 4 + Math.random() * 5;
          const d = Math.hypot(s.threat.x - s.pos.x, s.threat.z - s.pos.z);
          if (d > 12) {
            const k = (d - 10) / d;
            const tx = s.pos.x + (s.threat.x - s.pos.x) * k;
            const tz = s.pos.z + (s.threat.z - s.pos.z) * k;
            s.moveTgt = isWalkable(tx, tz) ? new V(tx, 0, tz) : null;
          } else s.moveTgt = null;
        }
        if (s.moveTgt && Math.hypot(s.moveTgt.x - s.pos.x, s.moveTgt.z - s.pos.z) > 0.9) {
          moved = this._step(s, s.moveTgt.x, s.moveTgt.z, rank.speed, dt);
        } else {
          s.moveTgt = null;
          // hunt sweep arrived without contact: back to hold, re-hunt shortly
          if (s.state === STATE.ADVANCE && s.hunting) { s.state = STATE.HOLD; s._huntCd = 1.2 + Math.random(); }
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

      /* ---- squad flank pick (leader behaviour, cheap) ---- */
      if (s._flankCd <= 0 && s.state === STATE.COMBAT && s.threat) {
        s._flankCd = 8 + Math.random() * 6;
        let mate = null;
        for (const q of this.squads) {
          if (q !== s && q.state === STATE.COMBAT && !q.flanker && q.pos.distanceTo(s.pos) < 24) { mate = q; break; }
        }
        if (mate) mate.flanker = true;
      }

      /* ---- write transform + animation ---- */
      s.body.position.set(s.pos.x, 0, s.pos.z);
      s.body.rotation.y = s.yaw + Math.PI;    // rig faces -Z; yaw is +Z-forward
      const farAnim = distP > 55 ? dt * 0.5 : dt;   // skeleton LOD (brains stay full rate)
      if (s._useBaked && s.anim) {
        s.anim.update(farAnim);
        if (!s.anim.busy) {
          const g = moved ? speed : 0;
          const crouched = s.state === STATE.COVER && speed === 0;
          if (g < 0.35 && s.target && distP < 45 && s.reloadT <= 0 && !crouched) {
            s.anim.play('aim', { fade: 0.16 });
          } else {
            s.anim.locomotion(g, { crouch: crouched, walkTop: 2.4, runTop: 5.8 });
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
