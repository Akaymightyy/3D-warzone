/**
 * Shared operator catalogue + a small reusable 3D turntable (used by the home
 * screen hero and the OPERATORS pane). Models are fetched on demand and cached.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export const OPERATORS = [
  { id: 'recruit', name: 'RECRUIT', tag: 'STANDARD ISSUE', price: 0, file: '/models/skins/army_lowpoly.glb', fix: [0, 0, Math.PI / 2], face: Math.PI },
  { id: 'trooper', name: 'TROOPER', tag: 'FULL UNIFORM', price: 1200, file: '/models/skins/army_uniform.glb', zoom: 1.3 },
  { id: 'frank', name: 'SGT. FRANK', tag: 'SPECIAL FORCES', price: 3000, file: '/models/skins/army_frank.glb', zoom: 1.4 }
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
  root.traverse((m) => { m.frustumCulled = false; });
  const out = { holder, clips: g.animations, root };
  cache.set(o.id, out);
  return out;
}

/**
 * opts.spin  – turntable speed (rad/s), 0 for a fixed pose
 * opts.cam   – [y, z, lookY]
 */
export function createOpView(canvas, msgEl, opts = {}) {
  const spin = opts.spin ?? 0.5;
  const sway = opts.sway || 0;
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

  async function show(o) {
    const my = ++token;
    if (cur) scene.remove(cur);
    cur = null; mixer = null;
    if (!o?.file) { say(''); return; }
    say('LOADING…');
    try {
      const m = await loadModel(o);
      if (!alive || my !== token) return;
      cur = cloneSkinned(m.holder);            // each view gets its own copy
      face = o.face || 0; cur.rotation.y = face; scene.add(cur);
      if (m.clips[0]) { mixer = new THREE.AnimationMixer(cur.children[0]); mixer.clipAction(m.clips[0]).play(); }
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
