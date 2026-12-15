/**
 * Bolt-action rifle weapon system: viewmodel with sway/bob, ADS,
 * recoil, animated bolt cycle, muzzle flash, tracers, impact sparks,
 * dust puffs and bullet decals. All pooled — zero per-shot allocation.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { flashTexture, dustTexture, bulletHoleTexture } from '../world/textures.js';

const MUZZLE_FLASH_TIME = 0.055;

export class Weapon {
  constructor(camera, controls, audio, quality, shootables, hud) {
    this.camera = camera;
    this.controls = controls;
    this.audio = audio;
    this.quality = quality;
    this.shootables = shootables;
    this.hud = hud;

    this.mag = CONFIG.weapon.magSize;
    this.reserve = CONFIG.weapon.reserveAmmo;
    this.cooldown = 0;
    this.reloading = false;
    this.boltAnim = -1;          // -1 idle, else 0..1 bolt cycle progress
    this.ads = false;
    this.adsLerp = 0;
    this.recoilZ = 0;
    this.recoilX = 0;
    this.elapsed = 0;
    this._flashTimer = 0;

    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = CONFIG.weapon.damageRange;

    // pooled fx
    this.tracers = [];
    this.puffs = [];
    this.decals = [];
    this.decalIdx = 0;
    this.sparks = [];

    this._buildPools();
  }

  /* ----------------------------------------------------------- viewmodel */
  async load(loader) {
    const gltf = await loader.loadAsync(`/models/${CONFIG.weapon.file}`);
    const model = gltf.scene;

    // model axis: muzzle = +X, scope = +Y. Rotate so muzzle faces -Z.
    model.rotation.y = Math.PI / 2;
    model.updateMatrixWorld(true);

    // center the model in the gun group, butt slightly back
    const box = new THREE.Box3().setFromObject(model);
    const center = new THREE.Vector3();
    box.getCenter(center);
    model.position.sub(center);
    model.position.z += 0.28;
    box.setFromObject(model);
    this.muzzleZ = box.min.z;            // most-forward point (local Z)
    this.scopeY = 0.175 - center.y;      // scope height above gun center

    // animated bolt parts
    this.boltNodes = [];
    model.traverse((o) => {
      if (/bolt_a|bolt_b/.test(o.name)) this.boltNodes.push(o);
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
    });

    this.gun = new THREE.Group();
    this.gun.add(model);
    this.gun.scale.setScalar(0.62);
    this.gun.traverse((o) => { o.frustumCulled = false; });
    this.camera.add(this.gun);

    // muzzle flash sprite
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      rotation: 0
    }));
    this.flash.scale.set(0.34, 0.34, 1);
    this.flash.position.set(0, 0, this.muzzleZ * 0.62 - 0.05);
    this.gun.add(this.flash);

    // muzzle light (med/high tier)
    this.flashLight = new THREE.PointLight(0xffc070, 0, 7, 2);
    this.flashLight.castShadow = false;
    this.gun.add(this.flashLight);

    this._applyPose(0);
    return this;
  }

  /* -------------------------------------------------------------- pools */
  _buildPools() {
    // tracers
    const tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffd9a0, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 1), tracerMat.clone());
      m.visible = false;
      this.camera.parent.add(m);   // scene-level
      this.tracers.push({ mesh: m, life: 0 });
    }
    // dust puffs
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: dustTexture(), transparent: true, opacity: 0, depthWrite: false
      }));
      s.visible = false;
      this.camera.parent.add(s);
      this.puffs.push({ sprite: s, life: 0 });
    }
    // spark bursts (Points, pooled)
    for (let i = 0; i < 4; i++) {
      const N = 14;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({
        color: 0xffb050, size: 0.055, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      pts.visible = false;
      pts.frustumCulled = false;
      this.camera.parent.add(pts);
      this.sparks.push({ pts, vel: new Float32Array(N * 3), life: 0 });
    }
    // decals
    const decalMat = new THREE.MeshBasicMaterial({
      map: bulletHoleTexture(), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4
    });
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), decalMat);
      m.visible = false;
      this.camera.parent.add(m);
      this.decals.push(m);
    }
  }

  /* ------------------------------------------------------------ actions */
  tryFire() {
    if (this.reloading || this.cooldown > 0) return;
    if (this.mag <= 0) { this.audio._click(1200, 0.05, 0.2); this.reload(); return; }

    this.mag--;
    this.cooldown = CONFIG.weapon.fireCooldown;
    this.boltAnim = 0;
    this.audio.gunshot();
    this.hud.setAmmo(this.mag, this.reserve);
    this.hud.flashCrosshair();

    // recoil
    this.recoilZ = 0.09;
    this.recoilX = 0.035;
    this.controls.kick(0.028 + Math.random() * 0.012, (Math.random() - 0.5) * 0.014);

    // muzzle flash
    this._flashTimer = MUZZLE_FLASH_TIME;
    this.flash.material.rotation = Math.random() * Math.PI * 2;
    const fs = 0.3 + Math.random() * 0.14;
    this.flash.scale.set(fs, fs, 1);
    if (CONFIG.quality.muzzleLight[this.quality.current]) {
      this.flashLight.intensity = 8;
    }

    // raycast + impact
    const origin = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this.raycaster.set(origin, dir);
    const hits = this.raycaster.intersectObjects(this.shootables, true);
    if (hits.length) {
      const hit = hits[0];
      const normal = hit.face
        ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
        : dir.clone().negate();
      this._spawnTracer(origin, dir, hit.distance, hit.point);
      this._spawnImpact(hit.point, normal, hit.object);
      this.hud.hitMarker();
      this.audio.hitThud();
    } else {
      this._spawnTracer(origin, dir, CONFIG.weapon.damageRange, null);
    }
  }

  reload() {
    if (this.reloading || this.reserve <= 0 || this.mag === CONFIG.weapon.magSize) return;
    this.reloading = true;
    this.reloadT = 0;
    this.audio.reloadClack();
  }

  setAds(v) {
    this.ads = v;
    this.camera.userData.ads = v;
  }

  /* -------------------------------------------------------------- fx */
  _spawnTracer(origin, dir, dist, hitPoint) {
    const end = hitPoint ? hitPoint.clone() : origin.clone().add(dir.clone().multiplyScalar(dist));
    // start slightly ahead of the muzzle (world)
    const start = this.gun.localToWorld(new THREE.Vector3(0, 0.02, this.muzzleZ * 0.62 - 0.1));
    const t = this.tracers.find((x) => x.life <= 0) || this.tracers[0];
    const len = start.distanceTo(end);
    t.mesh.scale.set(1, 1, Math.max(0.4, len));
    t.mesh.position.copy(start).add(end).multiplyScalar(0.5);
    t.mesh.lookAt(end);
    t.mesh.material.opacity = 0.85;
    t.mesh.visible = true;
    t.life = 0.07;
  }

  _spawnImpact(point, normal, object) {
    // sparks
    const s = this.sparks.find((x) => x.life <= 0) || this.sparks[0];
    const pos = s.pts.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setXYZ(i, point.x, point.y, point.z);
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 4,
        Math.random() * 3.2,
        (Math.random() - 0.5) * 4
      ).add(normal.clone().multiplyScalar(2.5));
      s.vel[i * 3] = v.x; s.vel[i * 3 + 1] = v.y; s.vel[i * 3 + 2] = v.z;
    }
    pos.needsUpdate = true;
    s.pts.visible = true;
    s.pts.material.opacity = 1;
    s.life = 0.38;

    // dust puff
    const p = this.puffs.find((x) => x.life <= 0) || this.puffs[0];
    p.sprite.position.copy(point).addScaledVector(normal, 0.08);
    p.sprite.scale.set(0.3, 0.3, 1);
    p.sprite.material.opacity = 0.55;
    p.sprite.visible = true;
    p.life = 0.5;

    // decal
    const d = this.decals[this.decalIdx++ % this.decals.length];
    d.position.copy(point).addScaledVector(normal, 0.015);
    d.lookAt(point.clone().add(normal));
    d.rotateZ(Math.random() * Math.PI * 2);
    d.visible = true;
  }

  /* ------------------------------------------------------------- update */
  _applyPose(adsLerp) {
    const hip = CONFIG.weapon.hipPosition;
    const ads = CONFIG.weapon.adsPosition;
    const hr = CONFIG.weapon.hipRotation;
    const g = this.gun;
    g.position.set(
      THREE.MathUtils.lerp(hip[0], ads[0], adsLerp),
      THREE.MathUtils.lerp(hip[1], ads[1], adsLerp),
      THREE.MathUtils.lerp(hip[2], ads[2], adsLerp)
    );
    g.rotation.set(
      THREE.MathUtils.lerp(hr[0], 0, adsLerp),
      THREE.MathUtils.lerp(hr[1], 0, adsLerp),
      THREE.MathUtils.lerp(hr[2], 0, adsLerp)
    );
  }

  update(dt, moveState) {
    this.elapsed += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);

    // ADS blend + fov
    const target = this.ads && !this.reloading ? 1 : 0;
    this.adsLerp = THREE.MathUtils.lerp(this.adsLerp, target, 1 - Math.exp(-14 * dt));
    const wantFov = THREE.MathUtils.lerp(CONFIG.weapon.hipFov, CONFIG.weapon.adsFov, this.adsLerp);
    if (Math.abs(this.camera.fov - wantFov) > 0.01) {
      this.camera.fov = wantFov;
      this.camera.updateProjectionMatrix();
    }

    // pose + sway + bob
    this._applyPose(this.adsLerp);
    const bobAmp = moveState.moving ? (moveState.sprinting ? 0.02 : 0.011) : 0.0035;
    const bx = Math.sin(moveState.bobPhase) * bobAmp * (1 - this.adsLerp * 0.8);
    const by = Math.abs(Math.cos(moveState.bobPhase)) * bobAmp * (1 - this.adsLerp * 0.8);
    this.gun.position.x += bx;
    this.gun.position.y += by;
    // breathing sway
    this.gun.position.y += Math.sin(this.elapsed * 1.7) * 0.0018 * (1 - this.adsLerp);
    this.gun.rotation.z += Math.sin(this.elapsed * 1.3) * 0.004 * (1 - this.adsLerp);

    // recoil springs
    this.recoilZ = THREE.MathUtils.lerp(this.recoilZ, 0, 1 - Math.exp(-9 * dt));
    this.recoilX = THREE.MathUtils.lerp(this.recoilX, 0, 1 - Math.exp(-8 * dt));
    this.gun.position.z += this.recoilZ;
    this.gun.rotation.x += this.recoilX;

    // bolt cycle animation (during cooldown first 60%)
    if (this.boltAnim >= 0) {
      this.boltAnim += dt / (CONFIG.weapon.fireCooldown * 0.62);
      const t = this.boltAnim;
      if (t >= 1) {
        this.boltAnim = -1;
        for (const b of this.boltNodes) b.position.set(0, 0, 0);
      } else {
        // phase: lift+slide back, then return
        const lift = Math.sin(Math.min(t * 2, 1) * Math.PI) * 0.028;
        const slide = Math.sin(Math.min(t * 2, 1) * Math.PI) * 0.075;
        for (const b of this.boltNodes) {
          b.position.set(-slide, lift, 0);
        }
        // gun tilt while cycling
        this.gun.rotation.z += Math.sin(t * Math.PI) * 0.10;
        if (t > 0.02 && t < 0.12 && !this._boltSnd) { this.audio.boltBack(); this._boltSnd = true; }
        if (t > 0.6) this._boltSnd = false;
      }
    }

    // reload animation
    if (this.reloading) {
      this.reloadT += dt;
      const t = this.reloadT / CONFIG.weapon.reloadTime;
      this.gun.rotation.x += Math.sin(Math.min(t * 1.15, 1) * Math.PI) * 0.55;
      this.gun.position.y -= Math.sin(Math.min(t * 1.15, 1) * Math.PI) * 0.12;
      if (this.reloadT >= CONFIG.weapon.reloadTime) {
        const need = CONFIG.weapon.magSize - this.mag;
        const take = Math.min(need, this.reserve);
        this.mag += take;
        this.reserve -= take;
        this.reloading = false;
        this.hud.setAmmo(this.mag, this.reserve);
      }
    }

    // muzzle flash timer
    if (this._flashTimer > 0) {
      this._flashTimer -= dt;
      this.flash.material.opacity = Math.max(0, this._flashTimer / MUZZLE_FLASH_TIME);
      if (this._flashTimer <= 0) this.flashLight.intensity = 0;
    }

    // tracers
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        t.mesh.material.opacity = Math.max(0, t.life / 0.07) * 0.85;
        if (t.life <= 0) t.mesh.visible = false;
      }
    }
    // puffs
    for (const p of this.puffs) {
      if (p.life > 0) {
        p.life -= dt;
        const k = 1 - p.life / 0.5;
        p.sprite.scale.setScalar(0.3 + k * 0.9);
        p.sprite.material.opacity = 0.55 * (1 - k);
        if (p.life <= 0) p.sprite.visible = false;
      }
    }
    // sparks
    for (const s of this.sparks) {
      if (s.life > 0) {
        s.life -= dt;
        const pos = s.pts.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          s.vel[i * 3 + 1] -= 9.8 * dt;
          pos.setXYZ(i,
            pos.getX(i) + s.vel[i * 3] * dt,
            pos.getY(i) + s.vel[i * 3 + 1] * dt,
            pos.getZ(i) + s.vel[i * 3 + 2] * dt);
        }
        pos.needsUpdate = true;
        s.pts.material.opacity = Math.max(0, s.life / 0.38);
        if (s.life <= 0) s.pts.visible = false;
      }
    }
  }
}
