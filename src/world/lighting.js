/**
 * Storm lighting: overcast hemisphere + a dim sun punching through,
 * with a tight shadow camera over the playable street.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';

export function buildLighting(scene) {
  const m = CONFIG.mood;

  const hemi = new THREE.HemisphereLight(m.hemiSky, m.hemiGround, m.hemiK ?? 1.0);
  scene.add(hemi);
  // soft base ambient so vertical facades never go black under overcast
  const amb = new THREE.AmbientLight(0x8d949c, m.ambIntensity ?? 0.55);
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
  cam.left = -34; cam.right = 34;
  cam.top = 38; cam.bottom = -38;
  cam.near = 4; cam.far = 190;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;

  // faint cool fill from the opposite side (keeps shadows from going black)
  const fill = new THREE.DirectionalLight(0x8fa2b5, 0.22);
  fill.position.set(-14, 22, 30);
  scene.add(fill);

  // facade fills — one per street side so brick faces catch light
  // (kept gentle so large yard surfaces don't blow out to white)
  const fillL = new THREE.DirectionalLight(0xb6c0ca, m.facadeFill ?? 1.15);
  fillL.position.set(-26, 24, -8);
  fillL.target.position.set(-7, 0, -10);
  scene.add(fillL); scene.add(fillL.target);

  const fillR = new THREE.DirectionalLight(0xb6c0ca, m.facadeFill ?? 1.15);
  fillR.position.set(26, 24, -14);
  fillR.target.position.set(7, 0, -12);
  scene.add(fillR); scene.add(fillR.target);

  // ---- shadow follow: keep the tight shadow frustum centred on the
  // player as they move between districts (offset preserves sun direction)
  const sunOffset = new THREE.Vector3(
    m.sunPosition[0] - m.sunTarget[0],
    m.sunPosition[1] - m.sunTarget[1],
    m.sunPosition[2] - m.sunTarget[2]
  );
  // Texel-grid snapping: the sun direction never changes, so the light-view
  // rotation is fixed. Snapping the follow target to whole texels in that
  // fixed space kills the sub-texel shimmer while walking and lets the
  // renderer skip shadow-map updates when the player stands still.
  const _viewRot = new THREE.Matrix4();
  const _viewRotInv = new THREE.Matrix4();
  const _lp = new THREE.Vector3();
  _viewRot.lookAt(new THREE.Vector3(0, 0, 0), sunOffset.clone().negate().normalize(), new THREE.Vector3(0, 1, 0));
  _viewRotInv.copy(_viewRot).invert();
  let lastSX = Infinity, lastSZ = Infinity;
  let cellMoved = true;
  function followPlayer(x, z) {
    const cam = sun.shadow.camera;
    const tex = (cam.right - cam.left) / sun.shadow.mapSize.x;
    _lp.set(x, 0, z).applyMatrix4(_viewRot);
    _lp.x = Math.round(_lp.x / tex) * tex;
    _lp.y = Math.round(_lp.y / tex) * tex;
    _lp.applyMatrix4(_viewRotInv);
    sun.target.position.copy(_lp);
    sun.position.copy(_lp).add(sunOffset);
    cellMoved = _lp.x !== lastSX || _lp.z !== lastSZ;
    lastSX = _lp.x; lastSZ = _lp.z;
  }
  // true when the snapped shadow cell moved this frame (shadow map must be
  // re-rendered under autoUpdate=false). Caller combines with an "actor is
  // moving nearby" check and a 4 Hz keep-alive so slow world changes
  // (doors, fires) never leave stale shadows.
  function shadowCellMoved() { return cellMoved; }

  return { sun, hemi, fill, fillL, fillR, amb, followPlayer, shadowCellMoved };
}
