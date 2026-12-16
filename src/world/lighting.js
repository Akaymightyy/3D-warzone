/**
 * Storm lighting: overcast hemisphere + a dim sun punching through,
 * with a tight shadow camera over the playable street.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';

export function buildLighting(scene) {
  const m = CONFIG.mood;

  const hemi = new THREE.HemisphereLight(m.hemiSky, m.hemiGround, 1.0);
  scene.add(hemi);
  // soft base ambient so vertical facades never go black under overcast
  const amb = new THREE.AmbientLight(0x8d949c, 0.55);
  scene.add(amb);

  const sun = new THREE.DirectionalLight(m.sunColor, m.sunIntensity);
  sun.position.set(...m.sunPosition);
  sun.target.position.set(...m.sunTarget);
  scene.add(sun);
  scene.add(sun.target);

  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.userData.shadowSizes = true; // marker for quality tier swapping
  const cam = sun.shadow.camera;
  cam.left = -30; cam.right = 30;
  cam.top = 34; cam.bottom = -34;
  cam.near = 4; cam.far = 170;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;

  // faint cool fill from the opposite side (keeps shadows from going black)
  const fill = new THREE.DirectionalLight(0x8fa2b5, 0.22);
  fill.position.set(-14, 22, 30);
  scene.add(fill);

  // facade fills — one per street side so brick faces catch light
  // (kept gentle so large yard surfaces don't blow out to white)
  const fillL = new THREE.DirectionalLight(0xb6c0ca, 1.15);
  fillL.position.set(-26, 24, -8);
  fillL.target.position.set(-7, 0, -10);
  scene.add(fillL); scene.add(fillL.target);

  const fillR = new THREE.DirectionalLight(0xb6c0ca, 1.15);
  fillR.position.set(26, 24, -14);
  fillR.target.position.set(7, 0, -12);
  scene.add(fillR); scene.add(fillR.target);

  return { sun, hemi, fill, fillL, fillR, amb };
}
