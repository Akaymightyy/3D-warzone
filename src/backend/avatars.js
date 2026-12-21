/**
 * Remote operator avatars for co-op multiplayer (three.js side of mp.js).
 * Human GLB bodies (doctor / nurse, alternated by uid) with the equipped
 * weapon GLB attached at the right hand; procedural run/idle lean instead
 * of full animation rigs. Falls back to the cheap capsule rig if a model
 * fails to load. Name tags are canvas sprites; positions interpolate toward
 * the last network snapshot (~100 ms behind, hides the 10 Hz cadence).
 */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OPERATORS, buildSoldier } from '../ui/opview.js';
import { CONFIG } from '../config.js';

const TINTS = [0xd97b29, 0x4f9d8b, 0xa9553b, 0x7f6fb0, 0x8fae3d, 0xc9b458];
const HUMANS = ['/models/female-doctor-with-tablet.glb', '/models/male-nurse.glb'];
// item 3: per-weapon remote models (rifle.glb has no standalone GLB on
// disk — the bolt-action falls back to the akm silhouette); loaded once
const GUN_FOR = ['gun_akm.glb', 'gun_akm.glb', 'gun_ar15.glb', 'gun_rpg.glb'];
const gunCache = {};

function hashHue(uid) {
  let h = 0;
  for (let i = 0; i < uid.length; i++) h = (h * 31 + uid.charCodeAt(i)) >>> 0;
  return h;
}

function nameSprite(name, tint) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,14,12,0.72)';
  g.beginPath();
  g.roundRect(8, 12, 240, 40, 8);
  g.fill();
  g.strokeStyle = '#' + tint.toString(16).padStart(6, '0');
  g.lineWidth = 3;
  g.stroke();
  g.font = 'bold 26px monospace';
  g.fillStyle = '#e8e4da';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name.slice(0, 14).toUpperCase(), 128, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true }));
  spr.scale.set(2.2, 0.55, 1);
  return spr;
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);   // models are meshopt-compressed
const cache = new Map();   // url -> {scene, clips}
async function loadGLB(url) {
  if (cache.has(url)) return cache.get(url);
  const g = await loader.loadAsync(url);
  const box = new THREE.Box3().setFromObject(g.scene);
  const h = Math.max(box.max.y - box.min.y, 0.001);
  g.scene.scale.setScalar(1.75 / h);              // normalize to human height
  const out = { scene: g.scene };
  cache.set(url, out);
  return out;
}

export class RemoteAvatars {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'coop-avatars';
    scene.add(this.group);
    this.map = new Map();   // uid -> { root, target, tag, gun, body }
  }

  /** Replace the tracked operator set (fresh list from mp.onPeerState). */
  sync(list) {
    const seen = new Set();
    for (const p of list) {
      seen.add(p.uid);
      let a = this.map.get(p.uid);
      if (!a) {
        a = this._build(p);
        this.map.set(p.uid, a);
        this.group.add(a.root);
      }
      a.data = p;
      a.root.userData.missing = 0;
      // weapon swap (equipped weapon changed mid-match) — exact model per slot
      const gi = p.weapon || 0;
      if (a._gunIdx !== gi) this._swapGun(a, gi);
      // downed pose
      if (p.alive === false && !a._down) {
        a._down = true;
        if (a.rig) a.rig.setDown(true);
        else { a.body?.rotation.set(Math.PI / 2, 0, 0.2); a.body?.position.set(0, 0.3, 0); }
        a.tag.material.opacity = 0.5;
      } else if (p.alive !== false && a._down) {
        a._down = false;
        if (a.rig) a.rig.setDown(false);
        else { a.body?.rotation.set(0, 0, 0); a.body?.position.set(0, a._bodyY ?? 0, 0); }
        a.tag.material.opacity = 1;
      }
    }
    for (const [uid, a] of this.map) {
      if (!seen.has(uid)) {
        this._dispose(a);
        this.map.delete(uid);
      }
    }
  }

  _build(p) {
    const tint = TINTS[hashHue(p.uid) % TINTS.length];
    const root = new THREE.Group();
    const tag = nameSprite(p.name || 'OPERATOR', tint);
    tag.position.y = 2.25;
    root.add(tag);

    const a = {
      rig: null, root, tag, tint, data: p, target: new THREE.Vector3(p.x, p.y ?? 0, p.z),
      body: null, gun: null, _gunIdx: -1, _down: false, _bodyY: 0
    };

    // soldier body: one of the operators (picked from the id), with real walk/run/strafe legs
    // (the Trooper file is only a torso and pants, so remote players use the two full soldiers)
    const SOLDIERS = OPERATORS.filter((o) => o.id !== 'trooper');
    a.opId = SOLDIERS[hashHue(p.uid) % SOLDIERS.length].id;
    buildSoldier(a.opId, CONFIG.weapons[p.weapon || 0]).then((body) => {
      if (!this.map.get(p.uid) || a._disposed) return;
      a.body = body; a.rig = body.userData.rig; a._bodyY = 0; a._gunIdx = p.weapon || 0;
      root.add(body);
      root.remove(a.fallback);
    }).catch(() => this._buildHuman(a, p, root));
    this._buildCapsule(a, p, root);
    return a;
  }

  /** old doctor/nurse body, only used if the soldier model fails to load */
  _buildHuman(a, p, root) {
    a._human = true;
    loadGLB(HUMANS[hashHue(p.uid) % HUMANS.length]).then((m) => {
      if (!this.map.get(p.uid) || a._disposed) return;
      const body = m.scene.clone(true);
      body.traverse((o) => {
        o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false;
      });
      a.body = body;
      a._bodyY = 0;
      root.add(body);
      root.remove(a.fallback);
      this._swapGun(a, a._pendGun ?? 0);
    }).catch(() => { /* capsule stays */ });
  }

  _buildCapsule(a, p, root) {
    const tint = a.tint;
    // capsule fallback (also the shadow-catcher silhouette while loading)
    const mat = new THREE.MeshLambertMaterial({ color: tint });
    const dark = new THREE.MeshLambertMaterial({ color: 0x2a2e28 });
    const fb = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.7, 4, 8), mat);
    torso.position.y = 1.0;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), dark);
    head.position.y = 1.72;
    fb.add(torso, head);
    a.fallback = fb;
    a.body = fb;
    root.add(fb);

    root.position.set(p.x, p.y ?? 0, p.z);
    root.rotation.y = p.ry;
    return a;
  }

  _swapGun(a, i) {
    if (a.rig || (a.opId && !a._human)) {
      // soldier bodies carry their rifle in the hands: rebuild with the new weapon
      if (!a.rig || a._gunIdx === i || a._rebuilding) return;      // still loading: the first build uses the current weapon
      a._gunIdx = i; a._rebuilding = true;
      buildSoldier(a.opId, CONFIG.weapons[i] || CONFIG.weapons[0]).then((body) => {
        a._rebuilding = false;
        if (a._disposed) return;
        const old = a.body;
        a.root.add(body);
        if (old) a.root.remove(old);
        a.body = body; a.rig = body.userData.rig;
        if (a._down) { a.rig.setDown(true); a.rig.down = 1; }
      }).catch(() => { a._rebuilding = false; });
      return;
    }
    a._gunIdx = i;
    a._pendGun = i;
    if (!a.body || a.body === a.fallback) return;   // body still loading
    if (a.gun) { a.gun.parent?.remove(a.gun); a.gun = null; }
    const file = GUN_FOR[i] || GUN_FOR[0];
    if (!gunCache[file]) gunCache[file] = loadGLB(`/models/${file}`);
    gunCache[file].then((m) => {
      if (a._disposed || !a.body || a.body === a.fallback) return;
      const gun = m.scene.clone(true);
      gun.traverse((o) => { o.castShadow = false; o.frustumCulled = false; });
      // item 3: parent to the actual right-hand bone when the GLB has one
      // (gun follows the animation); otherwise the two-hand carry offset
      let hand = null;
      a.body.traverse((o) => {
        if (!hand && o.isBone && /hand|wrist/i.test(o.name)) hand = o;
      });
      gun.scale.setScalar(0.9);
      if (hand) {
        gun.position.set(0.02, 0.05, -0.14);
        gun.rotation.set(0, Math.PI / 2, 0);
        hand.add(gun);
      } else {
        gun.position.set(0.26, 1.28, -0.28);
        gun.rotation.set(0, Math.PI / 2, 0);
        a.body.add(gun);
      }
      a.gun = gun;
    }).catch(() => { /* no gun is fine */ });
  }

  /** DEATHMATCH respawn: snap a remote avatar straight to its new spawn
   *  (no lerp — the server teleported them, sliding would look wrong) */
  snapAt(uid, x, y = 0, z = 0) {
    const a = this.map.get(uid);
    if (!a) return;
    a.target.set(x, y, z);
    a.root.position.copy(a.target);
    if (a.data) { a.data.x = x; a.data.y = y; a.data.z = z; }
  }

  /** cosmetic remote gunfire: a quick tracer streak from that avatar's gun
   *  (o/d arrive as [x,y,z] arrays from the room's fire relay) */
  fxFire(uid, o, d) {
    const a = this.map.get(uid);
    if (!a || !Array.isArray(d) || d.length < 3) return;
    const from = (Array.isArray(o) && o.length >= 3)
      ? new THREE.Vector3(o[0], o[1], o[2])
      : new THREE.Vector3(a.root.position.x, a.root.position.y + 1.35, a.root.position.z);
    const dir = new THREE.Vector3(d[0], d[1], d[2]);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();
    const to = from.clone().addScaledVector(dir, 30);
    const len = from.distanceTo(to);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.85 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, len), mat);
    m.position.copy(from).add(to).multiplyScalar(0.5);
    m.lookAt(to);
    m.frustumCulled = false;
    this.group.add(m);
    const t0 = performance.now();
    const fade = () => {
      const k = (performance.now() - t0) / 90;
      if (k >= 1) { this.group.remove(m); m.geometry.dispose(); mat.dispose(); return; }
      mat.opacity = 0.85 * (1 - k);
      requestAnimationFrame(fade);
    };
    fade();
  }

  _dispose(a) {
    a._disposed = true;
    a.root.traverse((o) => {
      o.geometry?.dispose?.();
      if (o.material?.map?.isTexture) o.material.map.dispose();
      o.material?.dispose?.();
    });
    this.group.remove(a.root);
  }

  /** dt-lerped position/rotation + name refresh + carry bob. */
  tick(dt, camera) {
    for (const a of this.map.values()) {
      const p = a.data;
      if (!p) continue;
      // y carries the remote player's storey (camera y minus eye height)
      a.target.set(p.x, p.y ?? 0, p.z);
      const bx = a.root.position.x, bz = a.root.position.z;
      if (a.root.position.distanceTo(a.target) > 18) a.root.position.copy(a.target);
      else a.root.position.lerp(a.target, Math.min(1, dt * 8));
      // shortest-arc yaw
      let d = p.ry - a.root.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      a.root.rotation.y += d * Math.min(1, dt * 8);
      if (a._lastName !== p.name) {
        a._lastName = p.name;
        a.root.remove(a.tag);
        const tag = nameSprite(p.name || 'OPERATOR', a.tint);
        tag.position.y = 2.25;
        a.root.add(tag);
        a.tag = tag;
      }
      // soldier: legs follow the real ground speed, so the feet match the motion
      if (a.rig) {
        let vr = 0, vf = 0;
        if (dt > 0) {
          const vx = (a.root.position.x - bx) / dt, vz = (a.root.position.z - bz) / dt;
          if (Math.hypot(vx, vz) < 14) {
            const s = Math.sin(a.root.rotation.y), c = Math.cos(a.root.rotation.y);
            vf = -(vx * s + vz * c); vr = vx * c - vz * s;
          }
        }
        a.rig.update(dt, vr, vf, p.mode === 'sprint');
        // fall onto the back / get up, eased
        a._fall = (a._fall || 0) + ((a._down ? 1 : 0) - (a._fall || 0)) * Math.min(1, dt * 5);
        a.body.rotation.x = a._fall * (Math.PI / 2);
        a.body.position.y = a._fall * 0.22;
        continue;
      }
      // cheap motion feel: bob while running/sprinting, lean when aiming
      const moving = p.mode === 'run' || p.mode === 'sprint';
      if (a.body && !a._down && a.body !== a.fallback) {
        a._bobT = (a._bobT || 0) + dt * (moving ? (p.mode === 'sprint' ? 11 : 8) : 2);
        a.body.position.y = a._bodyY + Math.abs(Math.sin(a._bobT)) * (moving ? 0.06 : 0.015);
        a.body.rotation.x = moving ? 0.08 : 0;
      }
    }
  }
}
