/**
 * Abandoned vehicles: a rusted yellow delivery van (hero prop from the
 * reference shot) and a junked sedan. Box-based construction with
 * procedural rust paint, dark glass, flat tires, moss on the roof.
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { rustTexture, concreteTexture } from './textures.js';

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function wheel(mat) {
  const g = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.26, 14), mat);
  tire.rotation.z = Math.PI / 2;
  g.add(tire);
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.2, 0.28, 10),
    new THREE.MeshStandardMaterial({ color: 0x4a4a48, roughness: 0.8, metalness: 0.5 })
  );
  hub.rotation.z = Math.PI / 2;
  g.add(hub);
  g.traverse(o => { o.castShadow = true; });
  return g;
}

export function buildVehicles(scene, shootables) {
  const rand = mulberry(64);
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1a2126, roughness: 0.35, metalness: 0.6
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x191a1b, roughness: 0.95 });

  // (van and sedan are now the danfo + jeep GLBs, placed from world/index.js)
  // (the sedan is now the jeep GLB, placed from world/index.js)

  // oil stain under the car
  const stain = new THREE.Mesh(
    new THREE.CircleGeometry(1.6, 12),
    new THREE.MeshStandardMaterial({ color: 0x151412, roughness: 1, transparent: true, opacity: 0.65 })
  );
  stain.rotation.x = -Math.PI / 2;
  stain.position.set(CONFIG.car.position[0], 0.012, CONFIG.car.position[2]);
  scene.add(stain);

  return {};
}
