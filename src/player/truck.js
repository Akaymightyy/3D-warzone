/**
 * Zombie pickup truck — abandoned survival vehicle the player can drive.
 * Arcade kinematic controller (accel / brake / steer / reverse), chase
 * camera, world collision via the shared obstacle circles, roadkill on
 * zombies at speed, engine audio, enter/exit prompts.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { isWalkable, circleRectOverlap } from '../world/nav.js';

export class Truck {
  /** @param ctx { scene, game, audio } */
  constructor(ctx) {
    this.scene = ctx.scene;
    this.game = ctx.game;
    this.audio = ctx.audio;
    this.obj = null;
    this.pos = new THREE.Vector3(CONFIG.truck.position[0], 0, CONFIG.truck.position[2]);
    this.heading = CONFIG.truck.rotY;
    this.speed = 0;
    this.driver = false;
    this._camPos = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this._ray = new THREE.Raycaster();
    this.steerSm = 0;
    this._shake = 0;
    this.turret = null;
    this.muzzle = null;
    this.flashT = 0;
    this._lastTurretShot = 0;
  }

  async load(loader) {
    const gltf = await new Promise((res, rej) =>
      loader.load('/models/truck.glb', res, undefined, rej));
    const obj = gltf.scene;

    // normalize: longest axis = length
    const box = new THREE.Box3().setFromObject(obj);
    const dims = new THREE.Vector3(); box.getSize(dims);
    const s = CONFIG.truck.length / Math.max(dims.x, dims.y, dims.z);
    obj.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;

    // battle-worn pass: fade paint, rough up, drop mirror-metal
    obj.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = true; n.receiveShadow = true;
        n.userData.shootable = true;
        if (n.material) {
          n.material = n.material.clone();
          n.material.metalness = 0.25;
          n.material.roughness = Math.max(n.material.roughness ?? 1, 0.72);
          if (n.material.color) n.material.color.multiplyScalar(0.68);
        }
      }
    });

    obj.rotation.y = this.heading;
    obj.position.x = this.pos.x;
    obj.position.z = this.pos.z;
    this.obj = obj;
    this.scene.add(obj);
    this.game.shootables.push(obj);

    // roof-mounted gun (best effort: the truck still works without it)
    try {
      const gun = await new Promise((res, rej) =>
        loader.load('/models/rifle.glb', res, undefined, rej));
      this._mountGun(gun.scene);
    } catch { /* keep driving, gun is cosmetic-plus */ }
    return this;
  }

  /** mount a rifle on the roof as a turret the driver can fire */
  _mountGun(scene) {
    const box = new THREE.Box3().setFromObject(scene);
    const dims = new THREE.Vector3(); box.getSize(dims);
    // barrel = longest horizontal axis -> point it at +Z (truck forward)
    if (dims.x > dims.z) scene.rotation.y = Math.PI / 2;
    const s = 1.35 / Math.max(dims.x, dims.z);
    scene.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(scene);
    const c = box2.getCenter(new THREE.Vector3());
    scene.position.set(-c.x, -box2.min.y, -c.z);
    scene.traverse((n) => { if (n.isMesh) { n.castShadow = false; n.receiveShadow = false; } });

    const turret = new THREE.Group();
    turret.add(scene);
    // the truck model is uniformly scaled (s): local units = world / s.
    // Park the turret at the cab roof in WORLD units, then counter-scale
    // so everything inside the turret (rifle, muzzle, flash) is world-sized.
    const k = this.obj.scale.x || 1;
    const top = new THREE.Box3().setFromObject(this.obj);
    turret.scale.setScalar(1 / k);
    turret.position.set(0, (top.max.y - 0.14) / k, 0.55 / k);   // over the cab roof
    this.obj.add(turret);
    this.turret = turret;

    const tipZ = new THREE.Box3().setFromObject(scene).max.z;
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0.06, tipZ + 0.08);
    turret.add(this.muzzle);
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      color: 0xffc966, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    flash.scale.setScalar(0.85);
    this.muzzle.add(flash);
    this.flash = flash;
  }

  /** world-space forward vector */
  _forward(out) {
    return out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  get collider() {
    return { x: this.pos.x, z: this.pos.z, r: 2.0 };
  }

  canEnter(playerPos) {
    return !this.driver && playerPos.distanceTo(this.pos) < 3.4;
  }

  /** remember the parking spot, and put the truck back there */
  saveHome() {
    this.home = { pos: this.pos.clone(), heading: this.heading, obj: this.obj.position.clone(), rot: this.obj.quaternion.clone() };
  }

  reset() {
    this.driver = false;
    this.speed = 0;
    this.pos.copy(this.home.pos);
    this.heading = this.home.heading;
    this.obj.position.copy(this.home.obj);
    this.obj.quaternion.copy(this.home.rot);
  }

  enter() {
    this.driver = true;
    this.speed = 0;
    this.audio.engineStart();
  }

  exit(playerPos) {
    this.driver = false;
    this.audio.engineStop();
    // keep rolling: update() coasts the truck to a halt after the driver
    // hops out, so speed is intentionally NOT zeroed here
    // drop the player on walkable ground beside the truck — never inside
    // a wall or off the nav network. Try both sides, then behind/front,
    // then a ring of angles; fall back to the truck position.
    const place = (out, dx, dz) => {
      out.set(this.pos.x + dx, CONFIG.world.eyeHeight, this.pos.z + dz);
    };
    const right = this._v.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
    const fwd = this._forward(this._v2);
    const candidates = [
      [right.x * -2.3, right.z * -2.3], [right.x * 2.3, right.z * 2.3],
      [-fwd.x * 3.6, -fwd.z * 3.6], [fwd.x * 4.4, fwd.z * 4.4],
      [right.x * -2.3 - fwd.x * 2.2, right.z * -2.3 - fwd.z * 2.2],
      [right.x * 2.3 - fwd.x * 2.2, right.z * 2.3 - fwd.z * 2.2],
      [right.x * -2.3 + fwd.x * 2.2, right.z * -2.3 + fwd.z * 2.2],
      [right.x * 2.3 + fwd.x * 2.2, right.z * 2.3 + fwd.z * 2.2]
    ];
    let placed = false;
    for (const [dx, dz] of candidates) {
      place(playerPos, dx, dz);
      if (isWalkable(playerPos.x, playerPos.z)) { placed = true; break; }
    }
    if (!placed) {
      // sweep a ring around the truck
      for (let a = 0; a < 16 && !placed; a++) {
        const ang = (a / 16) * Math.PI * 2;
        place(playerPos, Math.cos(ang) * 2.6, Math.sin(ang) * 2.6);
        if (isWalkable(playerPos.x, playerPos.z)) placed = true;
      }
    }
    if (!placed) place(playerPos, 0, 0);   // last resort: on the truck spot
  }

  /**
   * Solid-body probe: is the truck blocked at a candidate center + front
   * axle point? Checks obstacle circles/rects and the road network.
   */
  _blocked(nx, nz, fx, fz) {
    const obs = this.game.obstacles;
    for (let i = 0; i < obs.length; i++) {
      const o = obs[i];
      if (o.rect) {
        if (circleRectOverlap(nx, nz, 1.1, o.rect)) return true;
        if (circleRectOverlap(fx, fz, 0.95, o.rect)) return true;
        continue;
      }
      let dx = nx - o.x, dz = nz - o.z;
      let r = o.r + 1.1;
      if (dx * dx + dz * dz < r * r) return true;
      dx = fx - o.x; dz = fz - o.z;
      r = o.r + 0.95;
      if (dx * dx + dz * dz < r * r) return true;
    }
    // stay inside the map; buildings and props stop it via obstacles above
    return !isWalkable(nx, nz) || !isWalkable(fx, fz);
  }

  /** how far the body (centre + nose) overlaps solids or the map edge */
  _depth(x, z, heading) {
    const nose = [x + Math.sin(heading) * 1.7, z + Math.cos(heading) * 1.7];
    let total = 0;
    for (const [px, pz, pr] of [[x, z, 1.1], [nose[0], nose[1], 0.95]]) {
      for (const o of this.game.obstacles) {
        let d;
        if (o.rect) {
          const [x0, z0, x1, z1] = o.rect;
          const ox = Math.max(x0 - px, 0, px - x1), oz = Math.max(z0 - pz, 0, pz - z1);
          d = ox || oz
            ? pr - Math.hypot(ox, oz)
            : pr + Math.min(px - x0, x1 - px, pz - z0, z1 - pz);
        } else {
          d = o.r + pr - Math.hypot(px - o.x, pz - o.z);
        }
        if (d > 0) total += d;
      }
      if (!isWalkable(px, pz)) {
        const b = CONFIG.nav.bounds;
        total += 0.01 + Math.max(b.x0 - px, 0, px - b.x1) + Math.max(b.z0 - pz, 0, pz - b.z1);
      }
    }
    return total;
  }

  _unstick() {
    for (let r = 1; r <= 5; r += 0.5) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = this.pos.x + Math.cos(a) * r, z = this.pos.z + Math.sin(a) * r;
        if (this._depth(x, z, this.heading) === 0) {
          this.pos.x = x;
          this.pos.z = z;
          this.speed = 0;
          return;
        }
      }
    }
  }

  /**
   * Roof gun: one shot per press while driving, aimed where the camera
   * looks. 300 ms cooldown, hits the first zombie along the ray (walls
   * block). Returns true when a zombie was hit.
   */
  fireTurret(camera) {
    if (!this.turret || !this.driver) return false;
    const now = performance.now();
    if (now - this._lastTurretShot < 300) return false;
    this._lastTurretShot = now;
    this.audio.gunshot();
    this.flashT = 0.06;

    camera.getWorldDirection(this._v);
    const origin = this.muzzle.getWorldPosition(this._v2);
    this._ray.set(origin, this._v);
    this._ray.far = 90;
    // raycast solid meshes only: sprites (muzzle flash, blood) crash
    // Sprite.raycast when never rendered, and the truck itself must not
    // block its own gun
    const solids = [];
    for (const s of this.game.shootables) {
      if (s === this.obj) continue;
      if (s.isMesh) { solids.push(s); continue; }
      s.traverse?.((n) => { if (n.isMesh) solids.push(n); });
    }
    const wall = this._ray.intersectObjects(solids, false)[0];
    const wallD = wall ? wall.distance : 90;

    let best = null, bestT = wallD;
    const tryTarget = (obj, chestY) => {
      this._v3.set(obj.pos.x, chestY, obj.pos.z).sub(origin);
      const t = this._v3.dot(this._v);
      if (t <= 0.5 || t >= bestT) return;
      const perp = Math.sqrt(Math.max(0, this._v3.lengthSq() - t * t));
      if (perp < 1.05) { best = obj; bestT = t; bestRobot = obj.isRobot === true; }
    };
    let bestRobot = false;
    for (const z of this.game.zombieTargets()) tryTarget(z, 1.0);
    for (const r of this.game.robotTargets?.() || []) { r.isRobot = true; tryTarget(r, 1.2); }
    if (best) {
      if (bestRobot) this.game.robotHit(best, 42, origin.clone().addScaledVector(this._v, bestT));
      else this.game.zombieDamage(best, 42, origin.clone().addScaledVector(this._v, bestT));
      return true;
    }
    return false;
  }

  /**
   * @param dt delta
   * @param input { throttle -1..1, steer -1..1 }
   * @param camera the camera (chase mode while driving)
   */
  update(dt, input, camera, yaw) {
    if (!this.obj) return;
    const C = CONFIG.truck;
    const fwd = this._forward(this._v3);

    if (this.driver) {
      // ---- arcade drive
      const accel = input.throttle > 0 ? C.accel : (input.throttle < 0 ? C.accel * 0.8 : 0);
      if (input.throttle !== 0) {
        this.speed += accel * input.throttle * dt;
      } else {
        this.speed = THREE.MathUtils.lerp(this.speed, 0, 1 - Math.exp(-1.8 * dt));
      }
      this.speed = THREE.MathUtils.clamp(this.speed, -C.maxRev, C.maxFwd);

      // ---- steering: smoothed input, authority ramps in then eases off
      // near top speed so the truck feels planted, inverts in reverse
      this.steerSm = THREE.MathUtils.lerp(this.steerSm ?? 0, input.steer, 1 - Math.exp(-9 * dt));
      const speedK = Math.min(1, Math.abs(this.speed) / 5);
      const steerAuth = speedK * (1 - 0.4 * Math.abs(this.speed) / C.maxFwd);
      const oldHeading = this.heading;
      const now = this._depth(this.pos.x, this.pos.z, oldHeading);
      const heading = oldHeading - this.steerSm * steerAuth * 2.0 * dt * Math.sign(this.speed || 1);

      // ---- move, turning included, only if it doesn't push further into
      // something. Otherwise drop the turn or slide along the wall, so the
      // truck can never rotate itself into a trap.
      this.heading = heading;
      this._forward(fwd);
      const dx = fwd.x * this.speed * dt, dz = fwd.z * this.speed * dt;
      const tries = [
        [dx, dz, heading], [dx, dz, oldHeading],
        [dx, 0, oldHeading], [0, dz, oldHeading]
      ];
      const move = tries.find(([mx, mz, h]) => {
        if (Math.hypot(mx, mz) < Math.abs(this.speed) * dt * 0.35) return false;
        const d = this._depth(this.pos.x + mx, this.pos.z + mz, h);
        return d === 0 || d < now - 1e-4;
      });

      if (move) {
        this.pos.x += move[0];
        this.pos.z += move[1];
        this.heading = move[2];
      } else {
        this.heading = oldHeading;
        if (Math.abs(this.speed) > 6) {
          this.audio.crashThud();
          this._shake = 0.35;                       // camera kick on hard hits
        }
        this.speed *= -0.22;
      }

      // ---- last resort: pedal down but going nowhere, so hop to the
      // nearest clear spot
      this._mark ??= this.pos.clone();
      this._stuckT = input.throttle !== 0 ? (this._stuckT ?? 0) + dt : 0;
      if (this.pos.distanceTo(this._mark) > 0.8 || input.throttle === 0) {
        this._mark.copy(this.pos);
        this._stuckT = 0;
      } else if (this._stuckT > 1.5) {
        this._unstick();
        this._stuckT = 0;
      }

      // ---- roadkill / zombie shove
      for (const z of this.game.zombieTargets()) {
        const dx = z.pos.x - this.pos.x, dz = z.pos.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 2.3) {
          if (Math.abs(this.speed) > 3.5) {
            const killed = this.game.zombieDamage(z, 240, z.pos.clone().setY(0.9));
            if (killed) this.audio.roadkillThud();
          } else if (d > 0.01) {
            z.pos.x += (dx / d) * (2.3 - d);
            z.pos.z += (dz / d) * (2.3 - d);
          }
        }
      }

      // ---- chase camera: speed look-ahead, pulls back and widens FOV
      // with velocity, banks gently into steering
      const k = Math.abs(this.speed) / C.maxFwd;
      const camDist = 7.2 + k * 1.6;
      const camH = 3.1 + k * 0.5;
      const back = this._forward(this._v).multiplyScalar(-camDist);
      const orbit = new THREE.Vector3(
        Math.sin(yaw + this.heading) * 2.0, 0, Math.cos(yaw + this.heading) * 2.0);
      this._camPos.set(
        this.pos.x + back.x + orbit.x * 0.6,
        camH,
        this.pos.z + back.z + orbit.z * 0.6
      );
      camera.position.lerp(this._camPos, 1 - Math.exp(-5 * dt));
      camera.lookAt(
        this.pos.x + fwd.x * (1.6 + this.speed * 0.30),
        1.4,
        this.pos.z + fwd.z * (1.6 + this.speed * 0.30)
      );
      // bank + crash shake
      camera.rotation.z += this.steerSm * 0.035 * k * (this.speed < 0 ? -1 : 1);
      if (this._shake > 0) {
        this._shake = Math.max(0, this._shake - dt * 1.6);
        camera.position.y += (Math.random() - 0.5) * 0.14 * this._shake;
        camera.position.x += (Math.random() - 0.5) * 0.14 * this._shake;
      }
      const wantFov = 62 + k * 10;
      if (Math.abs(camera.fov - wantFov) > 0.05) {
        camera.fov = wantFov;
        camera.updateProjectionMatrix();
      }
      // keep the FP gun out of sight while driving
      this.game.hideViewmodel(true);

      // turret tracks where the driver looks
      if (this.turret) {
        camera.getWorldDirection(this._v);
        const camYaw = Math.atan2(this._v.x, this._v.z);
        const rel = camYaw - this.heading;
        const want = THREE.MathUtils.clamp(Math.atan2(Math.sin(rel), Math.cos(rel)), -2.2, 2.2);
        this.turret.rotation.y += (want - this.turret.rotation.y) * (1 - Math.exp(-8 * dt));
      }
      if (this.flashT > 0) {
        this.flashT = Math.max(0, this.flashT - dt);
        this.flash.material.opacity = this.flashT * 14;
      }

      // engine pitch follows speed
      this.audio.engineSpeed(Math.abs(this.speed) / C.maxFwd);

    } else if (Math.abs(this.speed) > 0.02) {
      // ---- coasting to a stop after the driver hopped out mid-run
      this.speed = THREE.MathUtils.lerp(this.speed, 0, 1 - Math.exp(-1.5 * dt));
      const nx = this.pos.x + fwd.x * this.speed * dt;
      const nz = this.pos.z + fwd.z * this.speed * dt;
      const fx = nx + fwd.x * 1.7, fz = nz + fwd.z * 1.7;
      if (this._blocked(nx, nz, fx, fz)) {
        this.speed = 0;
      } else {
        this.pos.x = nx;
        this.pos.z = nz;
      }
    }

    // write transform (also while parked)
    this.obj.position.x = this.pos.x;
    this.obj.position.z = this.pos.z;
    this.obj.rotation.y = this.heading;
    // suspension squat with speed
    this.obj.position.y = this.driver
      ? Math.sin(performance.now() * 0.02) * 0.008 * Math.min(1, Math.abs(this.speed)) : 0;
  }
}
