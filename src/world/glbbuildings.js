/**
 * GLB buildings — the Mint CC0 shell models (factory / school / hospital /
 * warehouse) placed as solid combat-cover blocks. Zones declare them in
 * CONFIG.glbBuildings = [{ file, x, z, rotY, len }]; the model files are
 * fetched through buildWorld's awaited batch (index.js pushes them into the
 * loading list), so they join the static merge and the shadow census.
 *
 * Registration contract (see ENV_ASSET_AUDIT.md §2.4):
 *  - meshes: castShadow + receiveShadow + userData.shootable → shootables
 *  - full-height AABB obstacle rect from the rotated footprint (AI + bullets)
 * Placement coordinates come from scripts/pick_glb_spots.mjs which keeps
 * clear of roads, lanes, buildings, spawn/relay/HMMWV/zombie spots.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';

export function buildGlbBuildings(scene, shootables, obstacles, loaded) {
  const specs = CONFIG.glbBuildings || [];
  for (const spec of specs) {
    const src = loaded[spec.file];
    if (!src) continue;          // pack missing: skip gracefully
    const o = src.clone(true);
    // uniform scale so the longest axis hits the target length
    const bb = new THREE.Box3().setFromObject(o);
    const dims = bb.getSize(new THREE.Vector3());
    const s = spec.len / Math.max(dims.x, dims.y, dims.z);
    o.scale.setScalar(s);
    o.rotation.y = spec.rotY || 0;
    // re-rest on ground + centre the rotated footprint on (x, z)
    o.updateMatrixWorld(true);
    const bb2 = new THREE.Box3().setFromObject(o);
    const c = bb2.getCenter(new THREE.Vector3());
    o.position.set(spec.x - c.x, spec.y !== undefined ? spec.y : -bb2.min.y, spec.z - c.z);
    o.updateMatrixWorld(true);
    o.traverse((n) => {
      if (n.isMesh) {
        n.castShadow = true;
        n.receiveShadow = true;
        n.userData.shootable = true;
        // Mint pack ships metallicFactor 1.0 with a packed ORM — clamp
        // metalness so concrete/brick never reads as shiny metal
        if (n.material) {
          n.material = n.material.clone();
          if (n.material.metalness !== undefined && n.material.metalness > 0.35) n.material.metalness = 0.15;
          if (n.material.roughness !== undefined) n.material.roughness = Math.max(n.material.roughness, 0.82);
        }
      }
    });
    scene.add(o);
    shootables.push(o);
    if (typeof window !== 'undefined') (window.__GLBB_QA__ ||= []).push({ file: spec.file, x: +spec.x.toFixed(1), z: +spec.z.toFixed(1) });
    // rotated footprint AABB → full-height obstacle rect
    const bb3 = new THREE.Box3().setFromObject(o);
    obstacles.push({
      rect: [+bb3.min.x.toFixed(2), +bb3.min.z.toFixed(2), +bb3.max.x.toFixed(2), +bb3.max.z.toFixed(2)],
    });
  }
}
