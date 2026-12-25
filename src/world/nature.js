/**
 * Natural dressing for every zone: rock outcrops at the map edges, hedges,
 * stumps, sorrel and fallen branches along walls. Seeded, so every player
 * sees the same layout. Repeats share geometry (cheap for phones).
 */
import * as THREE from 'three';
import { CONFIG } from '../config.js';
import { isRoad, circleRectOverlap } from './nav.js';

const KINDS = [
  // file, how many, size range (m), collision radius (0 = walk through)
  { file: 'cliff.glb', count: 8, size: [4, 6], solid: 0.35, edge: true },
  { file: 'hedge.glb', count: 16, size: [1.3, 1.9], solid: 0 },
  { file: 'snag.glb', count: 8, size: [0.9, 1.4], solid: 0.3 },
  { file: 'sorrel.glb', count: 30, size: [0.45, 0.8], solid: 0 },
  { file: 'windfall.glb', count: 12, size: [1.4, 2.2], solid: 0 }
];

export async function buildNature({ scene, quality }, loader, shootables, obstacles) {
  let seed = 4242;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const b = CONFIG.nav.bounds;
  const density = Math.min(1, CONFIG.quality.grassMul[quality.current] ?? 1);
  const walls = obstacles.filter((o) => o.rect);
  const spawn = CONFIG.spawn?.position || [0, 0];

  const free = (x, z, r) =>
    x > b.x0 + 1 && x < b.x1 - 1 && z > b.z0 + 1 && z < b.z1 - 1 &&
    !isRoad(x, z, 0) && Math.hypot(x - spawn[0], z - spawn[1]) > 6 &&
    !obstacles.some((o) => o.rect
      ? circleRectOverlap(x, z, r, o.rect)
      : Math.hypot(x - o.x, z - o.z) < r + o.r);

  /** a point hugging a random wall, or along the map border */
  const spot = (edge) => {
    if (!edge && walls.length) {
      const [x0, z0, x1, z1] = walls[Math.floor(rand() * walls.length)].rect;
      const side = Math.floor(rand() * 4), t = rand(), gap = 0.7 + rand() * 0.8;
      if (side < 2) return [x0 + t * (x1 - x0), side ? z1 + gap : z0 - gap];
      return [side === 2 ? x0 - gap : x1 + gap, z0 + t * (z1 - z0)];
    }
    const t = rand(), side = Math.floor(rand() * 4), in_ = 2.5 + rand() * 2;
    if (side < 2) return [b.x0 + t * (b.x1 - b.x0), side ? b.z1 - in_ : b.z0 + in_];
    return [side === 2 ? b.x0 + in_ : b.x1 - in_, b.z0 + t * (b.z1 - b.z0)];
  };

  await Promise.all(KINDS.map((k) => loader.loadAsync(`/models/nature/${k.file}`)
    .then((g) => { k.model = g.scene; })
    .catch(() => { k.model = null; })));        // a missing prop must not stop the game

  for (const k of KINDS) {
    if (!k.model) continue;
    const box = new THREE.Box3().setFromObject(k.model);
    const dims = box.getSize(new THREE.Vector3());
    const unit = 1 / Math.max(dims.x, dims.y, dims.z);
    const want = Math.round(k.count * (k.solid ? 1 : density));
    for (let placed = 0, tries = 0; placed < want && tries < want * 20; tries++) {
      const size = k.size[0] + rand() * (k.size[1] - k.size[0]);
      const [x, z] = spot(k.edge);
      if (!free(x, z, k.solid ? size * k.solid + 0.3 : 0.3)) continue;
      const o = k.model.clone(true);
      o.scale.multiplyScalar(size * unit);
      o.rotation.y = rand() * Math.PI * 2;
      o.position.set(x, 0, z);
      o.position.y -= new THREE.Box3().setFromObject(o).min.y;
      o.traverse((n) => { if (n.isMesh) { n.castShadow = !!k.solid; n.receiveShadow = true; } });
      scene.add(o);
      if (k.solid) {
        shootables.push(o);
        obstacles.push({ x, z, r: size * k.solid });
      }
      placed++;
    }
  }
}
