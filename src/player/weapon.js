/**
 * Arsenal: multi-weapon FPS system with FP arms viewmodel.
 *
 * Weapons (CONFIG.weapons): bolt-action rifle, AKM, AR-15, RPG-7.
 * Shared: sway/bob, ADS, recoil, muzzle flash, tracers, sparks, dust,
 * bullet decals, reload, switch lower/raise, pooled rockets for the RPG.
 *
 * Everything is pooled — zero per-shot allocation. Mobile-safe.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { loadArms, applyArmSkin, ARM_SKINS } from './arms.js';
import { loadOpState, OP_EVENT } from '../ui/opview.js';
import { armSkinId, SOLDIER_EVENT, SOLDIER_ARM_SKINS } from '../ui/soldierdefs.js';
import { buildPoses } from './animations.js';
import { buildGun } from './procguns.js';
import { flashTexture, dustTexture, bulletHoleTexture } from '../world/textures.js';
import { rectDistance } from './ballistics.js';

const MUZZLE_FLASH_TIME = 0.055;

export class Weapon {
  constructor(camera, controls, audio, quality, shootables, hud, game) {
    this.camera = camera;
    this.controls = controls;
    this.audio = audio;
    this.quality = quality;
    this.shootables = shootables;
    this.hud = hud;
    this.game = game;

    this.defs = CONFIG.weapons;
    this.cur = 0;
    this.switching = -1;          // switch animation progress, -1 = idle
    this.pendingSwitch = -1;
    this.fireHeld = false;
    this.elapsed = 0;

    this.recoilZ = 0;
    this.meleeT = -1;
    this.recoilX = 0;
    this.adsLerp = 0;
    this.ads = false;
    this._flashTimer = 0;

    this.raycaster = new THREE.Raycaster();
    this.raycaster.far = 140;
    this.raycaster.camera = this.camera;   // sprites need it; we filter them out anyway

    // pooled fx
    this.tracers = [];
    this.puffs = [];
    this.decals = [];
    this.decalIdx = 0;
    this.sparks = [];
    this.rockets = [];

    this._buildPools();
  }

  get def() { return this.defs[this.cur]; }
  get state() { return this.defs[this.cur]._st; }
  get mag() { return this.state.mag; }
  get reserve() { return this.state.reserve; }

  /* ----------------------------------------------------------- viewmodel */
  async load(loader) {
    // all gun models
    this.models = [];
    for (const def of this.defs) {
      const model = def.proc ? buildGun(def.proc) : (await loader.loadAsync(`/models/${def.file}`)).scene;

      // orient: put the model's longest axis along Z (forward).
      // Sketchfab FBX rigs bake arbitrary container rotations, so detect
      // the axis instead of assuming — muzzle direction verified visually.
      const dims0 = new THREE.Vector3();
      const preBox = new THREE.Box3().setFromObject(model);
      preBox.getSize(dims0);
      const longest = dims0.x >= dims0.y && dims0.x >= dims0.z ? 'x'
        : (dims0.y >= dims0.z ? 'y' : 'z');
      if (longest === 'x') model.rotation.y = Math.PI / 2;
      else if (longest === 'y') model.rotation.x = -Math.PI / 2;
      else model.rotation.set(0, 0, 0);
      model.updateMatrixWorld(true);

      // normalize length first, then centre: centring before scaling threw
      // the other guns out of view. The rifle stays unscaled for the hands.
      const box = new THREE.Box3().setFromObject(model);
      const dims = new THREE.Vector3(); box.getSize(dims);
      if (def.file !== 'rifle.glb') {
        model.scale.multiplyScalar((def.fitLength ?? 1.05) / Math.max(dims.x, dims.y, dims.z));
        model.updateMatrixWorld(true);
        box.setFromObject(model);
      }
      const center = new THREE.Vector3();
      box.getCenter(center);
      model.position.sub(center);
      model.position.z += 0.28;
      if (def.projectile) { model.position.z -= 0.3; model.position.y -= 0.04; model.position.x += 0.05; }
      if (def.modelAdjust) {   // per-weapon hand fitting: [scaleMul, dx, dy, dz]
        const [sm, dx, dy, dz] = def.modelAdjust;
        model.scale.multiplyScalar(sm);
        model.position.x += dx; model.position.y += dy; model.position.z += dz;
      }
      model.updateMatrixWorld(true);
      box.setFromObject(model);
      const muzzleZ = box.min.z;
      // barrel-tip centre (x,y) from the vertices at the front end, so the flash sits IN the mouth of the barrel
      let tx = 0, ty = 0, tn = 0;
      const _pv = new THREE.Vector3();
      model.traverse((o) => {
        const pa = o.isMesh && o.geometry?.attributes?.position;
        if (!pa) return;
        for (let i = 0; i < pa.count; i++) {
          _pv.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld);
          if (_pv.z <= muzzleZ + 0.05) { tx += _pv.x; ty += _pv.y; tn++; }
        }
      });
      const muzzleX = tn ? tx / tn : 0, muzzleY = tn ? ty / tn : 0.02;

      model.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = false; o.receiveShadow = false;
          o.frustumCulled = false;
          if (o.material) {
            o.material = o.material.clone();
            // the RPG model ships untextured (plain white)
            if (def.projectile && !o.material.map) o.material.color.setHex(0x4b5337);
            o.material.metalness = Math.min(o.material.metalness ?? 1, 0.6);
            o.material.roughness = Math.max(o.material.roughness ?? 1, 0.45);
          }
        }
      });

      const boltNodes = [];
      model.traverse((o) => { if (/bolt_a|bolt_b/.test(o.name)) boltNodes.push(o); });

      this.models.push({ model, muzzleZ, muzzleX, muzzleY, boltNodes });
      def._st = { mag: def.magSize, reserve: def.reserve, reloading: false, reloadT: 0 };
    }

    // gun group: [currentModel, arms, flash, flashLight]
    this.gun = new THREE.Group();
    const m0 = this.models[0];
    this.modelObj = m0.model;
    this.gun.add(this.modelObj);
    this.muzzleZ = m0.muzzleZ; this.muzzleX = m0.muzzleX; this.muzzleY = m0.muzzleY;
    this.boltNodes = m0.boltNodes;
    this.arms = await loadArms(loader);
    const poses = buildPoses(this.arms);
    this.arms.right.apply(poses.right.grip, poses.right.grip, 0);
    this.arms.left.apply(poses.left.fore, poses.left.fore, 0);
    this.gun.add(this.arms.right.group, this.arms.left.group);
    // combat knife (CC-licensed see CREDITS.md): swapped in for the rifle while the melee swipe plays
    try {
      const kg = await loader.loadAsync('/models/knife.glb');
      const inner = kg.scene;                    // model space: long axis X, blade tip toward -X, handle +X
      inner.position.set(-1.4, 0, 0);             // grip centre at the pivot
      const knife = new THREE.Group();
      knife.add(inner);
      knife.scale.setScalar(0.4 / 4.36);          // 40 cm overall (reads well at arm length)
      knife.rotation.set(0.9, -Math.PI / 2 + 0.1, 0.1, "YXZ");   // blade forward-left, tip up, edge turned to the camera
      const grip = poses.right.grip.wrist;
      knife.position.set(grip.x, grip.y + 0.02, grip.z - 0.02);
      knife.visible = false;
      knife.traverse((o) => {
        o.frustumCulled = false;
        // the viewmodel pass has no environment map: full-metal materials would render black
        for (const m of [].concat(o.material || [])) { m.metalness = Math.min(m.metalness ?? 0, 0.15); if (m.color) m.color.multiplyScalar(1.6); m.roughness = Math.max(m.roughness ?? 0.5, 0.45); m.envMapIntensity = 0; if (m.emissive) m.emissive.setHex(0x3a3d42); m.needsUpdate = true; }
      });
      this.knifeObj = knife;
      this.gun.add(knife);
    } catch { this.knifeObj = null; }
    // first-person hands wear the equipped soldier's uniform (soldier roster) or
    // the operator's skin; re-dresses live when either selection changes
    Object.assign(ARM_SKINS, SOLDIER_ARM_SKINS);   // roster colours join the arm-skin table
    const dress = () => { try { applyArmSkin(this.arms, armSkinId()); } catch { /* keep default hands */ } };
    dress(); addEventListener(OP_EVENT, dress); addEventListener(SOLDIER_EVENT, dress);

    this.gun.scale.setScalar(0.8);
    this.gun.traverse((o) => { o.frustumCulled = false; });
    // gun + hands have their own scene and lens, drawn over the world
    this.viewScene = new THREE.Scene();
    this.viewCamera = new THREE.PerspectiveCamera(58, this.camera.aspect, 0.02, 10);
    this.viewScene.add(new THREE.HemisphereLight(0xcfd8e2, 0x4d4334, 2.1));
    const key = new THREE.DirectionalLight(0xfff0d8, 2.0);
    key.position.set(0.6, 1.2, 0.7);
    this.viewScene.add(key, this.gun);

    // muzzle flash sprite + light
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTexture(), transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, rotation: 0
    }));
    this.flash.scale.set(0.34, 0.34, 1);
    this._placeFlash();
    this.gun.add(this.flash);

    this.flashLight = new THREE.PointLight(0xffc070, 0, 7, 2);
    this.flashLight.castShadow = false;
    this.gun.add(this.flashLight);
    this._placeFlash();

    this._applyPose(0);
    this.hud.setWeapon(this.def.name);
    if (this.arms) this.arms.left.group.visible = !this.def.oneHand;
    this.hud.setAmmo(this.mag, this.reserve);
    return this;
  }

  /* -------------------------------------------------------------- pools */
  _buildPools() {
    const tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffd9a0, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.014, 1), tracerMat.clone());
      m.visible = false;
      this.camera.parent.add(m);
      this.tracers.push({ mesh: m, life: 0 });
    }
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: dustTexture(), transparent: true, opacity: 0, depthWrite: false
      }));
      s.visible = false;
      this.camera.parent.add(s);
      this.puffs.push({ sprite: s, life: 0 });
    }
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
    // rockets (RPG)
    const rocketMat = new THREE.MeshStandardMaterial({ color: 0x556049, roughness: 0.6, metalness: 0.3 });
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.42, 8), rocketMat.clone());
      body.rotation.x = Math.PI / 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 8), rocketMat.clone());
      tip.rotation.x = -Math.PI / 2;
      tip.position.z = -0.28;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: flashTexture(), transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      glow.scale.set(0.3, 0.3, 1);
      glow.position.z = 0.28;
      g.add(body, tip, glow);
      g.visible = false;
      this.camera.parent.add(g);
      this.rockets.push({ obj: g, vel: new THREE.Vector3(), life: 0, active: false });
    }
    // explosion flash sprite
    this.boomSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTexture(), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    this.boomSprite.visible = false;
    this.camera.parent.add(this.boomSprite);
    this.boomT = 0;
    // Explosion glow light. NEVER toggle `visible` on a light at runtime: the light count changes, so three
    // recompiles every lit material in the scene (the old bazooka hang — 27 shader programs in one frame).
    // It exists only on high quality, stays visible for good and just ramps intensity.
    this.boomLight = null;
    if (CONFIG.quality.muzzleLight[this.quality.current] && this.quality.current >= 2) {
      this.boomLight = new THREE.PointLight(0xffa050, 0, 18, 2);
      this.camera.parent.add(this.boomLight);
    }
  }

  /* ------------------------------------------------------------ actions */
  switchTo(idx) {
    if (idx === this.cur || idx < 0 || idx >= this.defs.length) return;
    // gun store: locked weapons refuse to raise (buy them in the ARMOURY)
    if (!this.game.gunOwned?.(idx)) {
      this.hud.notify(`${this.defs[idx].name} LOCKED — BUY IT IN THE STORE`);
      return;
    }
    if (this.switching >= 0) return;
    if (this.state.reloading) { this.state.reloading = false; }
    this.pendingSwitch = idx;
    this.switching = 0;
    this.audio.boltBack();
  }

  cycleWeapon(dir = 1) {
    // walk the wheel until the next OWNED weapon (locked slots are skipped)
    const L = this.defs.length;
    for (let n = 1; n <= L; n++) {
      const idx = ((this.cur + dir * n) % L + L) % L;
      if (this.game.gunOwned?.(idx)) return this.switchTo(idx);
    }
  }

  setFireHeld(v) { this.fireHeld = v; }

  /** shootables flattened to solid meshes — sprites (muzzle flash, blood) crash Sprite.raycast */
  _solidTargets() {
    const out = [];
    for (const s of this.shootables) {
      if (s.isMesh) { out.push(s); continue; }
      s.traverse((n) => { if (n.isMesh) out.push(n); });
    }
    return out;
  }

  tryFire() {
    const st = this.state;
    if (st.reloading || this.cooldown > 0 || this.switching >= 0) return;
    if (st.mag <= 0) {
      this.audio.dryClick();
      if (st.reserve > 0) this.reload();
      return;
    }

    const def = this.def;
    st.mag--;
    this.cooldown = def.cooldown;
    this.audio[def.sound]();
    this.hud.setAmmo(st.mag, st.reserve);
    this.hud.flashCrosshair();
    this.game.onGunshot(true);                  // zombies hear it (true = real bullet: drives the body's shot clip)

    // co-op: everyone else sees this shot (tracer from my gun, muffled by distance)
    if (window.__online?.running?.()) {
      const o = new THREE.Vector3(); this.camera.getWorldPosition(o);
      const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
      // dm: distance to the first wall this client sees on the aim ray — the
      // server caps the shot there, so bullets cannot pass through buildings
      // the shooter's own raycast already blocked (best-effort, damage is
      // server-decided either way)
      let fd;
      try {
        this.raycaster.set(o, d);
        const wh = this.raycaster.intersectObjects(this._solidTargets(), false);
        if (wh.length) fd = wh[0].distance;
        // rect walls too — the server caps the shot at the first blocker of
        // ANY kind, matching what the local hitscan would have done
        const rd = rectDistance(this.game.obstacles || [], o.x, o.y, o.z, d.x, d.y, d.z, 140,
          this._rectRes ||= { t: 0, nx: 0, nz: 0 });
        if (rd && (fd === undefined || rd.t < fd)) fd = rd.t;
      } catch (e) { /* wall cap is best-effort */ }
      window.__online.fireFrom?.(o, d, this.cur ?? (this.hud?.menus?.s?.weapon || 0), fd);
    }

    // recoil
    this.recoilZ = def.recoilZ;
    this.recoilX = def.recoilX;
    this.controls.kick(def.kickPitch + Math.random() * def.kickPitch * 0.4, (Math.random() - 0.5) * def.kickYaw);

    // muzzle flash
    this._flashTimer = MUZZLE_FLASH_TIME;
    this.flash.material.rotation = Math.random() * Math.PI * 2;
    const fs = def.flashSize * (0.36 + Math.random() * 0.22);   // smaller core: the world-space flame jet (MuzzleFX) adds the length
    this.flash.scale.set(fs, fs, 1);
    if (CONFIG.quality.muzzleLight[this.quality.current]) {
      this.flashLight.intensity = def.flashSize > 0.4 ? 10 : 8;
    }

    if (def.bolt) this.boltAnim = 0;

    if (def.projectile) {
      this._launchRocket();
      return;
    }

    // raycast + impact (shotguns fire several pellets)
    const pellets = def.pellets || 1;
    for (let pi = 0; pi < pellets; pi++) this._hitscan(def);
  }

  _hitscan(def) {
    const origin = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    if (def.spread) {                       // cone of fire, tighter when aiming
      const sp = def.spread * (1 - 0.55 * (this.adsLerp || 0));
      dir.x += (Math.random() - 0.5) * 2 * sp;
      dir.y += (Math.random() - 0.5) * 2 * sp;
      dir.z += (Math.random() - 0.5) * 2 * sp;
      dir.normalize();
    }
    this.raycaster.set(origin, dir);
    const hits = this.raycaster.intersectObjects(this._solidTargets(), false);
    let hitDist = hits.length ? hits[0].distance : Infinity;
    let hitPoint = hits.length ? hits[0].point : null;
    let hitNormal = hits.length && hits[0].face
      ? hits[0].face.normal.clone().transformDirection(hits[0].object.matrixWorld)
      : dir.clone().negate();

    // obstacle-rect walls block MY bullets exactly like they block AI bullets
    // (Ballistics authority parity): a building/container footprint the mesh
    // list misses still stops the round, and the tracer + impact + decal land
    // ON the wall instead of streaking through it.
    if (this.game.obstacles) {
      const rd = rectDistance(this.game.obstacles, origin.x, origin.y, origin.z,
        dir.x, dir.y, dir.z, 140, this._rectRes ||= { t: 0, nx: 0, nz: 0 });
      if (rd && rd.t < hitDist) {
        hitDist = rd.t;
        hitPoint = origin.clone().addScaledVector(dir, rd.t);
        hitNormal = new THREE.Vector3(rd.nx, 0, rd.nz);
      }
    }

    // zombies: analytic ray-vs-capsule (cheap, no skinned-mesh raycast)
    let zHit = null, zDist = Infinity, zHead = false;
    const sphere = (c, cy, r) => {
      const ox = origin.x - c.x, oy = origin.y - cy, oz = origin.z - c.z;
      const b = ox * dir.x + oy * dir.y + oz * dir.z;
      const disc = b * b - (ox * ox + oy * oy + oz * oz - r * r);
      return disc < 0 ? -1 : -b - Math.sqrt(disc);
    };
    for (const z of this.game.zombieTargets()) {
      const sc = z.holder?.scale.y || 1;
      const c = z.pos;
      // pos.y is CHEST height (foot + 1.0), so measure from the real foot level
      const fy = z.footY ?? (c.y - 1.0);
      const tb = sphere(c, fy + 0.95 * sc, 0.55 * sc);           // torso/legs
      const th = sphere(c, fy + 1.58 * sc, 0.27 * sc);           // head
      if (tb > 0.3 && tb < zDist) { zDist = tb; zHit = z; zHead = false; }
      if (th > 0.3 && th < zDist) { zDist = th; zHit = z; zHead = true; }
    }

    // other players (deathmatch): same torso/head spheres, shooter-side hit claim
    let pHit = null, pDist = Infinity, pHead = false;
    for (const q of this.game.playerTargets?.() || []) {
      const tb = sphere(q.pos, q.pos.y + 0.95, 0.5);
      const th = sphere(q.pos, q.pos.y + 1.6, 0.24);
      if (tb > 0.3 && tb < pDist) { pDist = tb; pHit = q; pHead = false; }
      if (th > 0.3 && th < pDist) { pDist = th; pHit = q; pHead = true; }
    }

    // hostile robots: tougher shells, sparks on hit
    let rHit = null, rDist = Infinity, rHead = false;
    for (const r of this.game.robotTargets?.() || []) {
      const sc = r.boss ? 1.42 : 1;
      const tb = sphere(r.pos, r.footY + 0.95 * sc, 0.6 * sc);
      const th = sphere(r.pos, r.footY + 1.6 * sc, 0.3 * sc);
      if (tb > 0.3 && tb < rDist) { rDist = tb; rHit = r; rHead = false; }
      if (th > 0.3 && th < rDist) { rDist = th; rHit = r; rHead = true; }
    }

    // BLACK DRAGON (wave boss): head x2, body spheres from its real bones
    let dDist = Infinity, dHead = false;
    for (const t of this.game.dragonTargets?.() || []) {
      const d = sphere(t.c, t.c.y, t.r);
      if (d > 0.3 && d < dDist) { dDist = d; dHead = t.head; }
    }

    // enemy soldiers (SOLDIER COMBAT): same torso/head spheres as the players
    let hHit = null, hDist = Infinity, hHead = false;
    for (const h of this.game.hostileTargets?.() || []) {
      const fy = h.footY ?? (h.pos.y || 0);
      const tb = sphere(h.pos, fy + 0.95, 0.5);
      const th = sphere(h.pos, fy + 1.58, 0.26);
      if (tb > 0.3 && tb < hDist) { hDist = tb; hHit = h; hHead = false; }
      if (th > 0.3 && th < hDist) { hDist = th; hHit = h; hHead = true; }
    }

    if (dDist < Infinity && dDist < hitDist && dDist < zDist && dDist < rDist && dDist < pDist && dDist < hDist) {
      const p = origin.clone().addScaledVector(dir, dDist);
      const killed = this.game.dragonHit(def.damage * (dHead ? 2 : 1), dHead);
      this._spawnTracer(origin, dir, dDist, p);
      this.hud.hitMarker(killed || dHead);
      this.audio.hitFlesh();
      if (dHead) this.audio.headshot();
    } else if (pHit && pDist < rDist && pDist < zDist && pDist < hitDist && pDist < hDist) {
      const p = origin.clone().addScaledVector(dir, pDist);
      this.game.playerHit(pHit.uid, def.damage * (pHead ? 2 : 1), pHead);
      this._spawnTracer(origin, dir, pDist, p);
      this.hud.hitMarker(pHead);
      this.audio.hitBody();
      if (pHead) this.audio.headshot();
    } else if (hHit && hDist < rDist && hDist < zDist && hDist < hitDist) {
      const p = origin.clone().addScaledVector(dir, hDist);
      const killed = this.game.hitHostile(hHit, def.damage * (hHead ? 2 : 1), p, hHead);
      this._spawnTracer(origin, dir, hDist, p);
      this.hud.hitMarker(!!killed, hHead);
      this.audio.hitBody();
      if (hHead) this.audio.headshot();
      if (killed) { this.hud.notify(hHead ? 'HEADSHOT — HOSTILE DOWN' : 'HOSTILE DOWN'); this.audio.killConfirm?.(); }
    } else if (rHit && rDist < zDist && rDist < hitDist) {
      const p = origin.clone().addScaledVector(dir, rDist);
      const killed = this.game.robotHit(rHit, def.damage * (rHead ? 2 : 1), p, rHead);
      this._spawnTracer(origin, dir, rDist, p);
      this.hud.hitMarker(killed || rHead);
      if (rHead) this.audio.headshot();
    } else if (zHit && zDist < hitDist) {
      const p = origin.clone().addScaledVector(dir, zDist);
      const head = zHead;
      const killed = this.game.zombieDamage(zHit, def.damage * (head ? 2 : 1), p);
      if (!killed && !zHit.boss) {                         // hit reaction: stumble + small push back
        zHit.stagger = head ? 0.45 : 0.25;
        zHit.pos.addScaledVector(dir, 0.1);
      }
      this._spawnTracer(origin, dir, zDist, p);
      this.hud.hitMarker(killed || head);
      this.audio.hitFlesh();
      if (head) { this.audio.headshot(); this.hud.notify(killed ? 'HEADSHOT KILL' : 'HEADSHOT'); }
      if (killed) this.hud.hitMarker(true);
    } else if (hitPoint) {
      this._spawnTracer(origin, dir, hitDist, hitPoint);
      this._spawnImpact(hitPoint, hitNormal, hits.length ? hits[0].object : null);
      // rounds slamming into cover right next to an enemy suppress him
      // (Phase 2): flinch first, sustained pressure forces him into cover
      this.game.hostiles?.suppress?.(hitPoint.x, hitPoint.z);
      this.hud.hitMarker();
      this.audio.hitThud();
    } else {
      this._spawnTracer(origin, dir, 120, null);
      // near-miss suppression: a round that cracks past an enemy without
      // touching anything still scares him off the firing line
      for (const h of this.game.hostileTargets?.() || []) {
        const ox = h.pos.x - origin.x, oz = h.pos.z - origin.z;
        const t = ox * dir.x + oz * dir.z;
        if (t <= 0.5 || t > 60) continue;
        if (Math.hypot(ox - dir.x * t, oz - dir.z * t) < 1.4) {
          this.game.hostiles?.suppress?.(h.pos.x, h.pos.z);
          break;
        }
      }
    }
  }

  /** flash sprite + light go exactly to the barrel tip of the current model */
  _placeFlash() {
    const x = this.muzzleX || 0, y = this.muzzleY ?? 0.02, z = this.muzzleZ - 0.03;
    this.flash.position.set(x, y, z);
    if (this.flashLight) this.flashLight.position.set(x, y, z - 0.1);
  }

  /** world position of the barrel tip (first-person) */
  _muzzleWorld(out) {
    return this.camera.localToWorld(this.gun.localToWorld(out.set(this.muzzleX || 0, this.muzzleY ?? 0.02, this.muzzleZ - 0.03)));
  }

  _launchRocket() {
    const r = this.rockets.find((x) => !x.active) || this.rockets[0];
    const start = this.camera.localToWorld(this.gun.localToWorld(new THREE.Vector3(0, 0.02, this.muzzleZ * 0.62 - 0.15)));
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    r.obj.position.copy(start);
    r.obj.lookAt(start.clone().add(dir));
    r.vel.copy(dir).multiplyScalar(26);
    r.life = 4;
    r.active = true;
    r.obj.visible = true;
  }

  /** shared blast: RPG and frag grenades both land here.
    * dmg falls off from `dmg + 18%` at the centre to 0 at `radius`. */
  explodeAt(point, dmg = 260, radius = 6.5) {
    this.boomSprite.position.copy(point);
    this.boomSprite.scale.set(5, 5, 1);
    this.boomSprite.material.opacity = 1;
    this.boomSprite.visible = true;
    this.boomT = 0.4;
    if (this.boomLight) { this.boomLight.position.copy(point); this.boomLight.intensity = 40; }
    this.audio.explosion();
    this.controls.kick(0.035, 0);

    // AoE on zombies
    for (const z of this.game.zombieTargets()) {
      const d = z.pos.distanceTo(point);
      if (d < radius) {
        const hit = Math.round(dmg * (1 - d / radius) + dmg * 0.18);
        this.game.zombieDamage(z, hit, z.pos.clone().setY(1));
      }
    }
    // AoE on enemy squads (SOLDIER COMBAT)
    for (const h of this.game.hostileTargets?.() || []) {
      const d = h.pos.distanceTo(point);
      if (d < radius) {
        const hit = Math.round(dmg * (1 - d / radius) + dmg * 0.18);
        this.game.hitHostile(h, hit, h.pos.clone().setY(1));
      }
    }
    // the blast is HEARD: squads and the horde converge on the explosion site,
    // not on where the player was standing when he pulled the pin (Phase 3)
    this.game.hostiles?.alert?.(point, 55);
    this.game.zombieMgr?.alert?.(point);
    // scorch puffs
    for (let i = 0; i < 3; i++) {
      const p = this.puffs.find((x) => x.life <= 0) || this.puffs[0];
      p.sprite.position.copy(point).add(new THREE.Vector3(
        (Math.random() - 0.5) * 1.4, Math.random() * 0.8, (Math.random() - 0.5) * 1.4));
      p.sprite.scale.set(1.6, 1.6, 1);
      p.sprite.material.opacity = 0.7;
      p.sprite.visible = true;
      p.life = 0.8;
    }
    const s = this.sparks.find((x) => x.life <= 0) || this.sparks[0];
    const pos = s.pts.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setXYZ(i, point.x, point.y + 0.3, point.z);
      s.vel[i * 3] = (Math.random() - 0.5) * 9;
      s.vel[i * 3 + 1] = Math.random() * 7;
      s.vel[i * 3 + 2] = (Math.random() - 0.5) * 9;
    }
    pos.needsUpdate = true;
    s.pts.visible = true;
    s.pts.material.opacity = 1;
    s.life = 0.5;
  }

  _explode(point) { this.explodeAt(point); }

  reload() {
    const st = this.state;
    const def = this.def;
    if (st.reloading || st.reserve <= 0 || st.mag === def.magSize) return;
    st.reloading = true;
    st.reloadT = 0;
    this.audio.reloadClack();
  }

  setAds(v) {
    this.ads = v;
    this.camera.userData.ads = v;
    this.hud?.setAimBtn?.(v);
  }

  /** fresh run: full ammo, rifle in hand */
  reset() {
    for (const def of this.defs) {
      Object.assign(def._st, { mag: def.magSize, reserve: def.reserve, reloading: false, reloadT: 0 });
    }
    this.gun.remove(this.modelObj);
    const m = this.models[0];
    this.cur = 0;
    this.modelObj = m.model;
    this.muzzleZ = m.muzzleZ; this.muzzleX = m.muzzleX; this.muzzleY = m.muzzleY;
    this.boltNodes = m.boltNodes;
    this.gun.add(this.modelObj);
    this._placeFlash();
    this.switching = this.pendingSwitch = this.boltAnim = -1;
    this.cooldown = 0;
    this.fireHeld = false;
    this.setAds(false);
    for (const b of this.boltNodes) b.position.set(0, 0, 0);
    this.hud.setWeapon(this.def.name);
    this.hud.setAmmo(this.mag, this.reserve);
  }

  /** ammunition gained from pickups */
  addAmmo(amount) {
    const st = this.state;
    const def = this.def;
    st.reserve = Math.min(def.reserveMax, st.reserve + amount);
    this.hud.setAmmo(st.mag, st.reserve);
    this.hud.setWeapon(this.def.name);
  }

  /* -------------------------------------------------------------- fx */
  _spawnTracer(origin, dir, dist, hitPoint) {
    const end = hitPoint ? hitPoint.clone() : origin.clone().add(dir.clone().multiplyScalar(dist));
    const start = this._muzzleWorld(new THREE.Vector3());
    const fxm = this.game.muzzleFx;
    if (fxm && !this.def.projectile) { fxm.fire(start, dir, Math.min(1.4, (this.def.flashSize || 0.35) / 0.4) * 0.75, false); fxm.smoke(start, dir, true); }
    const t = this.tracers.find((x) => x.life <= 0) || this.tracers[0];
    const len = start.distanceTo(end);
    t.mesh.scale.set(1, 1, Math.max(0.4, len));
    t.mesh.position.copy(start).add(end).multiplyScalar(0.5);
    t.mesh.lookAt(end);
    t.mesh.material.opacity = 0.85;
    t.mesh.visible = true;
    t.life = 0.07;
  }

  /** public entry for AI ballistics: pooled sparks/dust/decal on whatever
   *  cover just ate an AI round (same pools the player's shots use) */
  spawnImpactAt(point, normal, object) { this._spawnImpact(point, normal, object); }

  _spawnImpact(point, normal, object) {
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

    const p = this.puffs.find((x) => x.life <= 0) || this.puffs[0];
    p.sprite.position.copy(point).addScaledVector(normal, 0.08);
    p.sprite.scale.set(0.3, 0.3, 1);
    p.sprite.material.opacity = 0.55;
    p.sprite.visible = true;
    p.life = 0.5;

    const d = this.decals[this.decalIdx++ % this.decals.length];
    d.position.copy(point).addScaledVector(normal, 0.015);
    d.lookAt(point.clone().add(normal));
    d.rotateZ(Math.random() * Math.PI * 2);
    d.visible = true;
  }

  /* ------------------------------------------------------------- update */
  _applyPose(adsLerp) {
    const def = this.def;
    const hr = def.hipRotation || CONFIG.weapon.hipRotation;
    const g = this.gun;
    // pull the gun toward centre on narrow (portrait) screens
    const narrow = THREE.MathUtils.clamp(this.camera.aspect / 1.7, 0.4, 1);
    g.position.set(
      THREE.MathUtils.lerp(0.14 * narrow + Math.max(0, this.camera.aspect - 1) * 0.14, def.adsPosition[0], adsLerp),
      THREE.MathUtils.lerp(-0.16, def.adsY ?? (def.file === 'rifle.glb' ? -0.07 : -0.09), adsLerp),
      THREE.MathUtils.lerp(-0.86, def.adsZ ?? -0.62, adsLerp)
    );
    g.rotation.set(
      THREE.MathUtils.lerp(hr[0], 0, adsLerp),
      THREE.MathUtils.lerp(hr[1], 0, adsLerp),
      THREE.MathUtils.lerp(hr[2], 0, adsLerp)
    );
  }

  /** draw gun + hands on top of the world */
  render(renderer) {
    if (!this.gun.visible || this.scoped) return;
    if (this.viewCamera.aspect !== this.camera.aspect) {
      this.viewCamera.aspect = this.camera.aspect;
      this.viewCamera.updateProjectionMatrix();
    }
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.viewScene, this.viewCamera);
    renderer.autoClear = true;
  }

  update(dt, moveState) {
    this.elapsed += dt;
    this.cooldown = Math.max(0, (this.cooldown ?? 0) - dt);

    // weapon switching lower/raise
    if (this.switching >= 0) {
      this.switching += dt / 0.42;
      if (this.pendingSwitch >= 0 && this.switching >= 0.5) {
        // swap the model at the bottom of the dip
        const m = this.models[this.pendingSwitch];
        this.gun.remove(this.modelObj);
        this.modelObj = m.model;
        this.gun.add(this.modelObj);
        this.muzzleZ = m.muzzleZ; this.muzzleX = m.muzzleX; this.muzzleY = m.muzzleY;
        this.boltNodes = m.boltNodes;
        this._placeFlash();
        this.cur = this.pendingSwitch;
        this.pendingSwitch = -1;
        this.arms.left.group.visible = !this.def.oneHand;
        this.hud.setWeapon(this.def.name);
        this.hud.setAmmo(this.mag, this.reserve);
      }
      if (this.switching >= 1) this.switching = -1;
    }
    const switchDip = this.switching >= 0
      ? Math.sin(Math.min(this.switching, 1) * Math.PI) * 0.3 : 0;

    // ADS blend + fov
    const target = this.ads && !this.state.reloading ? 1 : 0;
    this.adsLerp = THREE.MathUtils.lerp(this.adsLerp, target, 1 - Math.exp(-14 * dt));
    // sniper: real scope (strong zoom + scope overlay, gun hidden while looking through it)
    const aimFov = this.def.scope ? this.def.scopeFov : this.def.adsFov;
    const wantFov = THREE.MathUtils.lerp(CONFIG.weapon.hipFov, aimFov, this.adsLerp);
    this.scoped = !!this.def.scope && this.adsLerp > 0.82;
    this.hud.setScope && this.hud.setScope(this.def.scope ? Math.max(0, (this.adsLerp - 0.7) / 0.3) : 0);
    if (Math.abs(this.camera.fov - wantFov) > 0.01) {
      this.camera.fov = wantFov;
      this.camera.updateProjectionMatrix();
    }

    // reload by itself once the last round is out (after the bolt finishes)
    const cur = this.state;
    if (cur.mag <= 0 && cur.reserve > 0 && !cur.reloading && this.boltAnim < 0 && this.switching < 0) {
      this.reload();
    }

    // automatic fire while the trigger is held
    if (this.def.auto && this.fireHeld) this.tryFire();

    // pose + sway + bob
    this._applyPose(this.adsLerp);
    const bobAmp = moveState.moving ? (moveState.sprinting ? 0.02 : 0.011) : 0.0035;
    const bx = Math.sin(moveState.bobPhase) * bobAmp * (1 - this.adsLerp * 0.8);
    const by = Math.abs(Math.cos(moveState.bobPhase)) * bobAmp * (1 - this.adsLerp * 0.8);
    this.gun.position.x += bx;
    this.gun.position.y += by;
    this.gun.position.y -= switchDip;
    this.gun.rotation.z += Math.sin(this.elapsed * 1.3) * 0.004 * (1 - this.adsLerp);
    this.gun.position.y += Math.sin(this.elapsed * 1.7) * 0.0018 * (1 - this.adsLerp);

    // knife out for the swipe: rifle, flash and support hand go away, the knife takes the right hand
    {
      const kn = !!this.knifeObj && this.meleeT >= 0;
      if (kn !== !!this._knifeOn) {
        this._knifeOn = kn;
        this.knifeObj.visible = kn;
        this.modelObj.visible = !kn;
        this.flash.visible = !kn;
      }
      if (kn) {
        this.arms.left.group.visible = false;
        // the blade rides in the right hand wherever the swipe takes it
        this.knifeObj.position.set(-0.1, 0.06, 0);          // middle of the fist, in the hand bone's space
        this.arms.right.hand.localToWorld(this.knifeObj.position);
        this.gun.worldToLocal(this.knifeObj.position);
      }
      else if (this._knifeWas) this.arms.left.group.visible = !this.def.oneHand;
      this._knifeWas = kn;
    }
    // knife swipe: the whole viewmodel sweeps across the screen
    if (this.meleeT >= 0) {
      this.meleeT += dt / 0.34;
      if (this.meleeT >= 1) this.meleeT = -1;
      else {
        const k = this.meleeT, s = Math.sin(k * Math.PI);
        this.gun.position.x += (0.5 - k) * 0.55;
        this.gun.position.y += s * 0.06;
        this.gun.position.z -= s * 0.14;
        this.gun.rotation.z += (0.5 - k) * 1.5;
        this.gun.rotation.y += (0.5 - k) * 0.7;
      }
    }

    // recoil springs
    this.recoilZ = THREE.MathUtils.lerp(this.recoilZ, 0, 1 - Math.exp(-9 * dt));
    this.recoilX = THREE.MathUtils.lerp(this.recoilX, 0, 1 - Math.exp(-8 * dt));
    this.gun.position.z += this.recoilZ;
    this.gun.rotation.x += this.recoilX;

    // bolt cycle (bolt-action only)
    if (this.boltAnim >= 0) {
      this.boltAnim += dt / (this.def.cooldown * 0.62);
      const t = this.boltAnim;
      if (t >= 1) {
        this.boltAnim = -1;
        for (const b of this.boltNodes) b.position.set(0, 0, 0);
      } else {
        const lift = Math.sin(Math.min(t * 2, 1) * Math.PI) * 0.028;
        const slide = Math.sin(Math.min(t * 2, 1) * Math.PI) * 0.075;
        for (const b of this.boltNodes) b.position.set(-slide, lift, 0);
        this.gun.rotation.z += Math.sin(t * Math.PI) * 0.10;
        if (t > 0.02 && t < 0.12 && !this._boltSnd) { this.audio.boltBack(); this._boltSnd = true; }
        if (t > 0.6) this._boltSnd = false;
      }
    }

    // reload
    const st = this.state;
    if (st.reloading) {
      st.reloadT += dt;
      const t = st.reloadT / this.def.reloadTime;
      // tilt + dip the whole gun (hands ride with it) but keep both hands in frame
      const k = Math.sin(Math.min(t * 1.15, 1) * Math.PI);
      this.gun.rotation.x += k * 0.22;
      this.gun.rotation.z -= k * 0.32;
      this.gun.position.y -= k * 0.05;
      this.gun.position.x -= k * 0.06;
      if (st.reloadT >= this.def.reloadTime) {
        const need = this.def.magSize - st.mag;
        const take = Math.min(need, st.reserve);
        st.mag += take;
        st.reserve -= take;
        st.reloading = false;
        this.hud.setAmmo(st.mag, st.reserve);
      }
    }

    // muzzle flash timer
    if (this._flashTimer > 0) {
      this._flashTimer -= dt;
      this.flash.material.opacity = Math.max(0, this._flashTimer / MUZZLE_FLASH_TIME);
      if (this._flashTimer <= 0) this.flashLight.intensity = 0;
    }

    // rockets
    for (const r of this.rockets) {
      if (!r.active) continue;
      r.life -= dt;
      const prev = r.obj.position.clone();
      r.vel.y -= 1.4 * dt;
      r.obj.position.addScaledVector(r.vel, dt);
      // hit test: world + zombies along the step
      const step = r.obj.position.distanceTo(prev);
      this.raycaster.set(prev, r.obj.position.clone().sub(prev).normalize());
      this.raycaster.far = Math.max(step, 0.5);
      const hits = this.raycaster.intersectObjects(this._solidTargets(), false);
      let boom = hits.length ? hits[0].point : null;
      // rockets die on rect walls too (same blocker the bullets use) —
      // an unmeshed building footprint can no longer be tunnelled through
      if (!boom && this.game.obstacles) {
        const sd = r.obj.position.clone().sub(prev);
        const sl = sd.length();
        if (sl > 0.01) {
          sd.divideScalar(sl);
          const rd = rectDistance(this.game.obstacles, prev.x, prev.y, prev.z, sd.x, sd.y, sd.z, sl,
            this._rectRes ||= { t: 0, nx: 0, nz: 0 });
          if (rd) boom = prev.clone().addScaledVector(sd, rd.t);
        }
      }
      for (const z of this.game.zombieTargets()) {
        if (r.obj.position.distanceTo(z.pos.clone().setY(z.pos.y + 1)) < 1.1) {
          boom = r.obj.position.clone(); break;
        }
      }
      if (boom || r.life <= 0) {
        this._explode(boom || r.obj.position.clone());
        r.active = false;
        r.obj.visible = false;
      }
    }
    this.raycaster.far = 140;

    // explosion flash decay
    if (this.boomT > 0) {
      this.boomT -= dt;
      this.boomSprite.material.opacity = Math.max(0, this.boomT / 0.4);
      this.boomSprite.scale.setScalar(5 + (1 - this.boomT / 0.4) * 4);
      if (this.boomLight) this.boomLight.intensity = Math.max(0, (this.boomT / 0.4) * 40);
      if (this.boomT <= 0) this.boomSprite.visible = false;
    }

    // tracers
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        t.mesh.material.opacity = Math.max(0, t.life / 0.07) * 0.85;
        if (t.life <= 0) t.mesh.visible = false;
      }
    }
    for (const p of this.puffs) {
      if (p.life > 0) {
        p.life -= dt;
        const k = 1 - p.life / 0.8;
        p.sprite.scale.setScalar(Math.max(0.3, p.sprite.scale.x) + k * 0.9 * 0.5);
        p.sprite.material.opacity = Math.max(0, p.sprite.material.opacity - dt * 1.4);
        if (p.life <= 0) p.sprite.visible = false;
      }
    }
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
        s.pts.material.opacity = Math.max(0, s.life / 0.5);
        if (s.life <= 0) s.pts.visible = false;
      }
    }
  }
}
