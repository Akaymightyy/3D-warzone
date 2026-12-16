/**
 * Bolt-action rifle weapon system: viewmodel with sway/bob, ADS,
 * recoil, animated bolt cycle, muzzle flash, tracers, impact sparks,
 * dust puffs and bullet decals. All pooled — zero per-shot allocation.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { flashTexture, dustTexture, bulletHoleTexture } from '../world/textures.js';
import { loadArms } from './arms.js';
import { buildPoses, BoltAction, track } from './animations.js';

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

    // the gun + arms live in their own scene, drawn over the world, so they
    // never clip into walls and keep a fixed lens while the world zooms
    this.viewScene = new THREE.Scene();
    this.viewCamera = new THREE.PerspectiveCamera(CONFIG.weapon.viewFov, camera.aspect, 0.02, 10);
    this.viewScene.add(new THREE.HemisphereLight(0xcfd8e2, 0x4d4334, 2.1));
    const key = new THREE.DirectionalLight(0xfff0d8, 2.0);
    key.position.set(0.6, 1.2, 0.7);
    this.viewScene.add(key);

    this.scoped = false;
    this.sprintLerp = 0;
    this.swayX = 0;
    this.swayY = 0;
    this._lastYaw = controls.yaw;
    this._lastPitch = controls.pitch;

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

    // animated bolt parts (remember rest transforms) + loose cartridge
    this.boltNodes = [];
    let cartridge = null;
    model.traverse((o) => {
      if (/_bolt_[ab]$/.test(o.name)) this.boltNodes.push({ node: o, rest: o.position.clone() });
      if (/bullet/.test(o.name)) cartridge = o;
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.frustumCulled = false;
      }
    });

    this.gun = new THREE.Group();
    this.gun.add(model);
    this.gun.scale.setScalar(CONFIG.weapon.viewScale);
    this.viewScene.add(this.gun);

    // the cartridge is only seen while reloading, held by the right hand
    this.gun.updateMatrixWorld(true);
    this.cartridge = cartridge;
    if (cartridge) {
      this.gun.attach(cartridge);
      cartridge.visible = false;
    }

    this.arms = await loadArms(loader);
    this.gun.add(this.arms.right.group, this.arms.left.group);
    this.poses = buildPoses(this.arms);
    this.bolt = new BoltAction(this.boltNodes);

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
    this.flash.position.set(0, 0.05, this.muzzleZ - 0.04);
    this.gun.add(this.flash);

    // muzzle light (med/high tier): one for the world, one for gun + hands
    this.flashLight = new THREE.PointLight(0xffc070, 0, 7, 2);
    this.flashLight.position.set(0.15, -0.1, -0.9);
    this.camera.add(this.flashLight);
    this.viewLight = new THREE.PointLight(0xffc070, 0, 2, 2);
    this.viewLight.position.set(0, 0.1, this.muzzleZ);
    this.gun.add(this.viewLight);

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
      this.viewLight.intensity = 1.6;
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
    this._reloadCue = 0;
    this.boltAnim = -1;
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
    // the gun is in view space; carry its muzzle into the world
    this.gun.updateMatrixWorld(true);
    const start = this.gun.localToWorld(new THREE.Vector3(0, 0.05, this.muzzleZ - 0.05))
      .applyMatrix4(this.camera.matrixWorld);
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

  /** bolt cycle / reload choreography: rifle parts and both hands */
  _animateHands(dt) {
    let hand = null;
    let lift = 0, slide = 0;

    if (this.boltAnim >= 0) {
      this.boltAnim += dt / (CONFIG.weapon.fireCooldown * 0.96);
      const t = this.boltAnim;
      if (t >= 1) {
        this.boltAnim = -1;
        this._boltSnd = false;
      } else {
        ({ lift, slide } = this.bolt.cycle(t));
        hand = this.bolt.hand(t, this.poses, lift, slide);
        const roll = track([[0, 0], [0.18, 0], [0.34, 1], [0.72, 1], [0.95, 0]], t);
        this.gun.rotation.z += roll * 0.16;
        this.gun.rotation.x += roll * 0.03;
        if (t > 0.33 && !this._boltSnd) { this.audio.boltBack(); this._boltSnd = true; }
      }
    }

    let cartridge = false;
    if (this.reloading) {
      this.reloadT += dt;
      const t = Math.min(this.reloadT / CONFIG.weapon.reloadTime, 1);
      ({ lift, slide } = this.bolt.reload(t));
      hand = this.bolt.reloadHand(t, this.poses, lift, slide);
      cartridge = t > 0.36 && t < 0.72;
      const tilt = track([[0, 0], [0.14, 1], [0.84, 1], [1, 0]], t);
      this.gun.rotation.z += tilt * 0.42;
      this.gun.rotation.x += tilt * 0.16;
      this.gun.position.x -= tilt * 0.06;
      this.gun.position.y += tilt * 0.025;
      const cues = [0.16, 0.62, 0.84];
      if (this._reloadCue < cues.length && t > cues[this._reloadCue]) {
        this._reloadCue++;
        this.audio.boltBack();
      }
      if (this.reloadT >= CONFIG.weapon.reloadTime) {
        const need = CONFIG.weapon.magSize - this.mag;
        const take = Math.min(need, this.reserve);
        this.mag += take;
        this.reserve -= take;
        this.reloading = false;
        this.hud.setAmmo(this.mag, this.reserve);
      }
    }

    this.bolt.apply(lift, slide);
    const { right, left } = this.poses;
    if (hand) this.arms.right.apply(hand.a, hand.b, hand.t);
    else this.arms.right.apply(right.grip, right.grip, 0);
    this.arms.left.apply(left.fore, left.fore, 0);

    if (this.cartridge) {
      this.cartridge.visible = cartridge;
      if (cartridge) this.bolt.placeCartridge(this.cartridge, this.reloadT / CONFIG.weapon.reloadTime);
    }
  }

  /** draw gun + hands over the world */
  renderViewmodel(renderer) {
    if (this.scoped) return;
    if (this.viewCamera.aspect !== this.camera.aspect) {
      this.viewCamera.aspect = this.camera.aspect;
      this.viewCamera.updateProjectionMatrix();
    }
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.viewScene, this.viewCamera);
    renderer.autoClear = true;
  }

  /* ------------------------------------------------------------- update */
  _applyPose(adsLerp) {
    const hip = CONFIG.weapon.hipPosition;
    const ads = CONFIG.weapon.adsPosition;
    const hr = CONFIG.weapon.hipRotation;
    // pull the rifle toward centre on narrow (portrait) screens
    const narrow = THREE.MathUtils.clamp(this.camera.aspect / 1.7, 0.4, 1);
    const g = this.gun;
    g.position.set(
      THREE.MathUtils.lerp(hip[0] * narrow, ads[0], adsLerp),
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

    // ADS blend + world zoom
    const target = this.ads && !this.reloading ? 1 : 0;
    this.adsLerp = THREE.MathUtils.lerp(this.adsLerp, target, 1 - Math.exp(-14 * dt));
    const scoped = this.adsLerp > 0.9;
    if (scoped !== this.scoped) {
      this.scoped = scoped;
      this.hud.setScope(scoped);
    }
    const wantFov = scoped ? CONFIG.weapon.adsFov
      : THREE.MathUtils.lerp(CONFIG.weapon.hipFov, 55, this.adsLerp);
    if (Math.abs(this.camera.fov - wantFov) > 0.01) {
      this.camera.fov = wantFov;
      this.camera.updateProjectionMatrix();
    }

    // pose + sway + bob
    this._applyPose(this.adsLerp);
    const free = 1 - this.adsLerp;
    const bobAmp = moveState.moving ? (moveState.sprinting ? 0.022 : 0.011) : 0.0025;
    const phase = moveState.moving ? moveState.bobPhase : this.elapsed * 1.6;
    this.gun.position.x += Math.sin(phase) * bobAmp * free;
    this.gun.position.y += Math.abs(Math.cos(phase)) * bobAmp * free;

    // weapon lags slightly behind the look direction
    const dy = this.controls.yaw - this._lastYaw;
    const dp = this.controls.pitch - this._lastPitch;
    this._lastYaw = this.controls.yaw;
    this._lastPitch = this.controls.pitch;
    const ease = 1 - Math.exp(-10 * dt);
    this.swayX = THREE.MathUtils.lerp(this.swayX, THREE.MathUtils.clamp(-dy * 1.6, -0.07, 0.07), ease);
    this.swayY = THREE.MathUtils.lerp(this.swayY, THREE.MathUtils.clamp(-dp * 1.6, -0.06, 0.06), ease);
    this.gun.rotation.y += this.swayX * free;
    this.gun.rotation.x += this.swayY * free;

    // sprint carry: rifle swung across the body
    const sprint = moveState.moving && moveState.sprinting && !this.reloading && this.boltAnim < 0 ? 1 : 0;
    this.sprintLerp = THREE.MathUtils.lerp(this.sprintLerp, sprint * free, 1 - Math.exp(-8 * dt));
    this.gun.rotation.y += this.sprintLerp * 0.55;
    this.gun.rotation.x -= this.sprintLerp * 0.18;
    this.gun.position.y -= this.sprintLerp * 0.04;
    this.gun.position.x -= this.sprintLerp * 0.05;

    // recoil springs
    this.recoilZ = THREE.MathUtils.lerp(this.recoilZ, 0, 1 - Math.exp(-9 * dt));
    this.recoilX = THREE.MathUtils.lerp(this.recoilX, 0, 1 - Math.exp(-8 * dt));
    this.gun.position.z += this.recoilZ;
    this.gun.rotation.x += this.recoilX * 2.2;

    this._animateHands(dt);

    // muzzle flash timer
    if (this._flashTimer > 0) {
      this._flashTimer -= dt;
      this.flash.material.opacity = Math.max(0, this._flashTimer / MUZZLE_FLASH_TIME);
      if (this._flashTimer <= 0) {
        this.flashLight.intensity = 0;
        this.viewLight.intensity = 0;
      }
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
