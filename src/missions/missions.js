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
  { id: 'm02', name: 'SUPPLY RUN',     brief: 'Reach the military depot, pull ammo and medical supplies, survive the ambush on the way back.', reward: 200, locked: true, objectives: [] },
  { id: 'm03', name: 'THE LOST SQUAD', brief: 'Check the last known position of the lost squad. Investigate the abandoned vehicles and extract any survivors.', reward: 250, locked: true, objectives: [] },
  { id: 'm04', name: 'NIGHTFALL',      brief: 'Restore power to the industrial facility under heavy infestation, then get out before the horde closes in.', reward: 300, locked: true, objectives: [] }
];

const LS = 'wz_menu_v1';
const loadLS = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };

/* ------------------------------------------------------------ manager */
export class Missions {
  constructor({ scene, game, hud, zombieMgr, camera, nav, onDone }) {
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

    this._buildBeacon();
    this._buildSurvivor();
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

  /* --- stand-in survivor NPC (capsule + head + vest), Phase 6 swaps in a GLB --- */
  _buildSurvivor() {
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
    g.visible = false;
    this.survivor = g;
    this.survivorPos = new THREE.Vector3();
    this.scene.add(g);
  }

  /* ------------------------------------------------------------- api */
  isDone(id) { return this.done.has(id); }

  start(id) {
    const m = MISSIONS.find((x) => x.id === id);
    if (!m || m.locked) return false;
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
    this.guards = [];
    for (const [dx, dz] of [[3, 2], [-3, 2.5], [2, -3], [-2.5, -2]]) {
      const z = this.zombies.spawnAt(hx + dx, hz + dz, { state: 0, hp: CONFIG.zombies.hp * 1.1 });
      if (z) this.guards.push(z);
    }
    // survivor waits at the house
    this.survivorPos.set(hx + 1.2, 0, hz + 1.4);
    this.survivor.position.copy(this.survivorPos);
    this.survivor.visible = true;
    this.hud.banner('mission', m.name, m.brief);
    this._advance();
    return true;
  }

  abort() {
    if (!this.active) return;
    this.active = null;
    this.idx = -1;
    this.guards = null;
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
      const [hx, hz] = m.objectives[0].pos;
      this._marker(hx, 1.6, hz);
      if (left <= 0 || (alive === 0 && this.kills > 0)) this._advance();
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
    }
    this.survivor.position.set(this.survivorPos.x, Math.abs(Math.sin(this.game.survived * 6)) * 0.03, this.survivorPos.z);
  }

  _advance() {
    const m = this.active;
    this.idx++;
    if (this.idx >= m.objectives.length) { this._complete(); return; }
    this.cur = m.objectives[this.idx];
    this.kills = 0;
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
      this.cur.type === 'kill' ? `${this.cur.text} — ${this.cur.count} LEFT` : this.cur.text, null);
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
    this.onDone?.(m.id);
    this.active = null;
    this.idx = -1;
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
