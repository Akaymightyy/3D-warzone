/**
 * OVERGROWN: ZOMBIE WARZONE — Three.js FPS survival
 * Boot: renderer → world (GLB assets) → effects → truck → pickups →
 * zombies → arsenal → loop. Survival HUD, driving mode, death/respawn.
 */
import { initWeaponWheel } from './ui/weaponwheel.js';
import { buildDecals, buildContactShadows } from './world/decals.js';
import './ui/tokens.css';
import './style.css';
import * as THREE from 'three';
import { MuzzleFX } from './player/muzzlefx.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CONFIG, applyWeaponUpgrades } from './config.js';
import { applyZone, zoneRuntime } from './world/zones.js';
import { buildStructures, structureProps } from './world/structures.js';
import { heightStats, groundAt, nearestStair, snapY } from './world/heights.js';
import { createHouses } from './world/houses.js';
import { burnShared } from './world/burn.js';
import { LockOn } from './player/lockon.js';
import { Radar } from './ui/radar.js';
import { Storm } from './player/storm.js';
import { Drop } from './player/drop.js';
import { Loot } from './player/loot.js';
import { Relay } from './player/relay.js';
import { WaveUI } from './ui/wave.js';
import { Quality, createRenderer } from './core/renderer.js';
import { AudioFX } from './core/audio.js';
import { buildWorld } from './world/index.js';
import { Apache } from './world/apache.js';
import { MLRS } from './world/mlrs.js';
import { buildEffects } from './world/effects.js';
import { buildPortFx } from './world/port-fx.js';
import { GamepadInput } from './player/gamepad.js';
import { applyControlLayout } from './ui/controls-editor.js';
import { createSupplies } from './player/supplies.js';
import { createGrenades } from './player/grenades.js';
import { Ballistics } from './player/ballistics.js';
import { createOperators } from './ui/operators.js';
import { createSoldierSelect } from './ui/soldiers-ui.js';
import { operatorPerks, loadOpState, saveOpState, OPERATORS, OP_EVENT } from './ui/opview.js';
import { loadSoldierState, saveSoldierState, SOLDIERS, SOLDIER_EVENT } from './ui/soldierdefs.js';
import { Missions } from './missions/missions.js';
import { mergeStatic } from './world/merge.js';
import { censusStaticShadowCasters, applyShadowBudget } from './world/shadowbudget.js';
import { createPostFX } from './core/postfx.js';
import { applyEnvironment } from './world/env.js';
import { FPControls } from './player/controls.js';
import { Weapon } from './player/weapon.js';
import { ThirdPerson } from './player/tps.js';
import { FpBody } from './player/fpbody.js';
import { Dragon } from './player/dragon.js';
import { Shield } from './player/shield.js';
import { wallDistance, rectDistance } from './player/ballistics.js';
const DRAGON_TEST = /[?&]dragon\b/.test(location.search);
import { ZombieManager } from './player/zombies.js';
import { Soldiers } from './player/soldiers.js';
import { Hostiles } from './player/hostiles.js';
import { Combat } from './player/combat.js';
import { Robots } from './player/robots.js';
import { AmmoPickups } from './world/pickups.js';
import { Truck } from './player/truck.js';
import { HMMWVs } from './player/hmmwv.js';
import { HUD } from './ui/hud.js';
import { setupPWA } from './pwa.js';
import { districtAt, isWalkable, isRoad } from './world/nav.js';
import { bloodTexture } from './world/textures.js';
import { initBackend } from './backend/index.js';
import * as Save from './backend/save.js';
import { initAccounts, onAccount } from './backend/auth.js';
import { joinNet, netTick, leaveNet, onRemoteUpdate, onPresence } from './backend/net.js';
import { startPresence, stopPresence } from './backend/rtdb.js';
import * as MP from './backend/mp.js';
import { RemoteAvatars } from './backend/avatars.js';

const container = document.getElementById('app');

// the deploy zone must resolve BEFORE the HUD builds (the menu reads
// window.__loadedZone to agree with the map that actually loads), and it
// must be applied BEFORE the renderer reads CONFIG.mood (fog colour).
// A ?zone= URL override beats the saved choice (shareable deploys + tests).
const urlZone = new URLSearchParams(location.search).get('zone');
const savedZone = (() => { try { return JSON.parse(localStorage.getItem('wz_menu_v1'))?.zone; } catch { return null; } })();
const ZONE_IDS = ['sector-7', 'ashford', 'ironcast', 'granite', 'foundry', 'salvage', 'caldera', 'breakwater'];
const zoneId = ZONE_IDS.includes(urlZone) ? urlZone
  : ZONE_IDS.includes(savedZone) ? savedZone : 'sector-7';
window.__loadedZone = zoneId;   // menus compare against this: the world is built once per page load

const hud = new HUD(document.body);
const waveUI = new WaveUI(hud);
const quality = new Quality();
const audio = new AudioFX();

// gun store: apply bought DMG+/MAG+ levels before anything reads weapon stats,
// and give the menu a wallet-backed spend() for the WEAPONS tab buy buttons
applyWeaponUpgrades(CONFIG.weapons, hud.menus.s.upg);

const zoneRt = zoneRuntime(zoneId);
const isAshford = zoneId === 'ashford' || zoneId === 'salvage' || zoneId === 'breakwater';   // salvage + breakwater reuse Ashford's enterable houses
if (zoneRt) applyZone(CONFIG, zoneId);
const { renderer, scene, camera, applyTier } = createRenderer(container, quality);
// phone anti-aliasing: FXAA composer at tier >= 1 (postfx.js)
const postFX = createPostFX(renderer, scene, camera, quality);
// PBR environment reflections from the supplied lit-interior HDRs
// (loaded async, quality tier >= 1 only; zone picks its environment)
applyEnvironment(scene, renderer, quality, zoneId);
const _hdgV = new THREE.Vector3();
scene.add(camera);

hud.setProgress(0.03, 'compiling world...');
hud.onQuality = (idx) => {
  if (idx === 0) { quality.locked = false; }
  else quality.setTier(idx - 1, true);
  applyTier();
};

/* --------------------------------------------------------- game state */
const game = {
  mode: 'walk',                 // 'walk' | 'drive'
  health: 100,
  maxHealth: 100,               // raised by the STRIKER-9 operator perk
  perks: {},                    // active operator perk (sprint/hp/armor/credits)
  kills: 0,
  survived: 0,                  // seconds
  dead: false,
  paused: false,
  _lastShotAt: 0,               // last loud noise (bullets AND grenade blasts) — AI ears
  _firedAt: 0,                  // last real bullet — drives the body's shot clip (tps.js)
  playerPos: controls_pos(),
  obstacles: [],                // world obstacles + effects (shared with AI)
  shootables: [],               // set by buildWorld
  ballistics: null,             // AI bullet authority (one ray for damage + tracer + FX)
  zombieMgr: null,
  truck: null,
  driveVeh: null,               // active drivable (truck or HMMWV)
  bloodTexture: bloodTexture(),

  zombieTargets() {
    return this.zombieMgr
      ? this.zombieMgr.zombies.filter((z) => z.active && z.state !== 3)
      : [];
  },
  onGunshot(bullet = false) {
    this.zombieMgr?.alert(this.playerPos);
    this.robots?.alert(this.playerPos);
    this.hostiles?.alert?.(this.playerPos);   // enemy squads hear it too
    this._lastShotAt = performance.now();
    // only a real bullet drives the body's shot animation — a grenade blast
    // also calls onGunshot (noise) and must not replay the rifle pose (tps.js)
    if (bullet) this._firedAt = this._lastShotAt;
  },
  robotTargets() { return this.robots?.targets() || []; },
  robotHit(r, amount, point, head) { return this.robots ? this.robots.damage(r, amount, point, head) : false; },
  /** enemy squads (SOLDIER COMBAT): same target contracts as zombies/robots */
  hostileTargets() { return this.hostiles?.targets() || []; },
  hitHostile(h, amount, point, head) {
    if (!h) return false;
    // co-op client: forward the shot — the host's squad sim decides (mirrors hitZombie)
    if (MP.inRoom() && !MP.amHost() && this.combat?.active) {
      MP.sendEvent('sshot', { t: h.id, d: Math.round(Math.min(200, amount)) }).catch(() => { /* room gone */ });
      return false;
    }
    return this.hostiles ? this.hostiles.damage(h, amount, point, head) : false;
  },
  /** densest zombie cluster within ~80 m of the player (MLRS fire missions) */
  mlrsTarget() {
    const zs = this.zombieTargets();
    let best = null, bestN = 0;
    for (const z of zs) {
      let n = 0, sx = 0, sz = 0;
      for (const q of zs) {
        if (Math.hypot(q.pos.x - z.pos.x, q.pos.z - z.pos.z) < 14) { n++; sx += q.pos.x; sz += q.pos.z; }
      }
      if (n > bestN) { bestN = n; best = { x: sx / n, z: sz / n }; }
    }
    return bestN >= 3 ? best : null;
  },
  zombieDamage(z, amount, point) {
    // co-op aware: routes through the hitZombie hook (clients forward to the
    // host), falling back to the local sim for single-player
    return this.hitZombie
      ? this.hitZombie(z, amount, point)
      : (this.zombieMgr ? this.zombieMgr.damage(z, amount, point) : false);
  },
  onWave(e) {
    waveUI.event(e);
    if (e.type === 'horde') hud.notify('MASSIVE HORDE INCOMING — HOLD YOUR GROUND');
    if (e.type === 'clear') {
      this.supplies?.earn(50);
      hud.menus.addXp?.(40 + 10 * Math.min(15, e.wave || 1));
      // later waves drain more ammo — the resupply scales with the wave
      weapon.addAmmo(Math.min(60, 20 + (e.wave || 1) * 2));
      this.health = Math.min(this.maxHealth, this.health + 25);
      hud.setHealth(this.health);
      audio.pickupBlip();
    }
  },
  onWaveCount(w, left, st) { waveUI.setCount(w, left, st); },
  onSuper() { hud.notify('SOMETHING BIG IS HUNTING YOU'); },
  onBoss() { hud.notify('BRUTE ALPHA HAS ENTERED THE ZONE'); },
  onBossDown() { hud.notify('BRUTE ALPHA DOWN — +250 CREDITS'); hud.menus.addXp?.(150); },
  onDragon(e) {
    if (e.type === 'spawn') hud.notify('THE BLACK DRAGON HAS COME — DODGE THE FIRE, SHOOT THE HEAD');
    if (e.type === 'enrage') hud.notify('THE DRAGON IS ENRAGED');
    if (e.type === 'dead') { hud.notify('BLACK DRAGON DOWN — +600 CREDITS'); this.supplies?.earn(600); hud.menus.addXp?.(400); this.kills += 10; }
  },
  onDragonHp(d) { hud.setBoss(d ? { name: 'BLACK DRAGON', pct: d.hp / d.maxHp } : null); },
  dragonTargets() { return this.dragon?.targets() || null; },
  dragonHit(amount, head) { return this.dragon ? this.dragon.damage(amount, head) : false; },
  onBossHp(z) { hud.setBoss(z ? { name: 'BRUTE ALPHA', pct: z.hp / z.maxHp } : null); },
  onZombieKilled() {
    this.kills++;
    const now = performance.now();
    this.streak = (now - (this._lastKillT || 0) < 4200) ? (this.streak || 0) + 1 : 1;
    this._lastKillT = now;
    hud.streak(this.streak);
    hud.feed(weapon?.def?.name);
    // wave-scaled bounty: 12 CR at wave 1 up to 40 CR late game; routes
    // through addCredits so the admin creditsMult config applies too
    const w = this.zombieMgr?.wave || 1;
    const pay = 10 + 2 * Math.min(15, w);
    if (hud.menus.addCredits) hud.menus.addCredits(pay);
    else this.supplies?.earn(pay);
    this.missions?.onKill();
    hud.menus.addXp?.(10 + Math.min(this.streak || 1, 6) * 2);
    hud.notify('ZOMBIE DOWN');
  },
  heal(amount) {
    if (this.dead) return;
    this.health = Math.min(this.maxHealth, this.health + amount);
    hud.setHealth(this.health);
    hud.notify(`+${amount} HEALTH`);
  },
  addAmmo(amount) {
    weapon?.addAmmo(amount);
    hud.notify(`+${amount} AMMO`);
  },
  /** can something at (x,y,z) physically reach the player? false when a wall/building is in between */
  canReach(x, y, z, to) {
    if (!weapon || !camera) return true;
    to = to || camera.position;   // default: the local player's camera (remote targets pass a point)
    const dir = new THREE.Vector3(to.x - x, to.y - y, to.z - z);
    const len = dir.length();
    if (len < 0.8) return true;
    dir.divideScalar(len);
    // buildings / big containers are 2D obstacle rectangles too, and not every prop is a raycast target:
    // a segment through one of those (unless an end sits inside it) is blocked
    const obs = game.obstacles;
    if (obs) {
      for (const o of obs) {
        const r = o.rect;
        if (!r || (r[2] - r[0]) * (r[3] - r[1]) < 6) continue;
        const inA = x > r[0] && x < r[2] && z > r[1] && z < r[3];
        const inB = to.x > r[0] && to.x < r[2] && to.z > r[1] && to.z < r[3];
        if (inA || inB) continue;
        let t0 = 0, t1 = 1;
        const dx = to.x - x, dz = to.z - z;
        for (const [p, q, lo, hi] of [[dx, x, r[0], r[2]], [dz, z, r[1], r[3]]]) {
          if (Math.abs(p) < 1e-9) { if (q < lo || q > hi) { t0 = 2; break; } continue; }
          let a = (lo - q) / p, b = (hi - q) / p;
          if (a > b) [a, b] = [b, a];
          t0 = Math.max(t0, a); t1 = Math.min(t1, b);
          if (t0 > t1) break;
        }
        if (t0 <= t1) return false;
      }
    }
    const rc = new THREE.Raycaster(new THREE.Vector3(x, y, z), dir, 0.05, len - 0.25);
    // cached solid-mesh list (the old path re-flattened every shootable on
    // EVERY call — ballistics.targets() keeps the same content, cached)
    if (rc.intersectObjects(this.ballistics ? this.ballistics.targets() : weapon._solidTargets(), false).length > 0) return false;
    // buildings the mesh test misses: a round never goes through a solid wall
    return wallDistance(this.obstacles, x, y, z, dir.x, dir.y, dir.z, len) >= len - 0.25;
  },
  /** sprint / slide = DODGE: a moving target is hard to claw. Zombies ask
   *  this right before their strike lands; 'slide' evades more than 'sprint'. */
  // the dodge mechanic was removed: running no longer dodges anything and nothing shows "DODGED"
  dodgeState() { return null; },
  onDodge() {},
  damagePlayer(dmg, src, kind = 'bullet') {
    if (this.dead || this.mode === 'drive' || this.mode === 'heli') return;
    this._lastHurtT = this.survived;             // shield + health regen clocks restart
    // ENERGY SHIELD: drains first — fully absorbed hits never touch kevlar
    // or health. Spill damage (or everything once the shield is down)
    // continues through the original pipeline below. Computed here only:
    // the single authority point for shield energy (same trust model as hp).
    if (this.shield) {
      const spill = this.shield.absorb(dmg, kind, src);
      if (spill < 0.01) return;                  // shield FX played, nothing further
      dmg = spill;
    }
    // kevlar plate: soaks 60% of every hit while the vest holds
    const soak = Math.min(this.armor || 0, dmg * 0.6);
    if (soak > 0) {
      this.armor -= soak;
      this.supplies?.setArmor?.(this.armor);
      hud.setArmor(this.armor);
    }
    this.health = Math.max(0, this.health - (dmg - soak));
    hud.setHealth(this.health);
    hud.hurt(hurtAngle(src));
    audio.hurtGrunt();
    if (this.health <= 0) killPlayer();
  },
  /** DEATHMATCH: the server owns hp — its verdict is applied verbatim (no
   *  local armour, no local simulation), keeping the standard hurt visuals. */
  dmDamage(serverHp, src, serverSh, absorbed) {
    if (this.dead) return;
    this._lastHurtT = this.survived;
    // ENERGY SHIELD: the server drained it first and sent its verdict (sh = energy left,
    // ab = what the shield took). Show the barrier reacting; hurt feedback only when
    // something got through to health.
    if (serverSh != null) this.shield?.serverHit(serverSh, src, absorbed);
    const hpNow = Math.max(0, Math.round(serverHp));
    const lost = hpNow < this.health - 0.5;
    this.health = hpNow;
    hud.setHealth(this.health);
    if (serverSh != null && !lost) return;
    hud.hurt(hurtAngle(src));
    audio.hurtGrunt();
    if (this.health <= 0) killPlayer();
  },
  hideViewmodel(hidden) {
    this._vmHidden = hidden;
    if (weapon?.gun) weapon.gun.visible = !hidden;
  },
  get truckCollider() {
    return this.truck ? this.truck.collider : null;
  }
};
// gun store: the weapon sim asks this before raising any gun
// (menus.s.guns is the owned list; index 0 bolt is standard issue)
game.gunOwned = (i) => hud.menus.gunOwned(i);
// online co-op: the host's zombie sim routes remote-player strikes through the server
game.zdmgTo = (to, d) => window.__online?.zdmg?.(to, d);

/** screen angle of an attacker for the hurt arrow: 0 = ahead, +90 = right */
function hurtAngle(src) {
  if (!src || !camera) return null;
  const f = new THREE.Vector3(); camera.getWorldDirection(f);
  const dx = src.x - camera.position.x, dz = src.z - camera.position.z;
  return Math.atan2(dx * -f.z + dz * f.x, dx * f.x + dz * f.z);
}

function controls_pos() {
  return new THREE.Vector3(
    CONFIG.spawn.position[0], CONFIG.world.eyeHeight, CONFIG.spawn.position[1]
  );
}

function killPlayer() {
  game.dead = true;
  game.clearRun?.();
  window.__online?.down?.();          // co-op: the room hears about my death at once
  controls.kill();
  weapon?.setFireHeld(false);
  audio.engineStop();
  audio.rotorStop?.();
  if (game.driveVeh) { game.driveVeh.driver = false; game.driveVeh = null; }
  if (game.mode === 'heli') game.apache?.dismiss();
  game.mode = 'walk';
  game.hideViewmodel(true);
  setTimeout(() => {
    game.missions?.abort();
    // dm: the dm death screen (killer + redeploy countdown) replaces this —
    // inDm covers the match-end edge where running already flipped false
    if (!window.__online?.inDm?.()) hud.die(game.kills, game.survived, zombieMgr.wave);
  }, 900);
  // co-op rule: a teammate still standing -> redeploy after 8 s; all dead -> the
  // normal death screen stays (each client owns its match end).
  // dm never auto-redeploys: the server decides respawn timing.
  setTimeout(() => {
    if (!game.dead || !window.__online?.running?.()) return;
    if (window.__online?.inDm?.()) return;
    if (window.__online?.othersAlive?.()) {
      respawnPlayer();
      hud.el.death?.classList.add('hidden');
      hud.notify('REDEPLOYED — SQUAD STILL ACTIVE');
    }
  }, 8000);
}

function respawnPlayer() {
  applyOperatorPerks();            // fresh deploy: re-apply the equipped operator
  game.dead = false;
  game.health = game.maxHealth;
  game.shield?.reset();            // fresh shield every deploy
  game.kills = 0;
  game.survived = 0; game._dragonTested = false;
  game.missions?.abort();
  audio.engineStop();
  // online co-op: the host must NOT reset the shared zombie sim on redeploy
  if (!window.__online?.running?.()) zombieMgr.reset();
  // soldier combat keeps its fight across a redeploy: squads stay, zombie
  // waves stay frozen while the mode is active
  if (game.combatMode) game.combat?.freezeZombies(true);
  game.supplies.reset();
  game.soldiers?.healAll();   // the squad redeploys with the operator
  game.robots?.reset();       // hostile units power back up
  game.dragon?.reset();
  game.grenades?.reset();
  waveUI.reset();
  weapon.reset();
  pickups.reset();
  truck.reset();
  game.hmmwvs?.reset();
  game.apache?.reset();
  game.mlrs?.reset();
  game.driveVeh = null;
  game.mode = 'walk';
  hud.setVehHp(null);
  hud.setHealth(game.maxHealth);
  controls.respawn();
  game.hideViewmodel(false);
  hud.showDrivePrompt(false);
  hud.setDriveMode(false);
  window.__online?.up?.();            // co-op: the room hears that I am back up (dm: server-driven, no-op)
}
// dm: the respawn event handler in net2/online.js reuses the full local redeploy
window.__dmRespawn = respawnPlayer;   // also mirrored on game below (same function)
game.dmRespawn = respawnPlayer;

/** push the equipped operator's field perk into the live game (speed, HP cap,
 *  starting armour). Called at boot, on every deploy and on respawn. */
function applyOperatorPerks() {
  const p = operatorPerks(loadOpState().equipped) || {};
  game.perks = p;
  game.maxHealth = 100 + (p.hp || 0);
  if (controls) controls.sprintMult = p.sprint || 1;
  if (game.supplies) {
    // WARDEN-X grants 50 armour on deploy; everyone else keeps the vest they bought
    game.armor = p.armor ? Math.max(game.supplies.armor || 0, p.armor) : (game.supplies.armor || 0);
    game.supplies.setArmor?.(game.armor);
    hud.setArmor(game.armor);
  }
}

/** merge the cloud operator state (players/{uid}.ops) into this device */
function adoptCloudOps(prof) {
  const co = prof?.ops;
  if (!co || typeof co !== 'object') return;
  const ids = OPERATORS.map((o) => o.id);
  const st = loadOpState();
  st.owned = [...new Set([...(st.owned || []), ...((co.owned || []).filter((id) => ids.includes(id)))])];
  if (ids.includes(co.equipped)) st.equipped = co.equipped;
  saveOpState(st);
}

/** merge the cloud soldier roster (players/{uid}.soldier) into this device */
function adoptCloudSoldier(prof) {
  const cs = prof?.soldier;
  if (!cs || typeof cs !== 'object') return;
  const ids = SOLDIERS.map((s) => s.id);
  const st = loadSoldierState();
  st.owned = [...new Set([...(st.owned || []), ...((cs.owned || []).filter((id) => ids.includes(id)))])];
  if (ids.includes(cs.equipped)) st.equipped = cs.equipped;
  saveSoldierState(st);
}

/* ------------------------------------------------------------- boot */
let pad, fpbody, tps, controls, weapon, zombieMgr, pickups, truck, effects, houses, portFx;

(async () => {
  hud.setProgress(0.05, 'growing the overgrown district...');
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  // item 4/7: Ashford was applied to CONFIG above (before renderer boot)
  if (isAshford) hud.setProgress(0.05, 'walking the abandoned streets...');
  else if (zoneId === 'ironcast') hud.setProgress(0.05, 'rolling through the base gates...');
  else if (zoneId === 'granite') hud.setProgress(0.05, 'climbing the burnt skyline...');
  else if (zoneId === 'foundry') hud.setProgress(0.05, 'entering the sodium yard...');
  else if (zoneId === 'breakwater') hud.setProgress(0.05, 'stepping off the boat train...');

  const world = await buildWorld({ scene, quality }, (p, msg) => {
    hud.setProgress(0.05 + p * 0.45, msg || 'loading assets...');
  }, loader);
  game.shootables = world.shootables;
  game.obstacles = world.obstacles;
  game.ballistics = new Ballistics(game);   // after shootables/obstacles exist
  game.invalidateBallistics = () => game.ballistics?.invalidate();
  if (zoneRt?.extras) {
    // multi-storey kit FIRST: buildStructures() resets the heights registry,
    // so zones that combine structures with climbable container tops
    // (breakwater) must build containers → structures → extras
    buildStructures(scene, world.shootables, game.obstacles);
    structureProps(scene, world.shootables, game.obstacles);
    hud.setProgress(0.5, 'raising the structures...');
    zoneRt.extras(scene, world.shootables, game.obstacles);
  }
  if (isAshford) {
    houses = createHouses(scene, world.shootables, game.obstacles, game);
  }

  hud.setProgress(0.52, 'burning the wreckage...');
  effects = buildEffects(scene, quality);
  game.obstacles.push(...effects.obstacles);
  // ground realism: contact shadows under walls/props + scattered cracks, stains, leaves, wet patches (2 draw calls total)
  if (!/[?&]nodecals\b/.test(location.search)) { buildContactShadows(scene, game.obstacles); buildDecals(scene, game.obstacles, quality); }
  portFx = (CONFIG.portFx && !/[?&]nofx\b/.test(location.search)) ? buildPortFx(scene, quality, CONFIG.portFx) : null;   // Salvage Yard: burning stacks + black smoke

  // batch the static world (sky and smoke move, so they stay as they are)
  mergeStatic(scene, scene.children.filter((o) => o !== camera && !o.isLight && !o.userData.dynamic), world.shootables);
  // phone shadow budget: census of static casters BEFORE dynamic pools spawn
  // (zombies/soldiers/vehicles/avatars keep casting regardless of budget)
  censusStaticShadowCasters(scene);

  hud.setProgress(0.56, 'parking the pickup...');
  truck = new Truck({ scene, game, audio });
  await truck.load(loader);
  truck.saveHome();
  game.truck = truck;
  // ADVANCED ENERGY SHIELD: personal force field for every deploy (visual
  // energy layer inside damagePlayer — absorbs hits before kevlar/health)
  game.shield = new Shield({ game, hud, audio, scene, camera, quality: quality.current });
  game.shield.reset();
  // military convoy: drivable HMMWVs parked on clear road in every zone (CONFIG.hmmwvSpots)
  const isIroncast = zoneId === 'ironcast' || zoneId === 'breakwater';   // base-only extras: robots, Apache, M270
  let hmmwvs = null;
  {   // every zone now parks a convoy (ironcast keeps the built-in base spots, others use CONFIG.hmmwvSpots)
    hmmwvs = new HMMWVs({ scene, game, audio });
    game.hmmwvs = hmmwvs;
    hmmwvs.load(loader).then(() => {
      for (const h of hmmwvs.vehicles) hmmwvs.mountTurret(h, loader);
    }).catch((e) => console.warn('hmmwv', e));
  }
  game.supplies = createSupplies({ game, hud, audio, menus: hud.menus });
  applyControlLayout(); setTimeout(applyControlLayout, 1500);   // saved touch-button positions
  // kevlar: live armor value mirrors the persisted vest in the wallet
  game.armor = game.supplies.armor;
  game.supplies.onPlate = () => {
    game.armor = game.supplies.armor;
    hud.setArmor(game.armor);
  };
  game.operators = createOperators({ game, audio, menus: hud.menus });
  // soldier roster pane (SOLDIER COMBAT identities) — same shop pattern
  game.soldierSelect = createSoldierSelect({ game, audio, menus: hud.menus });
  // operator bought/equipped -> mirror into the cloud profile immediately
  addEventListener(OP_EVENT, () => {
    applyOperatorPerks();                            // perks go live on the next deploy
    Save.saveProfile({ ops: loadOpState() }, true);
  });
  // soldier bought/equipped -> mirror too, so rooms + other devices see the pick
  addEventListener(SOLDIER_EVENT, () => {
    Save.saveProfile({ soldier: loadSoldierState() }, true);
  });
  hud.menus.addCredits = (n) => game.supplies?.earn(Math.round(n * (gameCfg?.creditsMult || 1) * (game.perks?.credits || 1)));   // battle pass + daily payouts + operator perk
  hud.menus.spendCredits = (n) => !!game.supplies?.spend(n);   // store: weapons + upgrades
  // co-op room helpers (multiplayer lobby lives in the menu sheet)
  hud.inCoopRun = () => hud.el.start.classList.contains('hidden') && !game.dead;
  hud.onCoopStart = () => {
    if (gameCfg?.maintenance) { hud.notify('MAINTENANCE MODE — BACK SOON'); return; }
    // co-op deploy: clients render the host's zombie simulation
    const snap = window.__mp?.snapshot?.();
    if (MP.inRoom() && snap?.meta.state === 'playing') zombieMgr.setRemote(!MP.amHost());
    if (game.dead) {                     // fresh deploy after a previous death
      respawnPlayer();
      hud.el.death?.classList.add('hidden');
      MP.setSelf({ hp: 100, alive: true });
    }
    hud.deploy?.();
  };
  import('./net2/online.js').then((m) => m.mountOnline({ menus: hud.menus, hud, audio, game, get zombieMgr() { return zombieMgr; }, getAvatars: () => avatars,
    getRadar: () => radar,
    getControls: () => controls,
    getPose: () => { const c = coopState(), ms = controls.moveState;
      // y is the eye height the REMOTE renderer expects (foot + eyeHeight):
      // sending camera.y raw would make every slide/crouch camera dip sink
      // the remote avatar into the floor — posture travels via `anim` instead
      return { x: c.x, y: controls.groundY + CONFIG.world.eyeHeight, z: c.z, yaw: c.ry, weapon: (weapon && Number.isInteger(weapon.cur) ? weapon.cur : 0),
        anim: animState() }; } })).catch((e) => console.warn('online tab', e));
  window.__mp = MP;                  // E2E/integration test hook
  window.__game = game;              // E2E/integration test hook

  /* ---- multiplayer runtime: needs only the RTDB fast lane. Wires here —
     before the Firestore probe — so rooms work even when cloud saves flake;
     the save/rank parts degrade separately below. ---- */
  let avatars = new RemoteAvatars(scene);
  // live test hook: initBackend() replaces the instance later, so expose a getter
  Object.defineProperty(window, '__avatars', { get: () => avatars, configurable: true });   // E2E/integration test hook
  onRemoteUpdate((list) => { if (!MP.inRoom() && !window.__online?.active()) avatars.sync(list); });
  MP.onPeerState((list) => {
    if (MP.inRoom() && avatars) {
      avatars.sync(list.map((p) => ({
        uid: p.uid, name: p.name, x: p.state.x, z: p.state.z,
        y: (p.state.y ?? 1.7) - 1.7,          // storey foot height for vertical maps
        ry: p.state.yaw, hp: p.hp, kills: p.kills, weapon: p.weapon,
        alive: p.alive, mode: p.state.anim || 'walk',
        sh: p.state.sh, so: p.state.so,       // shield % + ON flag for the remote bubble (display-only)
        op: p.op, sld: p.sld                  // soldier identity travels with the player record
      })));
    }
  });
  MP.provideZombies(() => zombieMgr.netSnapshot());

  /* ---- DEATHMATCH (PvP): shooter claims hits, victim applies damage ---- */
  const DM_GOAL = 15;
  const isDM = () => { const sn = MP.inRoom() ? window.__mp.snapshot() : null; return !!sn && sn.meta.mode === 'dm' && sn.meta.state === 'playing'; };
  const selfId = () => window.__mp.snapshot()?.selfUid;
  game.playerTargets = () => {
    if (!isDM()) return [];
    const out = [];
    for (const [uid, a] of avatars.map) if (a.data?.alive !== false) out.push({ uid, pos: a.root.position });
    return out;
  };
  const dmPending = new Map();
  game.playerHit = (uid, dmg) => {
    if (dmPending.has(uid)) { dmPending.set(uid, dmPending.get(uid) + dmg); return; }
    dmPending.set(uid, dmg);
    setTimeout(() => {          // batch pellets of one trigger pull into a single event
      const d = dmPending.get(uid) || 0; dmPending.delete(uid);
      MP.sendEvent('hit', { target: uid, dmg: Math.round(Math.min(200, d)), w: hud.menus.s.weapon });
    }, 30);
  };
  const dmSpawns = [[0, 26], [0, -6], [0, -30], [0, -60]];
  let dmOver = false;
  function dmRespawn() {
    respawnPlayer();
    hud.el.death?.classList.add('hidden');
    const foes = [...avatars.map.values()].map((a) => a.root.position);
    let best = dmSpawns[0], bd = -1;
    for (const c of dmSpawns) {
      const d = foes.length ? Math.min(...foes.map((f) => Math.hypot(f.x - c[0], f.z - c[1]))) : 0;
      if (d > bd) { bd = d; best = c; }
    }
    controls.position.x = best[0]; controls.position.z = best[1];
    MP.setSelf({ hp: 100, alive: true });
    MP.sendEvent('respawn', {});
    controls.lock?.();
  }
  setInterval(() => {            // PvP: no zombies, scoreboard, win check
    if (!isDM()) return;
    if (!zombieMgr.remote) zombieMgr.setRemote(true);
    const sn = window.__mp.snapshot();
    hud.setCoopSquad?.(sn.players.map((p) => ({
      name: p.name, hp: p.hp ?? 100, alive: p.alive, kills: p.kills || 0,
      self: p.uid === sn.selfUid, host: sn.meta.hostUid === p.uid
    })).sort((a, b) => b.kills - a.kills));
    const top = sn.players.reduce((m, p) => ((p.kills || 0) > (m?.kills || 0) ? p : m), null);
    if (top && (top.kills || 0) >= DM_GOAL && !dmOver) {
      dmOver = true;
      hud.notify(`${top.name} WINS THE MATCH (${top.kills} KILLS)`);
      if (MP.amHost()) setTimeout(() => { MP.endMatch(); MP.forgetRoom(); }, 7000);
    }
  }, 1000);
  game.onHostWave = (w) => MP.setWave(w);
  // damage split: the host's zombie pool is authoritative; clients forward
  // their hits as validated shot events and let the host decide
  const baseDamage = (z, amount, point) =>
    zombieMgr ? zombieMgr.damage(z, amount, point, true) : false;
  game.hitZombie = (z, amount, point) => {
    if (window.__online?.active()) return window.__online.hitZombie(z, amount, point, baseDamage);
    if (MP.inRoom() && game.mode === 'walk' && !game.dead
      && window.__mp.snapshot()?.meta.state === 'playing') {
      if (MP.amHost()) return baseDamage(z, amount, point);
      if (z?.netid) {
        MP.sendEvent('shot', {
          x: +camera.position.x.toFixed(1), y: +camera.position.y.toFixed(1),
          z: +camera.position.z.toFixed(1), yaw: +(controls.yaw || 0).toFixed(2),
          w: hud.menus.s.weapon, target: z.netid, dmg: Math.round(Math.min(200, amount))
        });
        if (point) zombieMgr.fxHit(point);   // optimistic blood; host confirms the kill
      }
      return false;   // the host decides
    }
    return baseDamage(z, amount, point);
  };
  const fxPoint = new THREE.Vector3();   // reused scratch vector (no per-shot GC)
  MP.onEvent((e) => {
    const selfUid = window.__mp.snapshot()?.selfUid || window.__mp.debugInfo().joinedUid;
    // host resolves forwarded shots: validate range, apply to the sim, credit
    if (e.type === 'shot' && e.target && e.uid !== selfUid && MP.amHost()) {
      const z = zombieMgr.zombies.find((q) => q.netid === e.target);
      if (z?.active && Math.hypot(z.pos.x - e.x, z.pos.z - e.z) < 80) {
        fxPoint.set(z.pos.x, 1.2, z.pos.z);
        const killed = zombieMgr.damage(z, Math.max(0, Math.min(200, e.dmg || 0)), fxPoint, false);
        if (killed) MP.hostCreditKill(e.uid);
      }
    }
    // SOLDIER COMBAT stream: host fields squads, clients mirror + forward hits
    if (e.type === 'sstate' && e.uid !== selfUid && !MP.amHost()) {
      game.combat?.applyNet(e);
    }
    if (e.type === 'sshot' && e.uid !== selfUid && MP.amHost()) {
      const killed = game.combat?.netShot(e.t, e.d);
      if (killed) MP.hostCreditKill(e.uid);
    }
    if (isDM()) {
      if (e.type === 'hit' && e.target === selfUid && e.uid !== selfUid && !game.dead) {
        const sp = window.__mp.snapshot().players.find((p) => p.uid === e.uid)?.state;
        game.damagePlayer(Math.max(0, Math.min(200, e.dmg || 0)), sp ? { x: sp.x, z: sp.z } : null);
        if (game.dead) {
          const killer = e.uid;
          MP.setSelf({ alive: false });
          MP.sendEvent('death', { target: killer });
          setTimeout(dmRespawn, 4000);
        }
      }
      if (e.type === 'death' && e.target) {
        const ps = window.__mp.snapshot().players;
        const victim = ps.find((p) => p.uid === e.uid), killer = ps.find((p) => p.uid === e.target);
        if (victim && killer) hud.feed(killer.name.slice(0, 10), victim.name.slice(0, 10));
        if (e.target === selfUid && e.uid !== selfUid) {
          MP.setSelf({ kills: (killer?.kills || 0) + 1 });
          hud.notify(`YOU ELIMINATED ${victim?.name || 'ENEMY'}`);
          hud.menus.addXp?.(25);
        }
      }
      return;
    }
    if (e.type === 'zstate' && zombieMgr.remote) zombieMgr.applyNet(e.z);   // host's zombie stream
    // host migration finished here: this client now runs the simulation
    if (e.type === 'host-promoted') {
      zombieMgr.setRemote(false);
      hud.notify('YOU ARE NOW HOST — SIMULATION MOVED HERE');
    }
    if (e.type === 'wave' && !MP.amHost()) hud.notify(`WAVE ${e.wave} — INCOMING`);
    if (e.type === 'death') {
      const down = window.__mp.snapshot()?.players.find((p) => p.uid === e.uid);
      if (down && down.uid !== selfUid) hud.notify(`${down.name} IS DOWN`);
    }
    if (e.type === 'respawn' && game.dead) {
      respawnPlayer();
      MP.setSelf({ hp: 100, alive: true });
      hud.notify('WAVE CLEARED — REDEPLOYED');
    }
  });
  // clients take damage from the room (host writes hp when its zombies hit);
  // the host's own health stays purely local
  let lastHp = 100, lastAlive = true;
  MP.onRoomState((snap) => {
    if (!MP.inRoom() || !snap || snap.meta.state !== 'playing' || snap.meta.mode === 'dm' || MP.amHost()) return;
    const meP = snap.players.find((p) => p.uid === snap.selfUid);
    if (!meP || !hud.inCoopRun()) return;
    if (meP.hp < lastHp) game.damagePlayer(lastHp - meP.hp);
    else if (meP.hp > lastHp) game.health = Math.min(100, game.health + (meP.hp - lastHp));
    lastHp = meP.hp;
    if (!meP.alive && lastAlive && !game.dead) {
      lastAlive = false;
      game.damagePlayer(9999);
      MP.setSelf({ alive: false });
      MP.sendEvent('death', {});
    }
    if (meP.alive && !lastAlive) { lastAlive = true; }
  });
  // host: zombies in ATTACK state next to a teammate drain that teammate's hp
  setInterval(() => {
    if (!MP.inRoom() || !MP.amHost()) return;
    const snap = window.__mp.snapshot();
    if (snap?.meta.state !== 'playing' || snap.meta.mode === 'dm') return;
    const targets = snap.players.filter((p) => p.uid !== snap.selfUid && p.alive && p.state);
    for (const z of zombieMgr.zombies) {
      if (!z.active || z.state !== 2 /* STATE.ATTACK */) continue;
      for (const p of targets) {
        const sameFloor = Math.abs(((p.state.y ?? 1.7) - 1.7) - (z.footY || 0)) < 2;
        if (sameFloor && Math.hypot(z.pos.x - p.state.x, z.pos.z - p.state.z) < 2.2) {
          MP.hostSetPlayer(p.uid, { hp: Math.max(0, (p.hp ?? 100) - 12) });
          break;
        }
      }
    }
  }, 800);
  // squad panel + wave-end revives + match persistence (host)
  let prevWs = null;
  setInterval(() => {
    // "left co-op": must ignore ONLINE-tab matches — they are not Firebase rooms
    if (!MP.inRoom() && !window.__online?.active()) {
      if (zombieMgr.remote) zombieMgr.setRemote(false);
      // adopted a soldier-combat match from a room that is now gone: end it
      if (game.combat?.active && game.combat.netAdopted) game.combat.stop();
    }
    if (window.__online?.active()) return;   // the ONLINE tab owns squad panel + waves
    const snap = MP.inRoom() ? window.__mp.snapshot() : null;
    if (snap?.meta.mode === 'dm' && snap.meta.state === 'playing') { hud.setCoopBar?.({ code: snap.code, ping: MP.ping() }); return; }
    hud.setCoopSquad?.(!snap ? null : snap.players.map((p) => ({
      name: p.name, hp: p.hp ?? 100, alive: p.alive,
      self: p.uid === snap.selfUid, host: snap.meta.hostUid === p.uid
    })));
    hud.setCoopBar?.(snap ? { code: snap.code, ping: MP.ping() } : null);
    if (!snap || snap.meta.state !== 'playing' || snap.meta.mode === 'dm') return;
    const ws = zombieMgr.wState;
    const allDead = snap.players.every((p) => !p.alive);
    if (MP.amHost()) {
      if (prevWs && prevWs !== 'rest' && ws === 'rest') {   // wave cleared
        for (const p of snap.players) {
          if (p.uid !== snap.selfUid && !p.alive) {
            MP.hostSetPlayer(p.uid, { alive: true, hp: 100 });
            MP.sendEvent('respawn', {});
          }
        }
        if (game.dead) { respawnPlayer(); MP.setSelf({ hp: 100, alive: true }); }
      }
      if (allDead) {
        Save.submitMatch({
          room: snap.code, zone: snap.meta.zone, wave: snap.meta.wave,
          players: snap.players.map((p) => ({ name: p.name, kills: p.kills || 0 }))
        });
        MP.endMatch();
        MP.forgetRoom();
        hud.notify('MATCH ENDED');
      }
    }
    prevWs = ws;
  }, 1000);
  // dropped from a live match <30s ago? rejoin it automatically
  MP.autoRejoin(hud.menus.s.name).then((code) => {
    if (code) hud.notify(`RECONNECTED TO ROOM ${code}`);
  });
  window.addEventListener('pagehide', () => {
    try { sessionStorage.setItem('wz-leftAt', String(Date.now())); } catch { /* private mode */ }
    leaveNet();
    stopPresence();
    Save.saveProfile(cloudProfile(), true);
  });

  tps = new ThirdPerson(scene, game);
  game.tps = tps;
    game.hud = hud;
  hud.onCamToggle = () => tps.toggle();
  window.__tps = tps;
  addEventListener('keydown', (e) => { if (e.code === 'KeyV' && !e.repeat) tps.toggle(); });
  // ENERGY SHIELD is manual: T key / SHIELD button / pad BACK
  hud.onShield = () => game.shield?.toggle();
  addEventListener('keydown', (e) => { if (e.code === 'KeyT' && !e.repeat && !e.ctrlKey && !/INPUT|TEXTAREA/.test(e.target?.tagName || '') && !game.dead) game.shield?.toggle(); });

  hud.setProgress(0.62, 'staging ammunition...');
  pickups = new AmmoPickups({ scene, game, audio }, loader);
  await pickups.load(loader);
  pickups.audio = audio;

  hud.setProgress(0.68, 'raising the dead...');
  zombieMgr = new ZombieManager({ scene, quality, audio, game }, loader,
    (p, msg) => hud.setProgress(0.68 + p * 0.17, msg));
  await zombieMgr.load();
  game.zombieMgr = zombieMgr;
  zombieMgr.loadSuper();   // 10 MB brute model: fetch in the background
  // BLACK DRAGON wave boss (2 MB, loads in the background; solo / co-op host only)
  game.dragon = new Dragon({ scene, game, audio });
  // the model is only fetched when it is about to be needed (wave 9+ of each ten, or ?dragon): saves memory on phones
  game.dragon.ensureLoaded = () => (game.dragon._lp ||= game.dragon.load(loader).catch((e) => { console.warn('dragon', e); game.dragon.failed = true; }));
  window.__dragon = game.dragon;

  hud.setProgress(0.9, 'briefing the squad...');
  game.muzzleFx = new MuzzleFX(scene, quality);
  game.soldiers = new Soldiers({ scene, game, audio });
  game.soldiers.spawnZoneSquad(zoneId);   // patrol the military posts (ironcast)

  // hostile killbots + the ROBOT COMMANDER (ironcast sectors)
  game.robots = new Robots({ scene, game, audio });
  game.robots.load(loader).then(() => { if (isIroncast) game.robots.spawnZonePatrol(); });

  // SOLDIER COMBAT: enemy military squads + the match director that fields
  // them wave by wave (mode selected on the GAME MODE screen)
  game.hostiles = new Hostiles({ scene, game, audio });
  game.combat = new Combat({ game, hud, audio, hostiles: game.hostiles, waveUI });
  game.storm = new Storm({ game, hud, audio, scene, camera });
  game.loot = new Loot({ game, hud, audio, scene });
  game.relay = new Relay({ game, hud, audio, scene, camera, getWeapon: () => weapon });

  // AH-64D air support: patrols the base, answers support calls, does
  // extraction flights (loaded async; patrols start when it's ready)
  if (isIroncast) {
    const apache = new Apache({ scene, game, audio });
    game.apache = apache;
    apache.load(loader).catch((e) => console.warn('apache', e));
    // M270 heavy support: abandoned on the north apron until you capture it
    const mlrs = new MLRS({ scene, game, audio });
    game.mlrs = mlrs;
    mlrs.load(loader).catch((e) => console.warn('mlrs', e));
  }

  hud.setProgress(0.88, 'arming operator...');
  controls = new FPControls(camera, renderer.domElement, game.obstacles, hud);
  game.drop = new Drop({ game, controls, hud, audio, scene, camera });
  controls.onSkydiveJump = () => game.drop.pull();
  pad = new GamepadInput({ controls, game, hud });
  window.__controls = controls;      // E2E/integration test hook (crouch/slide/jump)
  game.playerPos = controls.position;
  game.controls = controls;
  const weaponInst = new Weapon(camera, controls, audio, quality, world.shootables, hud, game);
  weapon = weaponInst;
  window.__fpbody = fpbody = new FpBody(weaponInst.viewScene);
  game.weapon = weaponInst;
  await weapon.load(loader);
  // frag grenades: pooled throwables, count + purchase live in supplies
  game.grenades = createGrenades({
    game, camera, controls, audio, hud, weapon: weaponInst, supplies: game.supplies
  });
  // compile every shader now, so the first zombie or gun swap doesn't freeze
  hud.setProgress(0.95, 'warming up...');
  const hidden = [];
  for (const root of [scene, weapon.viewScene]) {
    root.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
  }
  renderer.compile(scene, camera);
  renderer.compile(weapon.viewScene, weapon.viewCamera);
  hidden.forEach((o) => { o.visible = false; });
  hud.setProgress(1, 'ready');

  // skip drawing zombies that are off screen
  const frustum = new THREE.Frustum();
  const viewProj = new THREE.Matrix4();
  const bounds = new THREE.Sphere(new THREE.Vector3(), 2);
  const cullZombies = () => {
    camera.updateMatrixWorld();
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProj);
    for (const z of zombieMgr.zombies) {
      if (!z.active) continue;
      bounds.center.set(z.pos.x, 1, z.pos.z);
      z.obj.visible = frustum.intersectsSphere(bounds);
    }
  };

  // wire input events
  const fireAction = () => {
    if (game.mode === 'drive') {
      const veh = game.driveVeh || game.truck;
      if (veh === truck) truck.fireTurret(camera);
      else game.hmmwvs?.fireTurret(veh, camera);
    } else weapon.tryFire();
  };
  controls.onFire = () => { if (!game.paused) fireAction(); };
  controls.onFireHeld = (v) => weapon.setFireHeld(v);
  controls.onAds = (v) => weapon.setAds(v);
  controls.onReload = () => weapon.reload();
  // ---- knife swipe (CoD-style melee): 2.4 m cone in front, 2 hits kill a walker
  let meleeCd = 0;
  const doMelee = () => {
    if (game.paused || game.dead || game.mode !== 'walk') return;
    const now = performance.now();
    if (now < meleeCd) return;
    meleeCd = now + 700;
    weapon.meleeT = 0;
    audio.meleeSwish();
    hud.slash?.();
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) return;
    fwd.normalize();
    const p = controls.position;
    let best = null, bd = 1e9, kind = 'z';
    const consider = (o, k) => {
      const dx = o.pos.x - p.x, dz = o.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d > 2.4 || d < 1e-3 || (dx * fwd.x + dz * fwd.z) / d < 0.5) return;      // ~60 deg cone
      if (d < bd) { bd = d; best = o; kind = k; }
    };
    for (const z of zombieMgr?.zombies || []) if (z.active && z.hp > 0 && z.variant !== 'NPC') consider(z, 'z');
    for (const r of game.robots?.robots || []) if (r.hp > 0 && !r.dead) consider(r, 'r');
    for (const h of game.hostiles?.squads || []) if (h.hp > 0 && h.state !== 5) consider(h, 'h');
    if (!best) return;
    audio.meleeHit();
    const pt = new THREE.Vector3(best.pos.x, p.y - 0.5, best.pos.z);
    if (kind === 'r') game.robotHit(best, 22, pt, false);
    else if (kind === 'h') game.hitHostile(best, 55, pt);
    else {
      game.hitZombie(best, 55, pt);
      if (best.hp > 0 && best.pos) { best.pos.x += fwd.x * 0.7; best.pos.z += fwd.z * 0.7; }   // shove back
    }
  };
  controls.onMelee = doMelee;
  controls.onWeaponKey = (idx) => weapon.switchTo(idx);
  const wheel = initWeaponWheel({ weapon, game, controls });
  const doPause = () => {
    if (game.dead || game.paused || !hud.el.start.classList.contains('hidden')) return;
    game.paused = true;
    weapon.setFireHeld(false);
    audio.ctx?.suspend?.();
    hud.showPause(game.kills, game.survived);
  };
  controls.onPause = doPause;
  // minimised / app switched: pause so zombies don't eat you in the background
  document.addEventListener('visibilitychange', () => { if (document.hidden) doPause(); });
  hud.onPauseBtn = () => { document.exitPointerLock?.(); doPause(); };
  hud.onLoadoutPick = (i) => weapon.switchTo(i);
  let soundOn = true;
  const applySound = () => { if (audio.master) audio.master.gain.value = soundOn ? 0.85 : 0; };
  hud.onSound = (on) => { soundOn = on; applySound(); };
  soundOn = hud.menus.s.sound;
  controls.onInteract = () => tryInteract();
  const radar = new Radar({ hud, game, camera });
  const lockon = new LockOn({ camera, controls, game, weapon, hud });
  const missions = new Missions({
    scene, game, hud, zombieMgr, camera, audio,
    nav: { isWalkable },
    zone: zoneId,   // deployed zone decides which missions are offered
    onDone: (id) => hud.menus.markMissionDone(id)
  });
  game.missions = missions;
  // military hooks into the mission framework
  game.onRobotKill = () => missions.onRobotKill();            // killbots objectives
  game.onMlrsDestroyed = () => {                              // lose condition for m11
    if (missions.active?.id === 'm11') {
      hud.banner('warning', 'MISSION FAILED', 'THE MLRS WAS DESTROYED');
      missions.abort();
    }
  };
  game.onMlrsSecured = () => hud.menus.addXp?.(120);
  controls.onLock = hud.onLock = () => { if (!game.paused && game.mode === 'walk' && !game.dead) lockon.toggle(); };

  /* ---- resume run: Android may kill the page while minimised, so keep a
     small snapshot (wave, health, ammo, kills, position) and restore it ---- */
  const RUN_KEY = 'wz.run.v1';
  const saveRun = () => {
    try {
      if (game.dead || MP.inRoom() || window.__online?.active?.() || !hud.el.start.classList.contains('hidden')) return;
      if (game.missions?.active || (zombieMgr.wave || 0) < 1) return;
      const p = controls.position;
      localStorage.setItem(RUN_KEY, JSON.stringify({
        t: Date.now(), zone: zoneId, wave: zombieMgr.wave, kills: game.kills, surv: game.survived,
        hp: game.health, cur: weapon.cur, x: p.x, z: p.z,
        ammo: weapon.defs.map((d) => [d._st.mag, d._st.reserve])
      }));
    } catch (e) { /* storage unavailable */ }
  };
  const clearRun = () => { try { localStorage.removeItem(RUN_KEY); } catch (e) { /* */ } };
  const restoreRun = () => {
    try {
      const r = JSON.parse(localStorage.getItem(RUN_KEY) || 'null');
      clearRun();
      if (!r || r.zone !== zoneId || Date.now() - r.t > 30 * 60 * 1000) return;
      zombieMgr.wave = Math.max(0, r.wave - 1); zombieMgr.restT = 3;
      game.kills = r.kills || 0; game.survived = r.surv || 0;
      game.health = Math.max(20, r.hp || 100); hud.setHealth(game.health);
      r.ammo?.forEach((a, i) => { const st = weapon.defs[i]?._st; if (st) { st.mag = a[0]; st.reserve = a[1]; } });
      if (r.cur > 0 && game.gunOwned?.(r.cur)) weapon.switchTo(r.cur);
      weapon.hud.setAmmo(weapon.mag, weapon.reserve);
      controls.position.x = r.x; controls.position.z = r.z;
      hud.notify(`RUN RESTORED — WAVE ${r.wave}`);
    } catch (e) { console.warn('restore', e); }
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveRun(); });
  window.addEventListener('pagehide', saveRun);
  setInterval(() => { if (!game.paused) saveRun(); }, 5000);
  game.clearRun = clearRun;

  hud.onStart = () => {
    if (gameCfg?.maintenance) { hud.notify('MAINTENANCE MODE — BACK SOON'); return; }
    audio.init(); audio.ctx?.resume?.(); applySound();
    applyOperatorPerks();   // equipped operator's perk applies to this deploy
    const mission = hud.missionToStart;
    hud.missionToStart = null;
    controls.lock();
    // online deathmatch is players only: no AI squads, no campaign op, no saved solo run
    if (window.__online?.inDm?.()) { game.combat?.stop(); return; }
    // GAME MODE screen: 'soldier' deploys against enemy military squads.
    // Campaign operations are zombie ops; in co-op rooms the host fields the
    // shared squads and clients adopt them from the room stream.
    const mode = mission ? 'zombie' : hud.menus.s.gamemode;
    if (mode === 'soldier' && (!MP.inRoom() || MP.amHost())) {
      game.combat?.start(hud.menus.s.cdiff);
    } else if (game.combat?.active && !game.combat.netAdopted) {
      game.combat.stop();   // switching back to zombie mode
    }
    if (mission) missions.start(mission);   // campaign deploy (free roam = no mission)
    else if (mode !== 'soldier') restoreRun();
  };
  hud.onResume = () => { game.paused = false; audio.ctx?.resume?.(); controls.lock(); };
  hud.onFire = () => { if (!game.paused) fireAction(); };
  hud.onFireHeld = (v) => weapon.setFireHeld(v);
  hud.onAds = (v) => { if (!game.paused && !game.dead && game.mode === 'walk') weapon.setAds(v); else weapon.setAds(false); };   // touch AIM button (was never wired — only the mouse/pad reached weapon.setAds)
  hud.onReload = () => weapon.reload();
  hud.onSwitch = () => weapon.cycleWeapon(1);
  hud.onSlide = () => { if (game.paused || game.dead || game.mode !== 'walk') return; controls.slide(); };
  controls.onSlide = () => audio.slide();
  hud.onCrouch = () => { if (game.paused || game.dead || game.mode !== 'walk') return; controls.toggleCrouch(); };
  controls.onCrouchChange = (on) => hud.setCrouchActive(on);
  hud.onJump = () => { if (!game.paused && game.mode === 'walk') controls.jump(); };
  hud.onInteract = () => tryInteract();
  hud.onRedeploy = () => { game.paused = false; audio.ctx?.resume?.(); respawnPlayer(); controls.lock(); };
  // leaving the driver seat: put the held weapon back into the ammo HUD
  hud.onDriveHudOff = () => {
    const st = weapon.state;
    hud.setAmmo(st.mag, st.reserve);
    hud.setWeapon(weapon.def.name);
  };

  // soft return to the main menu (from pause or the death screen):
  // reset the run, keep every asset loaded, show the menu over the live world
  const backToMenu = () => {
    document.exitPointerLock?.();
    game.paused = false;
    audio.ctx?.resume?.();
    game.missions?.abort();
    respawnPlayer();
    hud.el.pause.classList.add('hidden');
    hud.el.death.classList.add('hidden');
    hud.el.hud.classList.add('hidden');
    if (hud.el.touch) hud.el.touch.classList.add('hidden');
    hud.el.start.classList.remove('hidden');
  };
  hud.onMainMenu = backToMenu;

  setupPWA();

  /* ------------------------------------------- cloud backend: saves + co-op */
  const coopState = () => {
    const veh = (game.mode === 'drive' && (game.driveVeh || game.truck)) || null;
    return {
      name: hud.menus.s.name,
      x: veh ? veh.pos.x : game.playerPos.x,
      z: veh ? veh.pos.z : game.playerPos.z,
      ry: veh ? veh.heading : controls.yaw,
      mode: game.mode,
      wave: zombieMgr.wave, hp: game.health, kills: game.kills
    };
  };
  /** my animation state for the network feeds (net2 getPose + MP.mpTick):
   *  one source of truth so remote players always render the same pose the
   *  local third-person body plays (see avatars.js _driveBaked). */
  const animState = () => {
    const ms = controls.moveState;
    const nading = performance.now() - (game._lastNadeAt || 0) < 950;
    return game.dead ? 'down'
      : nading ? 'nade'
      : controls.jumping ? 'jump'
      : controls.sliding ? 'slide'
      : (weapon?.meleeT >= 0 ? 'melee' : '')
      || (weapon?.state?.reloading ? 'reload' : '')
      || (controls.crouched ? (ms.moving ? 'cwalk' : 'crouch') : '')
      || (ms.moving ? (ms.sprinting ? 'sprint' : 'run') : '')
      || ((weapon?.adsLerp > 0.55 && !ms.sprinting) ? 'aim' : '')
      || 'idle';
  };
  const cloudProfile = () => ({
    name: hud.menus.s.name || '',
    ops: loadOpState(),   // operator purchases + selection follow the account
    soldier: loadSoldierState(),   // soldier roster purchases + selection
    bestKills: hud.menus.s.bestKills || 0,
    bestTime: hud.menus.s.bestTime || 0,
    lifeKills: hud.menus.s.lifeKills || 0,
    xp: hud.menus.s.xp || 0,
    missionsDone: hud.menus.s.missionsDone || [],
    credits: game.supplies?.credits || 0,
    guns: hud.menus.s.guns || [0],
    upg: hud.menus.s.upg || {},
    weapon: hud.menus.s.weapon, sound: hud.menus.s.sound,
    quality: hud.menus.s.quality, lastSeen: Date.now()
  });
  hud.onNameChange = (n) => Save.saveProfile({ name: n });
  hud.onRunEnd = (r) => {              // death screen -> leaderboard + profile
    Save.submitRun(r);
    Save.saveProfile(cloudProfile(), true);
  };
  // account sign-in / sign-out: adopt the provider name, re-merge the cloud
  // profile under the new uid and rejoin the co-op room with that identity
  let st0 = { mode: 'local' };
  let gameCfg = {};   // config/game (maintenance, notice)
  let netJoined = false;
  onAccount(async (acc) => {
    if (!acc.signedIn) return;                   // transient signed-out event
    if (acc.signedIn && !acc.isGuest && !hud.menus.s.name && acc.name) {
      hud.menus.s.name = acc.name.slice(0, 14).toUpperCase();
      hud.menus.persist();
    }
    if (st0.mode === 'cloud') {
      const prof = await Save.loadProfile();
      hud.menus.syncFromCloud(prof);
      adoptCloudOps(prof);
      adoptCloudSoldier(prof);
      game.supplies?.adoptCloud?.(prof?.credits);   // admin coin edits land on sign-in
      Save.saveProfile(cloudProfile(), true);
      if (netJoined) { leaveNet(); joinNet(hud.menus.s.name); }
    }
    if (acc.signedIn && !acc.isGuest && acc.provider !== 'guest') {
      hud.notify(`SIGNED IN — ${acc.name || acc.email || acc.phone || 'ACCOUNT'}`);
    }
  });
  initBackend().then(async (st) => {
    st0 = st;
    hud.menus.setNetStatus(st.reason, st.mode === 'cloud');
    initAccounts();                    // identity watcher (no-op when offline)
    /* ---- multiplayer + presence: needs only the RTDB fast lane, so it
       wires even when the Firestore probe flakes (saves/ranks degrade) ---- */
    avatars = new RemoteAvatars(scene);
    onRemoteUpdate((list) => { if (!MP.inRoom() && !window.__online?.active()) avatars.sync(list); });
    startPresence(st.uid);             // RTDB online flag (admin dashboard + co-op counts)
    // admin-driven: maintenance flag + notice (config/game) + live announcement
    Save.fetchGameConfig().then((cfg) => {
      gameCfg = cfg || {};
      if (gameCfg.notice) hud.notify(`NOTICE: ${String(gameCfg.notice).slice(0, 60)}`);
      if (gameCfg.zombieHpMult != null) zombieMgr.setHpMult(gameCfg.zombieHpMult);
    });
    Save.fetchAnnouncement().then((a) => {
      if (a) hud.notify(`NEWS: ${String(a.title).slice(0, 50)}`);
    });

    /* ---- Firestore slow lane: cloud saves, zone ranks, global presence ---- */
    if (st.mode !== 'cloud') return;   // game stays fully playable offline
    hud.menus.fetchRanks = () => Save.fetchLeaderboard(10);
    const prof = await Save.loadProfile();
    hud.menus.syncFromCloud(prof);
    adoptCloudOps(prof);
    game.supplies?.adoptCloud?.(prof?.credits);   // cloud wallet wins at boot (admin add/deduct)
    const ban = await Save.checkBan();
    if (ban?.banned) hud.notify(`ACCOUNT BANNED — ${String(ban.reason || 'rule violation').slice(0, 40)}`);
    else Save.saveProfile(cloudProfile(), true);   // push the merged profile up
    onPresence((p) => {
      hud.menus.setNetStatus(`${p.count} ONLINE`, true);
      if (p.joined) hud.notify(`${p.joined} JOINED THE ZONE`);
      if (p.left) hud.notify(`${p.left} LEFT THE ZONE`);
    });
    joinNet(hud.menus.s.name);
    netJoined = true;
  }).catch((err) => console.warn('backend', err));

  setTimeout(() => hud.showStart(), 250);

  function tryInteract() {
    if (game.dead) return;
    if (game.mode === 'heli') return;              // aboard the bird
    if (game.mode === 'drive') {
      const veh = game.driveVeh;
      game.mode = 'walk';
      game.driveVeh = null;
      if (veh === truck) truck.exit(controls.position);
      else game.hmmwvs?.exit(veh, controls.position);
      hud.setVehHp(null);
      game.hideViewmodel(false);
      hud.showDrivePrompt(false);
      hud.setDriveMode(false);
      return;
    }
    // RELAY (Caldera): planting is a hold handled in relay.update; a tap must not trigger anything else
    if (game.relay?.promptLabel) return;
    // board the extraction helicopter when it's hovering for us
    if (game.apache?.boardAvail && game.apache.boardPlayer()) {
      game.mode = 'heli';
      game.hideViewmodel(true);
      lockon.clear();
      return;
    }
    // MLRS: capture it, or call a fire mission once secured
    if (game.mlrs?.ready && !game.mlrs.destroyed) {
      if (!game.mlrs.secured && game.mlrs.canCapture(controls.position)) {
        game.mlrs.capture();
        return;
      }
      if (game.mlrs.secured && game.mlrs.canCapture(controls.position)) {
        const t = game.mlrsTarget?.() || null;
        if (t) game.mlrs.fireMission(t.x, t.z, 6);
        else hud.notify('NO TARGET CLUSTER — FIND A HORDE FIRST');
        return;
      }
    }
    if (missions.rescueAvail && missions.doRescue()) return;   // free the hostage
    if (game.soldiers?.doRecruit()) { hud.showUsePrompt(false); return; }   // assign a soldier
    if (houses?.interact(controls.position)) { hud.showUsePrompt(false); return; }   // door toggled
    const hw = game.hmmwvs?.canEnter(controls.position);
    if (hw) {
      game.mode = 'drive';
      hmmwvs.enter(hw);
      weapon.setAds(false);
      hud.showDrivePrompt(true, true);
      hud.setDriveMode(true);
      hud.notify(`HMMWV ONLINE — ${hw.name}`);
      return;
    }
    if (truck.canEnter(controls.position)) {
      game.mode = 'drive';
      game.driveVeh = truck;
      truck.enter();
      weapon.setAds(false);
      hud.showDrivePrompt(true, true);
      hud.setDriveMode(true);
      hud.notify('SURVIVAL MODE — ENGINE ON');
    }
  }
  game.tryInteract = tryInteract;
  if (import.meta.env.DEV) window.__dbg = { game, controls, houses, hud }; window.__r = renderer;   // dev probe

  // debug hook
  window.__WZ__ = { CONFIG, scene, camera, renderer, quality, world, audio, weapon, controls, zombies: zombieMgr, truck, pickups, effects, game, hud, THREE, lockon, nav: { isWalkable, isRoad, districtAt }, heights: { heightStats, groundAt, nearestStair, snapY }, get ballistics() { return game.ballistics; }, get avatars() { return avatars; }, rectDistance, postFX };

  /* ----------------------------------------------------------- loop */
  const clock = new THREE.Clock();
  const portraitPhone = window.matchMedia('(pointer: coarse) and (orientation: portrait)');
  let fpsSmooth = 60;
  // --- phone shadow budget: per-frame needsUpdate flag + 0.5 s caster re-gate
  let shadowKeepT = 0;
  let shadowBudgetT = 0;
  function actorNearShadow(p) {
    // any moving actor inside the shadow radius keeps the map live
    for (const z of zombieMgr.zombies) {
      if (z.active && z.state !== 3 && Math.abs(z.pos.x - p.x) < 62 && Math.abs(z.pos.z - p.z) < 62) return true;
    }
    const sq = game.soldiers?.soldiers;
    if (sq) for (const s of sq) {
      if (s.hp > 0 && Math.abs(s.pos.x - p.x) < 62 && Math.abs(s.pos.z - p.z) < 62) return true;
    }
    if (avatars?.map) for (const a of avatars.map.values()) {
      const r = a.root?.position;
      if (r && Math.abs(r.x - p.x) < 62 && Math.abs(r.z - p.z) < 62) return true;
    }
    if (game.hmmwvs) for (const h of game.hmmwvs.vehicles) {
      if (Math.abs(h.pos.x - p.x) < 62 && Math.abs(h.pos.z - p.z) < 62) return true;
    }
    return false;
  }
  let lastTier = quality.current;
  let groanTimer = 4;

  renderer.setAnimationLoop(() => {
    // weapon wheel: slow motion while choosing, solo only (online time can't be slowed)
    wheel.update();
    const slow = wheel.isOpen && !MP.inRoom() && !window.__online?.active?.() ? 0.3 : 1;
    const dt = Math.min(clock.getDelta(), 0.05) * slow;
    const t = clock.elapsedTime;
    pad?.update(dt);

    // freeze the game while the rotate-your-device screen is up
    const sideways = !portraitPhone.matches;
    if (!sideways) weapon.setFireHeld(false);

    const inMenu = !hud.el.start.classList.contains('hidden');
    if (!game.dead && sideways && !game.paused && !inMenu) {
      if (game.mode === 'heli') {
        // aboard the extraction bird: cinematic only
        game.apache?.evacUpdate(dt, camera);
        game.survived += dt;
      } else if (game.mode === 'drive') {
        // driving input from keys/joystick (truck or HMMWV)
        hud.setRun({});                          // no sprint chip behind the wheel
        const k = controls.keys;
        let throttle = 0, steer = 0;
        if (k['KeyW'] || k['ArrowUp']) throttle += 1;
        if (k['KeyS'] || k['ArrowDown']) throttle -= 1;
        if (k['KeyA'] || k['ArrowLeft']) steer -= 1;
        if (k['KeyD'] || k['ArrowRight']) steer += 1;
        if (controls.joy.active) { throttle += -controls.joy.y; steer += controls.joy.x; }
        throttle += -controls.pad.y; steer += controls.pad.x;                 // gamepad left stick
        if (hud.driveFwd) throttle += 1;                       // touch pedals
        if (hud.driveBack) throttle -= 1;
        throttle = THREE.MathUtils.clamp(throttle, -1, 1);
        steer = THREE.MathUtils.clamp(steer, -1, 1);
        lockon.clear();
        const veh = game.driveVeh || truck;
        if (veh === truck) truck.update(dt, { throttle, steer }, camera, controls.yaw);
        else game.hmmwvs?.update(veh, dt, { throttle, steer }, camera, controls.yaw);
        if (veh.hp != null) hud.setVehHp(veh.hp / veh.maxHp, veh === truck ? 'TRUCK' : 'HMMWV');
        game.survived += dt;
      } else {
        lockon.update(dt);
        // zoomed in = slower look + a little breathing sway through the scope
        controls.sensScale = Math.max(0.22, camera.fov / CONFIG.weapon.hipFov);
        if (weapon.scoped) {
          const t = game.survived;
          controls.yaw += Math.sin(t * 1.1) * 0.00018;
          controls.pitch += Math.sin(t * 0.8 + 1) * 0.00014;
        }
        controls.update(dt);
        weapon.update(dt, controls.moveState);
        tps.update(dt, camera, controls, weapon);
        fpbody?.update(camera, controls, weapon, tps.active || game._vmHidden || weapon.scoped || game.dead);
        hud.setRun(controls.moveState);
        game.survived += dt;
      }

      // passive out-of-combat healing: 4 hp/s after 6 s without taking a hit
      // (runs are long; a breather should get you back on your feet)
      if (!game.dead && game.mode !== 'heli'
          && game.survived - (game._lastHurtT ?? -99) > 6
          && game.health > 0 && game.health < game.maxHealth) {
        const nh = Math.min(game.maxHealth, game.health + 4 * dt);
        if (Math.floor(nh) !== Math.floor(game.health)) hud.setHealth(nh);
        game.health = nh;
      }

      zombieMgr.update(dt, game.playerPos, !game.dead);
      game.dragon?.update(dt, game.playerPos, !game.dead);
      // test hook for phones: open the game with ?dragon in the address to meet the boss 4 s after deploying
      if (DRAGON_TEST && !game._dragonTested && game.survived > 1) game.dragon?.ensureLoaded?.();
      if (DRAGON_TEST && !game._dragonTested && game.survived > 4 && game.dragon?.loaded && !game.dead) { game._dragonTested = true; game.dragon.spawn(10); }
      // hostile killbots are single-player content: frozen during a dm match
      // (their damage is local-only and would desync the server-owned hp)
      if (!window.__online?.dmActive?.()) game.robots?.update(dt);
      game.hostiles?.update(dt);
      game.combat?.update(dt);
      game.drop?.update(dt);
      game.storm?.update(dt);
      game.loot?.update(dt, game.playerPos);
      game.relay?.update(dt);
      game.supplies.update(dt);
      game.grenades?.update(dt);
      game.soldiers?.update(dt);
      game.apache?.update(dt, camera);
      game.mlrs?.update(dt);
      radar.update(dt);
      pickups.update(dt, game.playerPos);

      // ambience: random groans from the horde
      groanTimer -= dt;
      if (groanTimer <= 0) {
        groanTimer = 3 + Math.random() * 5;
        const zs = game.zombieTargets();
        if (zs.length) {
          const near = zs.reduce((a, z) =>
            z.pos.distanceTo(game.playerPos) < a.pos.distanceTo(game.playerPos) ? z : a);
          const d = near.pos.distanceTo(game.playerPos);
          if (d < 30) {
            // pan toward the side the zombie is on (camera right vector)
            const e = camera.matrixWorld.elements;
            const dx = near.pos.x - game.playerPos.x, dz = near.pos.z - game.playerPos.z;
            const pan = (dx * e[0] + dz * e[2]) / (d || 1);
            audio.zombieGroan(Math.max(0.12, 0.7 - d * 0.018), 0.85 + Math.random() * 0.4, pan, d);
          }
        }
      }

      // footsteps (one per head-bob step) + heartbeat when hurt badly
      if (game.mode === 'walk' && !game.dead) {
        game.missions?.update(dt);   // campaign objectives
        const ms = controls.moveState;
        const step = Math.floor(ms.bobPhase / Math.PI);
        if (ms.moving && step !== game._lastStep) audio.footstep(ms.sprinting);
        game._lastStep = step;
        if (game.health < 35) {
          game._beat = (game._beat || 0) - dt;
          if (game._beat <= 0) { audio.heartbeat(); game._beat = 0.45 + game.health / 35 * 0.7; }
        }
      }

      // drive prompt while walking near the truck or a HMMWV
      if (game.mode === 'walk') {
        const door = houses?.prompt(game.playerPos);
        const relayLbl = game.relay?.promptLabel;
        if (relayLbl) hud.showUsePrompt(true, relayLbl);
        else if (door) hud.showUsePrompt(true, door.open ? 'CLOSE DOOR' : 'OPEN DOOR');
        else if (game.apache?.boardAvail) hud.showUsePrompt(true, 'BOARD HELICOPTER');
        else if (game.mlrs?.canCapture(game.playerPos)) {
          hud.showUsePrompt(true, game.mlrs.secured ? 'CALL FIRE MISSION' : 'SECURE MLRS');
        }
        else if (game.soldiers?.recruitAvail()) hud.showUsePrompt(true, 'RECRUIT SOLDIER');
        else {
          const hw = game.hmmwvs?.canEnter(game.playerPos);
          if (hw) hud.showDrivePrompt(true, false, 'DRIVE HMMWV');
          else hud.showDrivePrompt(truck.canEnter(game.playerPos));
        }
      }
    }

    world.sky.update(dt);
    // co-op presence: broadcast own transform (throttled inside) + remotes
    const coop = coopState();
    netTick(dt, {
      ...coop,
      mode: inMenu ? 'menu' : (game.paused ? 'pause' : game.mode)
    });
    // multiplayer room fast lane (~10/s while moving, idle-stopped inside)
    if (!inMenu) {
      const ms = controls.moveState;
      MP.mpTick({
        x: coop.x, y: camera.position.y, z: coop.z, yaw: coop.ry,
        anim: animState(),   // full pose set: down/nade/jump/slide/melee/reload/cwalk/crouch/sprint/run/aim/idle
        sh: Math.round(game.shield?.ep ?? 100),   // shield % travels with the state feed (display-only)
        so: game.shield?.on ? 1 : 0
      });
    }
    game.shield?.update(dt);
    window.__online?.tick(dt);
    avatars?.tick(dt, camera);
    world.smoke.update(dt, t);
    burnShared.uTime.value = t;
    world.wreckfx.update(dt, t);
    world.portfire?.update(dt, t);
    effects.update(dt, t);
    game.muzzleFx?.update(dt);
    portFx?.update(dt, t, camera, renderer);
    world.lights.followPlayer(game.playerPos.x, game.playerPos.z);
    // shadow budget: re-render the sun map only when something relevant moved
    shadowKeepT += dt;
    renderer.shadowMap.needsUpdate = world.lights.shadowCellMoved()
      || actorNearShadow(game.playerPos)
      || shadowKeepT > 0.25;              // 4 Hz keep-alive (doors, fires, FX)
    if (shadowKeepT > 0.25) shadowKeepT = 0;
    shadowBudgetT += dt;                  // caster re-gate every 0.5 s
    if (shadowBudgetT > 0.5) {
      shadowBudgetT = 0;
      applyShadowBudget(game.playerPos.x, game.playerPos.z, quality.current);
    }
    hud.setStats(game.kills, game.survived);
    camera.getWorldDirection(_hdgV); hud.setHeading(Math.atan2(_hdgV.x, -_hdgV.z) * 57.29578);
    hud.syncLoadout(weapon, game);
    hud.setDistrict(districtAt(game.playerPos.x, game.playerPos.z));

    // adaptive quality
    fpsSmooth = THREE.MathUtils.lerp(fpsSmooth, 1 / Math.max(dt, 1e-4), 0.05);
    quality.sample(dt, fpsSmooth);
    if (quality.current !== lastTier) {
      lastTier = quality.current;
      applyTier();
    }

    cullZombies();
    postFX.update();
    postFX.render();
    weapon.render(renderer);
  });
})().catch((err) => {
  console.error(err);
  hud.setProgress(1, `error: ${err.message} @ ${(err.stack || '').split('\n')[1] || '?'}`);
});
