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
import { OPERATORS, BAKED_RIG, buildSoldier } from '../ui/opview.js';
import { freezeWeapon, restoreWeapon } from '../player/soldiers.js';
import { SOLDIER_BY_ID, tintBody } from '../ui/soldierdefs.js';
import { ActorAnim } from '../player/actoranim.js';
import { makeShieldRig } from '../player/shield.js';
import { CONFIG } from '../config.js';
import { gunTip } from '../player/muzzlefx.js';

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
      if (a.data && p.hp != null && a.data.hp != null && p.hp < a.data.hp - 0.5 && a._baked && p.alive !== false) a.anim.hurt(false);
      a.data = p;
      a.root.userData.missing = 0;
      // ADVANCED ENERGY SHIELD: every soldier carries the barrier. The shield
      // % rides the state feed (display-only — the owning client computes it
      // in exactly one place; nothing here can write shield state back).
      if (!a.shieldRig) {
        a.shieldRig = makeShieldRig({ radius: 1.04, particles: 44 });
        a.shieldRig.group.position.y = 0.95;
        a.root.add(a.shieldRig.group);
        a._sh = null;
        a._shHit = 0;
      }
      const sh = p.sh == null ? 100 : Math.max(0, Math.min(100, p.sh));
      if (a._sh != null && p.alive !== false) {
        if (sh < a._sh - 1 && !(a._shExplicitT > performance.now() - 400)) a._shHit = Math.min(1.5, (a._shHit || 0) + (a._sh - sh) / 30);   // absorbed a hit: ripple toward the viewer
        if (sh >= 99 && a._sh < 99 && a.shieldRig) a.shieldRig.restore();             // recharge completed remotely
      }
      a._sh = sh;
      a.shieldRig.setEnabled(!!p.so);             // bubble exists only while its owner has it switched ON
      a.shieldRig.setEnergy(p.sd ? 0 : sh / 100);   // 0% (or server 'down' until fully recharged) collapses the bubble
      // the player's equipped operator skin (only skins with baked clips are drawn; recruit falls back to a baked soldier)
      const gi = p.weapon || 0;
      // soldier roster pick: when it changes, re-dress the whole body through
      // the same holster/draw swap the weapon change uses
      const sdef = p.sld && SOLDIER_BY_ID[p.sld] ? SOLDIER_BY_ID[p.sld] : null;
      if (sdef && a.sldId !== p.sld) {
        a.sldId = p.sld; a._sldDef = sdef;
        if (a.rig && !a._sw && !a._human) {
          a.opId = sdef.base;
          a._gunIdx = -2;                  // force the swap even if the weapon didn't change
          this._swapGun(a, gi);            // rebuilds the body with the soldier's uniform
        }
        // no rig yet: the initial build below already uses the soldier
      }
      else if (p.op && BAKED_RIG[p.op] && a.opId !== p.op && !a._sw && a.rig && !a._sldDef) { a.opId = p.op; a._gunIdx = -2; this._swapGun(a, gi); }
      // weapon swap (equipped weapon changed mid-match) — exact model per slot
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

    // soldier body: the player's selected roster soldier (its own uniform), or one of the
    // operators (picked from the id), with real walk/run/strafe legs
    // (the Trooper file is only a torso and pants, so remote players use the two full soldiers)
    // only operators with baked clips: a remote player on an un-baked skin (recruit) would have no jump/crouch/slash/reload clips
    const sdef = p.sld && SOLDIER_BY_ID[p.sld] ? SOLDIER_BY_ID[p.sld] : null;
    const SOLDIERS = OPERATORS.filter((o) => o.id !== 'trooper' && BAKED_RIG[o.id]);
    a.sldId = sdef ? p.sld : null;
    a._sldDef = sdef;
    a.opId = sdef ? sdef.base : (BAKED_RIG[p.op] ? p.op : SOLDIERS[hashHue(p.uid) % SOLDIERS.length].id);
    buildSoldier(a.opId, CONFIG.weapons[p.weapon || 0]).then((body) => {
      if (!this.map.get(p.uid) || a._disposed) return;
      if (sdef) tintBody(body, sdef);          // the roster uniform travels across the network
      a.body = body; a.rig = body.userData.rig; a._bodyY = 0; a._gunIdx = p.weapon || 0;
      this._attachAnim(a, body);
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

  /** baked full-body clips for this soldier body (falls back to the old procedural rig until ready) */
  _attachAnim(a, body, draw = false) {
    a._baked = false; a.anim = null;
    if (!body.userData.animRig) return;
    const an = new ActorAnim(body, body.userData.animRig, 's');
    an.setClass(body.userData.weaponClass);
    a.anim = an;
    an.ready.then((r) => { if (r && r.ok && !a._disposed && a.body === body) {
      a._baked = true; a._air = false; a._rl = false;
      // switching TO a weapon that has its own draw clip (pistol): play it, only while standing (it would block the legs)
      if (draw && an.has('draw') && (a._vel || 0) < 0.4 && !a._down) an.play('draw', { once: true, timeScale: 2.2, fade: 0.1 });
    } });
  }

  /** weapon-switch state machine: lower -> (swap model) -> raise */
  _tickSwitch(a, dt) {
    const sw = a._sw; if (!sw) return;
    sw.t += dt;
    const gs = a.body?.userData?.gunState;
    if (sw.phase === 'down') {
      const k = Math.min(1, sw.t / 0.16);
      if (gs) gs.drop = k * k * (3 - 2 * k);
      if (sw.t >= 0.16 && sw.body) {                       // rifle is at the hip: swap bodies unseen
        const old = a.body, nb = sw.body;
        if (nb.userData.gunState) nb.userData.gunState.drop = 1;
        a.root.add(nb); if (old) a.root.remove(old);
        a.body = nb; a.rig = nb.userData.rig;
        this._attachAnim(a, nb, true);
        if (a._down && a.rig) { a.rig.setDown(true); a.rig.down = 1; }
        sw.phase = 'up'; sw.t = 0; sw.body = null;
      }
    } else {
      const k = Math.min(1, sw.t / 0.2);
      if (gs) gs.drop = 1 - k * k * (3 - 2 * k);
      if (k >= 1) { const q = sw.queue; a._sw = null; if (gs) gs.drop = 0; if (q >= 0 && q !== a._gunIdx) this._swapGun(a, q); }
    }
  }

  /** drive the baked clips from the synced state: stance, jump/land, reload, strafe, crouch, death */
  _driveBaked(a, p, dt, vr, vf) {
    const an = a.anim, mode = p.mode;
    an.update(dt);
    const gs = a.body.userData.gunState;
    if (gs) gs.kick = Math.max(0, gs.kick - dt * 9);
    if (a._down) {                                          // killed: fall clip, clamped
      // _deadBody tracking: a weapon swap replaces the body mid-death — the new
      // body must play its own fall (and its own gun freeze), not stand frozen
      if (!a._dead || a._deadBody !== a.body) { a._dead = true; a._deadBody = a.body; a._air = false; an.die(); freezeWeapon(a.body); }
      a.body.rotation.x = 0; a.body.position.y = 0;
      return;
    }
    if (a._dead) { a._dead = false; a._deadBody = null; restoreWeapon(a.body); an.reset(); }
    const speed = Math.hypot(vr, vf);
    // airborne: take-off clip -> air loop; touching down plays the landing absorb
    if (mode === 'jump') {
      if (!a._air) { a._air = true; an.jump(); }
      return;
    }
    if (a._air) { a._air = false; an.land(); }
    // reload on the clip (once per request)
    if (mode === 'reload') { if (!a._rl) { a._rl = true; an.reload(); } } else a._rl = false;
    // grenade throw (G): the baked throw clip plays once, arms follow the clip
    if (mode === 'nade') { if (!a._nd) { a._nd = true; an.nade(); } } else a._nd = false;
    // knife swipe (F): the baked slash clip plays once, rifle slung low while it does
    const mgs = a.body?.userData?.gunState;
    if (mode === 'melee') {
      if (!a._ml) { a._ml = true; if (an.has('knife_slash')) an.play('knife_slash', { once: true, timeScale: 3.2, fade: 0.08 }); }
      if (mgs) mgs.drop = Math.min(1, (mgs.drop || 0) + 0.2);
      return;
    }
    if (a._ml) a._ml = false;
    if (mgs && !a._sw && mgs.drop > 0) mgs.drop = Math.max(0, mgs.drop - 0.12);   // rifle comes back up after the slash
    // slide: crouched skid, leaning back
    const sliding = mode === 'slide';
    // crouch: a held stance (s_cidle / s_cwalk baked clips lower the hips; the
    // chest-follow keeps the rifle and hands at the lower chest height)
    const crouched = mode === 'crouch' || mode === 'cwalk';
    // name tag follows the stance so it doesn't hover above the crouched head
    if (a.tag) {
      a._tagY = a._tagY ?? a.tag.position.y;
      a._tagY += ((crouched ? 1.72 : 2.25) - a._tagY) * Math.min(1, dt * 8);
      a.tag.position.y = a._tagY;
    }
    a._lean = (a._lean || 0) + ((sliding ? -0.5 : 0) - (a._lean || 0)) * Math.min(1, dt * 12);
    a.body.rotation.x = a._lean; a.body.position.y = sliding ? -0.12 : 0;
    // held ADS: standing holds the full aim stance; moving layers the aim clip
    // over the legs (strafe / crouch-walk with the weapon shouldered)
    const aiming = mode === 'aim';
    if (aiming && speed < 0.5) {
      an.aimHold(false);
      if (!an.busy) an.play('aim', { fade: 0.16 });
    } else {
      an.aimHold(aiming);
      if (!an.busy) {
        an.locomotion(sliding ? Math.max(speed * 0.35, 0.5) : speed, {
          crouch: sliding || crouched, walkTop: 2.4, runTop: 5.6,
          vf: sliding || crouched || mode === 'sprint' ? undefined : vf, vr: vr
        });
      }
    }
  }

  _swapGun(a, i) {
    if (a.rig || (a.opId && !a._human)) {
      // soldier bodies carry their rifle in the hands. Weapon change = holster / draw: the rifle
      // swings down to the hip (hands with it), the new model is swapped in while it is out of
      // sight, then it comes back up fast. The build runs in the background meanwhile.
      if (!a.rig || a._gunIdx === i) return;      // still loading: the first build uses the current weapon
      if (a._sw) { a._sw.queue = i; return; }
      a._gunIdx = i;
      const sw = (a._sw = { phase: 'down', t: 0, body: null, queue: -1 });
      buildSoldier(a.opId, CONFIG.weapons[i] || CONFIG.weapons[0]).then((body) => {
        if (a._sldDef) tintBody(body, a._sldDef);   // keep the roster uniform on swapped bodies
        sw.body = body;
      }).catch(() => { a._sw = null; });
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
  /** server-confirmed shield hit on avatar `uid`: ripple on the side facing the shooter
   *  (`byUid` null = the local player shot it). */
  shieldHit(uid, byUid, amount = 20) {
    const a = this.map.get(uid);
    if (!a?.shieldRig) return;
    const from = byUid ? this.map.get(byUid)?.root.position : this.camera?.position;
    if (!from) return;
    const dx = from.x - a.root.position.x, dz = from.z - a.root.position.z;
    const yaw = a.root.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
    const dir = new THREE.Vector3(dx * c - dz * s, 0.2, dx * s + dz * c).normalize();
    a.shieldRig.impact(dir, 0.35 + Math.min(1.1, amount / 26));
    a._shExplicitT = performance.now();
    a._shHit = 0;
  }

  snapAt(uid, x, y = 0, z = 0) {
    const a = this.map.get(uid);
    if (!a) return;
    a.target.set(x, y, z);
    a.root.position.copy(a.target);
    if (a.data) { a.data.x = x; a.data.y = y; a.data.z = z; }
  }

  /** cosmetic remote gunfire: a quick tracer streak from that avatar's gun
   *  (o/d arrive as [x,y,z] arrays from the room's fire relay).
   *  The shot plays as an upper-body layer, so it blends over walk / run /
   *  strafe / crouch instead of replacing them (shooting while moving). */
  fxFire(uid, o, d) {
    const a = this.map.get(uid);
    if (a?.body?.userData?.gunState) a.body.userData.gunState.kick = 1;
    const prof = a?.body?.userData?.weaponProfile;
    if (a?._baked && a.anim && !a.anim.busy && !a._down && !a._sw
      && a.data?.mode !== 'reload' && a.data?.mode !== 'down') {
      if (prof?.upperShot !== false) {
        // weapon-class timed upper-body shot over the current locomotion
        a.anim.shootMove(prof?.shootTs || 1.2);
      } else if ((a._vel || 0) < 0.4 && a.data?.mode !== 'sprint' && a.data?.mode !== 'slide') {
        // classes without a usable fire clip (RPG): full-body shot only when
        // standing — a launcher pose while running would look fake
        a.anim.shoot();
      }
    }
    if (!a || !Array.isArray(d) || d.length < 3) return;
    const from = (Array.isArray(o) && o.length >= 3)
      ? new THREE.Vector3(o[0], o[1], o[2])
      : new THREE.Vector3(a.root.position.x, a.root.position.y + 1.35, a.root.position.z);
    const dir = new THREE.Vector3(d[0], d[1], d[2]);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();
    const fxm = window.__WZ__?.game?.muzzleFx;
    if (fxm) {
      const tip = a.gun ? gunTip(a.gun, a.root.position, new THREE.Vector3()) : null;
      fxm.fire(tip || from, dir, 1, true, tip ? a.gun : null, a.root.position);
    }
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
      // energy shield rig: impact reaction (from the viewer's gun side) + clock
      if (a.shieldRig) {
        if (a._shHit > 0) {
          const dx = camera.position.x - a.root.position.x;
          const dz = camera.position.z - a.root.position.z;
          const yaw = a.root.rotation.y;                       // world -> rig local
          const c = Math.cos(yaw), s = Math.sin(yaw);
          const dir = new THREE.Vector3(dx * c - dz * s, 0.2, dx * s + dz * c).normalize();
          a.shieldRig.impact(dir, a._shHit);
          a._shHit = 0;
        }
        this.camera = camera;
        a.shieldRig.update(dt, camera.position);
      }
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
        const crouched = p.mode === 'crouch' || p.mode === 'cwalk';
        let vr = 0, vf = 0;
        if (dt > 0) {
          const vx = (a.root.position.x - bx) / dt, vz = (a.root.position.z - bz) / dt;
          if (Math.hypot(vx, vz) < 14) {
            const s = Math.sin(a.root.rotation.y), c = Math.cos(a.root.rotation.y);
            vf = -(vx * s + vz * c); vr = vx * c - vz * s;
          }
        }
        a._vel = Math.hypot(vr, vf);
        if (a._sw) this._tickSwitch(a, dt);
        if (a._baked && a.anim?.ok) {
          this._driveBaked(a, p, dt, vr, vf);
          // dead bodies: the gun rides the hand bone (freezeWeapon) and the hand
          // re-seater must stand down or it would yank the frozen gun back to the
          // chest point every frame
          if (!a._down) a.body.userData.aimArms?.(a.anim.armIKW);         // clips animate the body; re-seat hands unless a clip owns them
          continue;
        }
        a.rig.update(dt, vr, vf, p.mode === 'sprint', crouched);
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
