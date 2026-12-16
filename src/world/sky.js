/**
 * Overcast storm sky: gradient cloud dome + optional light shafts.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { skyTexture, rayTexture } from './textures.js';

export function buildSky(scene, quality) {
  const group = new THREE.Group();

  // --- dome
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(380, 24, 14),
    new THREE.MeshBasicMaterial({
      map: skyTexture(),
      side: THREE.BackSide,
      fog: false,
      depthWrite: false
    })
  );
  dome.rotation.y = -0.4; // bright break in clouds faces down-street
  group.add(dome);

  // --- light shafts (high tier only)
  let shafts = [];
  if (CONFIG.quality.godRays[quality.current]) {
    const rayTex = rayTexture();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(26 + i * 9, 95),
        new THREE.MeshBasicMaterial({
          map: rayTex,
          transparent: true,
          opacity: 0.16 - i * 0.03,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
          side: THREE.DoubleSide
        })
      );
      m.position.set(-6 + i * 7, 34, -72 + i * 6);
      m.rotation.z = -0.22 - i * 0.09;
      m.rotation.y = 0.12 * i;
      group.add(m);
      shafts.push(m);
    }
  }

  scene.add(group);
  return {
    update(dt) {
      dome.material.map.offset.x += dt * 0.0021; // slow cloud drift
    }
  };
}
