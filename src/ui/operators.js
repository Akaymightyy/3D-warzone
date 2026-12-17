/**
 * OPERATORS — skin shop + 3D preview (main menu tab).
 * Models load only when the pane opens (they are ~1 MB each), preview uses its
 * own small renderer that is disposed when the pane closes.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export const OPERATORS = [
  { id: 'recruit', name: 'RECRUIT', tag: 'STANDARD ISSUE', price: 0, file: null },
  { id: 'scout', name: 'SCOUT', tag: 'LIGHT RIG', price: 800, file: '/models/skins/army_lowpoly.glb', fix: [0, 0, Math.PI / 2] },
  { id: 'trooper', name: 'TROOPER', tag: 'FULL UNIFORM', price: 1500, file: '/models/skins/army_uniform.glb', zoom: 1.6 },
  { id: 'frank', name: 'SGT. FRANK', tag: 'SPECIAL FORCES', price: 3000, file: '/models/skins/army_frank.glb', zoom: 1.6 }
];
const KEY = 'wz.operators.v1';

export function createOperators({ game, audio, menus }) {
  let st = { owned: ['recruit'], equipped: 'recruit' };
  try { st = { ...st, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { /* first run */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private mode */ } };
  const credits = () => game.supplies?.credits ?? 0;

  const pane = document.createElement('div');
  pane.className = 'mm-panel';
  pane.dataset.pane = 'operators';
  pane.hidden = true;
  menus.main.querySelector('.mm-panel').parentElement.appendChild(pane);
  const link = document.createElement('button');
  link.textContent = 'OPERATORS';
  menus.main.querySelector('.mm-links').prepend(link);

  let sel = Math.max(0, OPERATORS.findIndex((o) => o.id === st.equipped));
  let pv = null;                       // live preview {renderer, raf, ...}
  const cache = new Map();
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);

  function stopPreview() {
    if (!pv) return;
    cancelAnimationFrame(pv.raf);
    pv.renderer.dispose();
    pv = null;
  }

  async function loadModel(o) {
    if (cache.has(o.id)) return cache.get(o.id);
    const g = await loader.loadAsync(o.file);
    const root = g.scene;
    if (o.fix) root.rotation.set(...o.fix);
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const k = (1.8 * (o.zoom || 1)) / Math.max(size.y, 1e-6);
    const holder = new THREE.Group();
    root.scale.multiplyScalar(k);
    holder.add(root);
    const b2 = new THREE.Box3().setFromObject(holder);
    root.position.set(-(b2.min.x + b2.max.x) / 2, -b2.min.y, -(b2.min.z + b2.max.z) / 2);
    root.traverse((m) => { m.frustumCulled = false; });
    const out = { holder, clips: g.animations, root };
    cache.set(o.id, out);
    return out;
  }

  async function showModel(o) {
    if (!pv) return;
    const my = ++pv.token;
    pv.scene.remove(pv.cur); pv.cur = null; pv.mixer = null;
    pv.msg.hidden = !!o.file ? true : false;
    pv.msg.textContent = o.file ? '' : 'STANDARD ISSUE — NO SKIN';
    if (!o.file) return;
    pv.msg.hidden = false; pv.msg.textContent = 'LOADING…';
    try {
      const m = await loadModel(o);
      if (!pv || my !== pv.token) return;
      pv.cur = m.holder; pv.scene.add(m.holder);
      if (m.clips[0]) {
        pv.mixer = new THREE.AnimationMixer(m.root);
        pv.mixer.clipAction(m.clips[0]).play();
      }
      pv.msg.hidden = true;
    } catch (e) {
      if (pv) pv.msg.textContent = 'PREVIEW UNAVAILABLE';
    }
  }

  function startPreview(canvas, msg) {
    stopPreview();
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x2a2a22, 1.6));
    const key = new THREE.DirectionalLight(0xfff0d8, 2.4); key.position.set(2, 3, 3); scene.add(key);
    const rim = new THREE.DirectionalLight(0x7fb6ff, 1.2); rim.position.set(-3, 2, -2); scene.add(rim);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    cam.position.set(0, 1.05, 5.2); cam.lookAt(0, 0.95, 0);
    const clock = new THREE.Clock();
    pv = { renderer, scene, cam, msg, token: 0, cur: null, mixer: null, raf: 0 };
    const tick = () => {
      pv.raf = requestAnimationFrame(tick);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (w && h && (canvas.width !== Math.round(w * renderer.getPixelRatio()))) {
        renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
      }
      const dt = clock.getDelta();
      if (pv.mixer) pv.mixer.update(dt);
      if (pv.cur) pv.cur.rotation.y += dt * 0.5;
      renderer.render(scene, cam);
    };
    tick();
  }

  function draw() {
    const o = OPERATORS[sel];
    const owned = st.owned.includes(o.id);
    const eq = st.equipped === o.id;
    const can = credits() >= o.price;
    pane.innerHTML = `
      <h3 class="mm-h">OPERATORS &middot; ${credits()} CREDITS</h3>
      <div class="lo op">
        <div class="lo-list">${OPERATORS.map((x, i) => `
          <button class="lo-card ${i === sel ? 'on' : ''}" data-i="${i}">
            <div class="n">${x.name}</div>
            <div class="s">${st.equipped === x.id ? 'EQUIPPED' : st.owned.includes(x.id) ? 'OWNED' : x.price + ' CREDITS'}</div>
          </button>`).join('')}</div>
        <div class="lo-det">
          <div class="op-view"><canvas class="op-cv"></canvas><div class="op-msg"></div></div>
          <h4>${o.name} &middot; <span class="op-tag">${o.tag}</span></h4>
          <button class="lo-btn ${eq ? 'done' : ''}" id="opact" ${!owned && !can ? 'disabled' : ''}>
            ${eq ? 'EQUIPPED' : owned ? 'EQUIP' : can ? `BUY &middot; ${o.price}` : `NEED ${o.price - credits()} MORE CREDITS`}</button>
        </div>
      </div>`;
    pane.querySelectorAll('.lo-card').forEach((c) =>
      c.addEventListener('click', () => { sel = +c.dataset.i; draw(); }));
    pane.querySelector('#opact').addEventListener('click', () => {
      if (!owned) {
        if (!game.supplies?.spend(o.price)) return;
        st.owned.push(o.id); audio.pickupBlip?.();
      }
      st.equipped = o.id; save(); draw();
    });
    startPreview(pane.querySelector('.op-cv'), pane.querySelector('.op-msg'));
    showModel(o);
  }

  link.addEventListener('click', () => { draw(); menus._tab('operators'); });
  // stop the preview renderer whenever the sheet switches away
  const orig = menus._tab.bind(menus);
  menus._tab = (name) => { if (name !== 'operators') stopPreview(); return orig(name); };

  return { equipped: () => st.equipped, owned: () => [...st.owned] };
}
