/**
 * MLRS BATTLEFIELD SUPPORT SYSTEM — M270 ATACMS launcher (mlrs_m270.glb).
 *
 * The heavy support vehicle sits abandoned on the north apron of Ironcast:
 * it is a mission objective (SECURE THE HEAVY SUPPORT VEHICLE), a capturable
 * asset (USE next to it once the compound is swept) and a working artillery
 * piece — a captured MLRS fires cinematic rocket salvos that wipe whole
 * horde clusters at a marked target. It has hull HP: zombies and hostile
 * robots can wreck it (charred + smoke, permanently disabled), and the
 * turret node from the GLB (Tourelle_01 / Axe_Canon_01) aims at whatever
 * it is about to shell.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CONFIG } from '../config.js';
import { isWalkable } from '../world/nav.js';

const V = THREE.Vector3;
const MAX_HP = 620;

/* north apron emplacement: flat open ground, near the floodlights */
const SPOT = { pos: [20, -70], rotY: -0.5 };

export class MLRS {
  /** @param ctx { scene, game, audio } */
  constructor(ctx) {
    this.scene = ctx.scene;
    this.game = ctx.game;
    this.audio = ctx.audio;
    this.obj = null;
    this.turret = null;           // Tourelle_01 — launcher pod group
    this.elev = null;             // Axe_Canon_01 — pod elevation pivot
    this.pos = new V(SPOT.pos[0], 0, SPOT.pos[1]);
    this.heading = SPOT.rotY;
    this.hp = MAX_HP;
    this.maxHp = MAX_HP;
    this.destroyed = false;
    this.secured = false;
    this.cool = 0;                // fire mission cooldown (s)
    this.salvos = 0;              // salvos fired since secured (stat)
    this._v = new V();
    this.ready = false;
    this.smoke = null;
  }

  async load(loader) {
    const L = loader || new GLTFLoader();
    const gltf = await new Promise((res, rej) =>
      L.load('/models/vehicles/mlrs_m270.glb', res, undefined, rej));
    const obj = gltf.scene;

    // normalize: source is ~8 m long already, but stay bbox-safe
    const box = new THREE.Box3().setFromObject(obj);
    const dims = new THREE.Vector3(); box.getSize(dims);
    const s = 7.4 / Math.max(dims.x, dims.y, dims.z);
    obj.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;
    obj.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = true; n.receiveShadow = true;
        n.userData.shootable = true;
        n.frustumCulled = false;
        if (n.material) {
          n.material.metalness = Math.min(n.material.metalness ?? 0, 0.4);
          n.material.roughness = Math.max(n.material.roughness ?? 1, 0.7);
        }
      }
    });
    // named nodes from the GLB: turret + elevation axis for aiming
    let turret = null, elev = null;
    obj.traverse((n) => {
      const name = (n.name || '').toUpperCase();
      if (name.includes('TOURELLE')) turret = n;
      else if (name.includes('AXE_CANON')) elev = n;
    });
    if (turret) turret.userData.dynamic = true;
    if (elev) elev.userData.dynamic = true;

    // hull smoke puff (shows when damaged / destroyed)
    const puff = new THREE.Sprite(new THREE.SpriteMaterial({
      color: 0x1d1d1d, transparent: true, opacity: 0, depthWrite: false
    }));
    puff.scale.setScalar(1.6);
    puff.position.set(0, 2.6, -1.2);
    puff.visible = false;
    obj.add(puff);
    this.smoke = puff;

    // sandbag emplacement + ramp blocks so the vehicle reads as a position
    const metal = new THREE.MeshStandardMaterial({ color: 0x4b503f, roughness: 0.9, metalness: 0.2 });
    const block = (x, y, z, w, h, d) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), metal);
      m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true;
      m.userData.shootable = true;
      obj.add(m);
    };
    block(3.4, 0.35, 2.2, 1.6, 0.7, 0.5);
    block(-3.4, 0.35, 2.2, 1.6, 0.7, 0.5);
    block(0, 0.35, -3.0, 2.4, 0.7, 0.5);

    obj.rotation.y = this.heading;
    obj.position.x = this.pos.x;
    obj.position.z = this.pos.z;
    this.obj = obj;
    this.turret = turret;
    this.elev = elev;
    this.scene.add(obj);
    this.game.shootables.push(obj);
    // solid for the AI + vehicles: hull collision circle
    this.game.obstacles.push({ x: this.pos.x, z: this.pos.z, r: 3.4 });
    this.ready = true;
    return this;
  }

  reset() {
    this.hp = this.maxHp;
    this.destroyed = false;
    this.secured = false;
    this.cool = 0;
    this.salvos = 0;
    this.pos.set(SPOT.pos[0], 0, SPOT.pos[1]);
    this.heading = SPOT.rotY;
    this.obj?.position.set(this.pos.x, 0, this.pos.z);
    this.obj?.rotation.set(0, this.heading, 0);
    if (this.smoke) this.smoke.visible = false;
    this.obj?.traverse((n) => {
      if (n.isMesh && n.material?._wzOrigC) n.material.color.copy(n.material._wzOrigC);
      if (n.isMesh && n.material) n.material.emissive?.setHex(0x000000);
    });
    if (this.obj) this.obj.visible = true;
  }

  /** USE prompt: capture the launcher once nearby (mission E final step) */
  canCapture(playerPos) {
    return this.ready && !this.destroyed && playerPos.distanceTo(this.pos) < 4.2;
  }

  capture() {
    if (!this.ready || this.destroyed || this.secured) return false;
    this.secured = true;
    this.audio.fanfare?.();
    this.game.hud?.notify?.('MLRS SECURED — USE IT TO CALL FIRE MISSIONS');
    this.game.onMlrsSecured?.();
    return true;
  }

  /** zombie claws / robot bolts / stray explosions */
  damage(amount) {
    if (!this.ready || this.destroyed) return;
    this.hp -= amount;
    if (this.hp < this.maxHp * 0.5 && this.smoke) {
      this.smoke.visible = true;
    }
    if (this.hp <= 0) this._wreck();
  }

  _wreck() {
    this.destroyed = true;
    this.hp = 0;
    this.audio.explosion();
    this.obj.traverse((n) => {
      if (n.isMesh && n.material) {
        if (!n.material._wzOrigC) n.material._wzOrigC = n.material.color.clone();
        n.material.color.multiplyScalar(0.25);
        n.material.emissive?.setHex(0x5a1c05);
        n.material.emissiveIntensity = 0.5;
      }
    });
    if (this.smoke) { this.smoke.visible = true; this.smoke.material.opacity = 0.8; }
    this.game.hud?.notify?.('MLRS DESTROYED — HEAVY SUPPORT LOST');
    if (this.game.onMlrsDestroyed) this.game.onMlrsDestroyed();
  }

  /**
   * Fire mission: launch `n` rockets in arcs at (x,z). Rockets ride a
   * ballistic path, explode on impact, wipe zombies/robots in 10 m and
   * shake the screen if the player is close to the launcher.
   */
  fireMission(x, z, n = 6) {
    if (!this.ready || this.destroyed || !this.secured || this.cool > 0) return false;
    this.cool = 45;
    this.salvos += n;
    this.audio.rpgLaunch?.();
    this.game.hud?.notify?.('FIRE MISSION — ROCKETS AWAY');
    // elevate the pod toward the sky before shooting
    if (this.elev) this.elev.rotation.x = -0.9;
    for (let i = 0; i < n; i++) {
      const tx = x + (Math.random() - 0.5) * 18;
      const tz = z + (Math.random() - 0.5) * 18;
      setTimeout(() => this._launch(tx, tz), i * 420);
    }
    return true;
  }

  _launch(tx, tz) {
    if (!this.ready) return;
    // launch flash at the pod
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      color: 0xffc966, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    const pod = this.elev || this.obj;
    pod.getWorldPosition(this._v);
    flash.position.set(this._v.x, this._v.y + 1.6, this._v.z);
    this.scene.add(flash);
    let ft = 0;
    const fadeF = () => {
      ft += 0.08;
      flash.material.opacity = Math.max(0, 0.95 - ft);
      flash.scale.setScalar(1.4 + ft * 4);
      if (ft < 1) requestAnimationFrame(fadeF);
      else this.scene.remove(flash);
    };
    fadeF();
    this.audio.rpgLaunch?.();

    // the rocket: streak with a trail, ballistic arc to the target
    const rocket = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.05, 1.4, 6),
      new THREE.MeshBasicMaterial({ color: 0xffe0b0 }));
    const trail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.02, 4.5, 6),
      new THREE.MeshBasicMaterial({ color: 0xffa050, transparent: true, opacity: 0.4,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    trail.position.y = -2.6;
    rocket.add(body, trail);
    rocket.position.set(this._v.x, this._v.y + 1.8, this._v.z);
    this.scene.add(rocket);

    const sx = rocket.position.x, sy = rocket.position.y, sz = rocket.position.z;
    const dur = 1.5 + Math.hypot(tx - sx, tz - sz) * 0.012;
    let t = 0;
    const step = () => {
      t += 0.045;
      const k = Math.min(1, t / dur);
      const px = THREE.MathUtils.lerp(sx, tx, k);
      const pz = THREE.MathUtils.lerp(sz, tz, k);
      const py = THREE.MathUtils.lerp(sy, 0.4, k) + Math.sin(k * Math.PI) * 22;
      rocket.lookAt(px, py, pz);
      rocket.rotateX(Math.PI / 2);
      rocket.position.set(px, py, pz);
      if (k < 1) requestAnimationFrame(step);
      else {
        this.scene.remove(rocket);
        this._impact(tx, tz);
      }
    };
    step();
  }

  /** ground impact: boom + scorch + AoE wipe */
  _impact(x, z) {
    const g = this.game;
    this.audio.explosion();
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      color: 0xffb054, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    flash.scale.setScalar(7);
    flash.position.set(x, 1.8, z);
    this.scene.add(flash);
    let t = 0;
    const fade = () => {
      t += 0.06;
      flash.material.opacity = Math.max(0, 0.95 - t);
      flash.scale.setScalar(7 + t * 14);
      if (t < 1) requestAnimationFrame(fade);
      else this.scene.remove(flash);
    };
    fade();
    const decal = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 14),
      new THREE.MeshBasicMaterial({ color: 0x0d0c0a, transparent: true, opacity: 0.6, depthWrite: false }));
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(x, 0.018, z);
    this.scene.add(decal);
    setTimeout(() => this.scene.remove(decal), 60000);
    for (const zb of g.zombieTargets()) {
      if (Math.hypot(zb.pos.x - x, zb.pos.z - z) < 10) g.zombieDamage(zb, 400, zb.pos.clone().setY(1));
    }
    for (const rb of g.robotTargets?.() || []) {
      if (Math.hypot(rb.pos.x - x, rb.pos.z - z) < 10) g.robotHit(rb, 260, rb.pos.clone());
    }
    const p = g.playerPos;
    if (g.mode === 'walk' && Math.hypot(p.x - x, p.z - z) < 9) g.damagePlayer(30, { x, z }, 'explosion');
  }

  update(dt) {
    if (!this.ready) return;
    this.cool = Math.max(0, this.cool - dt);
    // horde gnawing on the hull when the launcher is unguarded
    this._clawT ??= 0.9;
    this._clawT -= dt;
    if (this._clawT <= 0 && !this.destroyed) {
      this._clawT = 0.9;
      for (const z of this.game.zombieTargets()) {
        if (z.state === 2 /* ATTACK */ && Math.hypot(z.pos.x - this.pos.x, z.pos.z - this.pos.z) < 4.6) {
          this.damage(6);
          break;
        }
      }
    }
    // idle pod attitude: levelled toward the horizon; elevated after firing
    if (this.elev) {
      const want = this.cool > 38 ? -0.9 : 0.06;
      this.elev.rotation.x += (want - this.elev.rotation.x) * Math.min(1, dt * 1.6);
    }
    // slow turret scan so the launcher reads as alive
    if (this.turret && !this.destroyed) {
      const p = this.game.playerPos;
      const want = Math.atan2(p.x - this.pos.x, p.z - this.pos.z) - this.heading;
      const rel = Math.atan2(Math.sin(want), Math.cos(want));
      this.turret.rotation.y += (rel - this.turret.rotation.y) * Math.min(1, dt * 0.8);
    }
    // wreck smoke breathing
    if (this.smoke?.visible) {
      this.smoke.material.opacity = 0.45 + Math.sin(performance.now() * 0.004) * 0.15;
    }
  }
}
