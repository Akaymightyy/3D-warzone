/**
 * Zombie AI system — pooled walkers with real GLB animations.
 *
 * Variants:
 *  A) zombie_a.glb   rigged, 10 clips (Idle/Walk/Run/Attack/FallingBack/Forward)
 *  B) zombie_b.glb   rigged, 1 walk clip — procedural attack + death
 *  C) zombie_c.glb   rigged, 1 walk clip, untextured — sickly green tint
 *  D) zombie_hunter.glb static crawler — sleeps until the player is close,
 *                    then crawls fast and lunges (procedural)
 *  X) super_human.glb static slab of muscle, lazy-loaded — rare BRUTE:
 *                    fast, tough, hits like a truck (procedural stride + lunge)
 *
 * Mobile: no real-time shadows on zombies, distance-based AI/update LOD,
 * fixed pool recycled forever (no allocations after boot).
 */
import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CONFIG } from '../config.js';
import { isWalkable, resolveRect } from '../world/nav.js';
import { steerAround } from '../world/collide.js';
import { groundAt, gateCheck, nearestStair } from '../world/heights.js';
import { ActorAnim } from './actoranim.js';
import { panTo } from './soldiers.js';

const STATE = { WANDER: 0, CHASE: 1, ATTACK: 2, DEAD: 3 };

export class ZombieManager {
  /**
   * @param ctx { scene, quality, audio, game }
   * @param loader shared GLTFLoader (with meshopt decoder)
   * @param onProgress (0..1, msg)
   */
  constructor(ctx, loader, onProgress) {
    this.scene = ctx.scene;
    this.quality = ctx.quality;
    this.audio = ctx.audio;
    this.game = ctx.game;
    this.loader = loader;
    this.onProgress = onProgress;

    this.zombies = [];
    this.targets = [];          // HOST: remote players as zombie targets (net snapshot)
    this.wavesEnabled = true;   // campaign missions freeze the street waves
    this.hpMult = 1;            // admin config/game.zombieHpMult (item 10)
    this.spawnIdx = 0;
    this.spawnTimer = 0.5;      // first zombie arrives almost immediately
    this._resetWaves();
    this.time = 0;
    this._puffPool = [];

    // scratch
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
  }

  async load() {
    const files = ['zombie_a.glb', 'zombie_b.glb', 'zombie_c.glb', 'zombie_hunter.glb',
      'male-nurse.glb', 'female-doctor-with-tablet.glb'];
    const raw = {};
    let done = 0;
    await Promise.all(files.map((f) => new Promise((res, rej) => {
      this.loader.load(`/models/${f}`, (g) => {
        raw[f] = g; done++;
        this.onProgress && this.onProgress(done / files.length, 'raising the dead...');
        res();
      }, undefined, rej);
    })));
    this.raw = raw;
    this._buildPool();
  }

  /** background fetch of the brute (10 MB): never blocks the boot screen.
    * Two pooled slots: the rare street BRUTE (X0) + the wave-5 BRUTE ALPHA
    * boss (XB, cloned sculpt, bigger). */
  loadSuper() {
    if (this._superLoading || this.raw['super_human.glb']) return;
    this._superLoading = true;
    this.loader.load('/models/super_human.glb', (g) => {
      this.raw['super_human.glb'] = g;
      this.zombies.push(this._makeSuper());
      this.zombies.push(this._makeSuper(true));
      this._superLoading = false;
    }, undefined, () => { this._superLoading = false; });
  }

  /* ------------------------------------------------------------ build */
  /**
   * Sketchfab FBX clips often animate bones in raw authoring units while
   * the bind skeleton sits inside scaled container nodes — playing them
   * raw turns zombies into 40 m giants. Normalize every position track by
   * the pelvis bone's bind-to-clip ratio so animation lands in bind space.
   */
  _normalizeClips(file, srcScene) {
    const clips = this.raw[file].animations || [];
    if (!clips.length) return clips;
    let bindY = 0;
    srcScene.traverse((o) => {
      if (!bindY && o.isBone && /pelvis|hips|rootjoint/i.test(o.name)) {
        bindY = Math.abs(o.position.y);
      }
    });
    return clips.map((clip) => {
      let ratio = 1;
      if (bindY > 1e-6) {
        const t = clip.tracks.find((tr) =>
          /pelvis|hips|rootjoint/i.test(tr.name) && tr.name.endsWith('.position'));
        if (t) {
          let maxY = 0;
          for (let i = 1; i < t.values.length; i += 3) {
            maxY = Math.max(maxY, Math.abs(t.values[i]));
          }
          if (maxY > 1e-6) ratio = bindY / maxY;
        }
      }
      if (Math.abs(ratio - 1) < 0.01) return clip;
      const c = clip.clone();
      for (const tr of c.tracks) {
        if (tr.name.endsWith('.position')) {
          for (let i = 0; i < tr.values.length; i++) tr.values[i] *= ratio;
        }
      }
      return c;
    });
  }

  _fixVariantD(mat) {           // static hunter: kill the mirror-metal look
    mat.metalness = 0.35; mat.roughness = 0.85;
    if (mat.color) mat.color.multiplyScalar(0.5);
  }
  _tintC(mat) {                 // untextured walker: sickly rotten green
    mat.color.setRGB(0.42, 0.5, 0.36).multiplyScalar(0.85);
    mat.roughness = 0.95;
  }

  _buildPool() {
    // zones can raise the horde cap per quality tier (capOverride wins)
    const cap = CONFIG.zombies.capOverride?.[this.quality.current ?? 1]
      ?? CONFIG.zombies.cap[this.quality.current ?? 1];
    const pts = CONFIG.zombies.spawnPoints;
    this.cap = cap;

    for (let i = 0; i < cap; i++) {
      const variant = i % 10 < 5 ? 'A' : (i % 10 < 8 ? 'B' : 'C');   // 50/30/20 mix
      if (i % 10 === 9) { /* hunter handled below */ }
      const z = this._makeZombie(variant, i);
      this.zombies.push(z);
    }
    // one blind hunter sleeper (static mesh, procedural lunge)
    const hunter = this._makeHunter();
    this.zombies.push(hunter);

    // spawn points carry an optional foot height: [x, z] or [x, z, y]
    this.spawnPoints = pts.map((p) => new THREE.Vector3(p[0], p[2] || 0, p[1]));
    // item 6: optional per-point spawn tables — { point: [x,z], weight, trigger, y }
    this.spawnTables = (CONFIG.zombies.spawnTables || []).map((t) => ({
      point: new THREE.Vector3(t.point[0], t.y || 0, t.point[1]),
      weight: t.weight || 1,
      trigger: t.trigger || 999,
      minDist: t.minDist
    }));
  }

  _makeZombie(variant, idx) {
    const file = variant === 'A' ? 'zombie_a.glb' : variant === 'B' ? 'zombie_b.glb' : 'zombie_c.glb';
    const src = this.raw[file].scene;
    const obj = skeletonClone(src);

    // normalize to ~1.75 m using the BIND SKELETON height (see helper)
    this._normalizeToHeight(obj);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;

    obj.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = false; n.receiveShadow = false;
        n.frustumCulled = false;               // skinned bounds are unreliable
        if (n.material) {
          n.material = n.material.clone();
          if (variant === 'C' && n.material.color) this._tintC(n.material);
          if (variant === 'A' && n.material.color) n.material.color.multiplyScalar(0.92);
        }
      }
    });

    const holder = new THREE.Group();          // yaw/position drives this
    holder.add(obj);
    holder.visible = false;
    this.scene.add(holder);

    // animations (unit-normalized against the bind skeleton)
    let mixer = null, act = {};
    const clips = this._normalizeClips(file, this.raw[file].scene);
    // zombie_b's position/scale keys are in the wrong units and crush the
    // body, so it animates from joint rotations only
    if (variant === 'B') {
      clips.forEach((c, i) => {
        clips[i] = new THREE.AnimationClip(c.name, c.duration,
          c.tracks.filter((t) => t.name.endsWith('.quaternion')));
      });
    }
    const pick = (re) => clips.find((c) => re.test(c.name));
    if (clips.length) {
      mixer = new THREE.AnimationMixer(obj);
      const bind = (key, re, loop = THREE.LoopRepeat) => {
        const c = pick(re);
        if (!c) return null;
        const a = mixer.clipAction(c);
        a.loop = loop;
        a.enabled = true;
        act[key] = a;
        return a;
      };
      bind('idle', /idle/i);
      bind('walk', /walk.*inplace|walk1_inplace/i);
      bind('run', /run.*inplace/i);
      bind('attack', /attack/i, THREE.LoopOnce);
      bind('dieBack', /fallingback/i, THREE.LoopOnce);
      bind('dieFwd', /fallingforward/i, THREE.LoopOnce);
      if (!act.walk) bind('walk', /walk/i);
      if (!act.run) bind('run', /walk/i);
      // some models ship one clip with an unrelated name: use it to walk
      if (!act.walk) { bind('walk', /./); act.run = act.walk; }
    }

    // looping walks must end where they start; some clips travel forward
    // and then snap back, so take the steady travel out of them
    for (const a of new Set([act.walk, act.run])) {
      if (!a) continue;
      for (const tr of a.getClip().tracks) {
        const n = tr.times.length;
        if (!tr.name.endsWith('.position') || n < 2) continue;
        const t0 = tr.times[0], span = tr.times[n - 1] - t0;
        for (let c = 0; c < 3; c++) {
          const drift = tr.values[(n - 1) * 3 + c] - tr.values[c];
          for (let i = 0; i < n; i++) tr.values[i * 3 + c] -= drift * (tr.times[i] - t0) / span;
        }
      }
    }

    if (mixer && act.walk) this._ground(variant, holder, obj, mixer, act.walk);

    const z = {
      variant, holder, obj, mixer, act,
      netid: variant + idx,
      state: STATE.DEAD, hp: 0, maxHp: 0,
      speed: 2.2, yaw: 0, targetYaw: 0,
      pos: new THREE.Vector3(), waypoint: new THREE.Vector3(),
      attackCd: 0, staggerT: 0, deadT: 0, aiT: 0,
      lungeT: -1, homeY: 0, active: false,
      footY: 0, vy: 0, _stair: null,   // vertical world state
      anim: null, _useBaked: false
    };

    // baked animation state machine (z_idle/walk/run/claw/swipe/bite/hit/
    // hithead/knock/die/getup retargeted onto this rig). Once it loads it
    // REPLACES the GLB-clip mixer; the GLB clips stay as fallback so nothing
    // breaks if the JSON fetch fails.
    if (variant === 'A' || variant === 'B' || variant === 'C') {
      const anim = new ActorAnim(obj, `zombie_${variant.toLowerCase()}`, 'z');
      anim.ready.then((a) => {
        if (a && a.ok && z.mixer) {
          z.mixer.stopAllAction();
          z._useBaked = true;
        }
      });
      z.anim = anim;
    }
    return z;
  }

  /**
   * Normalize a skinned model to ~1.75 m using the BIND SKELETON height.
   * Skinned-mesh bounding boxes pre-skin and lie about true size, and
   * animation TRS follows the bone hierarchy — so the skeleton is truth.
   */
  _normalizeToHeight(obj) {
    let bindHeight = 0;
    const _wp = new THREE.Vector3();
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      if (o.isBone) {
        o.getWorldPosition(_wp);
        bindHeight = Math.max(bindHeight, _wp.y);
      }
    });
    if (bindHeight > 0.01) {
      obj.scale.setScalar(1.75 / bindHeight);
    } else {
      const box = new THREE.Box3().setFromObject(obj);
      const dims = new THREE.Vector3(); box.getSize(dims);
      obj.scale.setScalar(1.75 / Math.max(dims.x, dims.y, dims.z));
    }
  }

  /**
   * Campaign survivor NPC: the zombie_b rig cloned and recolored to a
   * healthy palette, driven by its walk clip. Returns { holder, mixer }
   * or null when the assets are not loaded yet.
   */
  buildSurvivorNpc() {
    const src = this.raw['zombie_b.glb'];
    if (!src) return null;
    const obj = skeletonClone(src.scene);
    this._normalizeToHeight(obj);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;
    obj.traverse((n) => {
      if (n.isMesh && n.material) {
        n.material = n.material.clone();
        if (n.material.color) n.material.color.setHex(0xc9a189);   // warm, healthy skin
        n.castShadow = true; n.receiveShadow = false; n.frustumCulled = false;
      }
    });
    const holder = new THREE.Group();
    holder.add(obj);

    // walk clip (B variant: quaternion tracks only, drift removed)
    let mixer = null;
    const clips = this._normalizeClips('zombie_b.glb', src.scene).map((c) =>
      new THREE.AnimationClip(c.name, c.duration,
        c.tracks.filter((t) => t.name.endsWith('.quaternion'))));
    if (clips.length) {
      mixer = new THREE.AnimationMixer(obj);
      const walk = mixer.clipAction(clips[0]);
      walk.loop = THREE.LoopRepeat; walk.enabled = true;
      for (const tr of walk.getClip().tracks) {
        const n = tr.times.length;
        if (!tr.name.endsWith('.position') || n < 2) continue;
        const t0 = tr.times[0], span = tr.times[n - 1] - t0;
        for (let c = 0; c < 3; c++) {
          const drift = tr.values[(n - 1) * 3 + c] - tr.values[c];
          for (let i = 0; i < n; i++) tr.values[i * 3 + c] -= drift * (tr.times[i] - t0) / span;
        }
      }
      this._ground('B', holder, obj, mixer, walk);   // shares the zombie-B lift cache
      walk.reset().play();
    }

    // green head marker so the survivor reads at distance in a crowd
    const mark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14),
      new THREE.MeshBasicMaterial({ color: 0x59c46a, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    mark.position.y = 2.05;
    holder.add(mark);
    holder.visible = false;
    this.scene.add(holder);
    return { holder, mixer };
  }

  /** steady a looping clip: take the net travel out of position tracks */
  _deDrift(action) {
    for (const tr of action.getClip().tracks) {
      const n = tr.times.length;
      if (!tr.name.endsWith('.position') || n < 2) continue;
      const t0 = tr.times[0], span = tr.times[n - 1] - t0;
      for (let c = 0; c < 3; c++) {
        const drift = tr.values[(n - 1) * 3 + c] - tr.values[c];
        for (let i = 0; i < n; i++) tr.values[i * 3 + c] -= drift * (tr.times[i] - t0) / span;
      }
    }
  }

  /**
   * Put the feet on the road using the animated vertices (the bind pose can
   * differ from the walk clip). Measured once per variant, then reused.
   */
  _ground(variant, holder, obj, mixer, walk) {
    this._lift ??= {};
    if (this._lift[variant] === undefined) {
      const v = new THREE.Vector3();
      const frames = 8;
      let sum = 0;
      walk.reset().play();
      for (let f = 0; f < frames; f++) {
        mixer.setTime(walk.getClip().duration * f / frames);
        holder.updateMatrixWorld(true);
        let low = Infinity;
        obj.traverse((o) => {
          if (!o.isMesh) return;
          const n = o.geometry.attributes.position.count;
          for (let i = 0; i < n; i += 3) {
            o.getVertexPosition(i, v);
            low = Math.min(low, o.localToWorld(v).y);
          }
        });
        sum += low;
      }
      mixer.stopAllAction();
      mixer.setTime(0);
      this._lift[variant] = -sum / frames;
    }
    obj.position.y += this._lift[variant];
  }

  /**
   * BRUTE (variant X): the super_human sculpt, no skeleton — normalized to
   * 2.15 m and animated procedurally (stride bob + lean, lunge, fall).
   * stats land in spawnSuperAt: ~3.5x HP, fast, hits like a truck.
   */
  _makeSuper(boss = false) {
    const src = this.raw['super_human.glb'].scene;
    const obj = boss ? src.clone(true) : src;
    // the clone inherits src's baked normalization (scale + lifted position);
    // reset both so the box math below normalizes from the raw model state
    // (otherwise the boss spawns ~130 m in the sky)
    obj.position.set(0, 0, 0);
    obj.scale.setScalar(1);
    const box = new THREE.Box3().setFromObject(obj);
    const dims = new THREE.Vector3(); box.getSize(dims);
    obj.scale.setScalar((boss ? 2.75 : 2.15) / dims.y);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;
    obj.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = false; n.receiveShadow = false; n.frustumCulled = false;
        if (n.material) {
          n.material = n.material.clone();
          if (n.material.color) n.material.color.setRGB(...(boss ? [0.78, 0.3, 0.28] : [0.72, 0.44, 0.4]));   // infected flush
          if (n.material.roughness !== undefined) n.material.roughness = 0.92;
          if (n.material.metalness !== undefined) n.material.metalness = 0.08;
        }
      }
    });
    const holder = new THREE.Group();
    holder.add(obj);
    // red marker: players must spot the brute in a crowd
    const mark = new THREE.Mesh(
      new THREE.OctahedronGeometry(boss ? 0.3 : 0.2),
      new THREE.MeshBasicMaterial({ color: 0xe0402a, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    mark.position.y = boss ? 3.4 : 2.6;
    holder.add(mark);
    holder.visible = false;
    this.scene.add(holder);
    return {
      variant: 'X', boss, netid: boss ? 'XB' : 'X0', holder, obj, mixer: null, act: {},
      state: STATE.DEAD, hp: 0, maxHp: 0, speed: 4.5, yaw: 0, targetYaw: 0,
      pos: new THREE.Vector3(), waypoint: new THREE.Vector3(),
      attackCd: 0, staggerT: 0, deadT: 0, aiT: 0, lungeT: -1, homeY: 0, active: false,
      footY: 0, vy: 0, _stair: null
    };
  }

  get superReady() { return this.zombies.some((z) => z.variant === 'X'); }

  /**
   * Campaign / wave spawn of the BRUTE at an exact spot.
   * Regular: ~3.5x HP, 4.5 m/s chase, 1.7x damage.
   * Boss (opts.boss): ~13x HP, 3.7 m/s, 2.2x damage — BRUTE ALPHA.
   * Returns the zombie or null.
   */
  spawnSuperAt(x, zc, opts = {}) {
    const boss = !!opts.boss;
    const z = this.zombies.find((q) => q.variant === 'X' && q.boss === boss && !q.active);
    if (!z) return null;
    const fy = opts.y || 0;
    z.pos.set(x, fy + 1.0, zc);
    z.footY = fy;
    z.hp = z.maxHp = CONFIG.zombies.hp * (boss ? 13 : 3.5) * this.hpMult;
    z.speed = boss ? 3.7 : 4.5;
    z.state = opts.state ?? 1;
    z.active = true;
    z.deadT = 0; z.staggerT = 0; z.attackCd = 0.6; z.lungeT = -1;
    z.holder.visible = true;
    z.holder.position.set(x, fy, zc);
    z.holder.rotation.set(0, Math.random() * Math.PI * 2, 0);
    z.yaw = z.targetYaw = z.holder.rotation.y;
    if (z.anim) z.anim.reset();
    return z;
  }

  /** Boss wave (every 5th): the BRUTE ALPHA enters far from the player. */
  _spawnBoss() {
    const pp = this.game.playerPos;
    const pts = this.spawnPoints.filter((p) =>
      Math.hypot(p.x - pp.x, p.z - pp.z) > 30 && isWalkable(p.x, p.z));
    const pool = pts.length ? pts : this.spawnPoints;
    const p = pool[Math.floor(Math.random() * pool.length)];
    const z = this.spawnSuperAt(
      p.x + (Math.random() - 0.5) * 4, p.z + (Math.random() - 0.5) * 4,
      { boss: true, state: 1 });
    if (z) {
      this.audio.bossRoar();
      this.game.onBoss?.();
    }
  }

  _makeHunter() {
    const src = this.raw['zombie_hunter.glb'].scene;
    const obj = src;
    const box = new THREE.Box3().setFromObject(obj);
    const dims = new THREE.Vector3(); box.getSize(dims);
    const s = 1.9 / Math.max(dims.x, dims.y, dims.z);  // crawler: longest axis = length
    obj.scale.setScalar(s);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;

    obj.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = false; n.receiveShadow = false;
        if (n.material) { n.material = n.material.clone(); this._fixVariantD(n.material); }
      }
    });
    const holder = new THREE.Group();
    holder.add(obj);
    holder.visible = false;
    this.scene.add(holder);

    return {
      variant: 'D', netid: 'D0', holder, obj, mixer: null, act: {},
      state: STATE.DEAD, hp: 0, maxHp: 0, speed: 1.4, yaw: 0, targetYaw: 0,
      pos: new THREE.Vector3(), waypoint: new THREE.Vector3(),
      attackCd: 0, staggerT: 0, deadT: 0, aiT: 0, lungeT: -1, homeY: 0, active: false,
      footY: 0, vy: 0, _stair: null
    };
  }

  /* ------------------------------------------------------------ spawn */
  _spawnOne(now) {
    const z = this.zombies.find((x) => !x.active && x.variant !== 'X');
    if (!z) return false;

    // random point that is far from the nearest player and clear of obstacles,
    // the truck and other zombies. None free: try again shortly.
    const pp = this._spawnCenter();
    const truck = this.game.truckCollider;   // {x, z, r} or null (kept for compat)
    // every drivable blocks spawns: truck + both HMMWVs
    const vcols = this.game.vehColliders?.length
      ? this.game.vehColliders : (truck ? [truck] : []);
    const clear = (x, z, minDist = 24, fy = 0) => {
      if (Math.hypot(x - pp.x, z - pp.z) < minDist) return false;
      for (const vc of vcols) {
        if (Math.hypot(x - vc.x, z - vc.z) < vc.r + 2) return false;
      }
      for (const o of this.game.obstacles) {
        if (o.rect) {
          if (o.truckOnly) continue;
          // y-ranged rects only reject spawns on their own floor
          if (o.y0 !== undefined && !(fy < o.y1 && fy + 1.7 > o.y0)) continue;
          if (x > o.rect[0] - 0.6 && x < o.rect[2] + 0.6 &&
              z > o.rect[1] - 0.6 && z < o.rect[3] + 0.6) return false;
          continue;
        }
        if (o.skip) continue;
        if (Math.hypot(x - o.x, z - o.z) < o.r + 0.6) return false;
      }
      return !this.zombies.some((o) => o.active && Math.hypot(x - o.pos.x, z - o.pos.z) < 2.5
        && Math.abs((o.footY || 0) - fy) < 2);
    };
    let spot = null;
    // item 6: spawn tables — points can carry a weight + max player
    // distance + foot height (interior/upper-floor points fire only when
    // the player is close enough to matter). Fallback: any clear point.
    const tables = this.spawnTables;
    for (let k = 0; k < 30 && !spot; k++) {
      let p;
      let pMin = 24;
      if (tables && Math.random() < 0.62) {
        // weighted pick: interior/ambush points stay dormant until the
        // player is within their trigger range, then spawn even close
        // (behind walls / inside rooms) with their own minDist
        const near = tables.filter((t) => Math.hypot(t.point.x - pp.x, t.point.z - pp.z) < (t.trigger || 999));
        const pool = near.length ? near : tables;
        const total = pool.reduce((s, t) => s + (t.weight || 1), 0);
        let r = Math.random() * total;
        const t = pool.find((t) => (r -= t.weight || 1) <= 0);
        p = t?.point || this.spawnPoints[0];
        pMin = t?.minDist ?? 24;
      } else {
        p = this.spawnPoints[Math.floor(Math.random() * this.spawnPoints.length)];
      }
      const x = p.x + (Math.random() - 0.5) * 4;
      const z = p.z + (Math.random() - 0.5) * 4;
      const fy = p.y || 0;
      if (isWalkable(x, z) && clear(x, z, pMin, fy)) spot = { x, z, fy };
    }
    if (!spot) return false;

    // wave 3+: the BRUTE muscles in on a regular spawn slot (rare)
    if (this.supersLeft > 0 && this.superReady
        && !this.zombies.some((x) => x.variant === 'X' && x.active)
        && Math.random() < 0.22) {
      const s = this.spawnSuperAt(spot.x, spot.z, { y: spot.fy });
      if (s) { this.supersLeft--; this.game.onSuper?.(); return true; }
    }

    z.pos.set(spot.x, spot.fy + 1.0, spot.z);
    z.footY = spot.fy;
    z.vy = 0;
    // wave scaling + special types: runners (fast, frail), tanks (big, slow, tough)
    const w = Math.max(1, this.wave);
    let hpm = 1 + 0.07 * (w - 1), spm = Math.min(1.35, 1 + 0.03 * (w - 1)), sc = 1;
    if (w % 3 === 0 && this.tanksLeft > 0) { this.tanksLeft--; hpm *= 3; spm *= 0.7; sc = 1.25; }
    else if (w >= 2 && Math.random() < Math.min(0.35, 0.1 + 0.05 * w)) { hpm *= 0.6; spm *= 1.45; }
    z.hp = z.maxHp = CONFIG.zombies.hp * (0.85 + Math.random() * 0.4) * hpm * this.hpMult;
    z.speed = (CONFIG.zombies.chaseMin + Math.random() * (CONFIG.zombies.chaseMax - CONFIG.zombies.chaseMin)) * spm;
    z.holder.scale.setScalar(sc);
    z.state = (w >= 3 && Math.random() < 0.5) ? STATE.CHASE : STATE.WANDER;
    z.active = true;
    z.deadT = 0; z.staggerT = 0; z.attackCd = 0; z.lungeT = -1;
    z.holder.visible = true;
    z.holder.position.set(spot.x, spot.fy, spot.z);
    z.holder.rotation.set(0, Math.random() * Math.PI * 2, 0);
    z.yaw = z.targetYaw = z.holder.rotation.y;

    if (z.anim) z.anim.reset();
    if (z.mixer) {
      for (const k in z.act) z.act[k].stop();
      z.act.walk?.reset().fadeIn(0.25).play();
      z._cur = z.act.walk;
    }
    return true;
  }

  /* ------------------------------------------------------------ waves */
  _resetWaves() {
    this.wave = 0; this.wState = 'rest'; this.restT = 3;
    this.toSpawn = 0; this.tanksLeft = 0; this.supersLeft = 0; this._lastLeft = -1; this._dragonDone = {};
  }

  _startWave() {
    if (this.wave % 10 >= 7) this.game.dragon?.ensureLoaded?.();   // fetch the boss a couple of waves early
    this.wave++;
    this.game.onHostWave?.(this.wave);   // co-op: host pushes the wave to the room
    const w = this.wave;
    const cfg = CONFIG.zombies;
    // zones scale the horde up (waveScale) and throw MASSIVE HORDES
    // every N waves — the whole map closes in from every direction
    // new zones are brutal, but not on wave 1: the zone multiplier ramps in over the first 6 waves
    const ramp = Math.min(1, (w - 1) / 6);
    const scale = 1 + ((cfg.waveScale || 1) - 1) * ramp;
    this.toSpawn = Math.round((5 + 2.4 * w) * scale);
    // ...and fewer zombies on the field at once in the early waves (full cap from wave 5)
    this.liveCap = Math.max(5, Math.round(this.cap * Math.min(1, 0.4 + 0.12 * w)));
    this.tanksLeft = w % 4 === 0 ? 1 + Math.floor(w / 8) : 0;
    this.supersLeft = w >= 4 ? (w >= 7 ? 2 : 1) : 0;   // brutes join from wave 4
    this._horde = !!(cfg.horde && w >= 4 && w % cfg.horde.every === 0);
    if (this._horde) {
      this.toSpawn += cfg.horde.size || 10;
      this.game.onWave?.({ type: 'horde', wave: w, total: this.toSpawn });
    }
    if (w % 5 === 0 && this.superReady) this._spawnBoss();   // boss wave
    this.wState = 'run';
    this.spawnTimer = 0.3;
    this.game.onWave?.({ type: 'start', wave: w, total: this.toSpawn, tanks: this.tanksLeft });
  }

  /** every 10th wave ends with the BLACK DRAGON (solo / co-op host only; needs its model loaded) */
  _dragonDue() {
    const d = this.game.dragon;
    return !!(d && !d.failed && !d.alive && this.wave % 10 === 0 && !window.__online?.active?.() && !this.remote && !this._dragonDone[this.wave]);
  }

  _endWave() {
    this.wState = 'rest';
    this.restT = 12;      // longer breather between waves
    this.game.onWave?.({ type: 'clear', wave: this.wave });
  }

  /** fresh run: clear the street and restart the spawner */
  reset() {
    for (const z of this.zombies) { z.state = STATE.DEAD; this._recycle(z); }
    this.spawnTimer = 0.5;
    this.spawnIdx = 0;
    this._resetWaves();
    this.game.onBossHp?.(null);   // any boss dies with the run
  }

  /** gunfire alerts nearby zombies */
  alert(pos) {
    for (const z of this.zombies) {
      if (!z.active || z.state === STATE.DEAD) continue;
      if (z.pos.distanceTo(pos) < CONFIG.zombies.hearingRange) {
        if (z.state === STATE.WANDER) z.state = STATE.CHASE;
      }
    }
  }

  /* ------------------------------------------ networked co-op (item 11) */
  /** Remote mode: the room host runs the simulation, clients render only. */
  /** Admin multiplier (config/game.zombieHpMult, clamped 0.5-3). */
  setHpMult(m) { this.hpMult = Math.min(3, Math.max(0.5, +m || 1)); }

  /** Client-side optimistic hit FX: blood puff at the impact point before
   *  the host confirms damage (mirrored hp gets reconciled by the stream). */
  fxHit(p) { this._blood(p); }

  setRemote(on) {
    this.remote = !!on;
    if (on) { this.wavesEnabled = false; this.wState = 'rest'; this.restT = 1e9; }
    else { this.wavesEnabled = true; this.restT = 3; }   // back to solo / new host: waves resume
  }

  /** HOST: compact per-zombie states for the net stream (relayed at 8 Hz). */
  netSnapshot(max = 64) {
    const NAMES = ['wander', 'chase', 'attack', 'dead'];
    const out = [];
    for (const z of this.zombies) {
      if (!z.active || !z.netid || z.variant === 'NPC') continue;
      if (z.state === STATE.DEAD) continue;
      out.push({
        id: z.netid, x: +z.pos.x.toFixed(1), z: +z.pos.z.toFixed(1),
        yaw: +z.yaw.toFixed(1), fy: +(z.footY || 0).toFixed(1),
        state: NAMES[z.state] || 'walk',
        hp: Math.max(0, Math.min(100, Math.round((z.hp / z.maxHp) * 100)))
      });
      if (out.length >= max) break;
    }
    return out;
  }

  /** CLIENT: apply a host snapshot (positions, states, hp; kills via _kill). */
  applyNet(map) {
    if (!map) return;
    const seen = new Set();
    for (const [id, s] of Object.entries(map)) {
      const z = this.zombies.find((q) => q.netid === id);
      if (!z || !z.netid || z.variant === 'NPC') continue;
      seen.add(id);
      if (s.hp <= 0) {                     // host-authoritative kill
        if (z.state !== STATE.DEAD) { z.hp = 0; this._kill(z); }
        if (z.boss) this.game.onBossHp?.(null);
        continue;
      }
      z.pos.set(s.x, (s.fy || 0) + 1.0, s.z);
      z.footY = s.fy || 0;
      z.yaw = z.targetYaw = s.yaw;
      z.hp = (s.hp / 100) * z.maxHp;
      if (z.boss) this.game.onBossHp?.(z);   // client boss bar from the stream
      z.state = s.state === 'attack' ? STATE.ATTACK : s.state === 'chase' ? STATE.CHASE : STATE.WANDER;
      z.active = true;                     // host says it exists — render it
      z.holder.visible = true;
      z.holder.position.set(s.x, z.footY, s.z);
      z.holder.rotation.y = s.yaw;
    }
    // host pruned them — retire local strays so nothing lingers
    for (const z of this.zombies) {
      if (z.active && z.netid && z.variant !== 'NPC' && !seen.has(z.netid)
        && z.state !== STATE.DEAD) {
        z.active = false;
        z.holder.visible = false;
      }
    }
  }

  /** Remote visual tick: keep death anims + playback moving between snapshots.
    * Same distance LOD as the host loop: far mirrors animate at 8 Hz. */
  _remoteTick(dt) {
    const pp = this.game.playerPos;
    for (const z of this.zombies) {
      if (!z.active) continue;
      if (z.state === STATE.DEAD) this._updateDead(z, dt);
      else if (z.pos.distanceTo(pp) > 42) this._animOnly(z, dt);
      else this._tickAnim(z, dt);
    }
  }

  /** apply damage; returns true if this hit killed the zombie.
   *  credit=false for host-resolved REMOTE shots (no local kill credit). */
  damage(z, amount, hitPoint, credit = true) {
    if (!z.active || z.state === STATE.DEAD) return false;
    z.hp -= amount;
    z.staggerT = 0.22;
    this._blood(hitPoint);
    if (z.boss) this.game.onBossHp?.(z);   // boss health bar tracks live damage

    if (z.state === STATE.WANDER) z.state = STATE.CHASE;   // shots attract

    // baked hit reactions: light hits flinch, heavy hits knock the feet away
    if (z._useBaked && z.anim && !z.anim.busy) {
      const heavy = amount >= z.maxHp * 0.35 && !z.boss;
      if (heavy) {
        z.staggerT = 2.1;                  // knock 0.83 s + get up 1.5 s
        z.anim.hurt(true);
      } else {
        z.anim.hurt(false);
      }
    }

    if (z.hp <= 0) { this._kill(z, hitPoint, credit); return true; }

    // hurt vocal
    if (Math.random() < 0.5) this.audio.zombieGroan(0.4, 1.3);
    return false;
  }

  _kill(z, hitPoint, credit = true) {
    z.state = STATE.DEAD;
    z.deadT = 0;
    if (credit !== false) this.game.onZombieKilled(z);
    if (z.boss) {
      this.game.supplies?.earn(250);        // boss bounty
      this.game.onBossHp?.(null);
      this.game.onBossDown?.();
      this.audio.bossRoar();
    }
    this.audio.zombieDeath();

    if (z._useBaked && z.anim) {
      z.anim.die();                       // baked death: fall + clamp, pose stays
      return;
    }
    if (z.mixer && z.act.dieBack) {
      // fall away from the player
      const dir = this._v1.subVectors(z.pos, this.game.playerPos);
      const back = dir.dot(this._forwardOf(z)) < 0;
      const a = (back ? z.act.dieBack : z.act.dieFwd) || z.act.dieBack;
      for (const k in z.act) if (z.act[k] !== a) z.act[k].stop();
      a.reset().setLoop(THREE.LoopOnce, 0).clampWhenFinished = true;
      a.timeScale = 1.15;
      a.play();
    } else {
      z.dieDir = (Math.random() < 0.5 ? 1 : -1);           // procedural fall
    }
  }

  _forwardOf(z) {
    return this._v2.set(Math.sin(z.yaw), 0, Math.cos(z.yaw));
  }

  _blood(p) {
    let s = this._puffPool.find((x) => x.life <= 0);
    if (!s) {
      if (this._puffPool.length >= 5) return;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.game.bloodTexture, transparent: true, opacity: 0, depthWrite: false
      }));
      sprite.visible = false;
      this.scene.add(sprite);
      s = { sprite, life: 0 };
      this._puffPool.push(s);
    }
    s.sprite.position.copy(p);
    s.sprite.position.y = Math.max(0.4, p.y);
    s.sprite.scale.set(0.5, 0.5, 1);
    s.sprite.material.opacity = 0.85;
    s.sprite.visible = true;
    s.life = 0.4;
  }

  /**
   * Civilian NPC (campaign survivor/hostage): a real rigged civilian GLB
   * (nurse, doctor) driven by its own Idle / Walk / Run clips. Feet are
   * grounded with the same vertex-scan the zombies use, so they never
   * float or sink mid-stride. Returns { holder, obj, mixer, act } or null.
   */
  buildCivilianNpc(file) {
    const src = this.raw[file];
    if (!src) return null;
    const obj = skeletonClone(src.scene);
    this._normalizeToHeight(obj);
    const box2 = new THREE.Box3().setFromObject(obj);
    obj.position.y -= box2.min.y;
    obj.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = true; n.receiveShadow = false;
        n.frustumCulled = false;              // skinned bounds are unreliable
        if (n.material) n.material = n.material.clone();   // keep the real textures
      }
    });
    const holder = new THREE.Group();
    holder.add(obj);

    // Idle / Walk / Run clips, unit-normalized against the bind skeleton
    const clips = this._normalizeClips(file, src.scene);
    let mixer = null;
    const act = {};
    if (clips.length) {
      mixer = new THREE.AnimationMixer(obj);
      const bind = (key, re) => {
        const c = clips.find((k) => re.test(k.name));
        if (!c) return;
        const a = mixer.clipAction(c);
        a.loop = THREE.LoopRepeat;
        a.enabled = true;
        act[key] = a;
      };
      bind('idle', /idle/i);
      bind('walk', /walk/i);
      bind('run', /run/i);
      if (!act.walk && act.run) act.walk = act.run;
    }
    for (const a of [act.walk, act.run]) if (a) this._deDrift(a);
    if (mixer && act.walk) this._ground('civ-' + file, holder, obj, mixer, act.walk);

    // green head marker keeps the civilian readable in a crowd
    const mark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14),
      new THREE.MeshBasicMaterial({ color: 0x59c46a, transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false }));
    mark.position.y = 2.05;
    holder.add(mark);
    holder.visible = false;
    this.scene.add(holder);
    return { holder, obj, mixer, act };
  }

  /**
   * Campaign spawn: activate a pool zombie at an exact spot (guards, ambushes).
   * opts: { state = STATE.CHASE, hp = null } — returns the zombie or null.
   */
  /** a strike only lands if the zombie is alive, on screen-side of any wall, and nothing solid is between it and its target */
  _reach(z, T) {
    if (!z.active || z.state === STATE.DEAD || z.hp <= 0) return false;
    if (!this.game.canReach) return true;
    return this.game.canReach(z.pos.x, z.footY + 1.2, z.pos.z,
      T ? { x: T.x, y: T.y, z: T.z } : undefined);
  }

  /** nearest living player for a zombie: the local player or a remote teammate */
  _pick(z, playerPos, playerAlive) {
    let best = null, bd = Infinity;
    if (playerAlive && playerPos) {
      best = { uid: null, x: playerPos.x, y: playerPos.y, z: playerPos.z };
      bd = (z.pos.x - playerPos.x) ** 2 + (z.pos.z - playerPos.z) ** 2;
    }
    for (const t of this.targets) {
      if (!t.alive) continue;
      const d = (z.pos.x - t.x) ** 2 + (z.pos.z - t.z) ** 2;
      if (d < bd) { bd = d; best = { uid: t.uid, x: t.x, y: t.y, z: t.z }; }
    }
    return best;
  }

  /** a strike lands: the local player takes it locally, a remote one via the server.
   *  Sprint / slide DODGES: a fast-moving target slips the claw — slides evade
   *  75% of strikes, full sprint 50% (checked at impact time, so running away
   *  from a swing actually makes it miss). */
  _hurt(z, T, dmg) {
    if (!T) return;
    if (!T.uid) {
      const dodge = this.game.dodgeState?.();
      const chance = dodge === 'slide' ? 0.75 : dodge === 'sprint' ? 0.5 : 0;
      if (chance > 0 && Math.random() < chance) { this.game.onDodge?.(z.pos); return; }
      this.game.damagePlayer(dmg, z.pos, 'melee');
    }
    else this.game.zdmgTo?.(T.uid, Math.round(dmg));
  }

  /** HOST: remote players as valid zombie targets (fed from the net snapshot) */
  setTargets(list) {
    this.targets = (list || []).filter((t) => t && Number.isFinite(t.x) && Number.isFinite(t.z))
      .slice(0, 8).map((t) => ({ uid: String(t.uid), x: t.x, y: t.y, z: t.z, alive: t.alive !== false }));
  }

  /** spawn pressure follows players: the local player or a random living remote */
  _spawnCenter() {
    const pool = [];
    const pp = this.game.playerPos;
    if (pp) pool.push(pp);
    for (const t of this.targets) if (t.alive) pool.push(t);
    const p = pool.length ? pool[Math.floor(Math.random() * pool.length)] : pp;
    return { x: p.x, z: p.z };
  }

  spawnAt(x, zc, opts = {}) {
    // free slot first; fall back to a corpse slot still playing its death fade
    // (the BRUTE slot is reserved for spawnSuperAt)
    const z = this.zombies.find((q) => !q.active && q.variant !== 'X')
      || this.zombies.find((q) => q.state === 3 && q.variant !== 'X');
    if (!z) return null;
    const fy = opts.y || 0;
    z.pos.set(x, fy + 1.0, zc);
    z.footY = fy;
    z.vy = 0;
    const hp = opts.hp ?? CONFIG.zombies.hp * 1.1;
    z.hp = z.maxHp = hp;
    z.speed = CONFIG.zombies.chaseMin + Math.random() * (CONFIG.zombies.chaseMax - CONFIG.zombies.chaseMin);
    z.holder.scale.setScalar(1);
    z.state = opts.state ?? 1;
    z.active = true;
    z.deadT = 0; z.staggerT = 0; z.attackCd = 0; z.lungeT = -1;
    z.holder.visible = true;
    z.holder.position.set(x, fy, zc);
    z.holder.rotation.set(0, Math.random() * Math.PI * 2, 0);
    z.yaw = z.targetYaw = z.holder.rotation.y;
    if (z.anim) z.anim.reset();
    return z;
  }

  /* ------------------------------------------------------------ update */
  update(dt, playerPos, playerAlive) {
    this.time += dt;
    const cfg = CONFIG.zombies;

    // remote co-op mode: the room host simulates; we only render + interpolate
    if (this.remote) {
      this._remoteTick(dt);
      return;
    }

    // spawner — keep the streets populated (missions take over)
    const active = this.zombies.reduce((a, z) => a + (z.active && z.state !== STATE.DEAD ? 1 : 0), 0);
    if (!this.wavesEnabled) {
      /* mission mode: no wave machine; placed zombies + AI continue below */
    } else if (this.wState === 'rest') {
      if (playerAlive) { this.restT -= dt; if (this.restT <= 0) this._startWave(); }
    } else if (this.wState === 'dragon') {
      // wave boss fight: the wave only ends once the BLACK DRAGON is down
      const d = this.game.dragon;
      if (!d || d.failed) this._endWave();
      else if (!this._dragonDone[this.wave]) {            // model still downloading: hold the wave open until it is in
        d.ensureLoaded?.();
        if (d.loaded) { this._dragonDone[this.wave] = true; d.spawn(this.wave); }
      } else if (!d.alive) this._endWave();
    } else {
      this.spawnTimer -= dt;
      if (this.toSpawn > 0 && this.spawnTimer <= 0 && active < Math.min(this.cap, this.liveCap || this.cap)) {
        const ok = this._spawnOne(this.time) !== false;
        if (ok) this.toSpawn--;
        // horde waves pour in at double pace
        let gap = Math.max(1.4, cfg.spawnInterval - 0.45 * this.wave);
        if (this._horde) gap *= 0.5;
        this.spawnTimer = ok ? gap * (0.7 + Math.random() * 0.6) : 1;
      }
      if (this.toSpawn === 0 && active === 0) {
        if (this._dragonDue()) { this.wState = 'dragon'; this.game.dragon.ensureLoaded?.(); }
        else this._endWave();
      }
    }
    const left = this.toSpawn + active;
    if (left !== this._lastLeft) {
      this._lastLeft = left;
      this.game.onWaveCount?.(this.wave, left, this.wState);
    }

    // every drivable is a solid body zombies grind against
    const vcols = this.game.vehColliders?.length
      ? this.game.vehColliders : (this.game.truckCollider ? [this.game.truckCollider] : []);

    for (const z of this.zombies) {
      if (!z.active) continue;

      if (z.state === STATE.DEAD) {
        this._updateDead(z, dt);
        continue;
      }

      // hunt the NEAREST living player — the host or any remote teammate
      const T = this._pick(z, playerPos, playerAlive);
      const dist = T ? Math.hypot(z.pos.x - T.x, (T.y - 0.7) - z.pos.y, z.pos.z - T.z)
                     : z.pos.distanceTo(playerPos);
      // distance LOD: far zombies think at 4 Hz
      z.aiT -= dt;
      if (dist > 42 && z.aiT > 0) { this._animOnly(z, dt); continue; }
      if (dist > 42) z.aiT = 0.25;

      if (z.staggerT > 0) { z.staggerT -= dt; this._animOnly(z, dt); continue; }

      // -------- state machine
      const prevX = z.pos.x, prevZ = z.pos.z;   // last walkable spot
      if (z.state === STATE.WANDER) {
        if (T && dist < cfg.detectRange) {
          z.state = STATE.CHASE;
          if (dist < 20 && this.time - (this._lastScream || -9) > 4) {
            this._lastScream = this.time;
            // audible position: attenuated + panned toward the screamer (Phase 6)
            if (this.audio.zombieScreamAt) this.audio.zombieScreamAt(dist, panTo(this.game, z.pos.x, z.pos.z));
            else this.audio.zombieScream();
          }
        }
        if (z.pos.distanceTo(z.waypoint) < 1.2) {
          let wx = z.pos.x, wz = z.pos.z;
          for (let k = 0; k < 8; k++) {
            const tx = z.pos.x + (Math.random() - 0.5) * 14;
            const tz = z.pos.z + (Math.random() - 0.5) * 14;
            if (!isWalkable(tx, tz)) continue;
            // floor-locked: wandering never walks a zombie off its storey
            const wy = groundAt(tx, tz, z.footY, 0.8);
            if (Math.abs(wy - z.footY) < 1.5) { wx = tx; wz = tz; break; }
          }
          z.waypoint.set(wx, 0, wz);
        }
        this._moveToward(z, z.waypoint, z.speed * 0.35, dt);
        this._loco(z, dt, z.speed * 0.35);

      } else if (z.state === STATE.CHASE) {
        if (!T) { z.state = STATE.WANDER; continue; }
        // vertical combat: on another storey? route to the nearest
        // stairwell, climb it (the ramp sample lifts the feet), resume
        const pf = T.y - 1.7;                      // target's foot height
        const dy = pf - z.footY;
        let tx = T.x, tz = T.z;
        if (dy > 1.5 || dy < -1.5) {
          const st = nearestStair(z.pos.x, z.pos.z, z.footY, Math.sign(dy));
          if (st) {
            const r = st.r;
            const onRamp = z.pos.x >= r[0] - 0.4 && z.pos.x <= r[2] + 0.4
              && z.pos.z >= r[1] - 0.4 && z.pos.z <= r[3] + 0.4;
            const nearEntry = Math.hypot(z.pos.x - st.entry[0], z.pos.z - st.entry[1]) < 1.2;
            const tgt = (onRamp || nearEntry) ? st.far : st.entry;
            tx = tgt[0]; tz = tgt[1];
          }
        }
        // flow around buildings instead of pinning on their face (cheap,
        // re-evaluated 2.5x/s per zombie only when the line is blocked)
        z._viaT = (z._viaT ?? 0) - dt;
        if (z._viaT <= 0) {
          z._viaT = 0.4;
          z._via = steerAround(this.game.obstacles, z.pos, { x: tx, z: tz }, 0.5);
        }
        if (z._via) {
          if (Math.hypot(z._via[0] - z.pos.x, z._via[1] - z.pos.z) < 1.1) z._via = null;
          else { tx = z._via[0]; tz = z._via[1]; }
        }
        if (z.variant === 'D') {
          // blind hunter: slow shamble until 7 m, then burst-crawl
          const sp = dist < 8 ? z.speed * 1.9 : z.speed * 0.7;
          this._moveToward(z, { x: tx, z: tz }, sp, dt);
          this._crawlBob(z, dt, sp);
        } else {
          const sp = dist < 10 ? z.speed : z.speed * 0.85;
          this._moveToward(z, { x: tx, z: tz }, sp, dt);
          this._loco(z, dt, sp);
          if (z.variant === 'X') this._superStride(z, dist < 10 ? 1.35 : 1);
        }
        if (dist < cfg.attackRange) z.state = STATE.ATTACK;

      } else if (z.state === STATE.ATTACK) {
        if (!T || dist > cfg.attackRange + 1.2) { z.state = STATE.CHASE; continue; }
        z.targetYaw = Math.atan2(T.x - z.pos.x, T.z - z.pos.z);
        z.attackCd -= dt;
        if (z.variant === 'A' && z.act.attack) {
          // damage lands mid-swing
          if (z.attackCd <= 0) {
            z.attackCd = cfg.attackCd;
            if (z._useBaked && z.anim) z.anim.strike();
            else this._play(z, 'attack', 1.0, true);
            this.audio.zombieAttack();
            setTimeout(() => {
              if (T && z.state === STATE.ATTACK
                  && Math.hypot(z.pos.x - T.x, z.pos.z - T.z) < cfg.attackRange + 0.6 && this._reach(z, T)) {
                this._hurt(z, T, cfg.damage[0] + Math.random() * (cfg.damage[1] - cfg.damage[0]));
              }
            }, 320);
          }
        } else if (z._useBaked && z.anim && z.variant !== 'X') {
          // B/C got real strike clips from the bake: same lunge + strike sync
          if (z.attackCd <= 0) {
            z.attackCd = cfg.attackCd;
            z.anim.strike();
            this.audio.zombieAttack();
            setTimeout(() => {
              if (T && z.state === STATE.ATTACK
                  && Math.hypot(z.pos.x - T.x, z.pos.z - T.z) < cfg.attackRange + 0.6 && this._reach(z, T)) {
                this._hurt(z, T, cfg.damage[0] + Math.random() * (cfg.damage[1] - cfg.damage[0]));
              }
            }, 300);
          }
        } else {
          // procedural lunge (variants B, C, D)
          if (z.attackCd <= 0) {
            z.attackCd = cfg.attackCd;
            z.lungeT = 0;
            this.audio.zombieAttack();
          }
          if (z.lungeT >= 0) {
            z.lungeT += dt;
            const k = z.lungeT / 0.45;
            if (k < 1) {
              const fwd = this._forwardOf(z);
              z.pos.addScaledVector(fwd, dt * 3.2 * Math.sin(Math.min(k, 1) * Math.PI));
            } else {
              z.lungeT = -1;
              z.holder.position.y = z.footY;
              if (T && Math.hypot(z.pos.x - T.x, z.pos.z - T.z) < cfg.attackRange + 0.7 && this._reach(z, T)) {
                const base = (cfg.damage[0] + Math.random() * (cfg.damage[1] - cfg.damage[0]))
                  * (z.boss ? 2.2 : z.variant === 'X' ? 1.7 : 1);
                this._hurt(z, T, base);
              }
            }
          }
          this._crawlBob(z, dt, 1.4);
        }
      }

      // -------- collisions: obstacles + drivables + player spacing
      this._collide(z, vcols);
      // never leave the walkable district network
      if (!isWalkable(z.pos.x, z.pos.z)) { z.pos.x = prevX; z.pos.z = prevZ; }

      // -------- vertical: feet follow the surface (stairs, floors, roofs)
      const gy = groundAt(z.pos.x, z.pos.z, z.footY, 0.8);
      if (gy > z.footY) z.footY = Math.min(gy, z.footY + 10 * dt);
      else if (gy < z.footY) z.footY = Math.max(gy, z.footY - 14 * dt);
      z.pos.y = z.footY + 1.0;                    // chest height for 3D ranges

      // face movement direction (smoothed)
      let dy2 = z.targetYaw - z.yaw;
      while (dy2 > Math.PI) dy2 -= Math.PI * 2;
      while (dy2 < -Math.PI) dy2 += Math.PI * 2;
      z.yaw += dy2 * Math.min(1, 8 * dt);
      z.holder.rotation.y = z.yaw;
      z.holder.position.x = z.pos.x;
      z.holder.position.z = z.pos.z;
      z.holder.position.y = z.footY;

      if (z._useBaked && z.anim) z.anim.update(dt);
    }

    // blood puffs
    for (const p of this._puffPool) {
      if (p.life > 0) {
        p.life -= dt;
        const k = 1 - p.life / 0.4;
        p.sprite.scale.setScalar(0.5 + k * 1.1);
        p.sprite.material.opacity = 0.85 * (1 - k);
        if (p.life <= 0) p.sprite.visible = false;
      }
    }
  }

  /** advance whichever animation layer is live (baked clips or GLB clips) */
  _tickAnim(z, dt) {
    if (z._useBaked && z.anim) { z.anim.update(dt); return; }
    if (z.mixer) z.mixer.update(dt);
  }

  _animOnly(z, dt) {
    // distance LOD: far zombies animate at ~8 Hz instead of every frame —
    // big mixer-time win on phones with a full street
    z._animT = (z._animT || 0) + dt;
    if (z._animT < 0.125) return;
    const step = z._animT;
    z._animT = 0;
    this._tickAnim(z, step);
  }

  /** pick the baked locomotion from real ground speed (fallback: legacy clips) */
  _loco(z, dt, speed) {
    if (z._useBaked && z.anim) {
      // zombies chase at 2-3.4 m/s but the baked run clip was authored for a 5 m/s sprint, which played it at
      // ~0.45x (slow motion). Treat it as a 2.4 m/s lurch so the tempo reads natural.
      if (!z.anim.busy) z.anim.locomotion(speed, { walkTop: 1.7, runSpeed: 2.4 });
      return;   // baked mixer ticks once at the end of the update loop
    }
    if (z.mixer) z.mixer.update(dt);
  }

  _play(z, key, timeScale = 1, once = false) {
    if (!z.mixer) return;
    const a = z.act[key];
    if (!a || a === z._cur) { if (a) a.timeScale = timeScale; return; }
    const prev = z._cur;
    a.reset();
    if (once) { a.setLoop(THREE.LoopOnce, 0); a.clampWhenFinished = true; }
    a.timeScale = timeScale;
    a.play();
    if (prev && prev !== a) a.crossFadeFrom(prev, 0.22, true);
    z._cur = a;
  }

  _moveToward(z, target, speed, dt) {
    const dx = target.x - z.pos.x, dz = target.z - z.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return;
    if (z.stagger > 0) { z.stagger -= dt; speed *= 0.2; }          // flinch: shot zombies stumble
    const step = Math.min(speed * dt, d);
    z.pos.x += (dx / d) * step;
    z.pos.z += (dz / d) * step;
    z.targetYaw = Math.atan2(dx, dz);
  }

  _crawlBob(z, dt, speed) {
    if (z.variant === 'D') {
      z.holder.position.y = z.footY + Math.abs(Math.sin(this.time * speed * 3)) * 0.05;
      z.holder.rotation.z = Math.sin(this.time * speed * 3) * 0.06;
    } else if (!z.mixer) {
      z.holder.position.y = z.footY + Math.abs(Math.sin(this.time * speed * 2.4)) * 0.04;
    }
  }

  /** procedural run cycle for the skeletal-less brute (variant X) */
  _superStride(z, intensity = 1) {
    const t = this.time * z.speed * 2.6 * intensity;
    z.holder.position.y = z.footY + Math.abs(Math.sin(t)) * 0.09;
    z.holder.rotation.x = 0.14 + Math.sin(t * 2) * 0.03;   // hunched charge
    z.holder.rotation.z = Math.sin(t) * 0.05;
  }

  _collide(z, vcols) {
    // obstacle circles + building rectangles (static world).
    // y-ranged rects only block bodies standing on their own floor.
    for (const o of this.game.obstacles) {
      if (o.rect) {
        if (o.truckOnly || !gateCheck(o, z.footY)) continue;
        const r = resolveRect(z.pos.x, z.pos.z, 0.4, o.rect);
        if (r) { z.pos.x = r[0]; z.pos.z = r[1]; }
        continue;
      }
      const dx = z.pos.x - o.x, dz = z.pos.z - o.z;
      const d2 = dx * dx + dz * dz;
      const r = o.r + 0.4;
      if (d2 < r * r && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        z.pos.x = o.x + (dx / d) * r;
        z.pos.z = o.z + (dz / d) * r;
      }
    }
    // the truck + HMMWVs are solid bodies zombies grind against
    if (z.variant !== 'X') {
      for (const vc of vcols) {
        const dx = z.pos.x - vc.x, dz = z.pos.z - vc.z;
        const d2 = dx * dx + dz * dz;
        const r = vc.r + 0.4;
        if (d2 < r * r && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          z.pos.x = vc.x + (dx / d) * r;
          z.pos.z = vc.z + (dz / d) * r;
        }
      }
    }
    // personal space from other zombies (cheap: only nearby pool members)
    for (const o of this.zombies) {
      if (o === z || !o.active || o.state === STATE.DEAD) continue;
      const dx = z.pos.x - o.pos.x, dz = z.pos.z - o.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 0.81 && d2 > 1e-6) {            // 0.9 m apart
        const d = Math.sqrt(d2);
        const push = (0.9 - d) * 0.5;
        z.pos.x += (dx / d) * push;
        z.pos.z += (dz / d) * push;
      }
    }
  }

  _updateDead(z, dt) {
    z.deadT += dt;
    if ((z._useBaked && z.anim?.has('die')) || z.act?.dieBack) {
      // death clip runs ~2 s then clamps — freeze the mixer after that
      // (corpses linger ~10 s; every wasted update costs skinning time)
      if (z.deadT < 2.5) {
        if (z._useBaked && z.anim) z.anim.update(dt);
        else if (z.mixer) z.mixer.update(dt);
      }
      if (z.deadT > 10) this._recycle(z);      // keep corpses a while, then clear
      return;
    }
    // procedural fall: rotate flat over ~0.5 s
    const k = Math.min(1, z.deadT / 0.5);
    z.holder.rotation.x = z.dieDir * k * Math.PI * 0.5;
    if (z.deadT > 12) {
      const sink = Math.min(1, (z.deadT - 12) / 2);
      z.holder.position.y = -sink * 1.2;
      if (sink >= 1) this._recycle(z);
    }
  }

  _recycle(z) {
    z.active = false;
    z.holder.visible = false;
    z.holder.rotation.set(0, 0, 0);
    z.holder.position.set(0, 0, 0);
    if (z.anim) z.anim.reset();
    if (z.mixer && z._cur) { z._cur.stop(); z._cur = null; }
  }

  get killable() { return this.zombies; }
}
