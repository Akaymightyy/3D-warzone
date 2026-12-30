/**
 * Vegetation reclaiming the city: ivy cards climbing facades,
 * grass tufts through sidewalk cracks across the district network,
 * bushes at building bases, and the GLB trees — all merged for mobile.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { ivyLeafTexture, grassBladeTexture } from './textures.js';

function mulberry(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildVegetation(scene, quality) {
  const rand = mulberry(505);
  const ivyMul = CONFIG.quality.ivyMul[quality.current] * (CONFIG.ivyScale ?? 1);   // zones can dial the overgrown look down
  const grassMul = CONFIG.quality.grassMul[quality.current];

  // ------------------------------------------------ ivy on facades
  const ivyTex = ivyLeafTexture();
  const ivyMat = new THREE.MeshStandardMaterial({
    map: ivyTex,
    transparent: true,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 1,
    metalness: 0
  });
  const ivyGeos = [];
  for (const b of CONFIG.buildings) {
    const br = mulberry(b.seed + 7);
    const clusters = Math.floor(b.w * 3.4 * ivyMul);
    // facade normal (local +X rotated by rotY) + facade line offset
    const rot = b.rotY || 0;
    const nx = Math.cos(rot), nz = -Math.sin(rot);
    const tx = -nz, tz = nx;                 // along the facade width
    const off = b.d / 2 + 0.06;
    for (let i = 0; i < clusters; i++) {
      const along = (br() - 0.5) * b.w;
      // vertical band: heavy at bottom, some high clusters
      const y = br() < 0.72 ? br() * b.h * 0.6 : b.h * (0.5 + br() * 0.5);
      const s = 0.6 + br() * 0.85;
      const g = new THREE.PlaneGeometry(s, s);
      const rotY = Math.atan2(nx, nz) + (br() - 0.5) * 0.5;
      const m = new THREE.Matrix4()
        .makeRotationY(rotY)
        .setPosition(b.x + nx * off + tx * along, y, b.z + nz * off + tz * along);
      g.applyMatrix4(m);
      ivyGeos.push(g);
      // second card crossed for volume
      if (br() < 0.5) {
        const g2 = new THREE.PlaneGeometry(s * 0.8, s * 0.8);
        const m2 = new THREE.Matrix4()
          .makeRotationY(rotY + Math.PI / 2 * (0.7 + br() * 0.6))
          .setPosition(b.x + nx * (off + 0.04) + tx * along, y + s * 0.3, b.z + nz * (off + 0.04) + tz * along);
        g2.applyMatrix4(m2);
        ivyGeos.push(g2);
      }
    }
  }
  if (ivyGeos.length) {
    const ivy = new THREE.Mesh(mergeGeometries(ivyGeos), ivyMat);
    scene.add(ivy);
  }

  // ------------------------------------------------ grass tufts
  const grassTex = grassBladeTexture();
  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    transparent: true,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 1
  });
  const grassGeos = [];
  const roads = CONFIG.nav.roads;
  const nGrass = Math.floor(CONFIG.grassTufts * grassMul);
  for (let i = 0; i < nGrass; i++) {
    let x, z;
    if (rand() < 0.62) {
      // along the sidewalk bands of the road network
      const r = roads[Math.floor(rand() * roads.length)];
      const ns = (r.x1 - r.x0) < (r.z1 - r.z0);
      const side = rand() < 0.5 ? -1 : 1;
      const off = side * (0.4 + rand() * 2.4);
      if (ns) {
        x = (rand() < 0.5 ? r.x0 : r.x1) + off;
        z = r.z0 + rand() * (r.z1 - r.z0);
      } else {
        x = r.x0 + rand() * (r.x1 - r.x0);
        z = (rand() < 0.5 ? r.z0 : r.z1) + off;
      }
    } else {
      // near cracks / rubble spots
      const spot = CONFIG.grassSpots[Math.floor(rand() * CONFIG.grassSpots.length)];
      x = spot[0] + (rand() - 0.5) * 1.6;
      z = spot[1] + (rand() - 0.5) * 1.6;
    }
    const s = 0.34 + rand() * 0.55;
    const g = new THREE.PlaneGeometry(s, s * 1.25);
    g.translate(0, s * 0.6, 0);
    const m = new THREE.Matrix4()
      .makeRotationY(rand() * Math.PI)
      .setPosition(x, 0.02, z);
    g.applyMatrix4(m);
    grassGeos.push(g);
    // crossed card
    const g2 = new THREE.PlaneGeometry(s, s * 1.25);
    g2.translate(0, s * 0.6, 0);
    const m2 = new THREE.Matrix4()
      .makeRotationY(rand() * Math.PI)
      .setPosition(x, 0.02, z);
    g2.applyMatrix4(m2);
    grassGeos.push(g2);
  }
  const grass = new THREE.Mesh(mergeGeometries(grassGeos), grassMat);
  grass.receiveShadow = false;
  scene.add(grass);

  // ------------------------------------------------ bushes (dark blobs)
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x273a1f, roughness: 1, flatShading: true });
  const bushMat2 = new THREE.MeshStandardMaterial({ color: 0x324627, roughness: 1, flatShading: true });
  for (const [bx, bz] of CONFIG.bushes) {
    const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55 + rand() * 0.5, 0), rand() < 0.5 ? bushMat : bushMat2);
    bush.position.set(bx, 0.35, bz);
    bush.scale.y = 0.7 + rand() * 0.3;
    bush.castShadow = true;
    scene.add(bush);
    if (rand() < 0.6) {
      const b2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3 + rand() * 0.3, 0), bushMat2);
      b2.position.set(bx + (rand() - 0.5) * 1.4, 0.25, bz + (rand() - 0.5) * 1.2);
      scene.add(b2);
    }
  }

  return {};
}
