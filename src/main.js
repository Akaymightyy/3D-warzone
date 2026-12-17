/**
 * OVERGROWN: ZOMBIE WARZONE — Three.js FPS survival
 * Boot: renderer → world (GLB assets) → effects → truck → pickups →
 * zombies → arsenal → loop. Survival HUD, driving mode, death/respawn.
 */
import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CONFIG } from './config.js';
import { burnShared } from './world/burn.js';
import { LockOn } from './player/lockon.js';
import { Radar } from './ui/radar.js';
import { WaveUI } from './ui/wave.js';
import { Quality, createRenderer } from './core/renderer.js';
import { AudioFX } from './core/audio.js';
import { buildWorld } from './world/index.js';
import { buildEffects } from './world/effects.js';
import { createSupplies } from './player/supplies.js';
import { createOperators } from './ui/operators.js';
import { Missions } from './missions/missions.js';
import { mergeStatic } from './world/merge.js';
import { FPControls } from './player/controls.js';
import { Weapon } from './player/weapon.js';
import { ZombieManager } from './player/zombies.js';
import { AmmoPickups } from './world/pickups.js';
import { Truck } from './player/truck.js';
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
import { createLobby } from './ui/lobby.js';
import { RemoteAvatars } from './backend/avatars.js';

const container = document.getElementById('app');
const hud = new HUD(document.body);
const waveUI = new WaveUI(hud);
const quality = new Quality();
const audio = new AudioFX();

const { renderer, scene, camera, applyTier } = createRenderer(container, quality);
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
  kills: 0,
  survived: 0,                  // seconds
  dead: false,
  paused: false,
  playerPos: controls_pos(),
  obstacles: [],                // world obstacles + effects (shared with AI)
  shootables: [],               // set by buildWorld
  zombieMgr: null,
  truck: null,
  bloodTexture: bloodTexture(),

  zombieTargets() {
    return this.zombieMgr
      ? this.zombieMgr.zombies.filter((z) => z.active && z.state !== 3)
      : [];
  },
  onGunshot() {
    this.zombieMgr?.alert(this.playerPos);
  },
  zombieDamage(z, amount, point) {
    return this.zombieMgr ? this.zombieMgr.damage(z, amount, point) : false;
  },
  onWave(e) {
    waveUI.event(e);
    if (e.type === 'clear') {
      this.supplies?.earn(50);
      weapon.addAmmo(20);
      this.health = Math.min(100, this.health + 25);
      hud.setHealth(this.health);
      audio.pickupBlip();
    }
  },
  onWaveCount(w, left, st) { waveUI.setCount(w, left, st); },
  onSuper() { hud.notify('SOMETHING BIG IS HUNTING YOU'); },
  onZombieKilled() {
    this.kills++;
    this.supplies?.earn(10);
    this.missions?.onKill();
    hud.notify('ZOMBIE DOWN');
  },
  heal(amount) {
    if (this.dead) return;
    this.health = Math.min(100, this.health + amount);
    hud.setHealth(this.health);
    hud.notify(`+${amount} HEALTH`);
  },
  addAmmo(amount) {
    weapon?.addAmmo(amount);
    hud.notify(`+${amount} AMMO`);
  },
  damagePlayer(dmg) {
    if (this.dead || this.mode === 'drive') return;
    this.health = Math.max(0, this.health - dmg);
    hud.setHealth(this.health);
    hud.hurt();
    audio.hurtGrunt();
    if (this.health <= 0) killPlayer();
  },
  hideViewmodel(hidden) {
    if (weapon?.gun) weapon.gun.visible = !hidden;
  },
  get truckCollider() {
    return this.truck ? this.truck.collider : null;
  }
};

function controls_pos() {
  return new THREE.Vector3(
    CONFIG.spawn.position[0], CONFIG.world.eyeHeight, CONFIG.spawn.position[1]
  );
}

function killPlayer() {
  game.dead = true;
  controls.kill();
  weapon?.setFireHeld(false);
  audio.engineStop();
  game.hideViewmodel(true);
  setTimeout(() => {
    game.missions?.abort();
    hud.die(game.kills, game.survived, zombieMgr.wave);
  }, 900);
}

function respawnPlayer() {
  game.dead = false;
  game.health = 100;
  game.kills = 0;
  game.survived = 0;
  game.missions?.abort();
  audio.engineStop();
  zombieMgr.reset();
  game.supplies.reset();
  waveUI.reset();
  weapon.reset();
  pickups.reset();
  truck.reset();
  game.mode = 'walk';
  hud.setHealth(100);
  controls.respawn();
  game.hideViewmodel(false);
  hud.showDrivePrompt(false);
  hud.setDriveMode(false);
}

/* ------------------------------------------------------------- boot */
let controls, weapon, zombieMgr, pickups, truck, effects;

(async () => {
  hud.setProgress(0.05, 'growing the overgrown district...');
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  const world = await buildWorld({ scene, quality }, (p, msg) => {
    hud.setProgress(0.05 + p * 0.45, msg || 'loading assets...');
  }, loader);
  game.shootables = world.shootables;
  game.obstacles = world.obstacles;

  hud.setProgress(0.52, 'burning the wreckage...');
  effects = buildEffects(scene, quality);
  game.obstacles.push(...effects.obstacles);

  // batch the static world (sky and smoke move, so they stay as they are)
  mergeStatic(scene, scene.children.filter((o) => o !== camera && !o.isLight && !o.userData.dynamic), world.shootables);

  hud.setProgress(0.56, 'parking the pickup...');
  truck = new Truck({ scene, game, audio });
  await truck.load(loader);
  truck.saveHome();
  game.truck = truck;
  game.supplies = createSupplies({ game, hud, audio, menus: hud.menus });
  game.operators = createOperators({ game, audio, menus: hud.menus });
  hud.menus.addCredits = (n) => game.supplies?.earn(n);   // battle pass + daily payouts
  // co-op room helpers (multiplayer lobby lives in the menu sheet)
  hud.inCoopRun = () => hud.el.start.classList.contains('hidden') && !game.dead;
  hud.onCoopStart = () => hud.deploy?.();
  game.lobby = createLobby({ menus: hud.menus, hud, audio });
  window.__mp = MP;                  // E2E/integration test hook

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

  hud.setProgress(0.88, 'arming operator...');
  controls = new FPControls(camera, renderer.domElement, game.obstacles, hud);
  game.playerPos = controls.position;
  const weaponInst = new Weapon(camera, controls, audio, quality, world.shootables, hud, game);
  weapon = weaponInst;
  game.weapon = weaponInst;
  await weapon.load(loader);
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
    if (game.mode === 'drive') truck.fireTurret(camera);   // roof gun
    else weapon.tryFire();
  };
  controls.onFire = () => { if (!game.paused) fireAction(); };
  controls.onFireHeld = (v) => weapon.setFireHeld(v);
  controls.onAds = (v) => weapon.setAds(v);
  controls.onReload = () => weapon.reload();
  controls.onWeaponKey = (idx) => weapon.switchTo(idx);
  const doPause = () => {
    if (game.dead || game.paused || !hud.el.start.classList.contains('hidden')) return;
    game.paused = true;
    weapon.setFireHeld(false);
    audio.ctx?.suspend?.();
    hud.showPause(game.kills, game.survived);
  };
  controls.onPause = doPause;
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
    onDone: (id) => hud.menus.markMissionDone(id)
  });
  game.missions = missions;
  controls.onLock = hud.onLock = () => { if (!game.paused && game.mode === 'walk' && !game.dead) lockon.toggle(); };

  hud.onStart = () => {
    audio.init(); audio.ctx?.resume?.(); applySound();
    const mission = hud.missionToStart;
    hud.missionToStart = null;
    controls.lock();
    if (mission) missions.start(mission);   // campaign deploy (free roam = no mission)
  };
  hud.onResume = () => { game.paused = false; audio.ctx?.resume?.(); controls.lock(); };
  hud.onFire = () => { if (!game.paused) fireAction(); };
  hud.onFireHeld = (v) => weapon.setFireHeld(v);
  hud.onReload = () => weapon.reload();
  hud.onSwitch = () => weapon.cycleWeapon(1);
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
  let avatars = null;   // remote operator avatars (created once cloud is up)
  const coopState = () => {
    const inTruck = game.mode === 'drive' && game.truck;
    return {
      name: hud.menus.s.name,
      x: inTruck ? game.truck.pos.x : game.playerPos.x,
      z: inTruck ? game.truck.pos.z : game.playerPos.z,
      ry: inTruck ? game.truck.heading : controls.yaw,
      mode: game.mode,
      wave: zombieMgr.wave, hp: game.health, kills: game.kills
    };
  };
  const cloudProfile = () => ({
    name: hud.menus.s.name || '',
    bestKills: hud.menus.s.bestKills || 0,
    bestTime: hud.menus.s.bestTime || 0,
    lifeKills: hud.menus.s.lifeKills || 0,
    missionsDone: hud.menus.s.missionsDone || [],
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
  let netJoined = false;
  onAccount(async (acc) => {
    if (!acc.signedIn) return;                   // transient signed-out event
    if (acc.signedIn && !acc.isGuest && !hud.menus.s.name && acc.name) {
      hud.menus.s.name = acc.name.slice(0, 14).toUpperCase();
      hud.menus.persist();
    }
    if (st0.mode === 'cloud') {
      hud.menus.syncFromCloud(await Save.loadProfile());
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
    if (st.mode !== 'cloud') return;   // game stays fully playable offline
    hud.menus.fetchRanks = () => Save.fetchLeaderboard(10);
    hud.menus.syncFromCloud(await Save.loadProfile());
    Save.saveProfile(cloudProfile(), true);   // push the merged profile up
    avatars = new RemoteAvatars(scene);
    onRemoteUpdate((list) => avatars.sync(list));
    onPresence((p) => {
      hud.menus.setNetStatus(`${p.count} ONLINE`, true);
      if (p.joined) hud.notify(`${p.joined} JOINED THE ZONE`);
      if (p.left) hud.notify(`${p.left} LEFT THE ZONE`);
    });
    joinNet(hud.menus.s.name);
    netJoined = true;
    startPresence(st.uid);             // RTDB online flag (admin dashboard + co-op counts)
    // multiplayer room stream -> remote operator avatars (Firestore feed only
    // when no room is active; rooms are the RTDB fast lane)
    MP.onPeerState((list) => {
      if (MP.inRoom() && avatars) {
        avatars.sync(list.map((p) => ({
          uid: p.uid, name: p.name, x: p.state.x, z: p.state.z,
          ry: p.state.yaw, hp: p.hp, kills: p.kills, mode: p.state.anim || 'walk'
        })));
      }
    });
    MP.onEvent((e) => {                // squad chatter + squad events as toasts
      if (e.type === 'death' && e.name) hud.notify(`${e.name} IS DOWN`);
      if (e.type === 'respawn') hud.notify('SQUAD RESPAWN');
    });
    MP.onChat((msgs) => {              // in-run chat toast (lobby shows the log)
      const last = msgs[msgs.length - 1];
      if (last && last.uid !== st.uid && Date.now() - (last.t || 0) < 4000
        && hud.inCoopRun()) hud.notify(`${last.name}: ${last.msg.slice(0, 30)}`);
    });
    window.addEventListener('pagehide', () => {
      leaveNet();
      MP.leaveRoom();
      stopPresence();
      Save.saveProfile(cloudProfile(), true);
    });
  }).catch((err) => console.warn('backend', err));

  setTimeout(() => hud.showStart(), 250);

  function tryInteract() {
    if (game.dead) return;
    if (game.mode === 'drive') {
      game.mode = 'walk';
      truck.exit(controls.position);
      game.hideViewmodel(false);
      hud.showDrivePrompt(false);
      hud.setDriveMode(false);
      return;
    }
    if (missions.rescueAvail && missions.doRescue()) return;   // free the hostage
    if (truck.canEnter(controls.position)) {
      game.mode = 'drive';
      truck.enter();
      weapon.setAds(false);
      hud.showDrivePrompt(true, true);
      hud.setDriveMode(true);
      hud.notify('SURVIVAL MODE — ENGINE ON');
    }
  }
  game.tryInteract = tryInteract;

  // debug hook
  window.__WZ__ = { scene, camera, renderer, quality, world, audio, weapon, controls, zombies: zombieMgr, truck, pickups, effects, game, THREE, lockon, nav: { isWalkable, isRoad, districtAt } };

  /* ----------------------------------------------------------- loop */
  const clock = new THREE.Clock();
  const portraitPhone = window.matchMedia('(pointer: coarse) and (orientation: portrait)');
  let fpsSmooth = 60;
  let lastTier = quality.current;
  let groanTimer = 4;

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    // freeze the game while the rotate-your-device screen is up
    const sideways = !portraitPhone.matches;
    if (!sideways) weapon.setFireHeld(false);

    const inMenu = !hud.el.start.classList.contains('hidden');
    if (!game.dead && sideways && !game.paused && !inMenu) {
      if (game.mode === 'drive') {
        // driving input from keys/joystick
        const k = controls.keys;
        let throttle = 0, steer = 0;
        if (k['KeyW'] || k['ArrowUp']) throttle += 1;
        if (k['KeyS'] || k['ArrowDown']) throttle -= 1;
        if (k['KeyA'] || k['ArrowLeft']) steer -= 1;
        if (k['KeyD'] || k['ArrowRight']) steer += 1;
        if (controls.joy.active) { throttle += -controls.joy.y; steer += controls.joy.x; }
        if (hud.driveFwd) throttle += 1;                       // touch pedals
        if (hud.driveBack) throttle -= 1;
        throttle = THREE.MathUtils.clamp(throttle, -1, 1);
        steer = THREE.MathUtils.clamp(steer, -1, 1);
        lockon.clear();
        truck.update(dt, { throttle, steer }, camera, controls.yaw);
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
        game.survived += dt;
      }

      zombieMgr.update(dt, game.playerPos, !game.dead);
      game.supplies.update(dt);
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

      // drive prompt while walking near the truck
      if (game.mode === 'walk') {
        hud.showDrivePrompt(truck.canEnter(game.playerPos));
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
        anim: game.dead ? 'down' : ms.moving ? (ms.sprinting ? 'sprint' : 'run') : 'idle'
      });
    }
    avatars?.tick(dt, camera);
    world.smoke.update(dt, t);
    burnShared.uTime.value = t;
    world.wreckfx.update(dt, t);
    effects.update(dt, t);
    world.lights.followPlayer(game.playerPos.x, game.playerPos.z);
    hud.setStats(game.kills, game.survived);
    hud.setDistrict(districtAt(game.playerPos.x, game.playerPos.z));

    // adaptive quality
    fpsSmooth = THREE.MathUtils.lerp(fpsSmooth, 1 / Math.max(dt, 1e-4), 0.05);
    quality.sample(dt, fpsSmooth);
    if (quality.current !== lastTier) {
      lastTier = quality.current;
      applyTier();
    }

    cullZombies();
    renderer.render(scene, camera);
    weapon.render(renderer);
  });
})().catch((err) => {
  console.error(err);
  hud.setProgress(1, `error: ${err.message}`);
});
