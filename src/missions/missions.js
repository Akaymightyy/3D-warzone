/**
 * Campaign framework (Phase 2): data-driven missions, objective banners,
 * world marker beacons and a follower NPC. New missions = new entries in
 * MISSIONS — no game rewrite. Phase 5/6: the hostage is a real rigged
 * civilian GLB (nurse / doctor) hiding INSIDE the M01 safehouse — it waits
 * frightened, reacts to zombies, is freed with the USE button and then
 * follows the player out through the doors to extraction.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { zoneById } from '../world/zones.js';
import { STORY, radio, radioClear } from './story.js';

/* ------------------------------------------------------------- data */
export const MISSIONS = [
  {
    id: 'm01',
    name: 'THE RESCUE OPERATION',
    zone: 'sector-7',
    brief: 'A rescue team went dark in the residential district. A military distress call is still repeating on the hour. Find the house, clear the guards, bring the survivor back to the safe zone.',
    reward: 150,
    npc: 'male-nurse.glb',
    objectives: [
      { id: 'reach',   type: 'goto',   text: 'REACH THE RESCUE HOUSE',              pos: [30, -26], radius: 8,   enter: ['objective', 'NEW OBJECTIVE: REACH THE RESCUE LOCATION'] },
      { id: 'clear',   type: 'kill',   text: 'ELIMINATE THE HOUSE GUARDS',          count: 4,                    enter: ['warning',   'WARNING: ZOMBIE ACTIVITY DETECTED'] },
      { id: 'rescue',  type: 'goto',   text: 'RESCUE THE SURVIVOR',                 pos: [32.5, -23.2], radius: 2.9, needsUse: true, rescueSpot: [32.5, -23.2], enter: ['objective', 'HOSTAGE INSIDE THE SAFEHOUSE — FIND THEM'] },
      { id: 'extract', type: 'escort', text: 'ESCORT THE SURVIVOR TO EXTRACTION',   pos: [0, -4],   radius: 8, superSpawn: 1, enter: ['success',   'EXTRACTION POINT UNLOCKED'] }
    ]
  },
  {
    id: 'm02',
    name: 'SUPPLY RUN',
    zone: 'sector-7',
    brief: 'Reach the military depot, pull ammo and medical supplies, survive the ambush on the way back.',
    reward: 200,
    startGuards: false, survivor: false,
    objectives: [
      { id: 'reach',   type: 'goto',    text: 'REACH THE MILITARY DEPOT',           pos: [-58, 8],  radius: 9,   enter: ['objective', 'NEW OBJECTIVE: REACH THE MILITARY DEPOT'] },
      { id: 'collect', type: 'collect', text: 'RECOVER THE SUPPLY CRATES',          pos: [-58, 8],  count: 3,
        // the depot building is a solid block (x -61..-53, z -5..9): the default crate offsets put the third crate INSIDE it, unreachable.
        // These three sit on open ground in front of it (checked against the player collision list).
        spots: [[-3.5, 3.0], [-0.5, 5.5], [4.0, 5.0]],  enter: ['objective', 'SUPPLIES MARKED — GRAB THE CRATES'] },
      { id: 'ambush',  type: 'kill',    text: 'SURVIVE THE AMBUSH',                 pos: [-58, 8],  count: 5, spawn: 5, enter: ['warning', 'WARNING: AMBUSH — HOSTILES INBOUND'] },
      { id: 'return',  type: 'goto',    text: 'HAUL THE SUPPLIES TO THE SAFE ZONE', pos: [0, -4],   radius: 8,   enter: ['success', 'SUPPLIES SECURED — RETURN TO EXTRACTION'] }
    ]
  },
  {
    id: 'm03',
    name: 'THE LOST SQUAD',
    zone: 'sector-7',
    brief: 'Check the last known position of the lost squad. Investigate the abandoned vehicles and extract any survivors.',
    reward: 250,
    startGuards: false, survivor: true,
    npc: 'female-doctor-with-tablet.glb',
    objectives: [
      { id: 'reach',   type: 'goto',    text: 'REACH THE SQUADS LAST KNOWN POSITION', pos: [-63, -14], radius: 9,  enter: ['objective', 'NEW OBJECTIVE: FIND THE LOST SQUAD'] },
      { id: 'clear',   type: 'kill',    text: 'CLEAR THE INFECTED SCAVENGERS',        pos: [-63, -14], count: 4, spawn: 4, enter: ['warning', 'WARNING: INFECTED SCAVENGERS'] },
      { id: 'gear',    type: 'collect', text: 'RECOVER THE SQUADS GEAR',             pos: [-63, -14], count: 2, spots: [[2.4, 1.4], [-2.2, -1.8]], enter: ['objective', 'SQUAD CACHE MARKED — GRAB THE GEAR'] },
      { id: 'extract', type: 'escort',  text: 'ESCORT THE SURVIVOR TO EXTRACTION',   pos: [0, -4],    radius: 8, survivorAt: [-61.5, -12.5], enter: ['success', 'SURVIVOR FOUND — GET TO EXTRACTION'] }
    ]
  },
  {
    // switchyard lives at (-35,-78): the original point (-57,-66) is inside a solid building, so the 12 s hold could never be met
    id: 'm04',
    name: 'NIGHTFALL',
    zone: 'sector-7',
    brief: 'Restore power to the industrial facility under heavy infestation, then get out before the horde closes in.',
    reward: 300,
    startGuards: false, survivor: false,
    objectives: [
      { id: 'reach',  type: 'goto', text: 'REACH THE DOCKS SWITCHYARD',                pos: [-35, -78], radius: 9,  enter: ['objective', 'NEW OBJECTIVE: REACH THE DOCKS SWITCHYARD'] },
      { id: 'purge',  type: 'kill', text: 'PURGE THE INFESTATION',                     pos: [-35, -78], count: 6, spawn: 6, enter: ['warning', 'WARNING: HEAVY INFESTATION'] },
      { id: 'power',  type: 'hold', text: 'RESTORE THE POWER — STAY IN THE YARD',   pos: [-35, -78], radius: 6, time: 12, enter: ['objective', 'HOLD THE SWITCHYARD — RESTORING POWER'] },
      { id: 'escape', type: 'goto', text: 'GET OUT BEFORE THE HORDE CLOSES IN',        pos: [0, -4],    radius: 8, spawn: 8, enter: ['warning', 'POWER RESTORED — THE HORDE IS COMING'] }
    ]
  },
  {
    id: 'm05',
    name: 'GARDEN SWEEP',
    zone: 'ashford',
    brief: 'The community garden fed the neighbourhood before the outbreak. Sweep the infestation and recover the food caches before the horde finds them.',
    reward: 250,
    startGuards: false, survivor: false,
    objectives: [
      { id: 'reach',   type: 'goto',    text: 'REACH THE COMMUNITY GARDEN',           pos: [-58, 5],  radius: 9, enter: ['objective', 'NEW OBJECTIVE: REACH THE COMMUNITY GARDEN'] },
      { id: 'clear',   type: 'kill',    text: 'CLEAR THE GARDEN INFESTATION',         pos: [-58, 5],  count: 5, spawn: 5, enter: ['warning', 'WARNING: INFESTED GROUNDS'] },
      { id: 'collect', type: 'collect', text: 'RECOVER THE FOOD CACHES',              pos: [-58, 5],  count: 3, enter: ['objective', 'CACHES MARKED — GRAB THE SUPPLIES'] },
      { id: 'return',  type: 'goto',    text: 'HAUL THE CACHES TO THE ELM CHECKPOINT', pos: [0, 24],   radius: 8, spawn: 6, enter: ['warning', 'CACHES SECURED — THE HORDE IS DRAWN TO YOU'] }
    ]
  },
  {
    id: 'm06',
    name: 'HOUSE TO HOUSE',
    zone: 'ashford',
    brief: 'A distress call came from 7 ELM. A survivor is trapped inside with the dead beating on the windows. Get in, get them out, walk them to the checkpoint.',
    reward: 300,
    startGuards: false, survivor: true,
    npc: 'female-doctor-with-tablet.glb',
    objectives: [
      { id: 'reach',   type: 'goto',  text: 'REACH 7 ELM STREET HOUSE',              pos: [16.5, 16], radius: 8, enter: ['objective', 'NEW OBJECTIVE: REACH 7 ELM'] },
      { id: 'clear',   type: 'kill',  text: 'CLEAR THE HOUSE SWARM',                 pos: [16.5, 16], count: 4, spawn: 4, enter: ['warning', 'WARNING: SWARM AROUND THE HOUSE'] },
      { id: 'rescue',  type: 'goto',  text: 'RESCUE THE SURVIVOR',                   pos: [14.2, 17.6], radius: 2.9, needsUse: true, rescueSpot: [14.2, 17.6], enter: ['objective', 'SURVIVOR TRAPPED INSIDE 7 ELM — FIND THEM'] },
      { id: 'extract', type: 'escort', text: 'ESCORT THE SURVIVOR TO THE ELM CHECKPOINT', pos: [0, 24], radius: 8, superSpawn: 1, enter: ['success', 'SURVIVOR FREE — GET TO THE CHECKPOINT'] }
    ]
  },

  /* ===================== IRONCAST MILITARY EXPANSION (A–E) ===================== */
  {
    id: 'm07',
    name: 'MILITARY RESCUE',
    zone: 'ironcast',
    brief: 'An ammunition squad went dark in the west barracks during the first outbreak. Find them, recover the squad medic and walk her out to the parade ground.',
    reward: 220,
    npc: 'male-nurse.glb',
    objectives: [
      { id: 'reach',   type: 'goto',   text: 'REACH THE WEST BARRACKS',            pos: [-30, -14], radius: 7, enter: ['objective', 'NEW OBJECTIVE: FIND THE MISSING SQUAD'] },
      { id: 'clear',   type: 'kill',   text: 'CLEAR THE BARRACKS INFESTATION',     pos: [-30, -14], count: 4, spawn: 4, enter: ['warning', 'WARNING: BARRACKS INFESTED'] },
      { id: 'rescue',  type: 'goto',   text: 'RESCUE THE SQUAD MEDIC',             pos: [-28.2, -13], radius: 2.6, needsUse: true, rescueSpot: [-28.2, -13], enter: ['objective', 'THE MEDIC IS INSIDE — USE TO FREE HER'] },
      { id: 'extract', type: 'escort', text: 'ESCORT THE MEDIC TO THE PARADE GROUND', pos: [0, -4], radius: 8, enter: ['success', 'EXTRACTION POINT UNLOCKED'] }
    ]
  },
  {
    id: 'm08',
    name: 'ROBOT THREAT',
    zone: 'ironcast',
    brief: 'The base automated defence grid came back online — on the wrong side. Warden sentinels patrol the north apron and something bigger is directing them. Break the sentinels, then destroy the Robot Commander.',
    reward: 300,
    startGuards: false,
    objectives: [
      { id: 'reach',   type: 'goto',     text: 'REACH THE NORTH APRON SECTOR',     pos: [40, -70], radius: 9, enter: ['objective', 'NEW OBJECTIVE: REACH THE ROBOT SECTOR'] },
      { id: 'wardens', type: 'killbots', text: 'DESTROY THE WARDEN SENTINELS',     pos: [40, -70], count: 3, spawnBots: 2, enter: ['warning', 'HOSTILE MACHINES DETECTED'] },
      { id: 'boss',    type: 'boss',     text: 'DESTROY THE ROBOT COMMANDER',      pos: [40, -72], enter: ['warning', 'ROBOT COMMANDER INBOUND'] }
    ]
  },
  {
    id: 'm09',
    name: 'CONVOY EXTRACTION',
    zone: 'ironcast',
    brief: 'A soldier is pinned down in the motor pool and the only ride out is the abandoned HMMWV. Reach the vehicle, free the soldier and drive the convoy to the main gate.',
    reward: 260,
    startGuards: false,
    survivor: false,        // the rescued hostage is a real allied soldier, not the civilian NPC
    objectives: [
      { id: 'reach',  type: 'goto',  text: 'REACH THE MOTOR POOL HMMWV',       pos: [-24, -36], radius: 7, enter: ['objective', 'NEW OBJECTIVE: FIND THE CONVOY VEHICLE'] },
      { id: 'rescue', type: 'goto',  text: 'RESCUE THE TRAPPED SOLDIER',       pos: [-21, -34], radius: 2.8, needsUse: true, rescueSpot: [-21, -34], spawnSoldier: true, enter: ['objective', 'A SOLDIER IS PINNED — USE TO FREE THEM'] },
      { id: 'drive',  type: 'drive', text: 'DRIVE THE HMMWV TO THE MAIN GATE', pos: [0, 26], radius: 9, enter: ['success', 'CONVOY ROLLING — GET TO THE GATE'] }
    ]
  },
  {
    id: 'm10',
    name: 'AIR EXTRACTION',
    zone: 'ironcast',
    brief: 'The outbreak overran the HQ. Climb to the HQ roof, hold the beacon for the helicopter and get out aboard it — hostile air is still hunting this base.',
    reward: 340,
    startGuards: false,
    objectives: [
      { id: 'climb',  type: 'goto',  text: 'CLIMB THE HQ TO THE ROOF',            pos: [18, -20], radius: 3.4, y: 6.4, enter: ['objective', 'NEW OBJECTIVE: REACH THE HQ ROOF'] },
      { id: 'signal', type: 'hold',  text: 'HOLD THE ROOF — SIGNALING THE BIRD',  pos: [18, -20], radius: 4.2, time: 18, y: 6.4, hostileRuns: true, enter: ['warning', 'HOSTILE AIR ACTIVE — HOLD THE BEACON'] },
      { id: 'board',  type: 'board', text: 'BOARD THE HELICOPTER AT THE COURTYARD', pos: [18, -13], radius: 5.5, flyTime: 5, enter: ['success', 'BIRD ON STATION — GET ABOARD'] }
    ]
  },
  {
    id: 'm11',
    name: 'SECURE THE HEAVY SUPPORT',
    zone: 'ironcast',
    brief: 'An M270 launcher is still intact on the north apron. Sweep the compound, hold it, secure the launcher, and answer the depot horde with a full fire mission.',
    reward: 400,
    startGuards: false,
    objectives: [
      { id: 'reach',   type: 'goto',    text: 'REACH THE MLRS EMPLACEMENT',         pos: [20, -70], radius: 9, enter: ['objective', 'NEW OBJECTIVE: FIND THE HEAVY SUPPORT VEHICLE'] },
      { id: 'clear',   type: 'kill',    text: 'CLEAR THE COMPOUND GUARDS',          pos: [20, -70], count: 6, spawn: 6, enter: ['warning', 'THE HORDE HOLDS THE APRON'] },
      { id: 'hold',    type: 'hold',    text: 'HOLD THE COMPOUND PERIMETER',        pos: [20, -70], radius: 9, time: 15, enter: ['objective', 'SECURING THE COMPOUND'] },
      { id: 'capture', type: 'capture', text: 'SECURE THE MLRS',                    pos: [20, -70], radius: 4.2, enter: ['objective', 'USE THE LAUNCHER TO CAPTURE IT'] },
      { id: 'fire',    type: 'support', text: 'FIRE MISSION — BREAK THE DEPOT HORDE', pos: [-48, -80], count: 8, time: 12, enter: ['success', 'ARTILLERY ONLINE — SHELLS INBOUND'] }
    ]
  }
];

for (const m of MISSIONS) if (STORY[m.id]?.brief) m.brief = STORY[m.id].brief;

const LS = 'wz_menu_v1';
const loadLS = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch { return {}; } };

/* ------------------------------------------------------------ manager */
export class Missions {
  constructor({ scene, game, hud, zombieMgr, camera, nav, audio, onDone, zone = 'sector-7' }) {
    this.scene = scene;
    this.game = game;
    this.hud = hud;
    this.zombies = zombieMgr;
    this.camera = camera;
    this.nav = nav;
    this.onDone = onDone;
    this.zone = zone;          // deployed zone: only its missions are offered
    this.active = null;        // mission def
    this.idx = -1;             // objective index
    this.kills = 0;            // kills since current kill-objective started
    this.done = new Set(loadLS().missionsDone || []);
    this.survivor = null;
    this.survivorMixer = null;
    this.survivorAct = null;
    this.survivorGlb = false;
    this.hostage = { state: 'wait' };   // wait -> follow (after the rescue)
    this.rescueAvail = false;
    this._v = new THREE.Vector3();

    this.collected = 0;
    this.holdT = 0;
    this._timers = [];          // scripted events (hostile air runs, unboarding)
    this._evacT = 0;            // flight time after boarding the helicopter
    this._supportT = 0;         // fire mission watch
    this.bossRef = null;        // live Robot Commander reference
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

  /* --- survivor NPC: real civilian GLBs (nurse hostage, doctor escort);
         recolored zombie_b or a capsule as fallbacks when assets fail --- */
  _buildSurvivor() {
    this.npcs = {};
    for (const f of ['male-nurse.glb', 'female-doctor-with-tablet.glb']) {
      const n = this.zombies?.buildCivilianNpc?.(f);
      if (n) this.npcs[f] = n;
    }
    this._legacyNpc = this.zombies?.buildSurvivorNpc?.() || null;
    this._capsule = this._makeCapsuleSurvivor();
    this.survivorPos = new THREE.Vector3();
    this._setNpc(null);
  }

  _setNpc(file) {
    if (this.survivor) this.survivor.visible = false;
    const n = file && this.npcs[file];
    if (n) {
      this.survivor = n.holder;
      this.survivorMixer = n.mixer;
      this.survivorAct = n.act;
      this.survivorGlb = true;
    } else if (this._legacyNpc) {
      this.survivor = this._legacyNpc.holder;
      this.survivorMixer = this._legacyNpc.mixer;
      this.survivorAct = null;
      this.survivorGlb = true;
    } else {
      this.survivor = this._capsule;
      this.survivorMixer = null;
      this.survivorAct = null;
      this.survivorGlb = false;
    }
  }

  _makeCapsuleSurvivor() {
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
    this.scene.add(g);
    return g;
  }

  /* ------------------------------------------------------------- api */
  isDone(id) { return this.done.has(id); }

  /** sequential unlock: a mission needs the previous one of its zone completed */
  isUnlocked(id) {
    const list = MISSIONS.filter((x) => !x.zone || x.zone === this.zone);
    const i = list.findIndex((x) => x.id === id);
    if (i <= 0) return true;
    return this.done.has(list[i - 1].id);
  }

  start(id) {
    const m = MISSIONS.find((x) => x.id === id);
    if (!m || m.locked || !this.isUnlocked(id)) return false;
    if (m.zone && m.zone !== this.zone) return false;   // wrong deployed zone
    this.abort();
    this.active = m;
    this.idx = -1;
    this.zombies.wavesEnabled = false;
    // clear any street zombies so the mission starts clean
    for (const z of this.zombies.zombies) {
      if (z.active && z.state !== 3) { z.active = false; z.holder.visible = false; }
    }
    this.game.onBossHp?.(null);   // mission mode: no boss bar
    // house guards, placed around the rescue house (wander until spotted)
    const [hx, hz] = m.objectives[0].pos;
    this.guards = null;
    if (m.startGuards !== false) {
      this.guards = [];
      for (const [dx, dz] of [[4.5, -5], [-4.5, -5.2], [6.2, 0.8], [-6.5, 1.2]]) {
        const z = this.zombies.spawnAt(hx + dx, hz + dz, { state: 0, hp: CONFIG.zombies.hp * 1.1 });
        if (z) this.guards.push(z);
      }
    }
    // survivor NPC for this mission: the civilian GLB it names
    this._setNpc(m.npc);
    this.hostage.state = 'wait';
    this.rescueAvail = false;
    this._survCur = null;
    this._survMoving = false;
    this._evacT = 0;
    this._supportT = 0;
    this.bossRef = null;
    this._clearTimers();
    this.hud.showRescuePrompt(false);
    // placement: rescue missions hide the hostage INSIDE the safehouse,
    // escort missions reveal them later at the pickup point
    const rescue = m.objectives.find((o) => o.rescueSpot);
    if (rescue) this.survivorPos.set(rescue.rescueSpot[0], 0, rescue.rescueSpot[1]);
    else this.survivorPos.set(hx + 1.2, 0, hz + 1.4);
    this.survivor.position.copy(this.survivorPos);
    this.survivor.rotation.set(0, rescue ? -1.37 : 0, 0);   // face the room door
    this.survivor.scale.setScalar(1);
    this.survivor.visible = m.survivor !== false && !m.objectives.some((o) => o.survivorAt);
    this.hud.banner('mission', m.name, m.brief);
    radio(STORY[m.id]?.lines.start);
    this._advance();
    return true;
  }

  abort() {
    radioClear();
    if (!this.active) return;
    this.active = null;
    this.idx = -1;
    this.guards = null;
    this.bossRef = null;
    this._hideCrates();
    this.survivor.visible = false;
    this.beacon.visible = false;
    this.hostage.state = 'wait';
    this.rescueAvail = false;
    this._clearTimers();
    // a pending extraction bird goes home; a mid-flight player is set down
    const ap = this.game.apache;
    if (ap && (ap.mode === 'hover' || ap.mode === 'evac' || ap.mode === 'transit')) {
      if (this.game.mode === 'heli') {
        this.game.mode = 'walk';
        this.game.hideViewmodel?.(false);
        this.game.controls.position.set(ap.pos.x + 2, CONFIG.world.eyeHeight, ap.pos.z);
      }
      ap.dismiss();
    }
    this.hud.showRescuePrompt(false);
    this.zombies.wavesEnabled = true;
    this.hud.setObjective('');
    this.hud.setMarker(null);
  }

  onKill() {
    if (this.active && this.cur?.type === 'kill') this.kills++;
  }

  /** hostile robots call this through game.onRobotKill */
  onRobotKill() {
    if (this.active && this.cur?.type === 'killbots') this.kills++;
  }

  /** the player boarded the extraction bird (wired from apache.boardPlayer) */
  onBoard() {
    if (this.active && this.cur?.type === 'board') this._evacT = 0.0001;
  }

  _clearTimers() {
    for (const t of this._timers) clearTimeout(t);
    this._timers.length = 0;
  }

  /** flight progress after boarding — called from apache.evacUpdate */
  _boardProgress(dt) {
    if (!this.active || this._evacT <= 0) return;
    this._evacT += dt;
    const o = this.cur;
    if (o?.type === 'board' && this._evacT >= (o.flyTime || 5)) this._complete();
  }

  /* ------------------------------------------------------------- loop */
  update(dt) {
    if (!this.active || this.idx < 0) return;
    const m = this.active;
    const o = this.cur;
    const p = this.game.playerPos;

    this._beaconPulse(dt);

    // hostage behaviour for every visible survivor: frightened idle +
    // zombie reaction while waiting, walk/run while following (escort)
    if (this.survivor?.visible) this._updateHostage(dt);

    if (o.type === 'goto' || o.type === 'escort') {
      const [tx, tz] = o.pos;
      const dist = Math.hypot(p.x - tx, p.z - tz);
      if (o.needsUse) {
        // hostage inside the safehouse: the RESCUE SURVIVOR button appears
        // in range; the objective only clears through the USE interaction
        this.rescueAvail = dist < o.radius + 1.1;
        this.hud.setObjective(o.text + (this.rescueAvail ? ' — USE TO FREE THEM' : ''), dist);
        this.hud.showRescuePrompt(this.rescueAvail);
        this._marker(tx, 1.9, tz);
        return;
      }
      this.hud.setObjective(o.text, dist);
      this._marker(tx, o.id === 'rescue' ? 1.9 : 1.6, tz);
      // rooftop objectives (o.y) also require the player to be up there
      const up = !o.y || Math.abs(this._footY() - o.y) < 1.8;
      if (o.type === 'goto' && dist < o.radius && up) { this._advance(); return; }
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
      // hold objectives with o.y (rooftop) also need the height to match
      const up = !o.y || Math.abs(this._footY() - o.y) < 2;
      // power builds while the player stays in the yard, drains when they leave
      if (dist < o.radius && up) this.holdT += dt;
      else this.holdT = Math.max(0, this.holdT - dt * 0.6);
      const pct = Math.min(100, Math.round((this.holdT / o.time) * 100));
      this.hud.setObjective(`${o.text} — ${pct}%`, dist);
      this._marker(tx, 1.6, tz);
      const col = pct >= 100 ? 0x59c46a : pct > 50 ? 0xe8a13a : 0x39d6c8;
      this.beaconCol.material.color.setHex(col);
      this.beaconRing.material.color.setHex(col);
      if (this.holdT >= o.time) {
        this.hud.notify(o.y ? 'BIRD INBOUND — GET TO THE COURTYARD' : 'POWER RESTORED');
        this._advance(); return;
      }
    } else if (o.type === 'killbots') {
      const left = Math.max(0, o.count - this.kills);
      this.hud.setObjective(`${o.text} — ${left} LEFT`, null);
      this._marker(o.pos[0], 1.6, o.pos[1]);
      if (left <= 0) this._advance();
    } else if (o.type === 'boss') {
      const dead = !this.bossRef || this.bossRef.state === 3 || this.bossRef.hp <= 0;
      const bx = this.bossRef?.pos || { x: o.pos[0], z: o.pos[1] };
      this.hud.setObjective(dead ? `${o.text} — DOWN` : o.text,
        Math.hypot(p.x - bx.x, p.z - bx.z));
      this._marker(bx.x, 1.8, bx.z);
      if (dead) { this.bossRef = null; this._advance(); }
    } else if (o.type === 'drive') {
      const [tx, tz] = o.pos;
      const driving = this.game.mode === 'drive';
      // while driving the delivery point is measured from the VEHICLE
      const veh = this.game.driveVeh || this.game.truck;
      const dist = driving && veh
        ? Math.hypot(veh.pos.x - tx, veh.pos.z - tz)
        : Math.hypot(p.x - tx, p.z - tz);
      this.hud.setObjective(o.text + (driving ? '' : ' — GET IN A VEHICLE'), dist);
      this._marker(tx, 1.6, tz);
      if (driving && dist < o.radius) { this.hud.notify('CONVOY DELIVERED'); this._advance(); return; }
    } else if (o.type === 'board') {
      // bird hovering at the LZ: the USE prompt comes from apache.boardAvail;
      // flight progress runs in _boardProgress (missions.update is walk-only)
      const [tx, tz] = o.pos;
      const dist = Math.hypot(p.x - tx, p.z - tz);
      this.hud.setObjective(o.text, dist);
      this._marker(tx, 1.6, tz);
    } else if (o.type === 'capture') {
      const ml = this.game.mlrs;
      const [tx, tz] = o.pos;
      const dist = Math.hypot(p.x - tx, p.z - tz);
      this.hud.setObjective(o.text + (ml?.secured ? ' — DONE' : ''), dist);
      this._marker(tx, 1.6, tz);
      if (ml?.secured) { this._advance(); return; }
      if (ml?.destroyed) {   // asset lost mid-mission
        this.hud.banner('warning', 'MISSION FAILED', 'THE MLRS WAS DESTROYED');
        this.abort();
      }
    } else if (o.type === 'support') {
      this._supportT += dt;
      this.hud.setObjective(o.text, null);
      this._marker(o.pos[0], 1.6, o.pos[1]);
      if (this._supportT >= (o.time || 12)) this._advance();
    }
  }

  /** player foot height (for rooftop objectives) */
  _footY() {
    return this.game.controls.position.y - CONFIG.world.eyeHeight;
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

  /* survivor follows the player: straight line when clear, otherwise hops
     through the safehouse door waypoints; runs when scared or far behind.
     Uses the civilian GLB's real Idle / Walk / Run clips; feet stay on the
     floor because the holder origin is ground level. */
  _followSurvivor(dt, p) {
    const H = CONFIG.rescueHouse;
    const far = Math.hypot(p.x - this.survivorPos.x, p.z - this.survivorPos.z);

    // target: the player when the straight line is clear, else the next
    // door/corner waypoint that unblocks the route (partition door ->
    // front room -> front door -> building corners). A door we are
    // standing at still counts as passable (2-hop lookahead) so the
    // escort chains through nodes instead of wedging on a corner pad.
    let tx = p.x, tz = p.z;
    if (H && this._segBlocked(this.survivorPos.x, this.survivorPos.z, p.x, p.z)) {
      if (this._doorT > 0) this._doorT -= dt;
      const doors = H.doors || [H.doorRoom, H.doorFront];
      const at = (d) => Math.hypot(this.survivorPos.x - d[0], this.survivorPos.z - d[1]) < 0.7;
      const reach = (d) => !this._segBlocked(this.survivorPos.x, this.survivorPos.z, d[0], d[1]);
      const opens = (d) => !this._segBlocked(d[0], d[1], p.x, p.z);
      const passable = (d) => reach(d) || at(d);
      let door = doors.find((d) => passable(d) && opens(d) && !(this._lastDoor === d && this._doorT > 0));
      if (!door) {
        const prog = (d) => (d[0] - this.survivorPos.x) * (p.x - this.survivorPos.x)
          + (d[1] - this.survivorPos.z) * (p.z - this.survivorPos.z);
        const rg = doors.filter((d) => passable(d) && !(this._lastDoor === d && this._doorT > 0));
        door = (rg.length ? rg : doors).sort((a, b) => prog(b) - prog(a))[0];
      }
      if (door) {
        tx = door[0]; tz = door[1];
        if (Math.hypot(this.survivorPos.x - door[0], this.survivorPos.z - door[1]) < 0.8) {
          this._lastDoor = door;
          this._doorT = 1.2;
        }
      }
    }
    // wedged against a padded corner: sidestep sideways for a moment
    if (this._wiggleT > 0) this._wiggleT -= dt;
    if (this._wiggleT > 0 && this._wiggle) { tx = this._wiggle.x; tz = this._wiggle.z; }

    const dx = tx - this.survivorPos.x, dz = tz - this.survivorPos.z;
    const d = Math.hypot(dx, dz);
    // walk right onto door waypoints; keep a small gap from the player
    const toPlayer = tx === p.x && tz === p.z;
    const stop = toPlayer ? 1.9 : 0.45;
    // scared sprint when a zombie gets close to the survivor
    let fear = false;
    for (const z of this.zombies.zombies) {
      if (!z.active || z.state === 3) continue;
      if (Math.hypot(z.pos.x - this.survivorPos.x, z.pos.z - this.survivorPos.z) < 6.5) { fear = true; break; }
    }
    const run = fear || far > 9;

    if (d > stop && far > stop && far < 70) {
      const step = Math.min((run ? 4.4 : 2.7) * dt, Math.max(0.05, d - (toPlayer ? 1.6 : 0)));
      const nx = this.survivorPos.x + (dx / d) * step;
      const nz = this.survivorPos.z + (dz / d) * step;
      const ox = this.survivorPos.x, oz = this.survivorPos.z;
      if (this.nav.isWalkable(nx, this.survivorPos.z) && !this._inWall(nx, this.survivorPos.z)) this.survivorPos.x = nx;
      if (this.nav.isWalkable(this.survivorPos.x, nz) && !this._inWall(this.survivorPos.x, nz)) this.survivorPos.z = nz;
      this.survivor.rotation.y = Math.atan2(dx, dz);
      this._playSurv(run ? 'run' : 'walk');
      this._survMoving = true;
      // stuck detector: no movement for ~0.9 s while trying to move
      if (Math.hypot(this.survivorPos.x - ox, this.survivorPos.z - oz) < 0.004) {
        this._stuckT = (this._stuckT || 0) + dt;
        if (this._stuckT > 0.9) {
          this._wiggleSide = -(this._wiggleSide || 1);
          const base = Math.atan2(dx, dz) + (Math.PI / 2) * this._wiggleSide;
          this._wiggle = { x: this.survivorPos.x + Math.sin(base) * 1.4, z: this.survivorPos.z + Math.cos(base) * 1.4 };
          this._wiggleT = 0.7;
          this._stuckT = 0;
        }
      } else this._stuckT = 0;
    } else {
      this._survMoving = false;
      this._playSurv('idle');
    }
    if (this.survivorMixer) this.survivorMixer.update(dt);

    // stand back up after a cower; feet stay planted (origin = ground)
    this.survivor.rotation.z *= Math.max(0, 1 - 6 * dt);
    this.survivor.scale.y += (1 - this.survivor.scale.y) * Math.min(1, 5 * dt);
    this.survivor.position.set(this.survivorPos.x, 0, this.survivorPos.z);

    // green head marker pulses; keeps the survivor readable in a crowd
    const mark = this.survivor.children?.find((c) => c.material?.blending === THREE.AdditiveBlending);
    if (mark) mark.material.opacity = 0.65 + Math.sin(this.game.survived * 3.2) * 0.25;
  }

  /* waiting hostage: frightened idle — shivers, cowers and turns toward
     the nearest zombie; stands back up once the fear passes */
  _updateHostage(dt) {
    if (this.hostage.state === 'follow') return;      // escort branch animates it
    if (!this.survivorGlb) {
      this.survivor.position.set(this.survivorPos.x, Math.abs(Math.sin(this.game.survived * 6)) * 0.03, this.survivorPos.z);
      return;
    }
    this._playSurv('idle');
    if (this.survivorMixer) this.survivorMixer.update(dt);

    let nz = null, nd = 1e9;
    for (const z of this.zombies.zombies) {
      if (!z.active || z.state === 3) continue;
      const d = Math.hypot(z.pos.x - this.survivorPos.x, z.pos.z - this.survivorPos.z);
      if (d < nd) { nd = d; nz = z; }
    }
    const fear = nd < 10 ? Math.min(1, 1 - nd / 10) : 0;
    if (nz && nd < 10) {
      const ty = Math.atan2(nz.pos.x - this.survivorPos.x, nz.pos.z - this.survivorPos.z);
      let dy = ty - this.survivor.rotation.y;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.survivor.rotation.y += dy * Math.min(1, 4 * dt);
    }
    const t = this.game.survived;
    this.survivor.rotation.z = Math.sin(t * (8 + fear * 12)) * (0.012 + fear * 0.035);
    this.survivor.scale.y += ((1 - 0.11 * fear) - this.survivor.scale.y) * Math.min(1, 6 * dt);
    this.survivor.position.set(this.survivorPos.x, 0, this.survivorPos.z);
    const mark = this.survivor.children?.find((c) => c.material?.blending === THREE.AdditiveBlending);
    if (mark) mark.material.opacity = 0.65 + Math.sin(t * 3.2) * 0.25;
  }

  /** clip switch with crossfade for the survivor NPC */
  _playSurv(key, ts = 1) {
    const act = this.survivorAct;
    if (!act || !this.survivorMixer) return;
    const a = act[key];
    if (!a) return;
    if (this._survCur !== a) {
      const prev = this._survCur;
      a.reset();
      a.timeScale = ts;
      a.play();
      if (prev && prev !== a) a.crossFadeFrom(prev, 0.22, true);
      this._survCur = a;
    } else a.timeScale = ts;
  }

  /** USE-button rescue: frees the hostage and unlocks the escort objective */
  doRescue() {
    if (!this.rescueAvail || this.cur?.id !== 'rescue') return false;
    const o = this.cur;
    this.rescueAvail = false;
    // M09: the "hostage" is a real allied soldier — he joins the squad
    if (o.spawnSoldier && this.game.soldiers) {
      const [sx, sz] = o.rescueSpot || o.pos;
      this.game.soldiers.spawn(sx + 1.2, sz + 0.6, { follow: true, force: true })
        .then(() => this.game.hud?.notify?.('SOLDIER RESCUED — HE FOLLOWS YOU'))
        .catch(() => { /* squad cap hit — still playable */ });
      this.survivor.visible = false;   // no civilian NPC for this one
    } else {
      this.hostage.state = 'follow';
      this.survivor.rotation.z = 0;
      this.survivor.scale.y = 1;
      this.hud.notify('SURVIVOR RESCUED — STAY CLOSE');
    }
    this.hud.showRescuePrompt(false);
    this.audio?.pickupBlip?.();
    this._advance();
    return true;
  }

  /** hostage must not clip through the safehouse walls */
  _inWall(x, z, pad = 0.12) {
    const W = CONFIG.rescueHouse?.walls;
    if (!W) return false;
    for (const r of W) {
      if (x > r[0] - pad && x < r[2] + pad && z > r[1] - pad && z < r[3] + pad) return true;
    }
    return false;
  }

  _segBlocked(x0, z0, x1, z1) {
    const W = CONFIG.rescueHouse?.walls;
    if (!W) return false;
    for (const r of W) if (this._segHitsRect(x0, z0, x1, z1, r)) return true;
    return false;
  }

  /** Liang–Barsky segment vs wall AABB (padded) */
  _segHitsRect(x0, z0, x1, z1, rect, pad = 0.12) {
    const rx0 = rect[0] - pad, rz0 = rect[1] - pad, rx1 = rect[2] + pad, rz1 = rect[3] + pad;
    const dx = x1 - x0, dz = z1 - z0;
    let t0 = 0, t1 = 1;
    const P = [[-dx, x0 - rx0], [dx, rx1 - x0], [-dz, z0 - rz0], [dz, rz1 - z0]];
    for (const [p, q] of P) {
      if (p === 0) { if (q < 0) return false; continue; }
      const t = q / p;
      if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
      else       { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t0 <= t1;
  }

  _advance() {
    const m = this.active;
    this.idx++;
    if (this.idx >= m.objectives.length) { this._complete(); return; }
    this.cur = m.objectives[this.idx];
    radio(STORY[m.id]?.lines[this.cur.id]);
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
        this.hostage.state = 'follow';   // escort spawns start following right away
      }
      // the BRUTE hunts the escort (when its model is loaded)
      if (this.cur.superSpawn && this.zombies.spawnSuperAt) {
        const [ex, ez] = this.cur.pos;
        for (const [dx, dz] of [[14, -16], [-10, 8], [12, 6], [-12, -12], [4, -20]]) {
          if (!this.nav.isWalkable(ex + dx, ez + dz)) continue;
          if (this.zombies.spawnSuperAt(ex + dx, ez + dz)) {
            this.hud.notify('SOMETHING BIG IS HUNTING YOU');
            break;
          }
        }
      }
    }
    if (this.cur.spawn && (this.cur.type === 'kill' || this.cur.type === 'goto')) {
      const [bx, bz] = this.cur.pos || m.objectives[0].pos;
      this._spawnParty(bx, bz, this.cur.spawn);
    }
    /* ---- military expansion objective hooks ---- */
    if (this.cur.type === 'killbots' && this.cur.spawnBots && this.game.robots) {
      // top the sector up so the fight is guaranteed
      const [bx, bz] = this.cur.pos;
      this.game.robots.spawn(bx + 6, bz + 4, { patrol: [[bx - 8, bz - 6], [bx + 8, bz - 6], [bx + 8, bz + 6], [bx - 8, bz + 6]] });
      this.game.robots.spawn(bx - 7, bz - 3, { patrol: [[bx - 10, bz], [bx + 10, bz]] });
    }
    if (this.cur.type === 'boss' && this.game.robots) {
      const [bx, bz] = this.cur.pos;
      this.bossRef = this.game.robots.spawn(bx, bz, { type: 'commander' }) || null;
    }
    if (this.cur.type === 'board' && this.game.apache) {
      this._evacT = 0;
      this.game.apache.startExtraction(this.cur.pos[0], this.cur.pos[1], 7.5);
    }
    if (this.cur.type === 'support' && this.game.mlrs) {
      this._supportT = 0;
      const [bx, bz] = this.cur.pos;
      // the depot horde gathers, then the captured launcher breaks it
      this._spawnParty(bx, bz, 10);
      this.game.mlrs.fireMission(bx, bz, this.cur.count || 8);
    }
    if (this.cur.hostileRuns && this.game.apache) {
      // scripted hostile air passes while holding a beacon
      this._timers.push(setTimeout(() => this.game.apache?.hostileRun(this.game.playerPos), 6000));
      this._timers.push(setTimeout(() => this.game.apache?.hostileRun(this.game.playerPos), 14000));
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
      : this.cur.type === 'killbots' ? `${this.cur.text} — ${this.cur.count} LEFT`
      : this.cur.text, null);
  }

  _complete() {
    if (!this.active) return;               // already completed
    const m = this.active;
    this.hud.banner('success', 'MISSION COMPLETED', `${m.name} — +${m.reward} CREDITS`);
    this.game.supplies?.earn(m.reward);
    this.done.add(m.id);
    try {
      const s = loadLS(); s.missionsDone = [...this.done];
      localStorage.setItem(LS, JSON.stringify(s));
    } catch { /* private mode */ }
    // campaign cleared: every operation in THIS zone finished -> bonus + fanfare
    const here = MISSIONS.filter((x) => (!x.zone || x.zone === this.zone) && !x.locked && x.objectives.length);
    if (here.length > 1 && here.every((x) => this.done.has(x.id))) {
      const zn = zoneById(this.zone)?.short || 'SECTOR 7';
      this.game.supplies?.earn(500);
      this.audio?.fanfare?.();
      this.hud.banner('success', 'CAMPAIGN CLEARED', `${zn} IS SECURED — +500 BONUS CREDITS`);
    }
    radio(STORY[m.id]?.lines.done);
    this.onDone?.(m.id);
    this.active = null;
    this.idx = -1;
    this._hideCrates();
    this.survivor.visible = false;
    this.beacon.visible = false;
    this.hostage.state = 'wait';
    this.rescueAvail = false;
    this._clearTimers();
    // extraction fly-out: let the bird climb for a moment, then set the
    // player down (the cinematic continues on the apache's own clock)
    const ap = this.game.apache;
    if (ap && this.game.mode === 'heli') {
      const lz = this.game.controls.position;
      this._timers.push(setTimeout(() => {
        if (this.game.mode !== 'heli') return;
        this.game.mode = 'walk';
        this.game.hideViewmodel?.(false);
        this.game.hud?.showDrivePrompt(false);
        lz.set(ap.pos.x - 3, CONFIG.world.eyeHeight, ap.pos.z);
        ap.dismiss();
        this.game.hud?.notify?.('EXTRACTION COMPLETE — GEAR UP');
      }, 6500));
    }
    this.hud.showRescuePrompt(false);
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
