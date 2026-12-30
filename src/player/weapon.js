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
import { buildPoses, BoltAction, magHandTL, pistolHandTL } from './animations.js';
import { buildClassPoses, computeAnchors, shotgunLeftTL, rpgLeftTL } from './grips.js';
import { buildGun } from './procguns.js';
import { CasingPool, ViewWisps } from './muzzlefx.js';
import { flashTexture, dustTexture, bulletHoleTexture } from '../world/textures.js';
import { rectDistance } from './ballistics.js';

const MUZZLE_FLASH_TIME = 0.055;

/* scratch objects: firing/ejection paths must not allocate per shot */
const _wv = new THREE.Vector3(), _wr = new THREE.Vector3(), _wu = new THREE.Vector3(),
  _wf = new THREE.Vector3(), _wq = new THREE.Quaternion();

/* Phase 1 T6 — per-material impact response. One table, one classifier, one
 * dispatcher in _spawnImpact; no per-surface branching anywhere else. */
const IMPACT_FX = {
  concrete: { spark: 0xffc890, puff: 0xb8b4ac, puffScale: 0.3, decal: 0x87837c, decalScale: 1.0, sparkK: 1.0 },
  metal:    { spark: 0xffe2b0, puff: 0x9aa0a6, puffScale: 0.2, decal: 0x4a4d52, decalScale: 0.8, sparkK: 1.25 },
  wood:     { spark: 0xd9a05a, puff: 0x9a7a52, puffScale: 0.34, decal: 0x5a4426, decalScale: 1.1, sparkK: 0.7 },
  dirt:     { spark: 0xc9a878, puff: 0xb59a6a, puffScale: 0.5, decal: 0x6a5a42, decalScale: 0.7, sparkK: 0.4 }
};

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

    // Phase 1 (T1–T8) viewmodel state
    this.poses = null;            // hand poses for the CURRENT weapon (built in load())
    this._poseSets = null;        // per-weapon grip sets (grips.js)
    this._anchors = [];           // per-weapon hand contact points
    this._handsBlendT = -1;       // continuous hand-pose transition (switches)
    this._handsBlendFrom = null;
    this._handKick = 0;           // trigger-hand curl pulse on fire
    this.boltApi = null;          // bolt-rifle hand timeline
    this._drawDur = 0.42;         // current switch cycle length (per-weapon drawTime)
    this._inertia = { x: 0, y: 0, vx: 0, vy: 0 };   // T3 spring-lagged gun offset
    this._pyaw = null; this._ppitch = null;         // last camera angles
    this._pvy = 0; this._landT = -1; this._landK = 0;   // T3 landing dip
    this._sprintK = 0;            // T3 sprint low-ready blend
    this.bloom = 0;               // T4 sustained hipfire spread growth
    this._punchT = 0; this._punchAmp = 0;           // T7 FOV punch
    this._casingAt = 0;           // T5 bolt-cycle ejection key (0 = none pending)
    this.casings = null; this.wisps = null;         // T5/T7 pools (quality-gated, lazy)
    this._lastTick = -9;          // brass tick rate limiter

    // T6: container footprints (CONFIG.containers) — painted steel boxes are
    // classified by footprint so mesh hits AND rect-wall hits ring metallic.
    this._containerRects = [];
    for (const c of CONFIG.containers || []) {
      const ca = Math.abs(Math.cos(c.rotY || 0)), sa = Math.abs(Math.sin(c.rotY || 0));
      const hx = ca * 1.22 + sa * 3.05, hz = sa * 1.22 + ca * 3.05;
      this._containerRects.push([c.position[0] - hx, c.position[2] - hz, c.position[0] + hx, c.position[2] + hz]);
    }
    this._sandbags = (CONFIG.sandbagWalls || []).map((w) => [w.position[0], w.position[2], 1.9]);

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
      // hand contact points on THIS gun (proc part tables / GLB underside scans)
      this._anchors.push(computeAnchors(def, model, box));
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
    this.poses = poses;
    this.boltApi = new BoltAction(this.boltNodes);   // T1: rifle reload hand timeline
    // per-weapon grips: the bolt rifle keeps its hand-tuned set, every other
    // gun gets grips built on its own contact points (grips.js)
    this._poseSets = this.defs.map((d, i) => {
      if (i === 0) return null;                      // bolt: T1–T8 set
      const a = this._anchors[i] || {};
      const pts = { grip: a.grip, fore: a.fore || a.pump || a.grip, port: a.port || a.mag || a.fore, slide: a.slide };
      const cls = buildClassPoses(this.arms, d, pts);
      // keep the shared reload vocabulary (pouch/above/magRear/slideRack)
      // so the existing hand timelines work — only grip + support are per-gun
      return {
        ...poses,
        right: { ...poses.right, grip: cls.right.grip },
        left: { ...poses.left, fore: cls.left.fore, port: cls.left.port, down: cls.left.down },
        support: cls.support
      };
    });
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
    if (this.arms) this.arms.left.group.visible = !!this.poses.left;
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
      // per-decal material clones (T6): tint/scale per surface class. All clones
      // share ONE texture object, so the GPU texture count never changes.
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), i === 0 ? decalMat : decalMat.clone());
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
    this._resetReloadFx(this.state);            // hands go home for the switch
    this.pendingSwitch = idx;
    this.switching = 0;
    this._drawDur = Math.max(0.18, this.defs[idx].drawTime || 0.42);   // T2: per-weapon draw time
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
    this._handKick = 1;                     // the trigger hand answers the shot
    this.controls.kick(def.kickPitch + Math.random() * def.kickPitch * 0.4, (Math.random() - 0.5) * def.kickYaw);

    // T4: sustained hipfire bloom (automatics only, and only fired from the hip)
    if (def.auto && def.bloomPerShot && this.adsLerp < 0.5) {
      this.bloom = Math.min(def.bloomMax ?? 0, this.bloom + def.bloomPerShot);
    }
    // T7: heavy-weapon FOV punch (shotgun / RPG / bolt — intensity ramp, no light toggling)
    if (def.fovPunch) { this._punchT = 0.16; this._punchAmp = def.fovPunch; }
    // T7: short barrel smoke wisp in the viewmodel scene (quality-gated)
    if (CONFIG.quality.vSmoke[this.quality.current]) {
      if (!this.wisps) this.wisps = new ViewWisps(this.viewScene, 3);
      this.wisps.fire(this.gun.localToWorld(_wv.set(
        this.muzzleX || 0, (this.muzzleY ?? 0.02) + 0.03, this.muzzleZ - 0.02)));
    }
    // T5: shell casings — bolt rifles eject mid bolt-cycle, everything else right at fire
    if (def.casing && def.casing !== 'none') {
      if (def.bolt) this._casingAt = 0.55;
      else this._ejectCasing();
    }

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
    if (def.spread || this.bloom > 0) {          // cone of fire: base spread tightens
      // 55 % while aiming; sustained-fire bloom is hipfire-only (T4)
      const sp = (def.spread || 0) * (1 - 0.55 * (this.adsLerp || 0))
        + this.bloom * (1 - (this.adsLerp || 0));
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
      // T6: classified impact (sparks/dust/decal + material sound). T8: NO hit
      // marker here — the crosshair X must only mean an enemy was hit. The
      // crosshair recoil flash (hud.flashCrosshair in tryFire) still fires.
      this._spawnImpact(hitPoint, hitNormal, hits.length ? hits[0].object : null, true, hitDist);
      // rounds slamming into cover right next to an enemy suppress him
      // (Phase 2): flinch first, sustained pressure forces him into cover
      this.game.hostiles?.suppress?.(hitPoint.x, hitPoint.z);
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
    st._shells = def.magSize - st.mag;    // shotgun: dips per shell needed
    st._foOut = st._foIn = st._foTap = st._foRack = false;   // T1 foley keys re-arm
    // (the old blanket reloadClack is gone: mag-out / mag-in / rack now fire on
    //  the hand timeline's keyframes so the audio IS the hand motion)
  }

  /** T1: park both hands back on their rest poses (reload end / switch / melee) */
  _handsHome() {
    if (!this.arms || !this.poses) return;
    this.arms.right.apply(this.poses.right.grip, this.poses.right.grip, 0);
    this.arms.left.apply(this.poses.left.fore, this.poses.left.fore, 0);
  }

  _resetReloadFx(st) {
    st._foOut = st._foIn = st._foTap = st._foRack = false;
    this._handsHome();
  }

  /** T5: pooled brass/hull ejection — zero allocation per shot */
  _ejectCasing() {
    if (this.quality.current < 1 || !CONFIG.quality.casings[this.quality.current]) return;
    if (!this.casings) this.casings = new CasingPool(this.camera.parent, 16);
    const port = _wv.set(
      this.def.casingPort?.[0] ?? 0.03,
      this.def.casingPort?.[1] ?? 0.04,
      this.def.casingPort?.[2] ?? 0.12
    );
    this.camera.localToWorld(this.gun.localToWorld(port));
    this.camera.getWorldQuaternion(_wq);
    const right = _wr.set(1, 0, 0).applyQuaternion(_wq);
    const up = _wu.set(0, 1, 0).applyQuaternion(_wq);
    const fwd = _wf.set(0, 0, -1).applyQuaternion(_wq);
    this.casings.eject(port, right, up, fwd, this.def.casing);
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
    this.poses = this._poseSets?.[0] || this.poses;
    this._handKick = 0;
    this._handsBlendT = -1; this._handsBlendFrom = null;
    this.modelObj = m.model;
    this.muzzleZ = m.muzzleZ; this.muzzleX = m.muzzleX; this.muzzleY = m.muzzleY;
    this.boltNodes = m.boltNodes;
    this.gun.add(this.modelObj);
    this._placeFlash();
    this.switching = this.pendingSwitch = this.boltAnim = -1;
    this._casingAt = 0;
    this.cooldown = 0;
    this.fireHeld = false;
    this.setAds(false);
    for (const b of this.boltNodes) b.position.set(0, 0, 0);
    // Phase 1 state resets (T1–T8)
    this.bloom = 0;
    this._punchT = 0; this._punchAmp = 0;
    this._landT = -1; this._landK = 0; this._pvy = 0;
    Object.assign(this._inertia, { x: 0, y: 0, vx: 0, vy: 0 });
    this._pyaw = null;
    this.casings?.clear();
    if (this.wisps) for (const w of this.wisps.items) { w.life = 0; w.s.visible = false; }
    this._resetReloadFx(this.state);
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
   *  cover just ate an AI round (same pools the player's shots use).
   *  AI impacts stay silent — the weapon sound is the only audio the AI adds. */
  spawnImpactAt(point, normal, object) { this._spawnImpact(point, normal, object); }

  /** T6: classify a hit surface — explicit tags first, then footprint data,
   *  then name/material heuristics. One function, called from one place. */
  _classifyImpact(object, point) {
    const tag = object?.userData?.matClass;
    if (tag) return tag;
    // painted shipping containers: footprint match rings metallic for mesh hits
    // AND rect-wall hits alike (their GLB nodes are just named "Crate")
    if (point) {
      const px = point.x, pz = point.z;
      for (const r of this._containerRects) {
        if (px > r[0] && px < r[2] && pz > r[1] && pz < r[3]) return 'metal';
      }
      for (const s of this._sandbags) {
        const dx = px - s[0], dz = pz - s[1];
        if (dx * dx + dz * dz < s[2] * s[2]) return 'dirt';
      }
    }
    // texture-URL keywords: the strongest signal for the merged static batches
    // (pbr.js bakes /textures/pbr/<name>_bc.webp sets onto walls/ground/roofs)
    const mat = object?.material;
    const texSrc = (mat?.map?.image?.src) || (mat?.map?.source?.data?.src)
      || (mat?.normalMap?.image?.src) || '';
    if (/dirt|asphalt|sand|soil/i.test(texSrc)) return 'dirt';
    if (/concrete|facade|brick|roof|trim|blinds|plaster/i.test(texSrc)) return 'concrete';
    if (/grate|metal|rust|corrugated/i.test(texSrc)) return 'metal';
    const name = `${object?.name || ''} ${mat?.name || ''} ${object?.parent?.name || ''}`.toLowerCase();
    if (/wood|plank|pallet/.test(name)) return 'wood';
    if (/metal|steel|barrel|drum|container|van|car|jeep|danfo|ferrari|apache|hmmwv|mlrs|truck|wreck|pole|lamp|searchlight|power|server|rail|fence|pipe|stair|grate|manhole|machine|robot/.test(name)) return 'metal';
    if (/brick|concrete|stone|cement|masonry|facade|wall|building|curb|pavement|asphalt|rock|cliff|bust/.test(name)) return 'concrete';
    if (/sand|dirt|soil|ground|mud|gravel|tree|bark|hedge|sorrel|grass/.test(name)) return 'dirt';
    if (mat) {
      if ((mat.metalness ?? 0) >= 0.5 && (mat.roughness ?? 1) <= 0.62) return 'metal';
      const c = mat.color;
      if (c) {
        const bright = Math.max(c.r, c.g, c.b);
        // dark warm brown = earth; brighter warm brown = timber
        if (c.r > c.g && c.g > c.b && bright < 0.5 && c.r - c.b > 0.1) return 'dirt';
        if (c.r - c.b > 0.12 && c.r > c.g && c.g > c.b) return 'wood';
        if (c.r > 0.32 && c.g > 0.28 && c.b < c.g - 0.08) return 'dirt';
      }
    }
    return 'concrete';
  }

  _spawnImpact(point, normal, object, playSound = false, dist = 0) {
    const cls = this._classifyImpact(object, point);
    const K = IMPACT_FX[cls] || IMPACT_FX.concrete;
    const s = this.sparks.find((x) => x.life <= 0) || this.sparks[0];
    const pos = s.pts.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      pos.setXYZ(i, point.x, point.y, point.z);
      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 4 * K.sparkK,
        Math.random() * 3.2 * K.sparkK,
        (Math.random() - 0.5) * 4 * K.sparkK
      ).add(normal.clone().multiplyScalar(2.5));
      s.vel[i * 3] = v.x; s.vel[i * 3 + 1] = v.y; s.vel[i * 3 + 2] = v.z;
    }
    pos.needsUpdate = true;
    s.pts.material.color.setHex(K.spark);
    s.pts.visible = true;
    s.pts.material.opacity = 1;
    s.life = 0.38;

    const p = this.puffs.find((x) => x.life <= 0) || this.puffs[0];
    p.sprite.position.copy(point).addScaledVector(normal, 0.08);
    p.sprite.scale.set(K.puffScale, K.puffScale, 1);
    p.sprite.material.color.setHex(K.puff);
    p.sprite.material.opacity = 0.55;
    p.sprite.visible = true;
    p.life = 0.5;

    const d = this.decals[this.decalIdx++ % this.decals.length];
    d.position.copy(point).addScaledVector(normal, 0.015);
    d.lookAt(point.clone().add(normal));
    d.rotateZ(Math.random() * Math.PI * 2);
    d.material.color.setHex(K.decal);
    d.scale.setScalar(K.decalScale);
    d.visible = true;

    // the player's shots carry the material sound; AI impacts stay visual-only
    if (playSound) this.audio.impactMaterial(cls, dist);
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

    // weapon switching (T2): lower to ready, swap at the bottom, raise to the
    // shoulder on a per-weapon drawTime — no popping, no snapping at the ends.
    let drawW = 0;
    if (this.switching >= 0) {
      this.switching += dt / this._drawDur;
      const s = this.switching;
      if (this.pendingSwitch >= 0 && s >= 0.38) {
        // swap the model at the bottom of the lower; the rack sound belongs to
        // the gun being raised (bolt rifle = bolt handle, everything else = rack)
        const m = this.models[this.pendingSwitch];
        this.gun.remove(this.modelObj);
        this.modelObj = m.model;
        this.gun.add(this.modelObj);
        this.muzzleZ = m.muzzleZ; this.muzzleX = m.muzzleX; this.muzzleY = m.muzzleY;
        this.boltNodes = m.boltNodes;
        this._placeFlash();
        this.cur = this.pendingSwitch;
        this.pendingSwitch = -1;
        // continuous hand transition: wrists + fingers glide from the old
        // gun's grip to the new one (no snap) while the gun is still low
        this._handsBlendFrom = { r: this.poses.right.grip, l: this.poses.left.fore };
        this._handsBlendT = 0;
        this.poses = this._poseSets[this.cur] || this.poses;
        this.state._foOut = this.state._foIn = this.state._foTap = this.state._foRack = false;
        this.arms.left.group.visible = !!this.poses.left;
        this.hud.setWeapon(this.def.name);
        this.hud.setAmmo(this.mag, this.reserve);
        if (this.def.bolt) this.audio.boltBack();
        else this.audio.drawRack();
      }
      if (s >= 1) { this.switching = -1; drawW = 0; }
      else if (s < 0.38) drawW = THREE.MathUtils.smoothstep(s / 0.38, 0, 1);       // lower
      else if (s < 0.5) drawW = 1;                                                 // hold at ready
      else drawW = 1 - THREE.MathUtils.smoothstep((s - 0.5) / 0.5, 0, 1);          // raise
    }

    // ADS blend + fov (T4: per-weapon adsSpeed — the M9 snaps up, the RPG lumbers)
    const target = this.ads && !this.state.reloading && this.switching < 0 ? 1 : 0;
    this.adsLerp = THREE.MathUtils.lerp(this.adsLerp, target, 1 - Math.exp(-(this.def.adsSpeed || 14) * dt));
    // sniper: real scope (strong zoom + scope overlay, gun hidden while looking through it)
    const aimFov = this.def.scope ? this.def.scopeFov : this.def.adsFov;
    // T7: heavy-weapon FOV punch rides on top of the aim FOV (intensity ramp)
    const punch = this._punchT > 0
      ? this._punchAmp * Math.sin((1 - this._punchT / 0.16) * Math.PI) : 0;
    const wantFov = THREE.MathUtils.lerp(CONFIG.weapon.hipFov, aimFov, this.adsLerp) - punch;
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
    // T2: lower-ready draw pose (heavy guns dip deeper through their inertiaMul)
    if (drawW > 0) {
      const dw = drawW * (this.def.inertiaMul || 1);
      this.gun.position.x += 0.05 * dw;
      this.gun.position.y -= 0.26 * dw;
      this.gun.position.z += 0.18 * dw;
      this.gun.rotation.x += 0.6 * dw;
      this.gun.rotation.z += 0.3 * dw;
    }
    // idle sway (T4: per-weapon swayMul)
    const sw = this.def.swayMul || 1;
    this.gun.rotation.z += Math.sin(this.elapsed * 1.3) * 0.004 * (1 - this.adsLerp) * sw;
    this.gun.position.y += Math.sin(this.elapsed * 1.7) * 0.0018 * (1 - this.adsLerp) * sw;

    // T3: sprint low-ready — the muzzle dips while running flat-out
    const sprintWant = moveState.moving && moveState.sprinting && this.adsLerp < 0.6 ? 1 : 0;
    this._sprintK = THREE.MathUtils.lerp(this._sprintK, sprintWant, 1 - Math.exp(-6 * dt));
    if (this._sprintK > 0.01) {
      const sk = this._sprintK * (1 - this.adsLerp / 0.6) * (this.def.inertiaMul || 1);
      this.gun.rotation.x += 0.2 * sk;
      this.gun.rotation.z += 0.08 * sk;
      this.gun.position.y -= 0.035 * sk;
      this.gun.position.x += 0.02 * sk;
    }

    // T3: landing dip — the frame a fall ends (vy crosses to 0 from a fast drop)
    const vy = this.controls.vy ?? 0;
    if (this._pvy <= -2.4 && vy === 0 && !this.controls.jumping && !this.controls.skydive) {
      this._landK = Math.min(1, -this._pvy / 8);
      this._landT = 0;
    }
    this._pvy = vy;
    if (this._landT >= 0) {
      this._landT += dt;
      if (this._landT >= 0.5) this._landT = -1;
      else {
        const lk = Math.sin(Math.min(this._landT / 0.5, 1) * Math.PI) * this._landK * (this.def.inertiaMul || 1);
        this.gun.position.y -= 0.08 * lk * (1 - this.adsLerp * 0.5);
        this.gun.rotation.x += 0.09 * lk;
      }
    }

    // T3: camera-rotation inertia — a spring-lagged offset so the gun trails
    // fast flicks and settles back. Zero work once the camera is still and the
    // spring has settled (no idle drift, no idle cost).
    {
      const yaw = this.controls.yaw, pitch = this.controls.pitch;
      if (this._pyaw === null) { this._pyaw = yaw; this._ppitch = pitch; }
      const yawD = yaw - this._pyaw, pitchD = pitch - this._ppitch;
      this._pyaw = yaw; this._ppitch = pitch;
      const I = this._inertia;
      const idle = Math.abs(yawD) < 1e-6 && Math.abs(pitchD) < 1e-6
        && Math.abs(I.x) + Math.abs(I.y) + Math.abs(I.vx) + Math.abs(I.vy) < 2e-4;
      if (!idle) {
        const w = (this.def.inertiaMul || 1) * (1 - this.adsLerp * 0.72);
        // lag targets: the gun stays where the aim just was, clamped so big
        // flicks never throw the muzzle off-screen
        const tx = THREE.MathUtils.clamp(yawD * 22, -0.06, 0.06) * w;
        const ty = THREE.MathUtils.clamp(-pitchD * 16, -0.05, 0.05) * w;
        I.vx += ((tx - I.x) * 130 - I.vx * 13) * dt;
        I.vy += ((ty - I.y) * 130 - I.vy * 13) * dt;
        I.x += I.vx * dt;
        I.y += I.vy * dt;
        this.gun.position.x += I.x;
        this.gun.position.y += I.y * 0.7;
        this.gun.rotation.y += I.x * 2.0;
        this.gun.rotation.x += I.y * 1.4;
        this.gun.rotation.z += I.x * 0.7;
      }
    }

    // knife out for the swipe: rifle, flash and support hand go away, the knife takes the right hand
    {
      const kn = !!this.knifeObj && this.meleeT >= 0;
      if (kn !== !!this._knifeOn) {
        this._knifeOn = kn;
        this.knifeObj.visible = kn;
        this.modelObj.visible = !kn;
        this.flash.visible = !kn;
        // the swipe owns the right hand: cancel an in-progress reload cleanly
        if (kn && this.state.reloading) {
          this.state.reloading = false;
          this._resetReloadFx(this.state);
        }
      }
      if (kn) {
        this.arms.left.group.visible = false;
        // the blade rides in the right hand wherever the swipe takes it
        this.knifeObj.position.set(-0.1, 0.06, 0);          // middle of the fist, in the hand bone's space
        this.arms.right.hand.localToWorld(this.knifeObj.position);
        this.gun.worldToLocal(this.knifeObj.position);
      }
      else if (this._knifeWas) this.arms.left.group.visible = !!this.poses.left;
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

    // the trigger hand answers the shot: fingers clamp and relax with the
    // recoil spring (weapon, hands and arms move as one)
    if (this._handKick > 0 && this._handsBlendT < 0) {
      this._handKick = Math.max(0, this._handKick - dt * 5.2);
      const k = this._handKick * this._handKick * 0.5;
      const p = this.poses.right.grip;
      this.arms.right.apply(p, p, 0);
      for (let f = 1; f < 5; f++) {
        for (let j = 0; j < 3; j++) {
          const bone = this.arms.right.fingers[f][j];
          bone.quaternion.setFromAxisAngle(bone.userData.axis, p.curls[f * 3 + j] + k * (0.16 - j * 0.045));
        }
      }
    }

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
        // T5: the empty case flies out as the bolt slides back
        if (this._casingAt > 0 && t >= this._casingAt) { this._casingAt = 0; this._ejectCasing(); }
      }
    }

    // continuous hand-pose transitions: wrists + fingers glide between the
    // old and new weapon's grips instead of snapping (weapon switches)
    if (this._handsBlendT >= 0 && this._handsBlendFrom && !this.state.reloading && this.meleeT < 0) {
      this._handsBlendT = Math.min(1, this._handsBlendT + dt / 0.22);
      const k = THREE.MathUtils.smoothstep(this._handsBlendT, 0, 1);
      this.arms.right.apply(this._handsBlendFrom.r, this.poses.right.grip, k);
      if (this.poses.left?.fore && this._handsBlendFrom.l) {
        this.arms.left.apply(this._handsBlendFrom.l, this.poses.left.fore, k);
      }
      if (this._handsBlendT >= 1) { this._handsBlendT = -1; this._handsBlendFrom = null; }
    }

    // ADS support-hand cinch: the left wrist blends continuously toward the
    // rearward grip as the gun comes up (keeps the hand clear of the sight
    // line at full aim — most visible on the MP5's short handguard)
    if (this._handsBlendT < 0 && !this.state.reloading && this.meleeT < 0
      && this.adsLerp > 0.02 && this.poses.left?.foreADS) {
      const kk = THREE.MathUtils.smoothstep(this.adsLerp, 0.02, 0.9);
      this.arms.left.apply(this.poses.left.fore, this.poses.left.foreADS, kk);
    }

    // reload (T1): the gun keeps its tilt, and the HANDS now work — leave the
    // grip, pull a fresh magazine from the pouch, seat it, charge the action,
    // return. Foley keys fire on the hand timeline so audio == hand motion.
    const st = this.state;
    if (st.reloading) {
      st.reloadT += dt;
      const t = st.reloadT / this.def.reloadTime;
      // tilt + dip the whole gun (rifle keeps its distinctive tilt+bolt character)
      const k = Math.sin(Math.min(t * 1.15, 1) * Math.PI);
      this.gun.rotation.x += k * 0.22;
      this.gun.rotation.z -= k * 0.32;
      this.gun.position.y -= k * 0.05;
      this.gun.position.x -= k * 0.06;
      if (this.arms && this.meleeT < 0) {
        let seg = null;
        if (this.def.bolt && this.boltApi) {
          const bl = this.boltApi.reload(t);
          seg = this.boltApi.reloadHand(t, this.poses, bl.lift, bl.slide);
        } else if (this.def.oneHand) {
          seg = pistolHandTL(t, this.poses);
        } else {
          seg = magHandTL(t, this.poses);
        }
        if (seg) this.arms.right.apply(seg.a, seg.b, seg.t);
        // left hand works too where the gun demands it: shell-by-shell shotgun
        // loads (belt -> loading port x2) and the RPG tube re-seat
        if (!this.def.oneHand && !this.def.bolt && this.poses.left?.fore) {
          const L = this.poses.left;
          if (this.def.pellets && L.port && L.down) {
            const segL = shotgunLeftTL(t, L.fore, L.port, L.down, st._shells);
            this.arms.left.apply(segL.a, segL.b, segL.t);
          } else if (this.def.projectile && L.port && L.down) {
            const segL = rpgLeftTL(t, L.fore, L.port, L.down);
            this.arms.left.apply(segL.a, segL.b, segL.t);
          }
        }
        if (t >= 0.45 && !st._foOut) { st._foOut = true; this.audio.magOut(); }
        if (t >= 0.57 && !st._foIn) { st._foIn = true; this.audio.magIn(); }
        if (this.def.oneHand) {
          if (t >= 0.72 && !st._foRack) { st._foRack = true; this.audio.slide(); }
        } else {
          if (t >= 0.69 && !st._foTap) { st._foTap = true; this.audio.magIn(0.35); }
          if (t >= 0.8 && !st._foRack) { st._foRack = true; this.audio.boltBack(); }
        }
      }
      if (st.reloadT >= this.def.reloadTime) {
        const need = this.def.magSize - st.mag;
        const take = Math.min(need, st.reserve);
        st.mag += take;
        st.reserve -= take;
        st.reloading = false;
        this.hud.setAmmo(st.mag, st.reserve);
        this._handsHome();
      }
    }

    // T4: hipfire bloom recovery (faster while aiming)
    if (this.bloom > 0) {
      this.bloom = Math.max(0, this.bloom - (this.def.bloomRecover || 0) * dt * (this.adsLerp > 0.5 ? 1.7 : 1));
    }
    // T7: FOV punch decay
    if (this._punchT > 0) this._punchT = Math.max(0, this._punchT - dt);
    // T5: pooled casings (gravity, bounce tick, shrink-out)
    if (this.casings) {
      this.casings.update(dt, this.controls.groundY ?? 0, () => {
        if (this.elapsed - this._lastTick > 0.07) {
          this._lastTick = this.elapsed;
          this.audio.casingTick();
        }
      });
    }
    // T7: barrel smoke wisps
    if (this.wisps) this.wisps.update(dt);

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
