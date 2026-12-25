/** Preview page: every soldier, with buttons for idle / walk / run / strafe / back / down. Drag to turn the view. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Locomotion, skinnedBounds } from './player/locomotion.js';
import { autoRig } from './player/autorig.js';
import { buildSoldier } from './ui/opview.js';
import { CONFIG } from './config.js';

const CHARS = [
  { id: 'recruit', name: 'RECRUIT', op: 'recruit' },
  { id: 'frank', name: 'SGT. FRANK', op: 'frank' },
  { id: 'trooper', name: 'TROOPER', op: 'trooper' },
  { id: 'business', name: 'BUSINESS', file: 'business_male_01.glb' },
  { id: 'military', name: 'MILITARY', file: 'military_male_03.glb' },
  { id: 'scifi', name: 'SCI-FI', file: 'scifi_soldier.glb', auto: true },
  { id: 'robot', name: 'ROBOT', file: 'robot_soldier.glb', auto: true }
];
const ACTS = {
  IDLE: [0, 0], WALK: [0, 4.6], RUN: [0, 7.2], BACK: [0, -4.6], STRAFE: [4.6, 0], DOWN: [0, 0]
};

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x56606a);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(2, 4, 3); scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x3a3f36 }));
floor.rotation.x = -Math.PI / 2; scene.add(floor);
const grid = new THREE.GridHelper(40, 40, 0x000000, 0x1c201a); grid.position.y = 0.003; scene.add(grid);
const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
let orbit = Math.PI + 0.55;                 // start from the front, slightly to the side
const resize = () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
};
addEventListener('resize', resize); resize();
let drag = null;
renderer.domElement.addEventListener('pointerdown', (e) => { drag = e.clientX; });
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointermove', (e) => { if (drag !== null) { orbit -= (e.clientX - drag) * 0.01; drag = e.clientX; } });

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
let current = null, act = 'RUN', rigObj = null;
const msg = document.getElementById('msg');

async function build(c) {
  if (c.op) return buildSoldier(c.op, CONFIG.weapons[0]);           // the game's own soldiers, holding the rifle
  const gl = await loader.loadAsync('/models/skins/' + c.file);
  let model = gl.scene;
  if (c.auto) model = autoRig(model);
  model.traverse((o) => { o.frustumCulled = false; });
  const holder = new THREE.Group(); holder.add(model);
  holder.rotation.y = Math.PI;                                      // these files face +Z, the rig wants -Z
  holder.updateMatrixWorld(true);
  const sb = skinnedBounds(holder);
  if (sb) holder.scale.setScalar(1.8 / (sb.max - sb.min));
  holder.updateMatrixWorld(true);
  const wrap = new THREE.Group(); wrap.add(holder);
  wrap.userData.rig = new Locomotion(holder, null);
  return wrap;
}

async function pick(c) {
  msg.style.display = 'block'; msg.textContent = 'LOADING ' + c.name + '…';
  if (current) { scene.remove(current); current = null; rigObj = null; }
  document.querySelectorAll('#chars button').forEach((b) => b.classList.toggle('on', b.dataset.id === c.id));
  try {
    current = await build(c);
    rigObj = current.userData.rig;
    scene.add(current);
    setAct(act);
    msg.style.display = 'none';
  } catch (err) { msg.textContent = 'FAILED: ' + (err.message || err); console.error(err); }
}
function setAct(a) {
  act = a;
  document.querySelectorAll('#acts button').forEach((b) => b.classList.toggle('on', b.textContent === a));
  rigObj?.setDown(a === 'DOWN');
}

const charsEl = document.getElementById('chars');
for (const c of CHARS) {
  const b = document.createElement('button'); b.textContent = c.name; b.dataset.id = c.id;
  b.addEventListener('click', () => pick(c)); charsEl.appendChild(b);
}
const actsEl = document.getElementById('acts');
for (const a of Object.keys(ACTS)) {
  const b = document.createElement('button'); b.textContent = a; b.addEventListener('click', () => setAct(a)); actsEl.appendChild(b);
}

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  const [vr, vf] = ACTS[act];
  if (rigObj) rigObj.update(dt, vr, vf, act === 'RUN');
  // the ground slides under the soldier at his speed, so the feet look planted
  grid.position.z = (grid.position.z + vf * dt) % 1;
  grid.position.x = (grid.position.x - vr * dt) % 1;
  const lowDown = act === 'DOWN' ? 0.2 : 0.9;
  camera.position.set(Math.sin(orbit) * 5, 1.4, Math.cos(orbit) * 5);
  camera.lookAt(0, lowDown, 0);
  if (current && act === 'DOWN') { current.rotation.x = Math.min(Math.PI / 2, current.rotation.x + dt * 3); current.position.y = Math.min(0.22, current.position.y + dt); }
  else if (current) { current.rotation.x = Math.max(0, current.rotation.x - dt * 3); current.position.y = Math.max(0, current.position.y - dt); }
  renderer.render(scene, camera);
});
pick(CHARS[3]); // start with something that has free arms
