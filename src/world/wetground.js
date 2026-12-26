/**
 * Wet asphalt for the port: a real PBR asphalt (asphalt_wet.glb — colour, normal and roughness maps) laid over
 * every walkable apron, lane and haul road, a little below the paint so lane lines still show.
 * One shared material; the planes are static, so they get batched with the rest of the world.
 */
import * as THREE from 'three';

const TILE = 6;   // metres per texture repeat

export function buildWetGround(scene, gltfScene, rects) {
  let src = null;
  gltfScene?.traverse((o) => { if (o.isMesh && !src) src = o.material; });
  if (!src || !rects?.length) return;
  const mat = src.clone();
  for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
    const t = mat[k];
    if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
  }
  mat.roughness = 0.6;                       // wet: the roughness map is multiplied down
  mat.metalness = 0;
  mat.normalScale = new THREE.Vector2(0.9, 0.9);
  mat.color.setScalar(0.78);
  mat.polygonOffset = true; mat.polygonOffsetFactor = -1; mat.polygonOffsetUnits = -1;

  const seen = new Set();
  for (const r of rects) {
    const key = `${r.x0},${r.z0},${r.x1},${r.z1}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const w = r.x1 - r.x0, d = r.z1 - r.z0;
    const g = new THREE.PlaneGeometry(w, d);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / TILE, uv.getY(i) * d / TILE);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.set((r.x0 + r.x1) / 2, 0.008, (r.z0 + r.z1) / 2);
    m.receiveShadow = true;
    scene.add(m);
  }
}
