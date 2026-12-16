/**
 * Zombie pickup truck — abandoned survival vehicle the player can drive.
 * Arcade kinematic controller (accel / brake / steer / reverse), chase
 * camera, world collision via the shared obstacle circles, roadkill on
 * zombies at speed, engine audio, enter/exit prompts.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { isRoad, isWalkable, circleRectOverlap } from '../world/nav.js';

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
    this.steerSm = 0;
    this._shake = 0;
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
    return this;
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
    // stay on the district road network (alleys are too narrow)
    return !isRoad(nx, nz, 1.15) || !isRoad(fx, fz, 0.95);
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
      this.heading -= this.steerSm * steerAuth * 2.0 * dt * Math.sign(this.speed || 1);

      // ---- integrate with front/rear axle probes (oriented body)
      this._forward(fwd);
      const nx = this.pos.x + fwd.x * this.speed * dt;
      const nz = this.pos.z + fwd.z * this.speed * dt;
      const fx = nx + fwd.x * 1.7, fz = nz + fwd.z * 1.7;

      if (this._blocked(nx, nz, fx, fz)) {
        if (Math.abs(this.speed) > 6) {
          this.audio.crashThud();
          this._shake = 0.35;                       // camera kick on hard hits
        }
        this.speed *= -0.22;
      } else {
        this.pos.x = nx;
        this.pos.z = nz;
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
