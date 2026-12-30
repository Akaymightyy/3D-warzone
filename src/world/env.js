/**
 * PBR environment reflections from the supplied lit-interior HDR maps.
 *
 * Loads a downscaled Radiance equirect, PMREM-bakes it once and sets it
 * as scene.environment — glass, painted metal and water pick up real
 * ambient reflections instead of flat black. Quality tier 0 (low-end
 * phones) skips the download entirely; every other tier gets it.
 */
import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

let applied = false;

export function applyEnvironment(scene, renderer, quality, zoneId) {
  if (applied || !renderer || !scene) return;
  if (quality.current < 1) return;            // tier 0: keep the payload lean
  applied = true;
  const file = zoneId === 'caldera' ? 'lit_interior_2' : 'lit_interior_1';
  new RGBELoader().load(`/hdr/${file}.hdr`, (hdr) => {
    try {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const rt = pmrem.fromEquirectangular(hdr);
      scene.environment = rt.texture;
      scene.environmentIntensity = 0.42;      // subtle — sun still dominates
      hdr.dispose();
      pmrem.dispose();
    } catch { /* env reflections are cosmetic; never break boot */ }
  }, undefined, () => { /* missing asset: no env, game continues */ });
}
