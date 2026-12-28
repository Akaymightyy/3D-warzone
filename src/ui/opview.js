/**
 * Shared operator catalogue + a small reusable 3D turntable (used by the home
 * screen hero and the OPERATORS pane). Models are fetched on demand and cached.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { buildGun } from '../player/procguns.js';
import { Locomotion, skinnedBounds } from '../player/locomotion.js';
import { autoRig } from '../player/autorig.js';
import { weaponProfile, weaponClass } from '../player/weaponProfiles.js';

/**
 * perk — gameplay effect applied while equipped (see applyOperatorPerks in
 * main.js). It is cosmetic-only in the menus; in the field it changes sprint
 * speed, health cap, starting armour and the credit bounty.
 */
export const OPERATORS = [
  { id: 'recruit', name: 'RECRUIT', tag: 'STANDARD ISSUE', price: 0, file: '/models/skins/army_lowpoly.glb', fix: [0, 0, Math.PI / 2], face: Math.PI },
  { id: 'trooper', name: 'TROOPER', tag: 'FULL UNIFORM', price: 1200, file: '/models/skins/army_uniform.glb', zoom: 1.3, hide: /armou?red/i },
  { id: 'frank', name: 'SGT. FRANK', tag: 'SPECIAL FORCES', price: 3000, file: '/models/skins/army_frank.glb', zoom: 1.15 },
  {
    id: 'military', name: 'RAIDER', tag: 'MILITARY OPERATOR', price: 1500,
    file: '/models/skins/military_male_03.glb', zoom: 1.05,
    perk: { sprint: 1.08 }, perkText: '+8% SPRINT SPEED'
  },
  {
    id: 'scifi', name: 'STRIKER-9', tag: 'RARE EXPERIMENTAL', price: 4000,
    file: '/models/skins/scifi_soldier.glb', auto: true, zoom: 1.05,
    perk: { hp: 15 }, perkText: '+15 MAX HEALTH'
  },
  {
    id: 'robot', name: 'WARDEN-X', tag: 'SPECIAL ROBOTIC UNIT', price: 6000,
    file: '/models/skins/robot_soldier.glb', auto: true, zoom: 1.05,
    perk: { armor: 50 }, perkText: 'DEPLOYS WITH 50 ARMOUR'
  },
  {
    id: 'business', name: 'THE SALESMAN', tag: 'SECRET CIVILIAN', price: 7777,
    file: '/models/skins/business_male_01.glb', zoom: 1.05,
    perk: { credits: 1.15 }, perkText: '+15% CREDIT BOUNTY'
  }
];

/** gameplay perks of an operator id ({sprint,hp,armor,credits} or null) */
export function operatorPerks(id) {
  return (OPERATORS.find((x) => x.id === id) || {}).perk || null;
}

/** operators whose skins have baked retargeted clips in public/anims/<rig>.json
 *  (tools/bake) — these field bodies get the full animation state machine; the
 *  rest keep the procedural Locomotion rig as fallback */
export const BAKED_RIG = {
  recruit: 'army_lowpoly',      // RECRUIT — the default skin, baked from the _Pelvis_NN rig
  // trooper: the army_uniform file has stray 20k-unit transforms that explode
  // the auto-rig skin weights — it keeps its static rigid-bob fallback
  frank: 'army_frank',
  military: 'military_male_03',
  scifi: 'scifi_soldier',       // STRIKER-9 — auto-rigged at runtime
  robot: 'robot_soldier',       // WARDEN-X — auto-rigged at runtime
  business: 'business_male_01'
};

export const OP_KEY = 'wz.operators.v1';
export const OP_EVENT = 'wz-operator';

export function loadOpState() {
  let st = { owned: ['recruit'], equipped: 'recruit' };
  try { st = { ...st, ...JSON.parse(localStorage.getItem(OP_KEY)) }; } catch { /* first run */ }
  if (!OPERATORS.some((o) => o.id === st.equipped)) st.equipped = 'recruit';
  st.owned = st.owned.filter((id) => OPERATORS.some((o) => o.id === id));
  if (!st.owned.includes('recruit')) st.owned.push('recruit');
  return st;
}
export function saveOpState(st) {
  try { localStorage.setItem(OP_KEY, JSON.stringify(st)); } catch { /* private mode */ }
  dispatchEvent(new CustomEvent(OP_EVENT));
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

/** real 3D box of the skinned meshes in root's space (bind-pose boxes lie on Biped files) */
function skinnedBox(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(), t = new THREE.Vector3();
  let any = false;
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    any = true;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 2) {
      o.getVertexPosition(i, t);
      o.localToWorld(t);
      box.expandByPoint(root.worldToLocal(t));
    }
  });
  return any && Number.isFinite(box.min.x) ? box : null;
}

async function loadModel(o) {
  if (cache.has(o.id)) return cache.get(o.id);
  const g = await loader.loadAsync(o.file);
  let root = g.scene;
  // meshes the game hides (the Trooper's second, armoured torso placed far off
  // to the side) must be REMOVED before autoRig — a solid-mesh rig bakes every
  // mesh into the figure, and a far-off mesh would wreck the landmarks
  if (o.hide) {
    const drop = [];
    root.traverse((m) => { if (m.isMesh && o.hide.test(m.name)) drop.push(m); });
    for (const m of drop) m.parent.remove(m);
  }
  if (o.auto) root = autoRig(root);   // solid-mesh skins (STRIKER-9, WARDEN-X, TROOPER) get a walking rig
  if (o.fix) root.rotation.set(...o.fix);
  // size + centre by the real rendered vertices: the Biped bind-pose boxes are
  // garbage (±65k units), and Box3.setFromObject ignores skinning entirely
  const box = skinnedBox(root) || new THREE.Box3().setFromObject(root);
  const sizeY = Math.max(box.getSize(new THREE.Vector3()).y, 1e-6);
  root.scale.multiplyScalar((1.8 * (o.zoom || 1)) / sizeY);
  const holder = new THREE.Group();
  holder.add(root);
  root.updateMatrixWorld(true);
  const b2 = skinnedBox(root) || new THREE.Box3().setFromObject(holder);
  root.position.set(-(b2.min.x + b2.max.x) / 2, -b2.min.y, -(b2.min.z + b2.max.z) / 2);
  // the Trooper file holds a second, armoured torso placed far off to the side: leave it out
  if (o.hide) root.traverse((m) => { if (m.isMesh && o.hide.test(m.name)) m.visible = false; });
  root.traverse((m) => {
    m.frustumCulled = false;
    // some skins ship with alphaMode BLEND on every material -> ghostly see-through body
    for (const mat of [].concat(m.material || [])) {
      mat.transparent = false; mat.depthWrite = true; mat.opacity = 1; mat.alphaTest = 0; mat.needsUpdate = true;
    }
  });
  const out = { holder, clips: g.animations, root };
  cache.set(o.id, out);
  return out;
}


/* ------------------------------------------------------------------ soldier pose */
const V = THREE.Vector3, Q = THREE.Quaternion;
const clean = (n) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
const BONE_RX = {
  // Bip01 variants (military_male_03 / business_male_01 ship a 3ds-max Biped skin);
  // roll/twist helper bones are rejected so the real arm bones win
  lUp: /^(lupperarm|mixamorigleftarm|bip01lupperarm)(?!roll|twist)/, lFo: /^(lforearm|mixamorigleftforearm|bip01lforearm)(?!roll|twist)/, lHa: /^(lhand|mixamoriglefthand|bip01lhand)(?!roll|twist)/,
  rUp: /^(rupperarm|mixamorigrightarm|bip01rupperarm)(?!roll|twist)/, rFo: /^(rforearm|mixamorigrightforearm|bip01rforearm)(?!roll|twist)/, rHa: /^(rhand|mixamorigrighthand|bip01rhand)(?!roll|twist)/
};
const wp = (o) => o.getWorldPosition(new V());

function aimBone(bone, child, to) {
  bone.updateWorldMatrix(true, false);
  const bp = wp(bone);
  const dq = new Q().setFromUnitVectors(wp(child).sub(bp).normalize(), to.clone().sub(bp).normalize());
  const wq = bone.getWorldQuaternion(new Q());
  const pq = bone.parent.getWorldQuaternion(new Q()).invert();
  bone.quaternion.copy(pq.multiply(dq).multiply(wq));
  bone.updateMatrixWorld(true);
}

/** two-bone IK: put the hand on `target`, elbow bent towards `pole` */
function solveArm(up, fo, ha, target, pole) {
  const S = wp(up), l1 = S.distanceTo(wp(fo)), l2 = wp(fo).distanceTo(wp(ha));
  const d = target.clone().sub(S);
  const dist = Math.min(d.length(), (l1 + l2) * 0.995);
  d.normalize();
  const H = S.clone().addScaledVector(d, dist);
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  aimBone(up, fo, S.clone().addScaledVector(d, a).addScaledVector(p, h));
  aimBone(fo, ha, H);
}

/** Bind-pose wrist frame of a hand bone: local finger axis (wrist -> knuckles) and local palm normal.
 *  The arm IK only places the wrist, so without this the hand keeps whatever twist the clip / bind pose gave it
 *  and never wraps the grip. `inward` = world direction from this hand toward the body centre. */
function handFrame(ha, fo, inward) {
  ha.updateWorldMatrix(true, false);
  const hq = ha.getWorldQuaternion(new Q()), hqi = hq.clone().invert();
  let f = null;
  ha.children.forEach((c) => { if (!f && c.isBone && /(middle1|finger2)$/.test(clean(c.name))) f = c.position.clone(); });
  if (!f || f.lengthSq() < 1e-8) f = wp(ha).sub(wp(fo)).applyQuaternion(hqi);      // continue the forearm line
  f.normalize();
  const fw = f.clone().applyQuaternion(hq);
  let nw = new V(0, -1, 0); nw.addScaledVector(fw, -nw.dot(fw));                   // Mixamo bind: palms face down
  if (nw.lengthSq() < 0.16) { nw = inward.clone(); nw.addScaledVector(fw, -nw.dot(fw)); }   // arms hanging: palms face the thighs
  nw.normalize();
  const n = nw.applyQuaternion(hqi).normalize();
  let kn = 0; ha.children.forEach((c) => { if (!kn && c.isBone && /(middle1|finger2)$/.test(clean(c.name))) kn = c.position.length(); });
  if (!kn) kn = wp(ha).distanceTo(wp(fo)) * 0.28;
  return { f, n, kn, hq0: hq };
}
/** curl the finger chains of a hand around the palm normal (bind pose, before the arm IK moves the hand).
 *  amt = [index, others] bend per chain: [base, mid, tip] radians. Thumbs stay put. */
function curlFingers(ha, fr, idx, oth) {
  const a = new V().crossVectors(fr.f, fr.n).applyQuaternion(fr.hq0).normalize();   // f x n: rotates the finger toward the palm
  ha.children.forEach((c) => {
    if (!c.isBone) return;
    const nm = clean(c.name);
    if (/thumb|finger0$/.test(nm) || !/(index|middle|ring|pinky|finger[1-4]$)/.test(nm)) return;
    const ang = /(index|finger1$)/.test(nm) ? idx : oth;
    let b = c;
    for (let i = 0; b && i < 3; i++) {
      b.updateWorldMatrix(true, false);
      const al = a.clone().applyQuaternion(b.getWorldQuaternion(new Q()).invert());
      b.quaternion.multiply(new Q().setFromAxisAngle(al, ang[i]));
      b.updateWorldMatrix(true, true);
      b = b.children.find((x) => x.isBone) || null;
    }
  });
}
/** world quaternion that maps the hand's local (f, n) frame onto the target (ft, nt) */
function handQuat(fr, ft, nt) {
  const nt2 = nt.clone().addScaledVector(ft, -nt.dot(ft)).normalize();
  const bl = new THREE.Matrix4().makeBasis(fr.f, fr.n, new V().crossVectors(fr.f, fr.n));
  const bw = new THREE.Matrix4().makeBasis(ft, nt2, new V().crossVectors(ft, nt2));
  return new Q().setFromRotationMatrix(bw.multiply(bl.transpose()));
}
function setWorldQuat(bone, wq) {
  const pq = bone.parent.getWorldQuaternion(new Q()).invert();
  bone.quaternion.copy(pq.multiply(wq));
}

/**
 * Pose a skinned soldier in a low-ready stance holding `gun` (an Object3D, muzzle toward -Z).
 * Works from the skeleton itself, so it fits any rigged biped (Mixamo, Biped, …).
 * `prof` is the weapon-class profile (src/player/weaponProfiles.js): it picks the
 * support-hand seat — 'fore' handguard (rifles), 'cup' under the grip (pistols),
 * 'none' right-hand only (RPG / knife classes). Returns { yaw, refresh }: the yaw that
 * turns the soldier to face +Z (the camera), and a function
 * that re-aims both arms at the rifle (call it after the legs/hips move).
 */
function poseWithGun(holder, gunObj, gunLen, ready = false, prof = null) {
  const sup = prof?.support || 'fore';
  holder.updateMatrixWorld(true);
  const B = {};
  holder.traverse((o) => {
    if (!o.isBone) return;
    const c = clean(o.name);
    for (const k in BONE_RX) if (!B[k] && BONE_RX[k].test(c)) B[k] = o;
  });
  if (Object.keys(BONE_RX).some((k) => !B[k])) return null;
  const up = new V(0, 1, 0);
  const sL = wp(B.lUp), sR = wp(B.rUp);
  const side = sL.clone().sub(sR).normalize();              // character's left
  const fwd = new V().crossVectors(side, up).normalize();   // direction he faces
  const C = sL.clone().add(sR).multiplyScalar(0.5);
  const A = wp(B.rUp).distanceTo(wp(B.rFo)) + wp(B.rFo).distanceTo(wp(B.rHa));

  // low-ready ("patrol") carry: stock tucked against the right ribs, muzzle forward and down
  // ready = in-game stance: rifle up and pushed out front, arms clear of the torso
  const g = ready ? fwd.clone().multiplyScalar(0.98).addScaledVector(up, 0.04).addScaledVector(side, 0.05).normalize()
    : fwd.clone().multiplyScalar(0.90).addScaledVector(up, -0.42).addScaledVector(side, 0.12).normalize();
  const gz = g.clone().negate();
  const gx = new V().crossVectors(up, gz).normalize();
  const gy = new V().crossVectors(gz, gx).normalize();
  const len = gunLen * Math.max(A, 0.62 * C.y);   // stylised bodies have short arms: scale the gun by body height too
  const stock = ready
    ? C.clone().addScaledVector(side, -0.34 * A).addScaledVector(up, -0.03 * A).addScaledVector(fwd, 0.22 * A)   // stock at the shoulder pocket, elbows bent (was 0.55A out front = arms straight)
    : C.clone().addScaledVector(side, -0.10 * A).addScaledVector(up, -0.22 * A).addScaledVector(fwd, 0.10 * A);
  const centre = stock.clone().addScaledVector(g, 0.5 * len);
  gunObj.scale.setScalar(len);                                   // caller pre-normalises to unit length
  gunObj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(gx, gy, gz));
  gunObj.position.copy(centre);
  holder.add(gunObj);
  // The rifle keeps its level 'ready' orientation but TRAVELS with the torso: when a clip crouches,
  // leans or mantles, the chest moves and the rifle (and the hands that hold it) go with it. Before,
  // it stayed at standing chest height, so a crouching/climbing soldier held it in mid-air.
  let chest = null;
  { const anc = new Set(); for (let o = B.lUp.parent; o; o = o.parent) anc.add(o);
    for (let o = B.rUp.parent; o; o = o.parent) if (anc.has(o)) { chest = o; break; } }
  for (let i = 0; chest && i < 6 && !/spine|chest|rib|torso/.test(clean(chest.name)); i++) chest = chest.parent && chest.parent.isBone ? chest.parent : null;
  const chestL0 = chest ? holder.worldToLocal(wp(chest)) : null;
  const gunP0 = gunObj.position.clone();
  const tmpD = new V();

  const rHand = stock.clone().addScaledVector(g, 0.28 * len).addScaledVector(gy, -0.09 * A);   // pistol grip
  // support hand per weapon class: foregrip (rifle/SMG/shotgun), cupped under
  // the grip (pistol), or forward on the tube (RPG — launcher carry: the right
  // hand holds the pistol grip 28% along, the left rides the tube further out;
  // knife bodies never reach here — gunCarry=false means no gun is posed)
  const lHand = sup === 'cup'
    ? rHand.clone().addScaledVector(g, -0.035 * len).addScaledVector(gy, -0.07 * A)
    : sup === 'none'
      ? rHand.clone().addScaledVector(g, 0.30 * len).addScaledVector(gy, -0.02 * A)
      : stock.clone().addScaledVector(g, 0.52 * len).addScaledVector(gy, -0.04 * A);
  const rPole = side.clone().multiplyScalar(-0.5).addScaledVector(up, -1).addScaledVector(fwd, -0.4);
  const lPole = side.clone().multiplyScalar(0.6).addScaledVector(up, -1).addScaledVector(fwd, -0.2);
  const frR = handFrame(B.rHa, B.rFo, side), frL = handFrame(B.lHa, B.lFo, side.clone().negate());
  // fingers wrap the grips: trigger finger (index) stays long on the pistol grip, the rest close; support hand closes round the handguard / tube
  if (sup === 'cup') { curlFingers(B.rHa, frR, [0.9, 1.1, 0.6], [1.0, 1.3, 0.7]); curlFingers(B.lHa, frL, [0.9, 1.1, 0.6], [0.9, 1.2, 0.7]); }
  else {
    curlFingers(B.rHa, frR, [0.35, 0.35, 0.2], [1.1, 1.35, 0.8]);
    curlFingers(B.lHa, frL, [0.8, 1.0, 0.6], [0.9, 1.25, 0.75]);
  }
  // grip targets (holder space): right hand wraps the pistol grip (fingers forward + down along the grip, palm facing the gun),
  // support hand cups the handguard from below (fingers forward, palm up and in toward the gun)
  const rHf = g.clone().multiplyScalar(0.8).addScaledVector(gy, -0.35).normalize(), rHn = side.clone().addScaledVector(gy, 0.2).normalize();
  const lHf = g.clone().multiplyScalar(0.9).addScaledVector(side, -0.15).normalize();
  const lHn = sup === 'cup' ? rHn.clone().negate().addScaledVector(gy, 0.3).normalize() : gy.clone().multiplyScalar(0.7).addScaledVector(side, -0.7).normalize();
  const seatHands = (hq, qg, w0) => {
    const tr = (v) => { const o = v.clone(); if (qg) o.applyQuaternion(qg); return o.applyQuaternion(hq); };
    setWorldQuat(B.rHa, handQuat(frR, tr(rHf), tr(rHn)));
    setWorldQuat(B.lHa, handQuat(frL, tr(lHf), tr(lHn)));
  };
  const rW = rHand.clone().addScaledVector(rHf, -0.5 * frR.kn), lW = lHand.clone().addScaledVector(lHf, -0.5 * frL.kn);   // wrist sits behind the palm centre
  solveArm(B.rUp, B.rFo, B.rHa, rW, rPole);
  solveArm(B.lUp, B.lFo, B.lHa, lW, lPole);   // always: a gun in the hands always gets a support hand (rifle foregrip, pistol cup, RPG tube)
  holder.updateMatrixWorld(true);
  seatHands(holder.getWorldQuaternion(new Q()), null);
  // targets stay fixed in the soldier's own space (the rifle is parented to it)
  // gun.drop 0..1: weapon-switch lowering (rifle swings down and back to the hip, hands with it);
  // gun.kick 0..1: recoil impulse (muzzle flips up, rifle shoves back). Both ease in the caller.
  const gun = { drop: 0, kick: 0 };
  const gunQ0 = gunObj.quaternion.clone(), qA = new Q(), AX = new V(1, 0, 0);
  const gunG0 = gunP0.clone();
  // arm blend for the baked-clip layer: refresh(w) with w < 1 lets an arms-owning
  // one-shot (reload / knife slash / pistol draw / grenade throw / hit flinch)
  // drive the hands through the clip; the solved IK seats are slerped against
  // the animated pose by w, so the hands glide back onto the grips as w returns
  // to 1 after the one-shot ends. Callers pass anim.armIKW (1 = pure IK).
  const armBones = () => [B.rUp, B.rFo, B.lUp, B.lFo, B.rHa, B.lHa];
  const preQ = armBones().map(() => new Q());
  const refresh = (w = 1) => {
    holder.updateWorldMatrix(true, false);
    const hq = holder.getWorldQuaternion(new Q());
    if (chest) { chest.updateWorldMatrix(true, false); tmpD.copy(holder.worldToLocal(wp(chest))).sub(chestL0); } else tmpD.set(0, 0, 0);
    const pose = gun.drop > 0.001 || gun.kick > 0.001;
    if (pose) {
      const k = gun.kick;
      tmpD.x += 0.06 * gun.drop; tmpD.y += -0.46 * gun.drop + 0.012 * k; tmpD.z += 0.14 * gun.drop + 0.05 * k;
      qA.setFromAxisAngle(AX, -1.25 * gun.drop + 0.07 * k);       // muzzle down while holstering, up on recoil
      gunObj.quaternion.copy(qA).multiply(gunQ0);
    } else gunObj.quaternion.copy(gunQ0);
    gunObj.position.copy(gunP0).add(tmpD);
    holder.updateWorldMatrix(true, true);
    const rot = (T) => (pose ? T.clone().sub(gunG0).applyQuaternion(qA).add(gunG0) : T.clone()).add(tmpD).applyMatrix4(holder.matrixWorld);
    const blend = w < 0.999;
    if (blend) { const bs = armBones(); for (let i = 0; i < bs.length; i++) preQ[i].copy(bs[i].quaternion); }
    solveArm(B.rUp, B.rFo, B.rHa, rot(rW), rPole.clone().applyQuaternion(hq));
    solveArm(B.lUp, B.lFo, B.lHa, rot(lW), lPole.clone().applyQuaternion(hq));
    holder.updateWorldMatrix(true, true);
    seatHands(hq, pose ? qA : null);
    if (blend) {
      const bs = armBones();
      for (let i = 0; i < bs.length; i++) bs[i].quaternion.copy(preQ[i].slerp(bs[i].quaternion, w));
      holder.updateMatrixWorld(true);
    }
  };
  return { yaw: -Math.atan2(fwd.x, fwd.z), refresh, gun: gunObj, hand: B.rHa, chest, state: gun };
}

const gunCache = new Map();
async function loadGun(def) {
  const ck = def.file || def.proc;
  if (gunCache.has(ck)) return gunCache.get(ck);
  const m = def.proc ? buildGun(def.proc) : (await loader.loadAsync('/models/' + def.file)).scene;
  // orient like the first-person viewmodel (weapon.js): the model's longest axis goes along Z with the muzzle at -Z.
  // Skipping this left the bolt-action / AR-15 lying SIDEWAYS across the soldier's chest (their native long axis is X / Y).
  if (!def.proc) {
    const d0 = new THREE.Box3().setFromObject(m).getSize(new V());
    const longest = d0.x >= d0.y && d0.x >= d0.z ? 'x' : (d0.y >= d0.z ? 'y' : 'z');
    if (longest === 'x') m.rotation.y = Math.PI / 2;
    else if (longest === 'y') m.rotation.x = -Math.PI / 2;
    m.updateMatrixWorld(true);
  }
  const box = new THREE.Box3().setFromObject(m);
  const dims = box.getSize(new V());
  m.scale.multiplyScalar(1 / Math.max(dims.x, dims.y, dims.z));      // unit length
  const b2 = new THREE.Box3().setFromObject(m);
  m.position.sub(b2.getCenter(new V()));
  const wrap = new THREE.Group(); wrap.add(m);
  wrap.traverse((o) => { o.frustumCulled = false; });
  gunCache.set(ck, wrap);
  return wrap;
}

/**
 * opts.spin  – turntable speed (rad/s), 0 for a fixed pose
 * opts.cam   – [y, z, lookY]
 */
export function createOpView(canvas, msgEl, opts = {}) {
  const spin = opts.spin ?? 0.5;
  let dbg = null; try { dbg = JSON.parse(localStorage.getItem('wz.herodbg')); } catch { /* none */ }
  const sway = dbg ? 0 : (opts.sway || 0);
  let T = 0;
  const [cy, cz, ly] = opts.cam || [1.05, 5.2, 0.95];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2a22, 1.7));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.6); key.position.set(2, 3, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7fb6ff, 1.6); rim.position.set(-3, 2, -2); scene.add(rim);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  cam.position.set(0, cy, cz); cam.lookAt(0, ly, 0);
  const clock = new THREE.Clock();
  let face = 0, cur = null, mixer = null, token = 0, raf = 0, alive = true;

  const say = (t) => { if (msgEl) { msgEl.textContent = t || ''; msgEl.hidden = !t; } };

  /* drag-to-inspect: hold the canvas and rotate the soldier by hand
     (soldier selection / operator shop). While the pointer is down the
     turntable spin pauses, so the angle stays where the player left it. */
  let dragging = false, dragX = 0;
  if (opts.drag && canvas) {
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', (e) => {
      dragging = true; dragX = e.clientX;
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ok */ }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      face -= (e.clientX - dragX) * 0.012;
      dragX = e.clientX;
      if (cur) cur.rotation.y = face;
    });
    const up = () => { dragging = false; };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', up);
  }

  /** `post` (optional): applied to the cloned model before it enters the scene
      (the soldier roster re-dresses the cached body per selection) */
  async function show(o, gunDef, post) {
    const my = ++token;
    if (cur) scene.remove(cur);
    cur = null; mixer = null;
    if (!o?.file) { say(''); return; }
    say('LOADING…');
    try {
      const m = await loadModel(o);
      const gun = gunDef ? await loadGun(gunDef).catch(() => null) : null;
      if (!alive || my !== token) return;
      cur = cloneSkinned(m.holder);            // each view gets its own copy
      if (post) post(cur);
      cur.rotation.y = 0; scene.add(cur); cur.updateMatrixWorld(true);
      let posed = null;
      if (gun) posed = poseWithGun(cur, cloneSkinned(gun), (gunDef.fitLength ?? 1) * 1.0)?.yaw ?? null;
      if (posed !== null) face = posed + 0.35;   // soldier turns to the camera, slight 3/4 view
      else {
        face = o.face || 0;
        if (m.clips[0]) { mixer = new THREE.AnimationMixer(cur.children[0]); mixer.clipAction(m.clips[0]).play(); }
      }
      if (dbg) { face = (posed ?? 0) + dbg.yaw; }
      cur.rotation.y = face;
      say('');
    } catch { if (alive) say('PREVIEW UNAVAILABLE'); }
  }

  function tick() {
    raf = requestAnimationFrame(tick);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || opts.pauseWhen?.()) { clock.getDelta(); return; }   // hidden: skip all GPU work
    if (canvas.width !== Math.round(w * renderer.getPixelRatio())) {
      renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    }
    const dt = Math.min(clock.getDelta(), 0.1);
    if (mixer) mixer.update(dt);
    T += dt;
    if (cur && spin && !dragging) cur.rotation.y += dt * spin;
    if (cur && sway) cur.rotation.y = face + Math.sin(T * 0.6) * sway;
    renderer.render(scene, cam);
  }
  tick();

  return {
    show,
    dispose() { alive = false; cancelAnimationFrame(raf); renderer.dispose(); }
  };
}

/** Full posed soldier (equipped operator holding `gunDef`) for the 3rd-person camera.
 *  Returned group faces -Z (the same way the player camera looks at yaw 0). */
export async function buildSoldier(opId, gunDef) {
  const o = OPERATORS.find((x) => x.id === opId) || OPERATORS[0];
  const prof = weaponProfile(gunDef);
  const m = await loadModel(o);
  const gun = gunDef && prof.gunCarry !== false ? await loadGun(gunDef).catch(() => null) : null;
  const cur = cloneSkinned(m.holder);
  cur.updateMatrixWorld(true);
  const posed = gun ? poseWithGun(cur, cloneSkinned(gun), (gunDef.fitLength ?? 1) * 1.0, true, prof) : null;
  cur.rotation.y = (posed?.yaw ?? o.face ?? 0) + Math.PI;
  const wrap = new THREE.Group(); wrap.add(cur);
  wrap.traverse((x) => { x.frustumCulled = false; });
  // size by the real skinned height (the bounding box ignores the skeleton and was ~60% too tall)
  const sb = skinnedBounds(cur);
  if (sb && sb.max > sb.min) {
    cur.scale.setScalar(1.8 / (sb.max - sb.min));
    cur.updateMatrixWorld(true);
    const sb2 = skinnedBounds(cur);
    // anchor the SOLE onto the body origin. Rotated exports (the RECRUIT ships
    // lying on its back and is stood up by o.fix) rest their lowest vertex far
    // below y=0; the procedural Locomotion plant silently compensated for that
    // offset every frame, but baked clips apply their hips tracks relative to
    // the skeleton and would leave the soldier sunk. Re-basing here is a no-op
    // for correctly-anchored rigs (SGT. FRANK sits at -0.002).
    if (sb2) cur.position.y -= sb2.min;
  } else cur.scale.setScalar(1 / (o.zoom || 1));      // no skeleton: only undo the lobby zoom
  cur.updateMatrixWorld(true);
  // walking / running / strafing, driven by update(dt, right m/s, forward m/s, sprint)
  wrap.userData.rig = new Locomotion(cur, posed?.refresh);
  // arm-IK re-seater for the baked-clip layer: after every animation frame
  // the hands snap back onto the rifle (the clips animate the whole body,
  // the gun stays parented to the holder)
  wrap.userData.aimArms = posed?.refresh || null;
  wrap.userData.gunState = posed?.state || null;
  wrap.userData.gunInfo = posed ? { gun: posed.gun, hand: posed.hand, chest: posed.chest } : null;
  wrap.userData.opId = o.id;
  wrap.userData.animRig = BAKED_RIG[o.id] || null;
  wrap.userData.weaponClass = weaponClass(gunDef);
  wrap.userData.weaponProfile = prof;   // weapon-class profile (tests / fxFire tuning)
  return wrap;
}


/**
 * First-person arms from the operator's OWN model: the equipped soldier is built, its geometry cut down to the
 * arm triangles (upper arm, forearm, hand, fingers) and its arm bones are two-bone-IK'd onto the first-person
 * viewmodel's wrists, so a robot shows robot arms and hands. Returns null when the skeleton has no arm bones
 * (the caller then keeps the classic glove arms).
 */

/** rest-pose hand frame (fingers direction F, palm normal P, bone rotation Q), kept in the wrapper's own frame */
function restHand(h, fo, wrap) {
  wrap.updateMatrixWorld(true);
  const wq = wrap.getWorldQuaternion(new Q()), inv = wq.clone().invert();
  const hp = wp(h), kids = h.children.filter((c) => c.isBone);
  const F = new V();
  if (kids.length) { for (const k of kids) F.add(wp(k)); F.multiplyScalar(1 / kids.length).sub(hp); } else F.copy(hp).sub(wp(fo));
  F.normalize();
  const P = new V(0, -1, 0); P.addScaledVector(F, -P.dot(F));
  if (P.lengthSq() < 1e-4) P.set(0, 0, 1);
  P.normalize();
  return { F: F.applyQuaternion(inv), P: P.applyQuaternion(inv), Q: inv.clone().multiply(h.getWorldQuaternion(new Q())), wrap };
}
const frameQ = (F, P) => new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(F, P, new V().crossVectors(F, P)));

/** turn the hand to the classic viewmodel hand's orientation (world quaternion `target`: model +Y = fingers, -X = palm),
 *  sharing half of the roll with the forearm so the wrist doesn't wring */
function turnHand(up, fo, ha, rest, target) {
  const wq = rest.wrap.getWorldQuaternion(new Q());
  const Fd = new V(0, 1, 0).applyQuaternion(target), Pd = new V(-1, 0, 0).applyQuaternion(target);
  const F0 = rest.F.clone().applyQuaternion(wq), P0 = rest.P.clone().applyQuaternion(wq);
  const D = frameQ(Fd, Pd).multiply(frameQ(F0, P0).invert()).multiply(wq.clone().multiply(rest.Q));
  const setHand = () => { ha.quaternion.copy(ha.parent.getWorldQuaternion(new Q()).invert().multiply(D)); ha.updateMatrixWorld(true); };
  setHand();
  const la = ha.position.clone().normalize();
  const rel = fo.getWorldQuaternion(new Q()).invert().multiply(D);
  const d = rel.x * la.x + rel.y * la.y + rel.z * la.z;
  const ang = 2 * Math.atan2(d, rel.w);
  const a = ((ang + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  fo.quaternion.multiply(new Q().setFromAxisAngle(la, a * 0.5));
  fo.updateMatrixWorld(true);
  setHand();
}

export async function buildFpArms(opId) {
  const wrap = await buildSoldier(opId, null);
  wrap.updateMatrixWorld(true);
  const B = {};
  wrap.traverse((o) => {
    if (!o.isBone) return;
    const c = clean(o.name);
    for (const k in BONE_RX) if (!B[k] && BONE_RX[k].test(c)) B[k] = o;
  });
  if (Object.keys(BONE_RX).some((k) => !B[k])) return null;
  const armBones = new Set();
  B.lUp.traverse((o) => armBones.add(o)); B.rUp.traverse((o) => armBones.add(o));
  let kept = 0;
  const drop = [];
  wrap.traverse((m) => {
    if (!m.isMesh) return;
    if (!m.isSkinnedMesh) { m.visible = false; return; }
    const g = m.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    if (!si || !sw) { m.visible = false; return; }
    const bones = m.skeleton.bones;
    const dom = (v) => { let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; bi = si.getComponent(v, k); } } return bones[bi]; };
    const isArm = new Uint8Array(g.attributes.position.count);
    for (let v = 0; v < isArm.length; v++) isArm[v] = armBones.has(dom(v)) ? 1 : 0;
    const idx = g.index ? g.index.array : null;
    const tri = (i) => (idx ? [idx[i], idx[i + 1], idx[i + 2]] : [i, i + 1, i + 2]);
    const total = idx ? idx.length : g.attributes.position.count;
    const groups = g.groups.length ? g.groups : [{ start: 0, count: total, materialIndex: 0 }];
    const out = [], ng = [];
    for (const gr of groups) {
      const st = out.length;
      for (let i = gr.start; i < gr.start + gr.count && i + 2 < total; i += 3) {
        const [a, b, c] = tri(i);
        if (isArm[a] && isArm[b] && isArm[c]) out.push(a, b, c);
      }
      if (out.length > st) ng.push({ start: st, count: out.length - st, materialIndex: gr.materialIndex });
    }
    if (!out.length) { m.visible = false; return; }
    const g2 = new THREE.BufferGeometry();
    for (const [n, a] of Object.entries(g.attributes)) g2.setAttribute(n, a);
    g2.setIndex(out.length > 65535 ? new THREE.Uint32BufferAttribute(out, 1) : new THREE.Uint16BufferAttribute(out, 1));
    for (const gr of ng) g2.addGroup(gr.start, gr.count, gr.materialIndex);
    m.geometry = g2; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = false;
    kept += out.length / 3;
  });
  if (kept < 30) return null;
  const rest = { r: restHand(B.rHa, B.rFo, wrap), l: restHand(B.lHa, B.lFo, wrap) };
  const sh = new V().addVectors(wp(B.lUp), wp(B.rUp)).multiplyScalar(0.5);
  const pole = new V(), tgt = new V();
  return {
    root: wrap, B,
    /** put the body's shoulders at `shoulder` (world), facing yaw, then reach both hands for the wrist targets */
    place(shoulder, yaw) {
      wrap.rotation.y = yaw;
      wrap.position.set(0, 0, 0); wrap.updateMatrixWorld(true);
      const c = new V().addVectors(wp(B.lUp), wp(B.rUp)).multiplyScalar(0.5);
      wrap.position.copy(shoulder).sub(c); wrap.updateMatrixWorld(true);
    },
    reach(rTarget, lTarget, rPole, lPole, rHandQ, lHandQ) {
      solveArm(B.rUp, B.rFo, B.rHa, rTarget, rPole);
      solveArm(B.lUp, B.lFo, B.lHa, lTarget, lPole);
      if (rHandQ) turnHand(B.rUp, B.rFo, B.rHa, rest.r, rHandQ);
      if (lHandQ) turnHand(B.lUp, B.lFo, B.lHa, rest.l, lHandQ);
    },
    shoulderY: sh.y
  };
}
