/**
 * ROBOT COMBAT SYSTEM — hostile Warden units + the ROBOT COMMANDER.
 *
 * The robot_soldier.glb is auto-rigged (same pipeline as the operator), so
 * these enemies genuinely walk. Behaviour: patrol their sector, detect the
 * player (or react to gunfire / being hit), pursue, fire pooled plasma bolts
 * at range and slam at melee distance. Sentinels are tough (260 HP); the
 * COMMANDER is a boss (900 HP, 3-round bursts, calls reinforcements at 50%).
 *
 * Perf: tiny robot count, staggered scans, distance-throttled updates,
 * pooled bolts + pooled spark bursts, no allocations in the hot path.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CONFIG } from '../config.js';
import { isWalkable } from '../world/nav.js';
import { collideBody, insideRect, steerAround } from '../world/collide.js';
import { autoRig } from './autorig.js';
import { Locomotion } from './locomotion.js';

const V = THREE.Vector3;
const STATE = { PATROL: 0, CHASE: 1, ATTACK: 2, DEAD: 3 };

/* patrol sectors inside Ironcast (open aprons, away from the player spawn) */
const PATROLS = [
  { loop: [[-40, -66], [-52, -66], [-52, -78], [-40, -78]], face: 1 },   // fuel depot
  { loop: [[30, -66], [48, -66], [48, -78], [30, -78]], face: 1 },       // north apron
  { loop: [[44, -30], [56, -30], [56, -42], [44, -42]], face: 1 }        // training yard
];

export class Robots {
  /** @param ctx { scene, game, audio, quality } */
  constructor(ctx) {
    this.scene = ctx.scene;
    this.game = ctx.game;
    this.audio = ctx.audio;
    this.robots = [];
    this.ready = false;
    this._proto = null;          // auto-rigged robot_soldier prototype (for cloning)
    this.bolts = [];
    this.sparks = [];
    this._v = new V();
    this._v2 = new V();
    this._buildFx();
  }

  async load(_loader) {
    const gl = await new Promise((res, rej) => {
      const L = _loader || new GLTFLoader();
      L.load('/models/skins/robot_soldier.glb', res, undefined, rej);
    });
    const rigged = autoRig(gl.scene);
    // normalize to 1.9 m: the source model is ~1.9 units already, but stay safe
    const box = new THREE.Box3().setFromObject(rigged);
    const h = Math.max(box.max.y - box.min.y, 1e-6);
    rigged.scale.setScalar(1.9 / h);
    rigged.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.frustumCulled = false;
        if (o.material) {
          o.material = o.material.clone();
          o.material.emissive = new THREE.Color(0x18343c);   // faint machine glow
          o.material.emissiveIntensity = 0.7;
        }
      }
    });
    // red eye beacon: hostiles read at a glance
    const eye = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11),
      new THREE.MeshBasicMaterial({ color: 0xff4433, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    eye.position.y = 2.08;
    this._proto = new THREE.Group();
    this._proto.add(rigged);
    this._proto.add(eye);
    this.ready = true;
  }

  reset() {
    for (const r of this.robots) this._remove(r);
    this.robots.length = 0;
    this.game.onBossHp?.(null);
    this.spawnZonePatrol();
  }

  _remove(r) {
    this.scene.remove(r.obj);
    r.obj.traverse((o) => { if (o.isSkinnedMesh) o.geometry.dispose?.(); });
  }

  /* ------------------------------------------------------------- fx pools */
  _buildFx() {
    const boltMat = new THREE.MeshBasicMaterial({ color: 0x66f6ff, transparent: true,
      opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    this.boltPool = [];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), boltMat);
      m.visible = false;
      this.scene.add(m);
      this.boltPool.push({ m, vel: new V(), life: 0 });
    }
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd28a, transparent: true,
      opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    this.sparkPool = [];
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      for (let k = 0; k < 5; k++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.05, 4, 4), sparkMat);
        g.add(s);
      }
      g.visible = false;
      this.scene.add(g);
      this.sparkPool.push({ g, parts: g.children, vel: new V(), life: 0 });
    }
  }

  _sparks(p) {
    const s = this.sparkPool.find((x) => x.life <= 0) || this.sparkPool[0];
    s.g.position.copy(p);
    s.g.visible = true;
    s.life = 0.25;
    for (const part of s.parts) {
      part.position.set((Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.2);
      part.userData.v = new V((Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4);
    }
  }

  /* --------------------------------------------------------------- spawn */
  async spawnZonePatrol() {
    if (!this.ready) await this.load();
    for (const p of PATROLS) this.spawn(p.loop[0][0], p.loop[0][1], { patrol: p.loop });
  }

  /** spawn a robot: type 'sentinel' (default) or 'commander' */
  spawn(x, z, opts = {}) {
    if (!this.ready) return null;
    const boss = opts.type === 'commander';
    const obj = this._proto.clone(true);
    if (boss) obj.scale.setScalar(1.42);
    obj.position.set(x, 0, z);
    this.scene.add(obj);
    const r = {
      obj,
      pos: new V(x, 1.0, z),          // chest height like zombies (weapon spheres)
      footY: 0,
      yaw: 0,
      hp: boss ? 900 : 260,
      maxHp: boss ? 900 : 260,
      boss,
      state: opts.state ?? STATE.PATROL,
      loop: opts.patrol ? opts.patrol.map((p) => new V(p[0], 0, p[1])) : null,
      li: 0,
      speed: boss ? 3.9 : 3.1,
      detect: boss ? 34 : 24,
      shotCd: 1.5,
      burst: 0,
      meleeCd: 0,
      scanCd: Math.random() * 0.3,
      deadT: 0,
      servoT: 0,
      rig: new Locomotion(obj, null)
    };
    this.robots.push(r);
    if (boss) {
      this.game.onBossHp?.({ name: 'ROBOT COMMANDER', pct: 1 });
      this.game.hud?.notify?.('WARNING: ROBOT COMMANDER ONLINE');
      this.audio.bossRoar?.();
    }
    return r;
  }

  /** soft targets for the weapon's sphere tests (same contract as zombies) */
  targets() {
    return this.robots.filter((r) => r.state !== STATE.DEAD);
  }

  /** player bullet landed: aggro + sparks + metal thunk */
  damage(r, amount, point, head = false) {
    if (!r || r.state === STATE.DEAD) return false;
    r.hp -= amount * (head ? 1.5 : 1);
    this._sparks(point || r.pos);
    this.audio.hitMetal();
    if (r.state === STATE.PATROL) { r.state = STATE.CHASE; this.audio.servo(0, 0.2); }
    if (r.hp <= 0) {
      r.hp = 0;
      r.state = STATE.DEAD;
      r.rig.setDown(true);
      this.audio.robotPowerDown();
      this._sparks(r.pos);
      const pay = r.boss ? 400 : 60;
      this.game.hud?.menus?.addCredits?.(pay);
      if (r.boss) {
        this.game.onBossHp?.(null);
        this.game.hud?.notify?.('ROBOT COMMANDER DESTROYED');
        this.game.onRobotBossDown?.();
      } else {
        this.game.onRobotKill?.(r);   // mission bookkeeping (killbots)
      }
    }
    return r.state === STATE.DEAD;
  }

  /** gunfire near a robot wakes it (wire from game.onGunshot) */
  alert(pos) {
    for (const r of this.robots) {
      if (r.state === STATE.DEAD) continue;
      if (r.pos.distanceTo(pos) < r.detect * 1.4 && r.state === STATE.PATROL) r.state = STATE.CHASE;
    }
  }

  /* ------------------------------------------------------------ bolts */
  _fireBolt(r) {
    const b = this.boltPool.find((x) => x.life <= 0) || this.boltPool[0];
    const from = this._v.set(r.pos.x, r.footY + 1.35 * (r.boss ? 1.42 : 1), r.pos.z);
    const drv = this.game.mode === 'drive' ? (this.game.driveVeh || this.game.truck) : null;
    const at = drv
      ? this._v2.set(drv.pos.x, 1.2, drv.pos.z)
      : this._v2.copy(this.game.playerPos);
    b.vel.copy(at).sub(from).normalize().multiplyScalar(r.boss ? 30 : 24);
    b.m.position.copy(from);
    b.m.visible = true;
    b.life = 2.2;
    (b.lastCheck || (b.lastCheck = new V())).copy(from); b.wallT = 0.08;
    b.dmg = r.boss ? 18 : 12;
    b.src = { x: r.pos.x, z: r.pos.z };
    this.audio.robotZap();
  }

  _tickBolts(dt) {
    for (const b of this.boltPool) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.m.position.addScaledVector(b.vel, dt);
      const p = b.m.position;
      // bolts stop at walls: checked ~12x per second over the stretch just flown
      b.wallT = (b.wallT || 0) - dt;
      if (b.wallT <= 0) {
        const from = b.lastCheck || (b.lastCheck = new V());
        if (this.game.canReach && !this.game.canReach(from.x, from.y, from.z, p)) {
          b.life = 0; b.m.visible = false; this._sparks(p); continue;
        }
        from.copy(p); b.wallT = 0.08;
      }
      let hit = false;
      // player (walk mode) or drivable vehicle
      const drv = this.game.mode === 'drive' ? (this.game.driveVeh || this.game.truck) : null;
      if (drv) {
        const t = drv.pos;
        if (Math.hypot(p.x - t.x, p.z - t.z) < 2.0 && p.y < 3) {
          if (drv.hp != null) this.game.hmmwvs?.damage(drv, b.dmg * 1.6, b.src);
          else this.game.damagePlayer(b.dmg * 0.7, b.src);   // truck has no hull
          hit = true;
        }
      } else {
        const pl = this.game.playerPos;
        const chest = this._v.set(pl.x, pl.y, pl.z);   // pl is eye height
        if (p.distanceTo(chest) < 0.85) { this.game.damagePlayer(b.dmg, b.src); hit = true; }
      }
      // near-miss on an allied soldier: he squats and sidesteps (checked once per bullet)
      if (!hit && this.game.soldiers?.soldiers) for (const s of this.game.soldiers.soldiers) {
        if (s.state === 5 || s.duckCd > 0) continue;
        const dx = s.pos.x - p.x, dz = s.pos.z - p.z, d2 = dx * dx + dz * dz;
        if (d2 < 9 && p.y < 2.4 && (dx * b.vel.x + dz * b.vel.z) > 0) this.game.soldiers.duck(s, b.vel);
      }
      // allied soldiers get hit too
      if (!hit) for (const s of this.game.soldiers?.soldiers || []) {
        if (s.state === 5) continue;   // DEAD
        if (Math.hypot(p.x - s.pos.x, p.z - s.pos.z) < 0.7 && p.y < 2) {
          this.game.soldiers.damage(s, b.dmg * 0.8, b.src);
          hit = true; break;
        }
      }
      if (hit || b.life <= 0) {
        b.life = 0;
        b.m.visible = false;
        if (hit) this._sparks(p);
      }
    }
    for (const s of this.sparkPool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      for (const part of s.parts) {
        part.position.addScaledVector(part.userData.v, dt);
        part.userData.v.y -= 9 * dt;
      }
      if (s.life <= 0) s.g.visible = false;
    }
  }

  /* ---------------------------------------------------------------- AI */
  _step(r, tx, tz, speed, dt) {
    const dxr = tx - r.pos.x, dzr = tz - r.pos.z;
    const dr = Math.hypot(dxr, dzr);
    if (dr < 0.15) return false;
    // buried in a wall (mission spawn, bad push)? walk out instead of freezing
    const trapped = !isWalkable(r.pos.x, r.pos.z) || insideRect(this.game.obstacles, r.pos.x, r.pos.z, 0.6);
    // pick a via around walls when the direct line is blocked (kept ~0.4 s)
    let gx = tx, gz = tz;
    if (!trapped) {
      r._viaT = (r._viaT ?? 0) - dt;
      if (r._viaT <= 0 || !r._via) {
        r._viaT = 0.4;
        r._via = steerAround(this.game.obstacles, r.pos, { x: tx, z: tz }, 0.6);
      }
      if (r._via) {
        if (Math.hypot(r._via[0] - r.pos.x, r._via[1] - r.pos.z) < 1.3) r._via = null;
        else { gx = r._via[0]; gz = r._via[1]; }
      }
    }
    const dx = gx - r.pos.x, dz = gz - r.pos.z;
    const d = Math.hypot(dx, dz) || 1e-6;
    const step = Math.min(speed * dt, d);
    const nx = r.pos.x + (dx / d) * step, nz = r.pos.z + (dz / d) * step;
    if (!trapped && !isWalkable(nx, nz)) {
      if (isWalkable(nx, r.pos.z)) { r.pos.x = nx; }
      else if (isWalkable(r.pos.x, nz)) { r.pos.z = nz; }
      else return false;
    } else {
      r.pos.x = nx; r.pos.z = nz;
    }
    collideBody(this.game.obstacles, r.pos, 0.6, r.footY ?? 0);   // walls + props are solid (footY, not chest!)
    r.yaw = Math.atan2(dx, dz);
    return true;
  }

  _playerDist(r) {
    const g = this.game;
    const drv = (g.mode === 'drive' && (g.driveVeh || g.truck)) || null;
    return drv
      ? Math.hypot(r.pos.x - drv.pos.x, r.pos.z - drv.pos.z)
      : Math.hypot(r.pos.x - g.playerPos.x, r.pos.z - g.playerPos.z);
  }

  update(dt) {
    if (!this.robots.length) return;
    const g = this.game;
    for (let i = 0; i < this.robots.length; i++) {
      const r = this.robots[i];
      const distP = this._playerDist(r);
      const far = distP > 70;

      if (r.state === STATE.DEAD) {
        r.deadT += dt;
        r.obj.position.y = -Math.min(0.3, Math.max(0, (r.deadT - 3.5) * 0.14));
        r.rig.update(dt, 0, 0);
        if (r.deadT > 6) { this._remove(r); this.robots.splice(i--, 1); }
        continue;
      }

      // detection (staggered)
      r.scanCd -= dt;
      if (r.scanCd <= 0) {
        r.scanCd = 0.4;
        if (r.state === STATE.PATROL && distP < r.detect) {
          r.state = STATE.CHASE;
          this.audio.servo(0, 0.22);            // detection whine
        }
      }
      // hearing: the game's gunshot hook also alerts robots
      if (r.state === STATE.PATROL && g._lastShotAt && performance.now() - g._lastShotAt < 600
        && distP < r.detect * 1.3) r.state = STATE.CHASE;

      // ---- combat
      r.shotCd -= dt;
      r.meleeCd -= dt;
      if (r.state !== STATE.PATROL) {
        if (distP < 2.4 && r.meleeCd <= 0) {
          r.meleeCd = 1.3;
          this.audio.robotSlam();
          if (g.mode === 'drive' && g.truck) { /* trucks shrug off slams */ }
          else g.damagePlayer(r.boss ? 24 : 15, { x: r.pos.x, z: r.pos.z }, 'melee');
        } else if (distP < (r.boss ? 30 : 22) && r.shotCd <= 0) {
          // no clear line to the player (building, wall, truck in between): hold fire and keep closing in
          if (g.canReach && !g.canReach(r.pos.x, 1.6, r.pos.z)) {
            r.shotCd = 0.4;
          } else {
            if (r.boss && r.burst > 0) {
              r.burst--; r.shotCd = 0.16;
            } else {
              r.shotCd = r.boss ? 2.4 : 1.8;
              if (r.boss) r.burst = 2;
            }
            this._fireBolt(r);
          }
        }
        // lose interest when the player is far away
        if (distP > r.detect * 2.2) r.state = r.loop ? STATE.PATROL : STATE.CHASE;
      }

      // ---- movement
      let moved = false, spd = r.speed;
      if (r.state === STATE.PATROL && r.loop) {
        const w = r.loop[r.li];
        if (!this._step(r, w.x, w.z, r.speed * 0.45, dt)) {
          if (Math.hypot(r.pos.x - w.x, r.pos.z - w.z) < 0.9) r.li = (r.li + 1) % r.loop.length;
        } else moved = true;
        // patrol servo chirps now and then
        r.servoT -= dt;
        if (r.servoT <= 0 && !far) { r.servoT = 4 + Math.random() * 5; this.audio.servo(0, 0.08); }
      } else if (r.state === STATE.CHASE || r.state === STATE.ATTACK) {
        // close the gap, but stop at a comfortable firing distance
        // (_step routes around buildings via steerAround)
        const drv = g.mode === 'drive' ? (g.driveVeh || g.truck) : null;
        const tx = drv ? drv.pos.x : g.playerPos.x;
        const tz = drv ? drv.pos.z : g.playerPos.z;
        const want = distP > (r.boss ? 14 : 10);
        if (want) moved = this._step(r, tx, tz, r.speed, dt);
        // face the player while shooting
        if (!moved) r.yaw = Math.atan2(tx - r.pos.x, tz - r.pos.z);
      }

      // ---- commander: reinforcements at half health
      if (r.boss && !r.reinforced && r.hp < r.maxHp * 0.5) {
        r.reinforced = true;
        this.game.hud?.notify?.('COMMANDER CALLS REINFORCEMENTS');
        for (const [dx, dz] of [[6, 2], [-6, 2]]) {
          this.spawn(r.pos.x + dx, r.pos.z + dz, { state: STATE.CHASE });
        }
      }
      if (r.boss) this.game.onBossHp?.({ name: 'ROBOT COMMANDER', pct: Math.max(0, r.hp / r.maxHp) });

      // ---- transform + animation
      r.obj.position.set(r.pos.x, r.footY, r.pos.z);
      r.obj.rotation.y = r.yaw + Math.PI;
      r.rig.update(far ? dt * 0.5 : dt, 0, moved ? r.speed : 0, moved && r.speed > 3.5);
    }
    this._tickBolts(dt);
  }
}
