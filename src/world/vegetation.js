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
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    vertexColors: true,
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
    // per-tuft tint (RNG-free hash so the layout of every other system is untouched)
    const hh = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453, hv = hh - Math.floor(hh);
    const k = 0.62 + hv * 0.6, yel = hv > 0.8 ? 1.0 : 0.82 + hv * 0.2;
    // three crossed, slightly leaning cards with a curved spine (reads as a clump, not two flat sheets)
    for (let n = 0; n < 3; n++) {
      const g = new THREE.PlaneGeometry(s, s * 1.25, 1, 3);
      const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
      const lean = (0.12 + hv * 0.22) * s * (n % 2 ? -1 : 1);
      for (let v = 0; v < pos.count; v++) {
        const u = (pos.getY(v) + s * 0.625) / (s * 1.25);         // 0 root .. 1 tip
        pos.setZ(v, lean * u * u);
        const b = k * (0.55 + 0.45 * u);                           // darker at the root
        col[v * 3] = b * (1.0 + (1 - yel) * 0.9); col[v * 3 + 1] = b; col[v * 3 + 2] = b * yel * 0.9;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.translate(0, s * 0.6, 0);
      g.applyMatrix4(new THREE.Matrix4().makeRotationY(n < 2 ? rand() * Math.PI : hv * 6.2).setPosition(x, 0.02, z));   // 3rd card hash-rotated: keeps the shared RNG sequence unchanged
      grassGeos.push(g);
    }
  }
  const grass = new THREE.Mesh(mergeGeometries(grassGeos), grassMat);
  grass.receiveShadow = false;
  scene.add(grass);

  // ------------------------------------------------ bushes
  // Soft, lumpy shrubs instead of 20-face flat-shaded gems: subdivided sphere, hash-noise displacement
  // (no rand() draws, so everything placed after keeps its layout), smooth normals, per-vertex tint
  // from dark under-leaf to sun-lit tips.
  const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, vertexColors: true });
  const hash3 = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
  const lumpy = (r, seed) => {
    const g = new THREE.IcosahedronGeometry(r, 2);
    const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
    const base = new THREE.Color(seed < 0.5 ? 0x2f4524 : 0x3b5229), tip = new THREE.Color(0x6b7f3c);
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
      const n = hash3(Math.round(x * 6 + seed * 9), Math.round(y * 6), Math.round(z * 6));
      const f = 1 + (n - 0.5) * 0.42;
      pos.setXYZ(k, x * f, y * f * (y > 0 ? 1 : 0.55), z * f);
      c.copy(base).lerp(tip, Math.max(0, Math.min(1, (y / r) * 0.5 + n * 0.45)));
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  };
  for (const [bx, bz] of CONFIG.bushes) {
    const bush = new THREE.Mesh(lumpy(0.55 + rand() * 0.5, rand()), bushMat);
    bush.position.set(bx, 0.35, bz);
    bush.scale.y = 0.7 + rand() * 0.3;
    bush.rotation.y = hash3(bx, 1, bz) * 6.28;
    bush.castShadow = true;
    bush.receiveShadow = true;
    scene.add(bush);
    if (rand() < 0.6) {
      const b2 = new THREE.Mesh(lumpy(0.3 + rand() * 0.3, hash3(bz, 2, bx)), bushMat);
      b2.position.set(bx + (rand() - 0.5) * 1.4, 0.25, bz + (rand() - 0.5) * 1.2);
      scene.add(b2);
    }
  }

  return {};
}
