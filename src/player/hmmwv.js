/**
 * HMMWV CONVOY VEHICLE SYSTEM — fully drivable military Humvee (hmmwv.glb).
 *
 * Same arcade-kinematic driving contract as the survival truck, plus the
 * battlefield layer: vehicle HP, cumulative damage (zombie claws, robot
 * bolts, hard crashes), smoke at low health, catastrophic explosion that
 * leaves a disabled burnt wreck, and passenger stow — assigned soldiers
 * standing nearby climb in when you enter and hop out where you exit.
 *
 * The manager owns 2 drivable units (motor pool + north apron) so mission
 * M09 always has a convoy vehicle within reach.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { isWalkable, circleRectOverlap } from '../world/nav.js';
import { driveSpeed, steerHeading, driveStep, hullDepth, resolveHull } from './vehicle-dyn.js';

const V = THREE.Vector3;
const LEN = 5.4;          // world length of the HMMWV body
const MAX_HP = 460;

export class HMMWVs {
  /** @param ctx { scene, game, audio } */
  constructor(ctx) {
    this.scene = ctx.scene;
    this.game = ctx.game;
    this.audio = ctx.audio;
    this.vehicles = [];
    this.ready = false;
    this._proto = null;
    this._v = new V();
    this._v2 = new V();
    this._v3 = new V();
    this._ray = new THREE.Raycaster();
  }

  /** spawn points (world, yaw) — per-zone when CONFIG.hmmwvSpots is set
   *  (breakwater), else the ironcast defaults: motor pool + north apron;
   *  the fuel-depot unit is a burnt-out wreck (convoy that never made it) */
  static SPOTS = [
    { pos: [-24, -36], rotY: 1.35, name: 'MOTOR POOL' },
    { pos: [26, -66],  rotY: 0.2,  name: 'NORTH APRON' },
    { pos: [-40, -62], rotY: 2.6,  name: 'DEPOT WRECK', wreck: true }
  ];

  static spots() {
    const cfg = CONFIG.hmmwvSpots;
    if (!cfg?.length) return HMMWVs.SPOTS;
    // accept [x, z] and the [x, y, z] form some zone files use
    return cfg.map((s) => ({ pos: s.pos.length > 2 ? [s.pos[0], s.pos[2]] : s.pos, rotY: s.rotY ?? 0, name: s.name || 'HMMWV', wreck: !!s.wreck }));
  }

  async load(loader) {
    const L = loader;
    const gltf = await new Promise((res, rej) =>
      L.load('/models/vehicles/hmmwv.glb', res, undefined, rej));
    this._proto = gltf.scene;
    this.ready = true;
    for (const spot of HMMWVs.spots()) (spot.wreck ? this.spawnWreck(spot) : this.spawn(spot));
    return this;
  }

  /** environmental storytelling: a burnt, permanently dead HMMWV */
  spawnWreck(spot) {
    const h = this.spawn({ ...spot, name: spot.name || 'WRECK' });
    if (!h) return null;
    h.wreck = true;
    h.destroyed = true;
    h.hp = 0;
    h.obj.traverse((n) => {
      if (n.isMesh && n.material) {
        if (!n.material._wzOrigC) n.material._wzOrigC = n.material.color.clone();
        n.material.color.multiplyScalar(0.2);
        n.material.emissive?.setHex(0x4a1704);
        n.material.emissiveIntensity = 0.45;
      }
    });
    if (h.smoke) { h.smoke.visible = true; h.smoke.material.opacity = 0.7; }
    return h;
  }

  spawn(spot) {
    if (!this.ready) return null;
    const obj = this._proto.clone(true);
    // normalize: longest axis = the 5.4 m body length, origin at ground
    const box = new THREE.Box3().setFromObject(obj);
    const dims = new THREE.Vector3(); box.getSize(dims);
    const s = LEN / Math.max(dims.x, dims.y, dims.z);
    obj.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;
    obj.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = true; n.receiveShadow = true;
        n.userData.shootable = true;
        // battle-worn pass: dusty olive, no mirror metal
        if (n.material) {
          n.material = n.material.clone();
          n.material.metalness = Math.min(n.material.metalness ?? 0, 0.35);
          n.material.roughness = Math.max(n.material.roughness ?? 1, 0.68);
        }
      }
    });
    obj.rotation.y = spot.rotY;
    const h = {
      obj,
      name: spot.name,
      pos: new V(spot.pos[0], 0, spot.pos[1]),
      heading: spot.rotY,
      speed: 0,
      driver: false,
      hp: MAX_HP,
      maxHp: MAX_HP,
      destroyed: false,
      steerSm: 0,
      hullHalf: 1.6,
      hullR: 1.2,
      _shake: 0,
      _clawCd: 0,
      flashT: 0,
      turret: null,
      muzzle: null,
      _lastTurretShot: 0,
      home: null
    };
    h.smoke = this._smoke(obj);
    obj.position.x = h.pos.x;
    obj.position.z = h.pos.z;
    this.scene.add(obj);
    this.game.shootables.push(obj);
    // world collider circle (walkers slide around the hull, soldiers use it
    // as cover, it blocks LOS); vehicle-dyn skips veh-circles so the HMMWV
    // never fights its own collider while driving
    h.obst = { x: h.pos.x, z: h.pos.z, r: 1.9, veh: h };
    (this.game.obstacles ||= []).push(h.obst);
    (this.game.vehColliders ||= []).push(h.obst);
    this.game.invalidateBallistics?.();   // new solid cover in the world
    this.saveHome(h);
    this.vehicles.push(h);
    if (this.game.obstacles?.length) this._settle(h);   // never park inside dressing
    return h;
  }

  /** thin grey-black smoke sprites (damage <50%) — cheap, always on */
  _smoke(obj) {
    const mat = new THREE.SpriteMaterial({
      color: 0x222222, transparent: true, opacity: 0,
      depthWrite: false
    });
    const puff = new THREE.Sprite(mat);
    puff.scale.setScalar(1.2);
    puff.position.set(0.4, LEN * 0.42, -1.4);
    puff.visible = false;
    obj.add(puff);
    return puff;
  }

  saveHome(h) {
    h.home = { pos: h.pos.clone(), heading: h.heading };
  }

  reset() {
    for (const h of this.vehicles) {
      h.driver = false;
      h.speed = 0;
      h.pos.copy(h.home.pos);
      h.heading = h.home.heading;
      h.obj.position.set(h.pos.x, 0, h.pos.z);
      h.obj.rotation.y = h.heading;
      h.obj.visible = true;
      // un-burn the paint (wrecks stay burnt)
      h.obj.traverse((n) => {
        if (n.isMesh && n.material?._wzOrig) {
          n.material.color.copy(n.material._wzOrig);
          n.material.emissive?.setHex(0x000000);
        }
      });
      if (h.wreck) {
        h.destroyed = true;
        h.hp = 0;
        h.obj.traverse((n) => {
          if (n.isMesh && n.material?._wzOrigC) n.material.color.copy(n.material._wzOrigC);
        });
        if (h.smoke) { h.smoke.visible = true; h.smoke.material.opacity = 0.7; }
      } else {
        h.destroyed = false;
        h.hp = h.maxHp;
        if (h.smoke) h.smoke.visible = false;
      }
      if (!h.wreck && this.game.obstacles?.length) this._settle(h);
    }
  }

  /** nearest drivable (not destroyed) HMMWV within enter range */
  canEnter(playerPos) {
    for (const h of this.vehicles) {
      if (h.destroyed || h.driver) continue;
      if (playerPos.distanceTo(h.pos) < 3.6) return h;
    }
    return null;
  }

  /** vehicle damage: sources = zombie claws (per-tick), robot bolts, crashes */
  damage(h, amount, src) {
    if (!h || h.destroyed) return;
    h.hp = Math.max(0, h.hp - amount);
    if (h.hp < h.maxHp * 0.45 && h.smoke) {
      h.smoke.visible = true;
      h.smoke.material.opacity = 0.5 * (1 - h.hp / (h.maxHp * 0.45)) + 0.15;
    }
    if (h.hp <= 0) this._explode(h);
  }

  _explode(h) {
    h.destroyed = true;
    h.speed = 0;
    this.audio.explosion();
    // kill the paint: char everything, glow embers
    h.obj.traverse((n) => {
      if (n.isMesh && n.material) {
        if (!n.material._wzOrig) n.material._wzOrig = n.material.color ? n.material.color.clone() : null;
        n.material.color?.multiplyScalar(0.22);
        n.material.emissive?.setHex(0x5a1c05);
        n.material.emissiveIntensity = 0.5;
      }
    });
    // fireball + permanent smoke
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      color: 0xffb054, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    flash.scale.setScalar(4.5);
    flash.position.set(h.pos.x, 1.8, h.pos.z);
    this.scene.add(flash);
    let t = 0;
    const fade = () => {
      t += 0.05;
      flash.material.opacity = Math.max(0, 0.95 - t);
      flash.scale.setScalar(4.5 + t * 9);
      if (t < 1) requestAnimationFrame(fade);
      else this.scene.remove(flash);
    };
    fade();
    if (h.smoke) { h.smoke.visible = true; h.smoke.material.opacity = 0.75; }
    if (this.game.hmmwvFx?.burn) this.game.hmmwvFx.burn(h);
    this.game.hud?.notify?.('HMMWV DESTROYED');
    // driver caught in the blast: big damage + forced exit
    if (h.driver) {
      h.driver = false;
      this.audio.engineStop();
      if (this.game.driveVeh === h) this.game.driveVeh = null;
      this.game.mode = 'walk';
      this.exit(h, this.game.controls?.position || this.game.playerPos);
      this.game.damagePlayer(38, { x: h.pos.x, z: h.pos.z }, 'explosion');
      this.game.hideViewmodel(false);
      this.game.hud?.showDrivePrompt(false);
      this.game.hud?.setDriveMode(false);
      this.game.hud?.setVehHp(null);
    }
  }

  _forward(h, out) {
    return out.set(Math.sin(h.heading), 0, Math.cos(h.heading));
  }

  /** soldiers standing within 5 m of an assigned order board the vehicle */
  _stowPassengers(h) {
    const sq = this.game.soldiers;
    if (!sq) return 0;
    let n = 0;
    for (const s of sq.soldiers) {
      if (s.state === 5 || s.stowed || !s.assigned) continue;   // DEAD check
      if (s.pos.distanceTo(h.pos) < 5.2) {
        s.stowed = true;
        s.body.visible = false;
        n++;
      }
    }
    if (n) this.game.hud?.notify?.(`${n} SOLDIER${n > 1 ? 'S' : ''} ABOARD`);
    return n;
  }

  _unstashPassengers(h) {
    const sq = this.game.soldiers;
    if (!sq) return;
    let i = 0;
    for (const s of sq.soldiers) {
      if (!s.stowed) continue;
      s.stowed = false;
      const ang = (i++ / 3) * Math.PI * 2;
      const ex = h.pos.x + Math.cos(ang) * 2.6, ez = h.pos.z + Math.sin(ang) * 2.6;
      if (isWalkable(ex, ez)) s.pos.set(ex, 0, ez);
      else s.pos.set(h.pos.x, 0, h.pos.z);
      s.body.visible = true;
      s.state = 1;   // FOLLOW again
    }
  }

  enter(h) {
    h.driver = true;
    h.speed = 0;
    this.game.driveVeh = h;
    this.audio.engineStart();
    this._stowPassengers(h);
  }

  /** drop the player on walkable ground beside the vehicle (never in a wall) */
  exit(h, playerPos) {
    h.driver = false;
    this._unstashPassengers(h);
    this.audio.engineStop();
    const right = this._v.set(Math.cos(h.heading), 0, -Math.sin(h.heading));
    const fwd = this._forward(h, this._v2);
    const candidates = [
      [right.x * -2.5, right.z * -2.5], [right.x * 2.5, right.z * 2.5],
      [-fwd.x * 3.8, -fwd.z * 3.8], [fwd.x * 4.6, fwd.z * 4.6]
    ];
    for (const [dx, dz] of candidates) {
      playerPos.set(h.pos.x + dx, CONFIG.world.eyeHeight, h.pos.z + dz);
      if (isWalkable(playerPos.x, playerPos.z)) return;
    }
    playerPos.set(h.pos.x, CONFIG.world.eyeHeight, h.pos.z);
  }

  /** solid-body probe: centre + nose blocked by obstacles / map edge (coast mode) */
  _blocked(h, nx, nz, fx, fz) {
    const obs = this.game.obstacles;
    for (let i = 0; i < obs.length; i++) {
      const o = obs[i];
      if (o.rect) {
        if (circleRectOverlap(nx, nz, 1.2, o.rect)) return true;
        if (circleRectOverlap(fx, fz, 1.0, o.rect)) return true;
        continue;
      }
      let dx = nx - o.x, dz = nz - o.z;
      let r = o.r + 1.2;
      if (dx * dx + dz * dz < r * r) return true;
      dx = fx - o.x; dz = fz - o.z;
      r = o.r + 1.0;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return !isWalkable(nx, nz) || !isWalkable(fx, fz);
  }

  /** park the hull cleanly: prefer a resolve, else hop to the nearest clear ring spot */
  _settle(h) {
    resolveHull(this.game.obstacles, h.pos, h.heading, 1.6, 1.2, CONFIG.nav.bounds);
    if (hullDepth(this.game.obstacles, h.pos.x, h.pos.z, h.heading, 1.6, 1.2, CONFIG.nav.bounds) > 0.2) {
      let best = null, bestD = Infinity;
      for (let r = 0.5; r <= 4; r += 0.5) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const p = { x: h.pos.x + Math.cos(a) * r, z: h.pos.z + Math.sin(a) * r };
          resolveHull(this.game.obstacles, p, h.heading, 1.6, 1.2, CONFIG.nav.bounds);
          const d = hullDepth(this.game.obstacles, p.x, p.z, h.heading, 1.6, 1.2, CONFIG.nav.bounds);
          if (d === 0) { h.pos.x = p.x; h.pos.z = p.z; h.obj.position.x = p.x; h.obj.position.z = p.z; return; }
          if (d < bestD) { bestD = d; best = p; }
        }
      }
      if (best) { h.pos.x = best.x; h.pos.z = best.z; h.obj.position.x = best.x; h.obj.position.z = best.z; }
    }
    h.obj.position.x = h.pos.x;
    h.obj.position.z = h.pos.z;
  }

  _unstick(h) {
    let best = null, bestD = Infinity;
    for (let r = 1; r <= 5; r += 0.5) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = h.pos.x + Math.cos(a) * r, z = h.pos.z + Math.sin(a) * r;
        const probe = { x, z };
        resolveHull(this.game.obstacles, probe, h.heading, 1.6, 1.2, CONFIG.nav.bounds);
        const d = hullDepth(this.game.obstacles, probe.x, probe.z, h.heading, 1.6, 1.2, CONFIG.nav.bounds);
        if (d === 0) {
          h.pos.x = probe.x; h.pos.z = probe.z; h.speed = 0;
          return;
        }
        if (d < bestD) { bestD = d; best = probe; }
      }
    }
    if (best) { h.pos.x = best.x; h.pos.z = best.z; h.speed = 0; }
  }

  /** roof gun while driving (same contract as the truck turret) */
  fireTurret(h, camera) {
    if (!h.turret || !h.driver || h.destroyed) return false;
    const now = performance.now();
    if (now - h._lastTurretShot < 300) return false;
    h._lastTurretShot = now;
    this.audio.gunshot();
    h.flashT = 0.06;

    camera.getWorldDirection(this._v);
    const origin = h.muzzle.getWorldPosition(this._v2);
    this._ray.set(origin, this._v);
    this._ray.far = 90;
    const solids = [];
    for (const s of this.game.shootables) {
      if (s === h.obj) continue;
      if (s.isMesh) { solids.push(s); continue; }
      s.traverse?.((n) => { if (n.isMesh) solids.push(n); });
    }
    const wall = this._ray.intersectObjects(solids, false)[0];
    const wallD = wall ? wall.distance : 90;

    let best = null, bestT = wallD, bestRobot = false;
    const tryTarget = (obj, chestY, robot) => {
      this._v3.set(obj.pos.x, chestY, obj.pos.z).sub(origin);
      const t = this._v3.dot(this._v);
      if (t <= 0.5 || t >= bestT) return;
      const perp = Math.sqrt(Math.max(0, this._v3.lengthSq() - t * t));
      if (perp < 1.05) { best = obj; bestT = t; bestRobot = robot; }
    };
    for (const z of this.game.zombieTargets()) tryTarget(z, 1.0, false);
    for (const r of this.game.robotTargets?.() || []) tryTarget(r, 1.2, true);
    if (best) {
      const at = origin.clone().addScaledVector(this._v, bestT);
      if (bestRobot) this.game.robotHit(best, 42, at);
      else this.game.zombieDamage(best, 42, at);
      return true;
    }
    return false;
  }

  /** mount the rifle as a roof turret (cosmetic-plus, best effort) */
  async mountTurret(h, loader) {
    try {
      const gun = await new Promise((res, rej) => loader.load('/models/rifle.glb', res, undefined, rej));
      const scene = gun.scene;
      const box = new THREE.Box3().setFromObject(scene);
      const dims = new THREE.Vector3(); box.getSize(dims);
      if (dims.x > dims.z) scene.rotation.y = Math.PI / 2;
      const s = 1.35 / Math.max(dims.x, dims.z);
      scene.scale.setScalar(s);
      const box2 = new THREE.Box3().setFromObject(scene);
      const c = box2.getCenter(new THREE.Vector3());
      scene.position.set(-c.x, -box2.min.y, -c.z);
      scene.traverse((n) => { if (n.isMesh) { n.castShadow = false; n.receiveShadow = false; } });
      const turret = new THREE.Group();
      turret.add(scene);
      const k = h.obj.scale.x || 1;
      const top = new THREE.Box3().setFromObject(h.obj);
      turret.scale.setScalar(1 / k);
      turret.position.set(0, (top.max.y - 0.10) / k, -0.9 / k);
      h.obj.add(turret);
      h.turret = turret;
      const tipZ = new THREE.Box3().setFromObject(scene).max.z;
      h.muzzle = new THREE.Object3D();
      h.muzzle.position.set(0, 0.06, tipZ + 0.08);
      turret.add(h.muzzle);
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({
        color: 0xffc966, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      flash.scale.setScalar(0.85);
      h.muzzle.add(flash);
      h.flash = flash;
    } catch { /* turret is optional */ }
  }

  /**
   * @param dt delta
   * @param input { throttle -1..1, steer -1..1 }
   */
  update(h, dt, input, camera, yaw) {
    if (!h.obj) return;
    const fwd = this._forward(h, this._v3);

    if (h.destroyed) {
      h.speed = THREE.MathUtils.lerp(h.speed, 0, 1 - Math.exp(-2.2 * dt));
      if (h.smoke) h.smoke.material.opacity = 0.55 + Math.sin(performance.now() * 0.004) * 0.12;
      return;
    }

    if (h.driver) {
      // ---- arcade drive (same feel as the truck, slightly heavier)
      h.speed = driveSpeed(h.speed, input.throttle, CONFIG.truck.accel * 0.92, CONFIG.truck.maxFwd, CONFIG.truck.maxRev, dt);

      h.steerSm = THREE.MathUtils.lerp(h.steerSm, input.steer, 1 - Math.exp(-9 * dt));
      h.heading = steerHeading(h.heading, h.speed, h.steerSm, CONFIG.truck.maxFwd, dt);
      this._forward(h, fwd);
      // resolve-and-slide: walls stop the hull and let it slide, no glue
      const step = driveStep(h, this.game.obstacles, fwd, dt, CONFIG.nav.bounds,
        this.audio, (sp) => {
          h._shake = 0.35;
          this.damage(h, 6 + sp * 0.8, null);   // crashes hurt the vehicle too
        });

      // ---- stuck recovery (rare corner captures between two rects)
      h._mark ??= h.pos.clone();
      h._stuckT = input.throttle !== 0 ? (h._stuckT ?? 0) + dt : 0;
      if (h.pos.distanceTo(h._mark) > 0.8 || input.throttle === 0) {
        h._mark.copy(h.pos);
        h._stuckT = 0;
      } else if (h._stuckT > 2.2) {
        this._unstick(h);
        h._stuckT = 0;
      }

      // ---- roadkill / zombie shove + claws on the vehicle body
      h._clawCd -= dt;
      let clawed = false;
      for (const z of this.game.zombieTargets()) {
        const dx = z.pos.x - h.pos.x, dz = z.pos.z - h.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 2.5) {
          if (Math.abs(h.speed) > 3.5) {
            const killed = this.game.zombieDamage(z, 240, z.pos.clone().setY(0.9));
            if (killed) this.audio.roadkillThud();
          } else if (d > 0.01) {
            z.pos.x += (dx / d) * (2.5 - d);
            z.pos.z += (dz / d) * (2.5 - d);
            clawed = true;
          }
        }
      }
      if (clawed && h._clawCd <= 0) {
        h._clawCd = 0.8;
        this.damage(h, 7, null);
        this.game.hud?.notify?.('THE HORDE IS TEARING AT THE HMMWV');
      }

      // ---- chase camera (heavier: sits lower, wider)
      const k = Math.abs(h.speed) / CONFIG.truck.maxFwd;
      const camDist = 7.6 + k * 1.6;
      const back = this._forward(h, this._v).multiplyScalar(-camDist);
      const orbit = new THREE.Vector3(
        Math.sin(yaw + h.heading) * 2.0, 0, Math.cos(yaw + h.heading) * 2.0);
      this._camPos ??= new V();
      this._camPos.set(
        h.pos.x + back.x + orbit.x * 0.6, 3.2 + k * 0.5,
        h.pos.z + back.z + orbit.z * 0.6);
      camera.position.lerp(this._camPos, 1 - Math.exp(-5 * dt));
      camera.lookAt(
        h.pos.x + fwd.x * (1.7 + h.speed * 0.30), 1.45,
        h.pos.z + fwd.z * (1.7 + h.speed * 0.30));
      camera.rotation.z += h.steerSm * 0.035 * k * (h.speed < 0 ? -1 : 1);
      if (h._shake > 0) {
        h._shake = Math.max(0, h._shake - dt * 1.6);
        camera.position.y += (Math.random() - 0.5) * 0.14 * h._shake;
        camera.position.x += (Math.random() - 0.5) * 0.14 * h._shake;
      }
      const wantFov = 62 + k * 10;
      if (Math.abs(camera.fov - wantFov) > 0.05) {
        camera.fov = wantFov;
        camera.updateProjectionMatrix();
      }
      this.game.hideViewmodel(true);

      // turret tracks the camera
      if (h.turret) {
        camera.getWorldDirection(this._v);
        const camYaw = Math.atan2(this._v.x, this._v.z);
        const rel = camYaw - h.heading;
        const want = THREE.MathUtils.clamp(Math.atan2(Math.sin(rel), Math.cos(rel)), -2.2, 2.2);
        h.turret.rotation.y += (want - h.turret.rotation.y) * (1 - Math.exp(-8 * dt));
      }
      if (h.flashT > 0) {
        h.flashT = Math.max(0, h.flashT - dt);
        h.flash.material.opacity = h.flashT * 14;
      }

      this.audio.engineSpeed(Math.abs(h.speed) / CONFIG.truck.maxFwd);
    } else if (Math.abs(h.speed) > 0.02) {
      // coast to a stop
      h.speed = THREE.MathUtils.lerp(h.speed, 0, 1 - Math.exp(-1.5 * dt));
      const nx = h.pos.x + fwd.x * h.speed * dt;
      const nz = h.pos.z + fwd.z * h.speed * dt;
      const fx = nx + fwd.x * 1.9, fz = nz + fwd.z * 1.9;
      if (this._blocked(h, nx, nz, fx, fz)) h.speed = 0;
      else { h.pos.x = nx; h.pos.z = nz; }
    }

    h.obj.position.x = h.pos.x;
    h.obj.position.z = h.pos.z;
    h.obj.rotation.y = h.heading;
    if (h.obst) { h.obst.x = h.pos.x; h.obst.z = h.pos.z; }
    h.obj.position.y = h.driver
      ? Math.sin(performance.now() * 0.02) * 0.008 * Math.min(1, Math.abs(h.speed)) : 0;
    // damaged rattle
    if (h.hp < h.maxHp * 0.45 && h.smoke?.visible) {
      h.smoke.material.opacity = 0.3 + Math.sin(performance.now() * 0.006) * 0.1
        + (h.hp < 1 ? 0.4 : 0);
    }
  }
}
