/**
 * Phone shadow budget (phone perf task 1).
 *
 * Census of STATIC shadow casters, taken once right after the world is built
 * and merged (before truck/HMMWV/zombie/soldier/avatar pools spawn, so the
 * census never captures dynamic entities — those keep casting untouched).
 *
 * On phone tiers (<= 1):
 *  - tiny props (bounding-sphere radius < 1.3 m) stop casting: their shadows
 *    are sub-texel noise at 1024 px over the 68 x 76 m sun frustum;
 *  - static casters farther than 60 m stop casting: the frustum half-diagonal
 *    is ~51 m, so anything beyond 60 m can never be drawn into the sun map
 *    (it only cost CPU traversal every shadow update).
 * Tier 2 (desktop) restores every census caster.
 *
 * Cheap: one pass over the cached census array (~800 entries on Breakwater),
 * called on a 0.5 s ticker from the main loop.
 */
import * as THREE from 'three';

const CENSUS = [];
let tagged = false;
const _v = new THREE.Vector3();

/** Walk the scene once and cache every static mesh that casts shadows. */
export function censusStaticShadowCasters(scene) {
  if (tagged) return CENSUS.length;
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const bs = o.geometry.boundingSphere;
    const center = bs.center.clone().applyMatrix4(o.matrixWorld);
    const scale = o.getWorldScale(_v.set(1, 1, 1));
    const r = bs.radius * Math.max(scale.x, scale.y, scale.z, 1e-6);
    CENSUS.push({ o, x: center.x, z: center.z, r });
  });
  tagged = true;
  return CENSUS.length;
}

/**
 * Apply the phone shadow budget. Returns the net number of shadow-pass casters
 * turned OFF (negative = fewer casters than before).
 */
export function applyShadowBudget(playerX, playerZ, tier) {
  if (!tagged) return 0;
  let off = 0;
  const full = tier >= 2;
  for (const c of CENSUS) {
    const want = full || (c.r >= 1.3 && Math.hypot(c.x - playerX, c.z - playerZ) <= 60);
    if (c.o.castShadow !== want) {
      c.o.castShadow = want;
      if (!want) off++;
    }
  }
  return off;
}
