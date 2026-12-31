/**
 * Renderer + adaptive quality manager (Android friendly).
 * Tiers: 0 low / 1 med / 2 high — auto-drops resolution if FPS tanks.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';

export class Quality {
  constructor() {
    this.tier = -1; // -1 = auto
    this.autoTier = 1;
    this.locked = false;
    this._samples = [];
    this._t = 0;
  }
  get current() { return this.locked ? this.tier : this.autoTier; }
  setTier(t, lock = true) {
    this.tier = t;
    this.locked = lock;
    this.autoTier = t;
  }
  /** called every frame; adjusts auto tier from fps samples */
  sample(dt, fps) {
    if (this.locked) return;
    this._t += dt;
    if (this._t > 0.5) {
      this._samples.push(fps);
      this._t = 0;
      if (this._samples.length >= 6) {
        const avg = this._samples.reduce((a, b) => a + b, 0) / this._samples.length;
        if (avg < 26 && this.autoTier > 0) { this.autoTier--; this._samples.length = 0; }
        else if (avg > 55 && this.autoTier < 1) { this.autoTier++; this._samples.length = 0; }
        else this._samples.length = 0;
      }
    }
  }
}

export const PHONE = window.matchMedia('(pointer: coarse)').matches;

export function createRenderer(container, quality) {
  const renderer = new THREE.WebGLRenderer({
    antialias: !PHONE,
    powerPreference: 'high-performance',
    stencil: false
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = CONFIG.mood.exposure;
  renderer.shadowMap.enabled = !PHONE;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // shadow budget: the map is re-rendered only when flagged per frame
  // (player cell moved / actor moving nearby / 4 Hz keep-alive) instead of
  // every single frame — standing still costs zero shadow-pass draws
  renderer.shadowMap.autoUpdate = false;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(CONFIG.mood.fogColor, CONFIG.mood.fogDensity);
  scene.background = new THREE.Color(CONFIG.mood.fogColor);

  const camera = new THREE.PerspectiveCamera(
    CONFIG.weapon.hipFov,
    window.innerWidth / window.innerHeight,
    0.08,
    420
  );

  function applyTier() {
    const t = quality.current;
    const cap = PHONE ? Math.min(1.35, CONFIG.quality.pixelRatioCap) : CONFIG.quality.pixelRatioCap;
    const dpr = Math.min(window.devicePixelRatio || 1, cap);
    renderer.setPixelRatio(dpr * CONFIG.quality.pixelRatioMul[t]);
    // phones: sun shadows from the medium tier up (AUTO drops the tier — and the shadows — if frames sag)
    renderer.shadowMap.enabled = !PHONE || t >= 1;
    if (renderer.shadowMap.type !== THREE.PCFSoftShadowMap) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    renderer.shadowMap.needsUpdate = true;   // (re)fill the map after any tier swap
    camera.fov = camera.userData.ads ? CONFIG.weapon.adsFov : CONFIG.weapon.hipFov;
    camera.updateProjectionMatrix();
    scene.traverse((o) => {
      if (o.isLight && o.shadow && o.userData.shadowSizes) {
        const size = CONFIG.quality.shadowMapSize[t];
        if (o.shadow.mapSize.x !== size) {
          o.shadow.mapSize.set(size, size);
          if (o.shadow.map) { o.shadow.map.dispose(); o.shadow.map = null; }
        }
      }
    });
  }
  quality.applyTier = applyTier;
  applyTier();

  const resize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    applyTier();
  };
  window.addEventListener('resize', resize);
  window.visualViewport?.addEventListener('resize', resize);
  // iPhones report the new size late after turning, so measure again
  window.addEventListener('orientationchange', () => [100, 400, 900].forEach((ms) => setTimeout(resize, ms)));
  // stop pinch-zoom in Safari, which ignores the viewport setting
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  return { renderer, scene, camera, applyTier };
}
