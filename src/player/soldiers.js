/**
 * ALLIED SOLDIERS — friendly AI squad (Ironcast patrol + campaign).
 *
 * Each soldier is the RAIDER operator body (buildSoldier) with the shared
 * Locomotion rig, so they walk/run like the player's third-person body.
 * Behaviour: patrol their post, follow the player once assigned (USE near
 * them), engage zombies with hitscan shots + tracers, take cover behind
 * obstacle circles when hurt, and react to attackers. The player issues
 * squad commands (FOLLOW / HOLD / REGROUP) with the G key or the squad chip.
 *
 * Perf budget: max 6 soldiers, staggered target scans, distance-based
 * update throttling, no per-frame allocations in the hot path.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { isWalkable } from '../world/nav.js';
import { collideBody, insideRect, steerAround } from '../world/collide.js';
import { buildSoldier } from '../ui/opview.js';
import { ActorAnim } from './actoranim.js';

const V = THREE.Vector3;
const STATE = { PATROL: 0, FOLLOW: 1, HOLD: 2, REGROUP: 3, COVER: 4, DEAD: 5 };
const CMD_TEXT = { follow: 'FOLLOW', hold: 'HOLD POSITION', regroup: 'REGROUP' };

/**
 * Stereo pan for a world position relative to the listener (the player):
 * -1 = hard left, 0 = ahead/behind, 1 = hard right. Uses the camera yaw
 * (rotation order YXZ): camera right in world XZ is (cos yaw, -sin yaw).
 * Shared by the ally squad and the hostile squads.
 */
/** procedural corpses: the limb rig only flops the arms/legs, so lay the WHOLE body down (fall backwards, ~0.3 s) */
export function layDown(s, dt, sink = 0) {
  if (s._fall === undefined) { s._fall = 0; s.body.rotation.order = 'YXZ'; }
  s._fall = Math.min(1, s._fall + dt * 3.2);
  const e = 1 - Math.pow(1 - s._fall, 3);
  s.body.rotation.x = e * Math.PI * 0.49;
  s.body.position.y = 0.12 * e - sink;
}
export function standUp(s) {
  s._fall = undefined; s.body.rotation.x = 0; s.body.rotation.order = 'XYZ';
}

/* ------------------------------------------------- weapon glue on death */
/** Parent the carried weapon to the right-hand bone for the death fall: the
 *  die clips animate the skeleton while the gun stays parented to the body
 *  root, so after the collapse it hung in the air at chest height. Attaching
 *  it to the hand keeps gun + hands together through the fall and on the
 *  ground (both hands keep believable contact). restoreWeapon puts it back
 *  under the body root when the corpse is revived / the body is reused. */
export function freezeWeapon(body) {
  const gi = body?.userData?.gunInfo;
  if (gi?.gun && gi.hand && gi.gun.parent !== gi.hand) gi.hand.attach(gi.gun);
}
export function restoreWeapon(body) {
  const gi = body?.userData?.gunInfo;
  if (gi?.gun && body && gi.gun.parent !== body) body.attach(gi.gun);
}

export function panTo(game, x, z) {
  const cam = game?.controls?.camera;
  const p = game?.playerPos;
  if (!cam || !p) return 0;
  const dx = x - p.x, dz = z - p.z;
  const l = Math.hypot(dx, dz);
  if (l < 0.01) return 0;
  const rx = Math.cos(cam.rotation.y), rz = -Math.sin(cam.rotation.y);
  return Math.max(-1, Math.min(1, (dx / l) * rx + (dz / l) * rz));
}

/** shared walk step: wall detour via steerAround + axis slide + escape
 *  (also drives the hostile squads in src/player/hostiles.js) */
export function walkStep(owner, body, tx, tz, speed, dt, radius) {
  const dxr = tx - body.pos.x, dzr = tz - body.pos.z;
  const dr = Math.hypot(dxr, dzr);
  if (dr < 0.12) return false;
  const trapped = !isWalkable(body.pos.x, body.pos.z)
    || insideRect(owner.game.obstacles, body.pos.x, body.pos.z, radius);
  // pick a via around walls when the direct line is blocked (kept ~0.4 s
  // so the chosen side sticks — re-picking every frame flip-flops)
  let gx = tx, gz = tz;
  if (!trapped) {
    body._viaT = (body._viaT ?? 0) - dt;
    if (body._viaT <= 0 || !body._via) {
      body._viaT = 0.4;
      body._via = steerAround(owner.game.obstacles, body.pos, { x: tx, z: tz }, radius);
    }
    if (body._via) {
      if (Math.hypot(body._via[0] - body.pos.x, body._via[1] - body.pos.z) < 1.25) body._via = null;
      else { gx = body._via[0]; gz = body._via[1]; }
    }
  }
  const dx = gx - body.pos.x, dz = gz - body.pos.z;
  const d = Math.hypot(dx, dz) || 1e-6;
  const step = Math.min(speed * dt, d);
  let nx = body.pos.x + (dx / d) * step;
  let nz = body.pos.z + (dz / d) * step;
  if (!trapped && !isWalkable(nx, nz)) {      // slide along the blocked axis
    if (isWalkable(nx, body.pos.z)) { nz = body.pos.z; }
    else if (isWalkable(body.pos.x, nz)) { nx = body.pos.x; }
    else return false;
  }
  body.pos.x = nx; body.pos.z = nz;
  collideBody(owner.game.obstacles, body.pos, radius, body.pos.y || 0);   // walls + props are solid
  body.yaw = Math.atan2(dx, dz);
  // NPC footsteps (Phase 6): allies and hostiles alike — distance-attenuated,
  // stereo-panned; walkers past earshot are simply silent (and cost nothing)
  if (owner.audio?.footstep && owner.game?.playerPos) {
    body._sndAcc = (body._sndAcc || 0) + step;
    const dp = Math.hypot(body.pos.x - owner.game.playerPos.x, body.pos.z - owner.game.playerPos.z);
    if (body._sndAcc >= (speed > 4 ? 2.4 : 1.9) && dp < 26) {
      body._sndAcc = 0;
      owner.audio.footstep(speed > 4, dp, panTo(owner.game, body.pos.x, body.pos.z));
    }
  }
  return true;
}

/* military posts per zone: patrol loops (walkable spots inside the base) */
const POSTS = {
  ironcast: [
    { spot: [18, -16], loop: [[18, -16], [26, -18], [26, -13], [18, -13]] },      // HQ compound
    { spot: [0, 22],   loop: [[0, 22], [-8, 22], [-8, 30], [0, 30]] },            // gate checkpoint
    { spot: [-20, -30], loop: [[-20, -30], [-40, -30], [-40, -36], [-20, -36]] }, // motor pool
    { spot: [-14, -44], loop: [[-14, -44], [-24, -48], [-24, -40]] },             // hangar
    { spot: [40, -36], loop: [[40, -36], [54, -36], [54, -42], [40, -42]] },      // training yard
    { spot: [16, 12],  loop: [[16, 12], [22, 12], [22, 6], [16, 6]] }             // armory bunker
  ]
};

/* pooled tracer streaks (additive planes stretched along the shot) */
function buildTracers(scene) {
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffd9a0, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const pool = [];
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.035), mat.clone());
    m.visible = false;
    scene.add(m);
    pool.push({ m, life: 0 });
  }
  return pool;
}

const CALLSIGNS = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT'];
export class Soldiers {
  /** @param ctx { scene, game, audio } */
  constructor(ctx) {
    this.scene = ctx.scene;
    this.game = ctx.game;
    this.audio = ctx.audio;
    this.soldiers = [];
    this.cmd = 'hold';            // squad order for assigned soldiers
    this.tracers = buildTracers(this.scene);
    this._v = new V();
    this._v2 = new V();
    this._scanT = 0;
    this.chip = null;
    this._buildChip();
  }

  /* --------------------------------------------- squad command chip + button */
  _buildChip() {
    const wrap = document.createElement('div');
    wrap.className = 'sqwrap';
    wrap.style.display = 'none';
    const label = document.createElement('div');
    label.id = 'squadChip';
    label.className = 'sqchip';
    const btn = document.createElement('button');
    btn.id = 'squadCmd';
    btn.className = 'sqcmd';
    btn.textContent = 'SQUAD: HOLD';
    btn.addEventListener('click', () => this.cycleCommand());
    const list = document.createElement('div');
    list.className = 'sqlist';
    this.chipList = list; this._rows = new Map();
    wrap.append(label, list, btn);
    (document.getElementById('lstack') || document.body).appendChild(wrap);
    this.chip = wrap;
    this.chipLabel = label;
    this.chipBtn = btn;
    addEventListener('keydown', (e) => {
      if (e.code === 'KeyG' && !e.repeat && this.assignedCount() > 0
        && !this.game.paused && !this.game.dead && this.game.mode === 'walk') this.cycleCommand();
    });
  }

  _updateChip() {
    const n = this.assignedCount();
    const alive = this.soldiers.filter((s) => s.state !== STATE.DEAD).length;
    this.chip.style.display = alive > 0 ? 'flex' : 'none';
    if (!alive) return;
    this.chipLabel.textContent = `SQUAD ${n}/${alive} — ${n ? CMD_TEXT[this.cmd] : 'ON POST'}`;
    this.chipBtn.style.display = n ? 'block' : 'none';
    this.chipBtn.textContent = `SQUAD: ${CMD_TEXT[this.cmd]}`;
    this._updateRows();
  }

  /** teammate rows (callsign + health bar): COD-style squad panel */
  _updateRows() {
    const now = performance.now();
    for (const s of this.soldiers) {
      if (!s.assigned && s.state !== STATE.DEAD) continue;
      let r = this._rows.get(s);
      if (s.state === STATE.DEAD && !r) continue;
      if (!r) {
        const el = document.createElement('div');
        el.className = 'sqrow';
        el.innerHTML = '<span></span><em><u></u></em>';
        el.firstChild.textContent = s.callsign || 'ALLY';
        this.chipList.appendChild(el);
        r = { el, bar: el.querySelector('u'), last: -1, downAt: 0 };
        this._rows.set(s, r);
      }
      const dead = s.state === STATE.DEAD;
      if (dead && !r.downAt) { r.downAt = now; r.el.classList.add('down'); r.el.firstChild.textContent = (s.callsign || 'ALLY') + ' · DOWN'; }
      const f = dead ? 0 : Math.max(0, Math.min(1, s.hp / s.maxHp));
      const q = Math.round(f * 50);
      if (q !== r.last) { r.last = q; r.bar.style.width = (q * 2) + '%'; r.bar.style.background = f > 0.6 ? '#7dff6a' : f > 0.3 ? '#ffc43c' : '#ff4a3a'; }
      if (dead && now - r.downAt > 6000) { r.el.remove(); this._rows.delete(s); }
    }
    for (const [s, r] of this._rows) if (!this.soldiers.includes(s)) { r.el.remove(); this._rows.delete(s); }
  }

  cycleCommand() {
    if (this.assignedCount() === 0) return;
    this.cmd = this.cmd === 'follow' ? 'hold' : this.cmd === 'hold' ? 'regroup' : 'follow';
    for (const s of this.soldiers) {
      if (!s.assigned || s.state === STATE.DEAD) continue;
      if (this.cmd === 'follow') { s.state = STATE.FOLLOW; s.spot = null; }
      if (this.cmd === 'hold') { s.state = STATE.HOLD; s.spot = s.pos.clone(); }
      if (this.cmd === 'regroup') {
        s.state = STATE.REGROUP;
        s.spot = this._playerPos().clone();
      }
    }
    this.game.hud?.notify?.(`SQUAD: ${CMD_TEXT[this.cmd]}`);
    this._updateChip();
  }

  /* --------------------------------------------------------------- spawn */
  /** one soldier body (cloned per spawn, model cached inside buildSoldier) */
  async _makeBody() {
    // friendly kit: the modern AR-15 (the old bolt-action rifle looked out of place in a squad's hands)
    const body = await buildSoldier('military', CONFIG.weapons.find((w) => w.file === 'gun_ar15.glb') || CONFIG.weapons[0]);
    body.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; }
    });
    return body;
  }

  _nextCallsign() { const i = this._callN || 0; this._callN = i + 1; return i % CALLSIGNS.length; }

  /** spawn a soldier on a military post (or at an exact spot for missions) */
  async spawn(x, z, opts = {}) {
    if (!opts.force && this.soldiers.filter((s) => s.state !== STATE.DEAD).length >= 6) return null;
    let body = null;
    try { body = await this._makeBody(); } catch { return null; }
    const post = opts.post || null;
    const s = {
      body,
      pos: new V(x, 0, z),
      yaw: 0,
      hp: opts.hp ?? 140,
      maxHp: opts.hp ?? 140,
      callsign: CALLSIGNS[this._nextCallsign()],
      state: opts.follow ? STATE.FOLLOW : STATE.PATROL,
      assigned: !!opts.follow,
      loop: post ? post.loop.map((p) => new V(p[0], 0, p[1])) : null,
      li: 0,
      spot: null,
      target: null,
      threat: null,
      shotCd: 1 + Math.random(),
      scanCd: Math.random() * 0.4,
      meleeCd: 0,
      coverT: 0,
      hurtT: 0,
      deadT: 0,
      mag: 12, reloadT: 0, magFx: -1, vault: null, vaultCd: 0, duckT: 0, duckCd: 0, duckSide: 1,
      gSpeed: 0,
      anim: null, _useBaked: false
    };
    body.position.set(x, 0, z);
    body.visible = true;
    this.scene.add(body);
    this.soldiers.push(s);
    // baked clip layer (s_idle/walk/run/sprint/crouch/aim/shoot/reload/hit/
    // die retargeted onto this operator's rig) REPLACES the procedural
    // Locomotion rig once loaded; the rig stays as fallback so nothing
    // breaks if the JSON fetch fails
    if (body.userData.animRig) {
      const anim = new ActorAnim(body, body.userData.animRig, 's');
      anim.setClass(body.userData.weaponClass || '');   // pistol / shotgun / rpg bodies play their OWN baked clips
      anim.ready.then((a) => { if (a && a.ok && s.state !== STATE.DEAD) s._useBaked = true; });
      s.anim = anim;
    }
    s._px = s._pz = null;          // strafe split: previous-position cache
    // a green indicator above friendly soldiers (readable in a crowd)
    const mark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.13),
      new THREE.MeshBasicMaterial({ color: 0x59c46a, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    mark.position.y = 2.15;
    body.add(mark);
    this._updateChip();
    return s;
  }

  /** fill the zone's military posts with patrolling soldiers */
  async spawnZoneSquad(zoneId) {
    const posts = POSTS[zoneId] || [];
    for (const p of posts) await this.spawn(p.spot[0], p.spot[1], { post: p });
  }

  reset() {
    for (const s of this.soldiers) this.scene.remove(s.body);
    this.soldiers.length = 0;
    this.cmd = 'hold';
    this._updateChip();
  }

  /** redeploy: revive the fallen and top everyone up */
  healAll() {
    for (const s of this.soldiers) {
      if (s.state === STATE.DEAD) {
        s.state = s.assigned ? STATE.FOLLOW : STATE.PATROL;
        s.deadT = 0;
        s.body.position.y = 0; standUp(s); s._deadProc = false;
        if (s.anim && s.anim.ok) { s._useBaked = true; s.anim.reset(); restoreWeapon(s.body); }   // drop the death clamp, stand back up
        else s.body.userData.rig?.setDown(false);
        s.body.userData.rig?.setDown(false);
      }
      s.hp = s.maxHp;
    }
    this._updateChip();
  }

  /* --------------------------------------------------------- interaction */
  /** unassigned, alive soldier within USE range of the player */
  recruitAvail() {
    const p = this._playerPos();
    for (const s of this.soldiers) {
      if (s.state === STATE.DEAD || s.assigned) continue;
      if (s.pos.distanceTo(p) < 2.6) return s;
    }
    return null;
  }

  doRecruit() {
    const s = this.recruitAvail();
    if (!s) return false;
    s.assigned = true;
    s.state = this.cmd === 'follow' ? STATE.FOLLOW : STATE.HOLD;
    s.spot = s.state === STATE.HOLD ? s.pos.clone() : null;
    this.audio.pickupBlip?.();
    this.game.hud?.notify?.('SOLDIER ASSIGNED — G TO CHANGE ORDERS');
    this._updateChip();
    return true;
  }

  assignedCount() {
    return this.soldiers.filter((s) => s.assigned && s.state !== STATE.DEAD).length;
  }

  _playerPos() {
    const g = this.game;
    const drv = (g.mode === 'drive' && (g.driveVeh || g.truck)) || null;
    return drv ? drv.pos : g.playerPos;
  }

  /** soldier took a hit: react to the attacker, run for cover when badly hurt */
  damage(s, amount, src) {
    if (!s || s.state === STATE.DEAD) return;
    s.hp -= amount;
    s.hurtT = 0.5;
    if (src && s.hp > 0) this.duck(s, { x: src.x - s.pos.x, z: src.z - s.pos.z });
    if (s._useBaked && s.anim) s.anim.hurt(false);   // flinch (never interrupts shoot/reload/death)
    if (s.hp > 0 && Math.random() < 0.35 && performance.now() - (s._hurtV || 0) > 1500) {
      s._hurtV = performance.now();
      const pp = this.game.playerPos; this.audio.soldierHurt?.(pp ? Math.hypot(pp.x - s.pos.x, pp.z - s.pos.z) : 0, panTo(this.game, s.pos.x, s.pos.z));
    }
    if (src && s.state !== STATE.COVER) s.threat = src.clone ? src.clone() : new V(src.x, 0, src.z);
    if (s.hp <= 0) {
      s.hp = 0;
      s.state = STATE.DEAD;
      s.assigned = false;
      { const pp = this.game.playerPos; this.audio.soldierDeath?.(pp ? Math.hypot(pp.x - s.pos.x, pp.z - s.pos.z) : 0, panTo(this.game, s.pos.x, s.pos.z)); }
      let fell = false;
      if (s._useBaked && s.anim) fell = !!s.anim.die();   // baked fall + clamp, the pose stays
      if (fell) freezeWeapon(s.body);   // gun rides the hand through the fall — no floating rifle above the corpse
      if (!fell) { s._useBaked = false; s._deadProc = true; s.body.userData.rig?.setDown(true); }   // procedural fall owns the corpse
      this.game.hud?.notify?.('SOLDIER DOWN');
      this._updateChip();
    } else if (s.hp < s.maxHp * 0.4 && s.threat) {
      s.state = STATE.COVER;
      s.coverT = 5;
    }
  }

  /* ------------------------------------------------- reload + mag drop */
  /** start the baked reload; the spent magazine drops out of the support hand mid-clip */
  reloadNow(s) {
    s.mag = 12; s.reloadT = 2.3; s.magFx = 0.45;
    s.anim?.reload();
  }

  _handBone(s) {
    if (s._handL !== undefined) return s._handL;
    let found = null;
    s.body.traverse((o) => { if (!found && o.isBone && /(left.?hand|hand.?l\b|hand_l|l.?hand)$/i.test(o.name.replace(/[:.]/g, '_'))) found = o; });
    return (s._handL = found);
  }

  _dropMag(s) {
    if (!this._mags) {
      this._mags = [];
      const g = new THREE.BoxGeometry(0.045, 0.17, 0.085);
      const m = new THREE.MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.55, metalness: 0.6 });
      for (let i = 0; i < 14; i++) {
        const mesh = new THREE.Mesh(g, m); mesh.visible = false; mesh.castShadow = false;
        this.scene.add(mesh);
        this._mags.push({ mesh, v: new V(), life: 0, spin: new V() });
      }
    }
    const f = this._mags.find((q) => q.life <= 0) || this._mags[0];
    const h = this._handBone(s);
    if (h) h.getWorldPosition(f.mesh.position);
    else f.mesh.position.set(s.pos.x + Math.sin(s.yaw) * 0.3, 1.0, s.pos.z + Math.cos(s.yaw) * 0.3);
    f.v.set((Math.random() - 0.5) * 0.7, 0.4, (Math.random() - 0.5) * 0.7);
    f.spin.set((Math.random() - 0.5) * 9, 0, (Math.random() - 0.5) * 9);
    f.mesh.rotation.set(0, s.yaw, 0);
    f.life = 5; f.mesh.visible = true; f.mesh.material.opacity = 1;
    this.game.audio?.magDrop?.();
  }

  _tickMags(dt) {
    if (!this._mags) return;
    for (const f of this._mags) {
      if (f.life <= 0) continue;
      f.life -= dt;
      f.v.y -= 9.8 * dt;
      f.mesh.position.addScaledVector(f.v, dt);
      f.mesh.rotation.x += f.spin.x * dt; f.mesh.rotation.z += f.spin.z * dt;
      if (f.mesh.position.y < 0.06) {                       // hit the ground: one bounce, then rest
        f.mesh.position.y = 0.06;
        if (Math.abs(f.v.y) > 1.2) { f.v.y *= -0.3; f.v.x *= 0.5; f.v.z *= 0.5; f.spin.multiplyScalar(0.4); }
        else { f.v.set(0, 0, 0); f.spin.set(0, 0, 0); f.mesh.rotation.x = Math.PI / 2; }
      }
      if (f.life <= 0) f.mesh.visible = false;
    }
  }

  /* -------------------------------------------------------- vault / climb */
  /** a low prop (sandbags, barricade, log) dead ahead while walking: mantle over it */
  _tryVault(s) {
    if (s.vault || s.vaultCd > 0 || !s.anim?.has('climb')) return false;
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
    for (const o of this.game.obstacles) {
      if (!o.low || o.rect) continue;
      const dx = o.x - s.pos.x, dz = o.z - s.pos.z, d = Math.hypot(dx, dz);
      if (d > o.r + 0.85 || d < 0.01) continue;
      if ((dx * fx + dz * fz) / d < 0.7) continue;            // must be straight ahead
      const dist = o.r * 2 + 1.0;                              // land on the far side
      const tx = s.pos.x + (dx / d) * (d + o.r + 0.55), tz = s.pos.z + (dz / d) * (d + o.r + 0.55);
      if (!isWalkable(tx, tz) || insideRect(this.game.obstacles, tx, tz, 0.5)) continue;
      s.vault = { t: 0, dur: 0.95, fx: s.pos.x, fz: s.pos.z, tx, tz };
      s.vaultCd = 2.5;
      s.anim.climb(0.63 / 0.95);
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------ duck / dodge */
  /** a round just passed close: squat and sidestep out of the line of fire */
  duck(s, dir) {
    if (!s || s.state === STATE.DEAD || s.duckCd > 0) return false;
    s.duckT = 0.9 + Math.random() * 0.5;
    s.duckCd = 2.2;
    const side = dir ? Math.sign(dir.x * Math.cos(s.yaw) - dir.z * Math.sin(s.yaw)) || 1 : 1;
    s.duckSide = Math.random() < 0.25 ? -side : side;
    return true;
  }

  /* --------------------------------------------------------------- AI */
  /** cheap line-of-sight: segment vs obstacle circles (nearest 24) */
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

  /** nearest zombie, hostile robot or enemy soldier worth shooting (range + LOS), staggered */
  _findTarget(s) {
    let best = null, bd = 48, robot = false, hostile = false;
    const chest = this._v.set(s.pos.x, 1.4, s.pos.z);
    for (const z of this.game.zombieTargets()) {
      const d = Math.hypot(z.pos.x - s.pos.x, z.pos.z - s.pos.z);
      if (d < bd) { best = z; bd = d; robot = false; hostile = false; }
    }
    for (const r of this.game.robotTargets?.() || []) {
      const d = Math.hypot(r.pos.x - s.pos.x, r.pos.z - s.pos.z);
      if (d < bd) { best = r; bd = d; robot = true; hostile = false; }
    }
    // enemy squads (SOLDIER COMBAT): the patrol fights back against them
    for (const h of this.game.hostileTargets?.() || []) {
      const d = Math.hypot(h.pos.x - s.pos.x, h.pos.z - s.pos.z);
      if (d < bd) { best = h; bd = d; robot = false; hostile = true; }
    }
    if (best) {
      const zp = this._v2.set(best.pos.x, 1.0, best.pos.z);
      if (this._losBlocked(chest, zp)) return null;
    }
    s.targetIsRobot = robot;
    s.targetIsHostile = hostile;
    return best;
  }

  /**
   * World position of the barrel tip of the gun this soldier is actually holding (null until his rig is ready).
   * The rifle's body is its longest mesh; its long axis (in the mesh's own space) has the stock at one end and the
   * muzzle at the other, and the muzzle is the end that sits farther from the soldier's body.
   */
  _gunMuzzle(s, out) {
    const gun = s.body?.userData?.gunInfo?.gun;
    if (!gun) return null;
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
    if (!body) return null;
    const bb = body.mesh.geometry.boundingBox;
    const a = (this._ma ||= new V()).copy(bb.min), b = (this._mb ||= new V()).copy(bb.max);
    const ca = bb.getCenter(this._mc ||= new V());
    const A = body.axis === 0 ? 'x' : body.axis === 1 ? 'y' : 'z';
    a.copy(ca); a[A] = bb.min[A]; b.copy(ca); b[A] = bb.max[A];
    a.applyMatrix4(body.mesh.matrixWorld); b.applyMatrix4(body.mesh.matrixWorld);
    const da = Math.hypot(a.x - s.pos.x, a.z - s.pos.z), db = Math.hypot(b.x - s.pos.x, b.z - s.pos.z);
    return out.copy(da > db ? a : b);
  }

  _shoot(s, z, dt) {
    const muzzle = this._gunMuzzle(s, this._v)
      || this._v.set(s.pos.x + Math.sin(s.yaw) * 0.35, 1.42, s.pos.z + Math.cos(s.yaw) * 0.35);
    const aim = this._v2.set(z.pos.x, s.targetIsHostile ? 1.1 : 1.0, z.pos.z);
    s._fireT = performance.now();
    // allies are NPCs: their shots attenuate with range to the player and pan
    if (this.audio.gunshotAt) this.audio.gunshotAt(Math.hypot(s.pos.x - this.game.playerPos.x, s.pos.z - this.game.playerPos.z), panTo(this.game, s.pos.x, s.pos.z));
    else this.audio.gunshot?.();
    // the round is a REAL ray (Ballistics): walls, cars and sandbags stop it,
    // the tracer ends where the round dies, capsules catch it in the clear
    const B = this.game.ballistics;
    if (B) {
      const isZ = !s.targetIsHostile && !s.targetIsRobot;
      const sc = isZ ? (z.holder?.scale.y || 1) : 1;
      const capsule = s.targetIsHostile
        ? { pos: z.pos, footY: z.footY ?? (z.pos.y || 0), scale: 1 }
        : isZ ? { pos: z.pos, footY: z.footY ?? (z.pos.y - 1.0), scale: sc,
                  torso: 0.62 * sc, head: 0.3 * sc }
        : { pos: z.pos, footY: z.footY ?? 0, scale: z.boss ? 1.42 : 1,     // robots: same spheres as the weapon
            torso: 0.6 * (z.boss ? 1.42 : 1), head: 0.3 * (z.boss ? 1.42 : 1) };
      const res = B.shot(muzzle, aim, 0.04, capsule);
      this._tracer(muzzle, res.end);
      if (res.kind === 'hit') {
        const at = { x: res.end.x, y: res.end.y, z: res.end.z };
        if (s.targetIsHostile) this.game.hitHostile(z, 20, at);
        else if (s.targetIsRobot) this.game.robotHit(z, 20, at);
        else this.game.zombieDamage(z, 24, at);
      } else {
        this.game.zombieMgr?.alert(s.pos);   // gunfire draws attention
        this.game.hostiles?.alert?.(s.pos, 30);
      }
      return;
    }
    // legacy fallback (ballistics not constructed yet — first frames only)
    const dir = aim.clone().sub(muzzle);
    const dist = dir.length();
    dir.normalize();
    // slight spread so soldiers are not laser turrets
    dir.x += (Math.random() - 0.5) * 0.04;
    dir.z += (Math.random() - 0.5) * 0.04;
    dir.normalize();
    this._tracer(muzzle, muzzle.clone().addScaledVector(dir, Math.min(dist, 40)));
    // hitscan: nearest target along the ray within 1.05 m
    let hit = null, bestT = 42, hitHostile = false;
    for (const q of this.game.zombieTargets()) {
      const vx = q.pos.x - muzzle.x, vz = q.pos.z - muzzle.z;
      const t = vx * dir.x + vz * dir.z;
      if (t <= 0.4 || t >= bestT) continue;
      const perp = Math.hypot(vx - dir.x * t, vz - dir.z * t);
      if (perp < 1.0) { hit = q; bestT = t; hitHostile = false; }
    }
    for (const q of this.game.hostileTargets?.() || []) {
      const vx = q.pos.x - muzzle.x, vz = q.pos.z - muzzle.z;
      const t = vx * dir.x + vz * dir.z;
      if (t <= 0.4 || t >= bestT) continue;
      const perp = Math.hypot(vx - dir.x * t, vz - dir.z * t);
      if (perp < 0.9) { hit = q; bestT = t; hitHostile = true; }
    }
    if (hit) {
      const at = new V(muzzle.x + dir.x * bestT, 1.1, muzzle.z + dir.z * bestT);
      if (hitHostile) this.game.hitHostile(hit, 20, at);
      else if (s.targetIsRobot) this.game.robotHit(hit, 20, at);
      else this.game.zombieDamage(hit, 24, at);
    } else {
      this.game.zombieMgr?.alert(s.pos);   // gunfire draws attention
      this.game.hostiles?.alert?.(s.pos, 30);
    }
  }

  _tracer(a, b) {
    if (this.game.muzzleFx) { const d = (this._fxd ||= new V()).copy(b).sub(a); if (d.lengthSq() > 0.01) this.game.muzzleFx.fire(a, d, 1); }
    const t = this.tracers.find((x) => x.life <= 0) || this.tracers[0];
    const len = a.distanceTo(b);
    if (len < 0.3) return;              // degenerate shot: skip (avoids NaN quaternion)
    t.m.position.copy(a).add(b).multiplyScalar(0.5);
    t.m.scale.set(len, 1, 1);
    t.m.quaternion.setFromUnitVectors(new V(1, 0, 0), b.clone().sub(a).normalize());
    t.m.visible = true;
    t.m.material.opacity = 0.85;
    t.life = 0.07;
  }

  /**
   * walk towards tx/tz; returns true when it moved. runs when far.
   * Bodies buried in a wall (bad cover pick, mission spawn) switch to
   * escape mode: they walk straight out and let collideBody slide them
   * through the nearest face instead of freezing forever.
   */
  _step(s, tx, tz, speed, dt) {
    return walkStep(this, s, tx, tz, speed, dt, 0.42);
  }

  /**
   * Phase 3 squad formation — the caller's wedge slot, measured from the
   * player's FACING (controls.yaw): +deg = his right, -deg = his left,
   * 180° = directly ahead of his view. Stable ordering (array order),
   * blocked slots mirror once before the caller falls back to closing in.
   * Returns {x,z} or null when no standable slot exists.
   */
  _followSlot(s) {
    const p = this._playerPos();
    const cy = this.game.controls?.yaw ?? 0;
    const mates = this.soldiers.filter((q) => q.state === STATE.FOLLOW && q.assigned && !q.stowed);
    const k = mates.indexOf(s);
    if (k < 0) return null;
    // wedge layout: two flankers, rear centre, wide pair, then the outer ring
    const SLOTS = [[24, 2.1], [-24, 2.1], [0, 3.3], [42, 3.5], [-42, 3.5], [64, 4.6], [-64, 4.6], [180, 4.2]];
    const [deg, r] = SLOTS[k % SLOTS.length];
    const a = (deg * Math.PI) / 180;
    const bx = Math.sin(cy), bz = Math.cos(cy);   // behind the player (the camera looks forward)
    const at = (ang) => ({
      x: p.x + (bx * Math.cos(ang) + bz * Math.sin(ang)) * r,
      z: p.z + (-bx * Math.sin(ang) + bz * Math.cos(ang)) * r,
    });
    const t = at(a);
    if (isWalkable(t.x, t.z) && !insideRect(this.game.obstacles, t.x, t.z, 0.6)) return t;
    const m = at(-a);                              // mirror: other side of the wedge
    if (isWalkable(m.x, m.z) && !insideRect(this.game.obstacles, m.x, m.z, 0.6)) return m;
    return null;
  }

  update(dt) {
    if (!this.soldiers.length) return;
    const p = this._playerPos();
    let chipDirty = false;

    // tracers
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        t.m.material.opacity = Math.max(0, t.life / 0.07) * 0.85;
        if (t.life <= 0) t.m.visible = false;
      }
    }

    for (let i = 0; i < this.soldiers.length; i++) {
      const s = this.soldiers[i];
      const rig = s.body.userData.rig;
      const distP = Math.hypot(s.pos.x - p.x, s.pos.z - p.z);

      if (s.stowed) continue;   // riding in the player's vehicle

      // far soldiers tick at half rate (perf)
      const far = distP > 60;
      s.scanCd -= far ? dt * 0.5 : dt;

      if (s.state === STATE.DEAD) {
        s.deadT += dt;
        const sinkA = Math.min(0.25, Math.max(0, (s.deadT - 3) * 0.12));   // slowly sink after 3 s
        if (s._useBaked && s.anim && !s._deadProc) { s.body.position.y = -sinkA; s.anim.update(far ? dt * 0.5 : dt); }   // death clip finishes + clamps
        else { layDown(s, dt, sinkA); rig?.update(far ? dt * 0.5 : dt, 0, 0); }
        continue;
      }

      // ---- melee pressure: zombies gnawing on the soldier
      s.meleeCd -= dt;
      if (s.meleeCd <= 0) {
        s.meleeCd = 0.9;
        let attacker = null;
        for (const z of this.game.zombieTargets()) {
          if (Math.hypot(z.pos.x - s.pos.x, z.pos.z - s.pos.z) < 1.7) { attacker = z; break; }
        }
        if (attacker) {
          this.damage(s, 9, attacker.pos);
          if (s.state === STATE.DEAD) { chipDirty = true; continue; }
        }
      }
      s.hurtT = Math.max(0, s.hurtT - dt);
      s.reloadT = Math.max(0, s.reloadT - dt);
      s.vaultCd = Math.max(0, s.vaultCd - dt);
      s.duckT = Math.max(0, s.duckT - dt);
      s.duckCd = Math.max(0, s.duckCd - dt);
      if (s.magFx > 0) { s.magFx -= dt; if (s.magFx <= 0) this._dropMag(s); }

      // ---- target scan (staggered)
      if (s.scanCd <= 0) {
        s.scanCd = 0.35 + Math.random() * 0.15;
        s.target = this._findTarget(s);
      }

      // ---- shooting while a target is live (any state except DEAD)
      s.shotCd -= dt;
      if (s.target && s.shotCd <= 0 && distP < 70 && s.reloadT <= 0) {
        const ty = Math.atan2(s.target.pos.x - s.pos.x, s.target.pos.z - s.pos.z);
        let dy = ty - s.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const facing = Math.abs(dy) <= 0.3;
        if (!facing) {                       // not facing the target yet: turn first, then fire
          s.yaw += dy * 0.6;
          s.shotCd = 0.07;
        } else {
        s.shotCd = 0.55 + Math.random() * 0.25;
        s.yaw += dy * 0.55;
        if (s._useBaked && s.anim) {
          s.mag -= 1;
          if (s.mag <= 0) this.reloadNow(s);   // dry: eject the spent mag, seat a fresh one
          else if (s.gSpeed < 0.35) s.anim.shoot();   // fire from the aimed stance
        }
        this._shoot(s, s.target, dt);
        }
      }

      // ---- movement by state (a reloading soldier plants his feet)
      if (s.vault) {                 // mid-vault: carry the body over the prop (hop arc), ignore walking AI
        const v = s.vault; v.t += dt;
        const k = Math.min(1, v.t / v.dur), e = k * k * (3 - 2 * k);
        s.pos.x = v.fx + (v.tx - v.fx) * e; s.pos.z = v.fz + (v.tz - v.fz) * e;
        s.body.position.set(s.pos.x, Math.sin(Math.PI * k) * 0.28, s.pos.z);
        s.body.rotation.y = s.yaw + Math.PI;
        s.anim.update(dt); s.body.userData.aimArms?.(s.anim.armIKW);
        if (k >= 1) { s.vault = null; s.anim._finT = 0; s.anim._loco = ''; }
        continue;
      }
      const reloc = s._useBaked && s.reloadT > 0;
      let moved = false, speed = 2.7;
      const ducking = s._useBaked && s.duckT > 0 && !reloc;
      if (ducking) {   // crouched sidestep across the line of fire
        const sx = Math.cos(s.yaw) * s.duckSide, sz = -Math.sin(s.yaw) * s.duckSide;
        const nx = s.pos.x + sx * 1.5 * dt, nz = s.pos.z + sz * 1.5 * dt;
        if (isWalkable(nx, nz) && !insideRect(this.game.obstacles, nx, nz, 0.5)) { s.pos.x = nx; s.pos.z = nz; moved = true; speed = 1.5; }
      }
      if (s.state === STATE.PATROL && s.loop) {
        const w = s.loop[s.li];
        if (!reloc && this._step(s, w.x, w.z, 2.2, dt)) { moved = true; speed = 2.2; }
        else if (Math.hypot(s.pos.x - w.x, s.pos.z - w.z) < 0.7) {
          s.li = (s.li + 1) % s.loop.length;
        }
      } else if (s.state === STATE.FOLLOW) {
        const d = distP;
        // Phase 3 formation: every follower owns a wedge slot behind the
        // player (flankers, rear centre, wide pair) — nobody walks onto his
        // feet, nobody stands in someone else's spot.
        const slot = this._followSlot(s);
        if (slot && Math.hypot(slot.x - s.pos.x, slot.z - s.pos.z) > 1.1 && !reloc) {
          speed = d > 12 ? 6.6 : d > 5 ? 4.4 : 3.0;
          moved = this._step(s, slot.x, slot.z, speed, dt);
        } else if (slot === null && d > 2.4 && !reloc) {
          // slot unreachable (blocked both sides): close on the player
          speed = d > 9 ? 6.6 : 3.4;
          moved = this._step(s, p.x, p.z, speed, dt);
        }
      } else if (s.state === STATE.REGROUP) {
        if (distP > 2.2 && !reloc) { moved = this._step(s, s.spot?.x ?? p.x, s.spot?.z ?? p.z, 6.4, dt); }
        else { s.state = STATE.HOLD; chipDirty = true; }
      } else if (s.state === STATE.HOLD) {
        if (s.spot) {
          const d = Math.hypot(s.pos.x - s.spot.x, s.pos.z - s.spot.z);
          if (d > 0.5 && !reloc) moved = this._step(s, s.spot.x, s.spot.z, 4.6, dt);
        }
      } else if (s.state === STATE.COVER) {
        s.coverT -= dt;
        if (!s.coverSpot && s.threat) {
          // hop behind the nearest obstacle circle away from the threat
          let best = null, bq = Infinity;
          for (const o of this.game.obstacles) {
            if (o.rect || o.r > 3.4) continue;
            const away = (o.x - s.threat.x) * (o.x - s.pos.x) + (o.z - s.threat.z) * (o.z - s.pos.z);
            if (away <= 0) continue;
            const d = Math.hypot(o.x - s.pos.x, o.z - s.pos.z);
            if (d < 14 && d < bq) { bq = d; best = o; }
          }
          if (best) {
            const dx = best.x - s.threat.x, dz = best.z - s.threat.z;
            const l = Math.hypot(dx, dz) || 1;
            const cxx = best.x + (dx / l) * (best.r + 0.7), czz = best.z + (dz / l) * (best.r + 0.7);
            // only take cover spots that are actually standable
            if (isWalkable(cxx, czz) && !insideRect(this.game.obstacles, cxx, czz, 0.6)) {
              s.coverSpot = new V(cxx, 0, czz);
            } else s.coverSpot = null;
          } else s.coverSpot = null;
        }
        if (s.coverSpot && !reloc) {
          moved = this._step(s, s.coverSpot.x, s.coverSpot.z, 5.4, dt) || moved;
        }
        if (s.coverT <= 0 || !s.threat) {
          s.coverT = 0; s.coverSpot = null; s.threat = null;
          s.state = s.assigned ? STATE.FOLLOW : STATE.PATROL;
          chipDirty = true;
        }
      }

      if (moved && s._useBaked && !ducking) this._tryVault(s);
      // ---- write transform + animation
      s.body.position.set(s.pos.x, 0, s.pos.z);
      s.body.rotation.y = s.yaw + Math.PI;   // rig faces -Z; yaw is +Z-forward
      if (s._useBaked && s.anim) {
        s.anim.update(far ? dt * 0.5 : dt);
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
          if (g < 0.35 && s.target && distP < 45 && s.reloadT <= 0 && !ducking) {
            // standing with a live target: hold the rifle up and keep the
            // muzzle tracking him (play() is a no-op when already aiming)
            s.anim.play('aim', { fade: 0.16 });
            const ty = Math.atan2(s.target.pos.x - s.pos.x, s.target.pos.z - s.pos.z);
            let dy = ty - s.yaw;
            dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            s.yaw += dy * Math.min(1, 6 * dt);
            s.body.rotation.y = s.yaw + Math.PI;
          } else {
            s.anim.locomotion(g, {
              crouch: ducking || (s.state === STATE.COVER && g < 2.5),
              walkTop: 2.4, runTop: 5.6, vf, vr
            });
          }
        }
        // the clips animate the whole body but the gun is parented to the
        // holder: re-seat both hands on the rifle after every frame — unless
        // an arms-owning one-shot (reload / hit / death) is driving them
        s.body.userData.aimArms?.(s.anim.armIKW);
      } else {
        rig?.update(far ? dt * 0.5 : dt, 0, moved ? (speed > 5 ? 6.8 : 3.2) : 0, speed > 5);
      }
      s.gSpeed = moved ? speed : 0;
    }

    // ---- Phase 3 squad spacing: two bodies never share one spot, and a
    // follower never parks ON the player. Cheap O(n²) with the squad cap at 6.
    if (this.soldiers.length > 1) {
      const alive = this.soldiers.filter((q) => q.state !== STATE.DEAD && !q.vault && !q.stowed);
      for (let i = 0; i < alive.length; i++) {
        for (let j = i + 1; j < alive.length; j++) {
          const a = alive[i], b = alive[j];
          const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
          const d = Math.hypot(dx, dz);
          if (d > 1.1 || d < 1e-4) continue;
          const push = (1.1 - d) * 0.5, ux = dx / d, uz = dz / d;
          const ax = a.pos.x - ux * push, az = a.pos.z - uz * push;
          const bx2 = b.pos.x + ux * push, bz2 = b.pos.z + uz * push;
          if (isWalkable(ax, az) && !insideRect(this.game.obstacles, ax, az, 0.5)) { a.pos.x = ax; a.pos.z = az; }
          if (isWalkable(bx2, bz2) && !insideRect(this.game.obstacles, bx2, bz2, 0.5)) { b.pos.x = bx2; b.pos.z = bz2; }
        }
      }
      for (const q of alive) {
        if (q.state !== STATE.FOLLOW) continue;
        const dx = q.pos.x - p.x, dz = q.pos.z - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.15 && d > 1e-4) {
          const nx = p.x + (dx / d) * 1.15, nz = p.z + (dz / d) * 1.15;
          if (isWalkable(nx, nz) && !insideRect(this.game.obstacles, nx, nz, 0.5)) { q.pos.x = nx; q.pos.z = nz; }
        }
      }
    }

    this._tickMags(dt);
    if (chipDirty) this._updateChip();
    else if ((this._rowT = (this._rowT || 0) - dt) <= 0) { this._rowT = 0.25; this._updateRows(); }   // live health bars
  }
}
