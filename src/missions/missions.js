/**
 * Campaign framework (Phase 2): data-driven missions, objective banners,
 * world marker beacons and a follower NPC. New missions = new entries in
 * MISSIONS — no game rewrite. Phase 5/6 upgrades swap the stand-in survivor
 * for a real GLB and put the rescue INSIDE a building.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';

/* ------------------------------------------------------------- data */
export const MISSIONS = [
  {
    id: 'm01',
    name: 'THE RESCUE OPERATION',
    brief: 'A rescue team went dark in the residential district. A military distress call is still repeating on the hour. Find the house, clear the guards, bring the survivor back to the safe zone.',
    reward: 150,
    objectives: [
      { id: 'reach',   type: 'goto',   text: 'REACH THE RESCUE HOUSE',              pos: [30, -30], radius: 8,   enter: ['objective', 'NEW OBJECTIVE: REACH THE RESCUE LOCATION'] },
      { id: 'clear',   type: 'kill',   text: 'ELIMINATE THE HOUSE GUARDS',          count: 4,                    enter: ['warning',   'WARNING: ZOMBIE ACTIVITY DETECTED'] },
      { id: 'rescue',  type: 'goto',   text: 'RESCUE THE SURVIVOR',                 pos: [30, -30], radius: 3.6, enter: ['objective', 'HOSTAGE LOCATION IDENTIFIED'] },
      { id: 'extract', type: 'escort', text: 'ESCORT THE SURVIVOR TO EXTRACTION',   pos: [0, -4],   radius: 8,   enter: ['success',   'EXTRACTION POINT UNLOCKED'] }
    ]
  },
  {
    id: 'm02',
    name: 'SUPPLY RUN',
    brief: 'Reach the military depot, pull ammo and medical supplies, survive the ambush on the way back.',
    reward: 200,
    startGuards: false, survivor: false,
    objectives: [
      { id: 'reach',   type: 'goto',    text: 'REACH THE MILITARY DEPOT',           pos: [-58, 8],  radius: 9,   enter: ['objective', 'NEW OBJECTIVE: REACH THE MILITARY DEPOT'] },
      { id: 'collect', type: 'collect', text: 'RECOVER THE SUPPLY CRATES',          pos: [-58, 8],  count: 3,    enter: ['objective', 'SUPPLIES MARKED — GRAB THE CRATES'] },
      { id: 'ambush',  type: 'kill',    text: 'SURVIVE THE AMBUSH',                 pos: [-58, 8],  count: 5, spawn: 5, enter: ['warning', 'WARNING: AMBUSH — HOSTILES INBOUND'] },
      { id: 'return',  type: 'goto',    text: 'HAUL THE SUPPLIES TO THE SAFE ZONE', pos: [0, -4],   radius: 8,   enter: ['success', 'SUPPLIES SECURED — RETURN TO EXTRACTION'] }
    ]
  },
  {
    id: 'm03',
    name: 'THE LOST SQUAD',
    brief: 'Check the last known position of the lost squad. Investigate the abandoned vehicles and extract any survivors.',
    reward: 250,
    startGuards: false, survivor: true,
    objectives: [
      { id: 'reach',   type: 'goto',    text: 'REACH THE SQUADS LAST KNOWN POSITION', pos: [-63, -14], radius: 9,  enter: ['objective', 'NEW OBJECTIVE: FIND THE LOST SQUAD'] },
      { id: 'clear',   type: 'kill',    text: 'CLEAR THE INFECTED SCAVENGERS',        pos: [-63, -14], count: 4, spawn: 4, enter: ['warning', 'WARNING: INFECTED SCAVENGERS'] },
      { id: 'gear',    type: 'collect', text: 'RECOVER THE SQUADS GEAR',             pos: [-63, -14], count: 2, spots: [[2.4, 1.4], [-2.2, -1.8]], enter: ['objective', 'SQUAD CACHE MARKED — GRAB THE GEAR'] },
      { id: 'extract', type: 'escort',  text: 'ESCORT THE SURVIVOR TO EXTRACTION',   pos: [0, -4],    radius: 8, survivorAt: [-61.5, -12.5], enter: ['success', 'SURVIVOR FOUND — GET TO EXTRACTION'] }
    ]
  },
  {
    id: 'm04',
    name: 'NIGHTFALL',
    brief: 'Restore power to the industrial facility under heavy infestation, then get out before the horde closes in.',
    reward: 300,
    startGuards: false, survivor: false,
    objectives: [
      { id: 'reach',  type: 'goto', text: 'REACH THE DOCKS SWITCHYARD',                pos: [-57, -66], radius: 9,  enter: ['objective', 'NEW OBJECTIVE: REACH THE DOCKS SWITCHYARD'] },
      { id: 'purge',  type: 'kill', text: 'PURGE THE INFESTATION',                     pos: [-57, -66], count: 6, spawn: 6, enter: ['warning', 'WARNING: HEAVY INFESTATION'] },
      { id: 'power',  type: 'hold', text: 'RESTORE THE POWER — STAY IN THE YARD',   pos: [-57, -66], radius: 6, time: 12, enter: ['objective', 'HOLD THE SWITCHYARD — RESTORING POWER'] },
      { id: 'escape', type: 'goto', text: 'GET OUT BEFORE THE HORDE CLOSES IN',        pos: [0, -4],    radius: 8, spawn: 8, enter: ['warning', 'POWER RESTORED — THE HORDE IS COMING'] }
    ]
  }
];

const LS = 'wz_menu_v1';
const loadLS = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };

/* ------------------------------------------------------------ manager */
export class Missions {
  constructor({ scene, game, hud, zombieMgr, camera, nav, audio, onDone }) {
    this.scene = scene;
    this.game = game;
    this.hud = hud;
    this.zombies = zombieMgr;
    this.camera = camera;
    this.nav = nav;
    this.onDone = onDone;
    this.active = null;        // mission def
    this.idx = -1;             // objective index
    this.kills = 0;            // kills since current kill-objective started
    this.done = new Set(loadLS().missionsDone || []);
    this.survivor = null;
    this._v = new THREE.Vector3();

    this.collected = 0;
    this.holdT = 0;
    this._buildBeacon();
    this._buildSurvivor();
    this._buildCrates();
  }

  /* --- reusable beacon: light column + ground ring, moved per objective --- */
  _buildBeacon() {
    const col = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 0.9, 30, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x39d6c8, transparent: true, opacity: 0.16,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    col.position.y = 15;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 3.1, 28),
      new THREE.MeshBasicMaterial({ color: 0x39d6c8, transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    this.beacon = new THREE.Group();
    this.beacon.add(col, ring);
    this.beaconCol = col; this.beaconRing = ring;
    this.beacon.visible = false;
    this.scene.add(this.beacon);
  }

  /* --- survivor NPC: recolored zombie_b rig when assets are in, capsule stand-in otherwise --- */
  _buildSurvivor() {
    const npc = this.zombies?.buildSurvivorNpc?.();
    if (npc) {
      this.survivor = npc.holder;
      this.survivorMixer = npc.mixer;
      this.survivorGlb = true;
    } else {
      this.survivorGlb = false;
      const g = new THREE.Group();
      const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.62, 4, 8), mat(0x5b6f5e));
      body.position.y = 0.85;
      const vest = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.4), mat(0x2e5d58));
      vest.position.y = 1.02;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), mat(0xc9a184));
      head.position.y = 1.55;
      g.add(body, vest, head);
      g.traverse((n) => { if (n.isMesh) { n.castShadow = true; } });
      this.survivor = g;
    }
    this.survivorPos = new THREE.Vector3();
    this.survivor.visible = false;
    this.scene.add(this.survivor);
  }

  /* ------------------------------------------------------------- api */
  isDone(id) { return this.done.has(id); }

  /** sequential unlock: a mission needs the previous one completed */
  isUnlocked(id) {
    const i = MISSIONS.findIndex((x) => x.id === id);
    if (i <= 0) return true;
    return this.done.has(MISSIONS[i - 1].id);
  }

  start(id) {
    const m = MISSIONS.find((x) => x.id === id);
    if (!m || m.locked || !this.isUnlocked(id)) return false;
    this.abort();
    this.active = m;
    this.idx = -1;
    this.zombies.wavesEnabled = false;
    // clear any street zombies so the mission starts clean
    for (const z of this.zombies.zombies) {
      if (z.active && z.state !== 3) { z.active = false; z.holder.visible = false; }
    }
    // house guards, placed around the rescue house (wander until spotted)
    const [hx, hz] = m.objectives[0].pos;
    this.guards = null;
    if (m.startGuards !== false) {
      this.guards = [];
      for (const [dx, dz] of [[3, 2], [-3, 2.5], [2, -3], [-2.5, -2]]) {
        const z = this.zombies.spawnAt(hx + dx, hz + dz, { state: 0, hp: CONFIG.zombies.hp * 1.1 });
        if (z) this.guards.push(z);
      }
    }
    // survivor waits at the house (rescue missions only; escort missions
    // with survivorAt reveal them later, at the pickup point)
    this.survivorPos.set(hx + 1.2, 0, hz + 1.4);
    this.survivor.position.copy(this.survivorPos);
    this.survivor.visible = m.survivor !== false && !m.objectives.some((o) => o.survivorAt);
    this.hud.banner('mission', m.name, m.brief);
    this._advance();
    return true;
  }

  abort() {
    if (!this.active) return;
    this.active = null;
    this.idx = -1;
    this.guards = null;
    this._hideCrates();
    this.survivor.visible = false;
    this.beacon.visible = false;
    this.zombies.wavesEnabled = true;
    this.hud.setObjective('');
    this.hud.setMarker(null);
  }

  onKill() {
    if (this.active && this.cur?.type === 'kill') this.kills++;
  }

  /* ------------------------------------------------------------- loop */
  update(dt) {
    if (!this.active || this.idx < 0) return;
    const m = this.active;
    const o = this.cur;
    const p = this.game.playerPos;

    this._beaconPulse(dt);

    if (o.type === 'goto' || o.type === 'escort') {
      const [tx, tz] = o.pos;
      const dist = Math.hypot(p.x - tx, p.z - tz);
      this.hud.setObjective(o.text, dist);
      this._marker(tx, o.id === 'rescue' ? 1.9 : 1.6, tz);
      if (o.type === 'goto' && dist < o.radius) { this._advance(); return; }
      if (o.type === 'escort') {
        this._followSurvivor(dt, p);
        const sd = Math.hypot(this.survivorPos.x - tx, this.survivorPos.z - tz);
        const pd = Math.hypot(p.x - tx, p.z - tz);
        if (sd < o.radius && pd < o.radius + 6) this._complete();
      }
    } else if (o.type === 'kill') {
      const alive = this.guards ? this.guards.filter((g) => g.active && g.state !== 3).length : 0;
      const left = Math.max(0, o.count - this.kills);
      this.hud.setObjective(`${o.text} — ${left} LEFT`, null);
      const [hx, hz] = o.pos || m.objectives[0].pos;
      this._marker(hx, 1.6, hz);
      if (left <= 0 || (alive === 0 && this.kills > 0)) this._advance();
    } else if (o.type === 'collect') {
      let near = null, nd = Infinity;
      for (const c of this.cratePool) {
        if (!c.userData.on) continue;
        const d = Math.hypot(p.x - c.position.x, p.z - c.position.z);
        if (d < nd) { nd = d; near = c; }
      }
      this.hud.setObjective(`${o.text} — ${this.collected}/${o.count}`, nd === Infinity ? null : nd);
      if (near) {
        if (nd < 1.7) {
          near.userData.on = false;
          near.visible = false;
          this.collected++;
          this.audio?.pickupBlip?.();
          if (this.collected >= o.count) { this._advance(); return; }
          this.hud.notify(`SUPPLY RECOVERED — ${this.collected}/${o.count}`);
        }
        this._marker(near.position.x, 1.25, near.position.z);
      }
      const spin = this.game.survived * 2.6;
      for (const c of this.cratePool) if (c.userData.on) c.userData.mark.rotation.y = spin;
    } else if (o.type === 'hold') {
      const [tx, tz] = o.pos;
      const dist = Math.hypot(p.x - tx, p.z - tz);
      // power builds while the player stays in the yard, drains when they leave
      if (dist < o.radius) this.holdT += dt;
      else this.holdT = Math.max(0, this.holdT - dt * 0.6);
      const pct = Math.min(100, Math.round((this.holdT / o.time) * 100));
      this.hud.setObjective(`${o.text} — ${pct}%`, dist);
      this._marker(tx, 1.6, tz);
      const col = pct >= 100 ? 0x59c46a : pct > 50 ? 0xe8a13a : 0x39d6c8;
      this.beaconCol.material.color.setHex(col);
      this.beaconRing.material.color.setHex(col);
      if (this.holdT >= o.time) { this.hud.notify('POWER RESTORED'); this._advance(); return; }
    }
  }

  /* supply crates: pooled military boxes with a floating pickup marker */
  _buildCrates() {
    const mat = (c) => new THREE.MeshLambertMaterial({ color: c });
    this.cratePool = [];
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.62), mat(0x4a5a3a));
      box.position.y = 0.25; box.castShadow = true;
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.08, 0.66), mat(0x31402a));
      lid.position.y = 0.52;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.02), mat(0xd8d2b8));
      plate.position.set(0, 0.28, 0.32);
      const mark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.2),
        new THREE.MeshBasicMaterial({ color: 0x39d6c8, transparent: true, opacity: 0.85,
          blending: THREE.AdditiveBlending, depthWrite: false }));
      mark.position.y = 1.15;
      g.add(box, lid, plate, mark);
      g.userData.mark = mark;
      g.visible = false;
      this.cratePool.push(g);
      this.scene.add(g);
    }
  }

  _hideCrates() {
    for (const c of this.cratePool || []) { c.visible = false; c.userData.on = false; }
    this.collected = 0;
  }

  /** ambush party: chase-mode zombies ringing the objective position;
   *  offsets shrink toward the centre when the ring lands off-map */
  _spawnParty(bx, bz, n) {
    const ring = [[12, 0], [-11, 6], [6, -11], [-7, -8], [1, 13], [-13, -3], [10, 9]];
    this.guards = [];
    for (let i = 0; i < n; i++) {
      const [dx, dz] = ring[i % ring.length];
      for (const k of [1, 0.62, 0.38]) {
        const jx = dx * k + (Math.random() - 0.5) * 2, jz = dz * k + (Math.random() * 2 - 1);
        const okSpot = k === 0.38
          || (this.nav?.isWalkable ? this.nav.isWalkable(bx + jx, bz + jz) : true);
        if (okSpot) {
          const z = this.zombies.spawnAt(bx + jx, bz + jz, { state: 1, hp: CONFIG.zombies.hp });
          if (z) this.guards.push(z);
          break;
        }
      }
    }
  }

  /* survivor follows the player, sliding along blocked axes */
  _followSurvivor(dt, p) {
    const dx = p.x - this.survivorPos.x, dz = p.z - this.survivorPos.z;
    const d = Math.hypot(dx, dz);
    if (d > 3.2 && d < 60) {
      const step = Math.min(3.6 * dt, d - 2.6);
      const nx = this.survivorPos.x + (dx / d) * step;
      const nz = this.survivorPos.z + (dz / d) * step;
      if (this.nav.isWalkable(nx, this.survivorPos.z)) this.survivorPos.x = nx;
      if (this.nav.isWalkable(this.survivorPos.x, nz)) this.survivorPos.z = nz;
      this.survivor.rotation.y = Math.atan2(dx, dz);
      if (this.survivorMixer) this.survivorMixer.update(dt);   // walk clip while moving
      this._survivorMoving = true;
    } else {
      this._survivorMoving = false;
    }
    if (this.survivorGlb) {
      this.survivor.position.set(this.survivorPos.x, 0, this.survivorPos.z);
      // green head marker pulses; walk clip freezes in place when idle
      const mark = this.survivor.children?.find((c) => c.material?.blending === THREE.AdditiveBlending);
      if (mark) mark.material.opacity = 0.65 + Math.sin(this.game.survived * 3.2) * 0.25;
      if (!this._survivorMoving && this.survivorMixer) this.survivorMixer.update(0);
    } else {
      this.survivor.position.set(this.survivorPos.x, Math.abs(Math.sin(this.game.survived * 6)) * 0.03, this.survivorPos.z);
    }
  }

  _advance() {
    const m = this.active;
    this.idx++;
    if (this.idx >= m.objectives.length) { this._complete(); return; }
    this.cur = m.objectives[this.idx];
    this.kills = 0;
    this.holdT = 0;
    this._hideCrates();
    if (this.cur.type === 'collect') {
      this.collected = 0;
      const [bx, bz] = this.cur.pos;
      const spots = this.cur.spots || [[2.2, 1.2], [-2.6, 0.4], [0.8, -2.4]];
      for (let i = 0; i < this.cur.count && i < this.cratePool.length; i++) {
        const c = this.cratePool[i];
        c.position.set(bx + spots[i][0], 0, bz + spots[i][1]);
        c.rotation.y = Math.random() * Math.PI * 2;
        c.userData.on = true;
        c.visible = true;
      }
    }
    if (this.cur.type === 'escort') {
      if (this.cur.survivorAt) {
        this.survivorPos.set(this.cur.survivorAt[0], 0, this.cur.survivorAt[1]);
        this.survivor.position.copy(this.survivorPos);
        this.survivor.visible = true;
      }
    }
    if (this.cur.spawn && (this.cur.type === 'kill' || this.cur.type === 'goto')) {
      const [bx, bz] = this.cur.pos || m.objectives[0].pos;
      this._spawnParty(bx, bz, this.cur.spawn);
    }
    const [kind, text] = this.cur.enter || ['objective', this.cur.text];
    this.hud.banner(kind, text, this.cur.text);
    const col = kind === 'warning' ? 0xe8a13a : kind === 'success' ? 0x59c46a : 0x39d6c8;
    const [tx = 0, tz = 0] = this.cur.pos || m.objectives[0].pos;
    this.beaconCol.material.color.setHex(col);
    this.beaconRing.material.color.setHex(col);
    this.beacon.position.set(tx, 0, tz);
    this.beacon.visible = true;
    // objective chip must not show the stale previous objective for a frame
    this.hud.setObjective(
      this.cur.type === 'kill' ? `${this.cur.text} — ${this.cur.count} LEFT`
      : this.cur.type === 'collect' ? `${this.cur.text} — 0/${this.cur.count}`
      : this.cur.type === 'hold' ? `${this.cur.text} — 0%`
      : this.cur.text, null);
  }

  _complete() {
    const m = this.active;
    this.hud.banner('success', 'MISSION COMPLETED', `${m.name} — +${m.reward} CREDITS`);
    this.game.supplies?.earn(m.reward);
    this.done.add(m.id);
    try {
      const s = loadLS(); s.missionsDone = [...this.done];
      localStorage.setItem(LS, JSON.stringify(s));
    } catch { /* private mode */ }
    // campaign cleared: every playable operation finished -> bonus + fanfare
    const playable = MISSIONS.filter((x) => !x.locked && x.objectives.length);
    if (playable.length > 1 && playable.every((x) => this.done.has(x.id))) {
      this.game.supplies?.earn(500);
      this.audio?.fanfare?.();
      this.hud.banner('success', 'CAMPAIGN CLEARED', 'SECTOR 7 IS SECURED — +500 BONUS CREDITS');
    }
    this.onDone?.(m.id);
    this.active = null;
    this.idx = -1;
    this._hideCrates();
    this.survivor.visible = false;
    this.beacon.visible = false;
    this.zombies.wavesEnabled = true;
    this.hud.setObjective('');
    this.hud.setMarker(null);
  }

  _marker(x, y, z) {
    this._v.set(x, y, z).project(this.camera);
    const behind = this._v.z > 1;
    this.hud.setMarker({
      x: (this._v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-this._v.y * 0.5 + 0.5) * window.innerHeight,
      behind
    });
  }

  _beaconPulse(dt) {
    const t = this.game.survived;
    this.beaconCol.material.opacity = 0.13 + Math.sin(t * 2.4) * 0.05;
    this.beaconRing.scale.setScalar(1 + Math.sin(t * 2.4) * 0.08);
  }
}
