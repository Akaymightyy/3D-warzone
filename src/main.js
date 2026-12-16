/**
 * OVERGROWN WARZONE — Three.js FPS environment
 * Boot: renderer → world (GLB assets) → player + weapon → loop.
 */
import './style.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CONFIG } from './config.js';
import { Quality, createRenderer } from './core/renderer.js';
import { AudioFX } from './core/audio.js';
import { buildWorld } from './world/index.js';
import { FPControls } from './player/controls.js';
import { Weapon } from './player/weapon.js';
import { HUD } from './ui/hud.js';

const container = document.getElementById('app');
const hud = new HUD(document.body);
const quality = new Quality();
const audio = new AudioFX();

const { renderer, scene, camera, applyTier } = createRenderer(container, quality);
scene.add(camera);

hud.setProgress(0.04, 'compiling world...');
hud.onQuality = (idx) => {
  if (idx === 0) { quality.locked = false; }              // AUTO
  else quality.setTier(idx - 1, true);                    // LOW/MED/HIGH
  applyTier();
};

/* ------------------------------------------------------------- boot */
(async () => {
  hud.setProgress(0.08, 'growing the overgrown district...');
  const ctx = { scene, quality };
  const world = await buildWorld(ctx, (p, msg) => {
    hud.setProgress(0.08 + p * 0.72, msg || 'loading assets...');
  });

  hud.setProgress(0.86, 'arming operator...');
  const controls = new FPControls(camera, renderer.domElement, world.obstacles, hud);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const weapon = new Weapon(camera, controls, audio, quality, world.shootables, hud);
  await weapon.load(loader);
  hud.setProgress(1, 'ready');

  // wire input events
  controls.onFire = () => weapon.tryFire();
  controls.onAds = (v) => weapon.setAds(v);
  controls.onReload = () => weapon.reload();
  controls.onPause = () => hud.showPause();
  hud.onStart = () => { audio.init(); controls.lock(); };
  hud.onResume = () => controls.lock();
  hud.onFire = () => weapon.tryFire();
  hud.onReload = () => weapon.reload();

  // mouse ADS via right button already handled in controls
  // keyboard R reload handled in controls

  setTimeout(() => hud.showStart(), 250);

  // debug hook (used during development)
  window.__WZ__ = { scene, camera, renderer, quality, world, weapon, controls, THREE };

  /* ----------------------------------------------------------- loop */
  const clock = new THREE.Clock();
  let fpsSmooth = 60;
  let lastTier = quality.current;

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    controls.update(dt);
    weapon.update(dt, controls.moveState);
    world.sky.update(dt);
    world.smoke.update(dt, t);

    // adaptive quality
    fpsSmooth = THREE.MathUtils.lerp(fpsSmooth, 1 / Math.max(dt, 1e-4), 0.05);
    quality.sample(dt, fpsSmooth);
    if (quality.current !== lastTier) {
      lastTier = quality.current;
      applyTier();
    }

    renderer.render(scene, camera);
    weapon.renderViewmodel(renderer);
  });
})().catch((err) => {
  console.error(err);
  hud.setProgress(1, `error: ${err.message}`);
});
