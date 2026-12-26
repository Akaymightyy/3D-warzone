/**
 * APACHE AIR SUPPORT SYSTEM — AH-64D (apache_ah64d.glb).
 *
 * A real flying asset, not a decoration: the helicopter patrols a loop
 * over Ironcast at altitude, answers air-support calls (rocket volleys
 * with real explosions that wipe hordes), performs extraction sequences
 * (approach -> hover -> the player boards -> evac cinematic) and the
 * model's actual rotor nodes spin (Fan_L / Fan_S). A scripted hostile
 * Apache (dark paint + red beacon) makes strafing runs when a mission
 * calls it. Engine audio = looped rotor thump + turbine whine with
 * distance falloff; a fake blob shadow keeps the heli readable.
 *
 * Flight is kinematic waypoint steering — cheap enough for phones.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CONFIG } from '../config.js';

const V = THREE.Vector3;

/* patrol loop over the base (x, z) — keeps to the map, stays off the HQ */
const PATROL = [[0, -62], [52, -30], [30, 6], [-30, 6], [-52, -30], [0, -62]];

/* rocket: pooled streak with a trail, arcs from the heli to a ground point */
function buildRockets(scene) {
  const pool = [];
  const mat = new THREE.MeshBasicMaterial({
    color: 0xffd0a0, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.02, 0.9, 6), mat);
    m.visible = false;
    const trail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.02, 3.2, 6),
      mat.clone());
    trail.material.opacity = 0.35;
    trail.position.y = -2;
    m.add(trail);
    scene.add(m);
    pool.push({ m, from: new V(), to: new V(), t: 0, dur: 1 });
  }
  return pool;
}

export class Apache {
  /** @param ctx { scene, game, audio } */
  constructor(ctx) {
    this.scene = ctx.scene;
    this.game = ctx.game;
    this.audio = ctx.audio;
    this.obj = null;
    this.mainRotor = null;
    this.tailRotor = null;
    this.shadow = null;
    this.ready = false;

    this.mode = 'patrol';          // patrol | transit | hover | evac | strafe | offstage
    this.pos = new V(PATROL[0][0], 28, PATROL[0][1]);
    this.target = new V();
    this.yaw = 0;
    this.speed = 0;
    this.li = 0;
    this.alt = 28;
    this._v = new V();
    this._v2 = new V();
    this.rockets = null;
    this._t = 0;                   // hover/strafe phase timer
    this._strafeN = 0;
    this._hostilePaint = false;
    this.boardAvail = false;
  }

  async load(loader) {
    const L = loader || new GLTFLoader();
    const gltf = await new Promise((res, rej) =>
      L.load('/models/vehicles/apache_ah64d.glb', res, undefined, rej));
    const obj = gltf.scene;

    // normalize: the model is tiny raw units — resize by bbox to a 12 m airframe
    const box = new THREE.Box3().setFromObject(obj);
    const dims = new THREE.Vector3(); box.getSize(dims);
    const s = 12 / Math.max(dims.x, dims.y, dims.z);
    obj.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(obj);
    const c = box2.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -c.y, -c.z);       // centre at the group origin
    obj.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = false;                 // blob shadow instead (cheap)
        n.receiveShadow = false;
        n.frustumCulled = false;
        n.userData.shootable = false;         // fly-over: not a bullet target
        if (n.material) {
          n.material.metalness = Math.min(n.material.metalness ?? 0, 0.5);
        }
      }
    });

    // rotor nodes by name (the GLB ships them: Fan_L_5 main, Fan_S_6 tail)
    let main = null, tail = null;
    obj.traverse((n) => {
      const name = (n.name || '').toUpperCase();
      if (name.includes('FAN_L')) main = n;
      else if (name.includes('FAN_S')) tail = n;
    });
    const root = new THREE.Group();
    root.add(obj);
    if (!main) {
      // fallback: synthesized disc + tail rotor if the nodes are missing
      main = new THREE.Mesh(
        new THREE.BoxGeometry(11.4, 0.05, 0.7),
        new THREE.MeshStandardMaterial({ color: 0x1c1f22 }));
      main.position.y = 1.2;
      root.add(main);
    }
    if (!tail) {
      tail = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 1.8, 0.18),
        new THREE.MeshStandardMaterial({ color: 0x1c1f22 }));
      tail.position.set(0, 0.4, -5.4);
      root.add(tail);
    }

    // blob shadow: follows x/z at ground level, scales with altitude
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(3.4, 18),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    this.scene.add(shadow);

    this.obj = root;
    this.mainRotor = main;
    this.tailRotor = tail;
    this.shadow = shadow;
    this.rockets = buildRockets(this.scene);
    root.position.copy(this.pos);
    this.scene.add(root);
    this.ready = true;
    return this;
  }

  reset() {
    this.mode = 'patrol';
    this.li = 0;
    this.pos.set(PATROL[0][0], 28, PATROL[0][1]);
    this.speed = 0;
    this.boardAvail = false;
    this._unpaintHostile();
    for (const r of this.rockets || []) { r.t = 0; r.m.visible = false; }
    if (this.obj) this.obj.visible = true;
    this.audio.rotorStop?.();
  }

  /* hostile encounter: dark paint + red beacon while making strafe runs */
  _paintHostile() {
    if (this._hostilePaint) return;
    this._hostilePaint = true;
    this.obj.traverse((n) => {
      if (n.isMesh && n.material) {
        if (!n.material._wzOrigC) n.material._wzOrigC = n.material.color.clone();
        n.material.color.multiplyScalar(0.3);
      }
    });
    const eye = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.3),
      new THREE.MeshBasicMaterial({ color: 0xff4433, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    eye.position.y = 0.9;
    this.obj.add(eye);
    this._eye = eye;
  }

  _unpaintHostile() {
    if (!this._hostilePaint) return;
    this._hostilePaint = false;
    this.obj.traverse((n) => {
      if (n.isMesh && n.material?._wzOrigC) n.material.color.copy(n.material._wzOrigC);
    });
    if (this._eye) { this._eye.parent?.remove(this._eye); this._eye = null; }
  }

  /* ------------------------------------------------------------ missions api */
  /** air support: fly to (x,z) and deliver n rocket volleys on the horde */
  callSupport(x, z, n = 6) {
    if (!this.ready) return false;
    this._supportX = x; this._supportZ = z; this._supportN = n;
    this.mode = 'transit';
    this._transitDone = () => { this._supportRun(); };
    this.target.set(x, 24, z);
    this.game.hud?.notify?.('AIR SUPPORT INBOUND');
    return true;
  }

  _supportRun() {
    this.mode = 'support';
    this._t = 0;
    this._rocketsLeft = this._supportN;
  }

  /** extraction: the heli approaches and hovers at the LZ for boarding */
  startExtraction(x, z, alt = 7.5) {
    if (!this.ready) return false;
    this.mode = 'transit';
    this._lzAlt = alt;
    this._transitDone = () => {
      this.mode = 'hover';
      this._t = 0;
      this.game.hud?.notify?.('BIRDS ON STATION — BOARD THE HELICOPTER');
    };
    this.target.set(x, alt, z);
    this.audio.rotorStart?.();
    this.game.hud?.notify?.('EXTRACTION BIRD INBOUND');
    return true;
  }

  /** standing under the hovering bird, in range of the side door */
  canBoard(playerPos) {
    if (this.mode !== 'hover') return false;
    const dx = playerPos.x - this.pos.x, dz = playerPos.z - this.pos.z;
    return Math.hypot(dx, dz) < 5.5;
  }

  /** the player climbs in: cinematic takeoff, mission completes on the fly-out */
  boardPlayer() {
    if (this.mode !== 'hover') return false;
    this.mode = 'evac';
    this._t = 0;
    this.boardAvail = false;
    this.game.hud?.showUsePrompt(false);
    this.game.hud?.notify?.('EXTRACTION CONFIRMED — STAND BY');
    this.game.missions?.onBoard?.();
    return true;
  }

  /** hostile strafe run: swoop at the player, rocket near-miss, bank away */
  hostileRun(at) {
    if (!this.ready) return;
    this._paintHostile();
    this.mode = 'strafe';
    this._strafeN++;
    this._t = 0;
    this._strafeFrom = this.pos.clone();
    this._strafeTo = new V(at.x, 7.5, at.z);
    this.audio.rotorStart?.();
    this.game.hud?.notify?.('WARNING: HOSTILE AIR ASSET INBOUND');
  }

  /** mission finished with the bird: send it back to the patrol loop */
  dismiss() {
    if (!this.ready) return;
    this.mode = 'patrol';
    this.boardAvail = false;
    this._unpaintHostile();
    // climb back to patrol altitude from wherever we are
    this.pos.y = Math.max(this.pos.y, 24);
  }

  /* ------------------------------------------------------------- rockets */
  _fireRocket(tx, tz) {
    const r = this.rockets.find((x) => x.t <= 0) || this.rockets[0];
    r.from.copy(this.pos);
    r.to.set(tx, 0.4, tz);
    r.t = 0;
    r.dur = 0.9 + Math.random() * 0.4;
    r.m.visible = true;
    this.audio.rpgLaunch?.();
  }

  _tickRockets(dt) {
    for (const r of this.rockets) {
      if (r.t <= 0) continue;
      r.t += dt;
      const k = Math.min(1, r.t / r.dur);
      // slight ballistic arc + terminal dive
      const x = THREE.MathUtils.lerp(r.from.x, r.to.x, k);
      const z = THREE.MathUtils.lerp(r.from.z, r.to.z, k);
      const y = THREE.MathUtils.lerp(r.from.y, r.to.y, k)
        + Math.sin(k * Math.PI) * 6;
      r.m.position.set(x, y, z);
      // point along the travel direction
      const nx = THREE.MathUtils.lerp(r.from.x, r.to.x, Math.min(1, k + 0.02));
      const nz = THREE.MathUtils.lerp(r.from.z, r.to.z, Math.min(1, k + 0.02));
      const ny = THREE.MathUtils.lerp(r.from.y, r.to.y, Math.min(1, k + 0.02))
        + Math.sin(Math.min(1, k + 0.02) * Math.PI) * 6;
      r.m.lookAt(nx, ny, nz);
      r.m.rotateX(Math.PI / 2);
      if (k >= 1) {
        r.t = 0;
        r.m.visible = false;
        this._boom(r.to.x, r.to.z);
      }
    }
  }

  /** ground explosion: fx + audio + horde damage in a 9 m radius */
  _boom(x, z) {
    this.audio.explosion?.();
    const g = this.game;
    // flash sprite
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({
      color: 0xffb054, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    flash.scale.setScalar(6);
    flash.position.set(x, 1.6, z);
    this.scene.add(flash);
    let t = 0;
    const fade = () => {
      t += 0.06;
      flash.material.opacity = Math.max(0, 0.95 - t);
      flash.scale.setScalar(6 + t * 12);
      if (t < 1) requestAnimationFrame(fade);
      else this.scene.remove(flash);
    };
    fade();
    // scorch decal
    const decal = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 12),
      new THREE.MeshBasicMaterial({ color: 0x0d0c0a, transparent: true, opacity: 0.55, depthWrite: false }));
    decal.rotation.x = -Math.PI / 2;
    decal.position.set(x, 0.017, z);
    this.scene.add(decal);
    setTimeout(() => this.scene.remove(decal), 45000);
    // damage: zombies + robots in the blast, and the player if close
    for (const zb of g.zombieTargets()) {
      if (Math.hypot(zb.pos.x - x, zb.pos.z - z) < 9) g.zombieDamage(zb, 320, zb.pos.clone().setY(1));
    }
    for (const rb of g.robotTargets?.() || []) {
      if (Math.hypot(rb.pos.x - x, rb.pos.z - z) < 9) g.robotHit(rb, 200, rb.pos.clone());
    }
    const p = g.playerPos;
    const pd = Math.hypot(p.x - x, p.z - z);
    if (pd < 8 && g.mode === 'walk') g.damagePlayer(26, { x, z }, 'explosion');
  }

  /* ----------------------------------------------------------- steering */
  _flyToward(dt, k = 1) {
    const d = this._v.copy(this.target).sub(this.pos);
    const dist = d.length();
    if (dist < 0.6) return true;
    const step = Math.min(this.speed * k * dt, dist);
    d.normalize();
    this.pos.addScaledVector(d, step);
    // bank + yaw into the direction of travel
    const wantYaw = Math.atan2(d.x, d.z);
    let dy = wantYaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, 2.4 * dt);
    this.speed = THREE.MathUtils.lerp(this.speed, 17, 1 - Math.exp(-1.2 * dt));
    return false;
  }

  update(dt, camera) {
    if (!this.ready) return;
    const g = this.game;
    this._t += dt;
    const player = g.mode === 'drive' && (g.driveVeh || g.truck)
      ? (g.driveVeh || g.truck).pos : g.playerPos;
    const dist = Math.hypot(player.x - this.pos.x, player.z - this.pos.z);

    switch (this.mode) {
      case 'patrol': {
        const w = PATROL[this.li];
        this.target.set(w[0], 28, w[1]);
        if (this._flyToward(dt, 0.62)) this.li = (this.li + 1) % PATROL.length;
        break;
      }
      case 'transit': {
        this.speed = 24;
        if (this._flyToward(dt, 1) && this._transitDone) {
          const f = this._transitDone;
          this._transitDone = null;
          f();
        }
        break;
      }
      case 'support': {
        // hold station over the target and ripple rockets
        this.target.set(this._supportX + 4, 24, this._supportZ + 4);
        this._flyToward(dt, 0.3);
        if (this._t > 0.8 && this._rocketsLeft > 0) {
          this._t = 0;
          this._rocketsLeft--;
          this._fireRocket(
            this._supportX + (Math.random() - 0.5) * 16,
            this._supportZ + (Math.random() - 0.5) * 16);
        }
        if (this._rocketsLeft <= 0 && this._t > 2.2) {
          this.mode = 'patrol';
          g.hud?.notify?.('AIR SUPPORT COMPLETE — RTB');
        }
        break;
      }
      case 'hover': {
        // stationary hold with a gentle bob; board prompt when close
        this.pos.x = THREE.MathUtils.lerp(this.pos.x, this.target.x, 1 - Math.exp(-3 * dt));
        this.pos.z = THREE.MathUtils.lerp(this.pos.z, this.target.z, 1 - Math.exp(-3 * dt));
        this.pos.y = this.target.y + Math.sin(this._t * 1.7) * 0.22;
        this.boardAvail = this.canBoard(player);
        break;
      }
      case 'evac': {
        // climb out over the map edge, then go offstage
        this.pos.y += 7.5 * dt;
        this.pos.x += Math.sin(this.yaw) * 20 * dt;
        this.pos.z += Math.cos(this.yaw) * 20 * dt;
        if (this._t > 9) { this.mode = 'offstage'; this.obj.visible = false; }
        break;
      }
      case 'strafe': {
        // dive toward the player, fire one rocket near-miss, climb away
        this.target.copy(this._strafeTo);
        this._flyToward(dt, 1.25);
        if (this._t > 1.4 && !this._strafeFired) {
          this._strafeFired = true;
          const px = player.x + (Math.random() - 0.5) * 9;
          const pz = player.z + (Math.random() - 0.5) * 9;
          this._fireRocket(px, pz);
        }
        if (this._t > 2.6) {
          // bank off and climb
          this.pos.y += 10 * dt;
          this.speed = 26;
          if (this._t > 5.5) {
            this._strafeFired = false;
            if (this._strafeN >= 2) {
              // escort drives it off after two passes
              this._strafeN = 0;
              this._unpaintHostile();
              this.mode = 'patrol';
              g.hud?.notify?.('HOSTILE AIR SCRAMMED — ESCORT ON STATION');
            } else {
              this.mode = 'patrol';
              this.li = 0;
            }
          }
        }
        break;
      }
      case 'offstage':
        this.pos.y = 40;
        break;
    }

    // player boarded? carry the evac (main loop calls evacUpdate instead)
    if (g.mode !== 'heli') this._writeTransform(dt, player, dist);
    this._tickRockets(dt);
  }

  /** cinematic evac when the player is aboard: camera rides the bird */
  evacUpdate(dt, camera) {
    if (!this.ready) return;
    this._t += dt;
    this.pos.y += 8.5 * dt;
    this.pos.x += Math.sin(this.yaw) * 22 * dt;
    this.pos.z += Math.cos(this.yaw) * 22 * dt;
    // camera chase behind and above
    const back = this._v.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(16);
    camera.position.lerp(this._v2.set(this.pos.x + back.x, this.pos.y + 4.5, this.pos.z + back.z),
      1 - Math.exp(-4 * dt));
    camera.lookAt(this.pos.x, this.pos.y - 1, this.pos.z);
    this._writeTransform(dt, this.pos, 0);
    if (this.game.missions?.cur?.type === 'board') this.game.missions._boardProgress(dt);
  }

  _writeTransform(dt, player, dist) {
    this.obj.position.copy(this.pos);
    this.obj.rotation.y = this.yaw;
    // bank into turns + hover bob
    this.obj.rotation.z = Math.sin(this._t * 0.7) * 0.02;
    // rotors
    if (this.mainRotor) this.mainRotor.rotation.y += (9 + this.speed * 0.6) * dt;
    if (this.tailRotor) this.tailRotor.rotation.x += (26 + this.speed) * dt;
    // blob shadow
    if (this.shadow) {
      this.shadow.position.x = this.pos.x;
      this.shadow.position.z = this.pos.z;
      const k = Math.max(0, 1 - this.pos.y / 34);
      this.shadow.scale.setScalar(0.4 + k * 0.8);
      this.shadow.material.opacity = 0.05 + k * 0.26;
      this.shadow.visible = this.obj.visible && this.pos.y < 34;
    }
    // engine audio follows distance
    this.audio.rotorSpeed?.(
      Math.min(1, 0.35 + this.speed / 26),
      this._hostilePaint || this.mode === 'hover' || this.mode === 'evac' || this.mode === 'strafe'
        ? Math.min(dist, 70) : dist);
  }

  dispose() {
    if (this.obj) this.scene.remove(this.obj);
    if (this.shadow) this.scene.remove(this.shadow);
    this.audio.rotorStop?.();
  }
}
