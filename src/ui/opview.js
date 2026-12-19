/**
 * Shared operator catalogue + a small reusable 3D turntable (used by the home
 * screen hero and the OPERATORS pane). Models are fetched on demand and cached.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { buildGun } from '../player/procguns.js';

export const OPERATORS = [
  { id: 'recruit', name: 'RECRUIT', tag: 'STANDARD ISSUE', price: 0, file: '/models/skins/army_lowpoly.glb', fix: [0, 0, Math.PI / 2], face: Math.PI },
  { id: 'trooper', name: 'TROOPER', tag: 'FULL UNIFORM', price: 1200, file: '/models/skins/army_uniform.glb', zoom: 1.3 },
  { id: 'frank', name: 'SGT. FRANK', tag: 'SPECIAL FORCES', price: 3000, file: '/models/skins/army_frank.glb', zoom: 1.15 }
];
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

async function loadModel(o) {
  if (cache.has(o.id)) return cache.get(o.id);
  const g = await loader.loadAsync(o.file);
  const root = g.scene;
  if (o.fix) root.rotation.set(...o.fix);
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  root.scale.multiplyScalar((1.8 * (o.zoom || 1)) / Math.max(size.y, 1e-6));
  const holder = new THREE.Group();
  holder.add(root);
  const b2 = new THREE.Box3().setFromObject(holder);
  root.position.set(-(b2.min.x + b2.max.x) / 2, -b2.min.y, -(b2.min.z + b2.max.z) / 2);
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
  lUp: /^(lupperarm|mixamorigleftarm)\d/, lFo: /^(lforearm|mixamorigleftforearm)/, lHa: /^(lhand|mixamoriglefthand)\d/,
  rUp: /^(rupperarm|mixamorigrightarm)\d/, rFo: /^(rforearm|mixamorigrightforearm)/, rHa: /^(rhand|mixamorigrighthand)\d/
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

/**
 * Pose a skinned soldier in a low-ready stance holding `gun` (an Object3D, muzzle toward -Z).
 * Works from the skeleton itself, so it fits any rigged biped (Mixamo, Biped, …).
 * Returns the yaw that turns the soldier to face +Z (the camera).
 */
function poseWithGun(holder, gunObj, gunLen) {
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
  const g = fwd.clone().multiplyScalar(0.90).addScaledVector(up, -0.42).addScaledVector(side, 0.12).normalize();
  const gz = g.clone().negate();
  const gx = new V().crossVectors(up, gz).normalize();
  const gy = new V().crossVectors(gz, gx).normalize();
  const len = gunLen * Math.max(A, 0.62 * C.y);   // stylised bodies have short arms: scale the gun by body height too
  const stock = C.clone().addScaledVector(side, -0.10 * A).addScaledVector(up, -0.22 * A).addScaledVector(fwd, 0.10 * A);
  const centre = stock.clone().addScaledVector(g, 0.5 * len);
  gunObj.scale.setScalar(len);                                   // caller pre-normalises to unit length
  gunObj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(gx, gy, gz));
  gunObj.position.copy(centre);
  holder.add(gunObj);

  const rHand = stock.clone().addScaledVector(g, 0.28 * len).addScaledVector(gy, -0.09 * A);   // pistol grip
  const lHand = stock.clone().addScaledVector(g, 0.52 * len).addScaledVector(gy, -0.04 * A);   // handguard
  solveArm(B.rUp, B.rFo, B.rHa, rHand, side.clone().multiplyScalar(-0.5).addScaledVector(up, -1).addScaledVector(fwd, -0.4));
  solveArm(B.lUp, B.lFo, B.lHa, lHand, side.clone().multiplyScalar(0.6).addScaledVector(up, -1).addScaledVector(fwd, -0.2));
  return -Math.atan2(fwd.x, fwd.z);
}

const gunCache = new Map();
async function loadGun(def) {
  const ck = def.file || def.proc;
  if (gunCache.has(ck)) return gunCache.get(ck);
  const m = def.proc ? buildGun(def.proc) : (await loader.loadAsync('/models/' + def.file)).scene;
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

  async function show(o, gunDef) {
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
      cur.rotation.y = 0; scene.add(cur); cur.updateMatrixWorld(true);
      let posed = null;
      if (gun) posed = poseWithGun(cur, cloneSkinned(gun), (gunDef.fitLength ?? 1) * 1.0);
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
    if (cur && spin) cur.rotation.y += dt * spin;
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
  const m = await loadModel(o);
  const gun = gunDef ? await loadGun(gunDef).catch(() => null) : null;
  const cur = cloneSkinned(m.holder);
  cur.updateMatrixWorld(true);
  let posed = null;
  if (gun) posed = poseWithGun(cur, cloneSkinned(gun), (gunDef.fitLength ?? 1) * 1.0);
  cur.rotation.y = (posed ?? o.face ?? 0) + Math.PI;
  const wrap = new THREE.Group(); wrap.add(cur);
  wrap.traverse((x) => { x.frustumCulled = false; });
  wrap.userData.legs = makeLegRig(wrap);
  return wrap;
}

/** Procedural walk/run for Mixamo-named rigs (Sgt. Frank): swings the legs in character space,
 *  so it works whatever the bones' local axes are. The IK-posed arms/gun are not touched. */
function makeLegRig(wrap) {
  const B = {};
  const rx = { rU: /rightupleg/, rL: /rightleg\d/, rF: /rightfoot/, lU: /leftupleg/, lL: /leftleg\d/, lF: /leftfoot/ };
  wrap.traverse((o) => {
    if (!o.isBone) return;
    const c = clean(o.name);
    for (const k in rx) if (!B[k] && rx[k].test(c)) B[k] = o;
  });
  if (!['rU', 'rL', 'lU', 'lL'].every((k) => B[k])) return null;
  const rest = {};
  for (const k in B) rest[k] = B[k].quaternion.clone();
  const axis = new V(), pq = new Q(), dq = new Q();
  // rotate `bone` by `ang` about the character's side axis (world X of the wrap), whatever its local axes
  const swing = (k, ang) => {
    const bone = B[k];
    wrap.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(pq);
    wrap.getWorldQuaternion(dq);
    axis.set(1, 0, 0).applyQuaternion(dq).applyQuaternion(pq.invert());
    bone.quaternion.copy(rest[k]).premultiply(new Q().setFromAxisAngle(axis, ang));
  };
  // find which sign swings the foot FORWARD (-Z of the wrap): probe once
  wrap.updateMatrixWorld(true);
  const f0 = wp(B.rF || B.rL).clone();
  swing('rU', 0.5); wrap.updateMatrixWorld(true);
  const f1 = wp(B.rF || B.rL);
  const fwd = new V(0, 0, -1).applyQuaternion(wrap.getWorldQuaternion(new Q()));
  const sgn = f1.clone().sub(f0).dot(fwd) > 0 ? 1 : -1;
  B.rU.quaternion.copy(rest.rU); wrap.updateMatrixWorld(true);
  /** phase: radians, amt: 0 idle..1 walk, run: 0..1 */
  return (phase, amt, run) => {
    const A = (0.5 + 0.35 * run) * amt, K = (0.7 + 0.6 * run) * amt;
    const sr = Math.sin(phase), sl = Math.sin(phase + Math.PI);
    swing('rU', sgn * A * sr);   swing('lU', sgn * A * sl);
    // knee folds backwards while the leg swings back/lifts
    swing('rL', -sgn * K * Math.max(0, Math.cos(phase)));
    swing('lL', -sgn * K * Math.max(0, Math.cos(phase + Math.PI)));
  };
}
