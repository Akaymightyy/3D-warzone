/**
 * Static batching: meshes that never move and look the same are merged into one
 * draw call per 32 m cell, so phones are not asked to draw ~2,500 objects.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const CELL = 32;

function signature(m) {
  // shader-patched materials (burn/wreck) are only merged with themselves
  if (m.userData.burn || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return m.uuid;
  return [m.type, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness,
    m.map?.uuid, m.normalMap?.uuid, m.roughnessMap?.uuid, m.metalnessMap?.uuid, m.aoMap?.uuid,
    m.emissiveMap?.uuid, m.alphaMap?.uuid, m.alphaTest, m.side, m.vertexColors, m.flatShading,
    m.depthWrite, m.polygonOffset, m.polygonOffsetFactor].join('|');
}

/** plain float copy of the attributes we need, in world space */
function bake(mesh) {
  const src = mesh.geometry;
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv', 'uv1', 'color']) {
    const a = src.attributes[name];
    if (!a) continue;
    const arr = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = a.getComponent(i, c);
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  const count = out.attributes.position.count;
  const index = src.index ? Array.from(src.index.array) : Array.from({ length: count }, (_, i) => i);
  if (mesh.matrixWorld.determinant() < 0) {
    for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  }
  out.setIndex(index);
  if (!out.attributes.normal) out.computeVertexNormals();
  out.applyMatrix4(mesh.matrixWorld);
  return out;
}

/**
 * Merge every static mesh below `roots` into `parent`.
 * Keeps `shootables` up to date so bullets still hit the merged geometry.
 */
export function mergeStatic(parent, roots, shootables = null) {
  const buckets = new Map();
  const center = new THREE.Vector3();
  for (const root of roots) {
    root.updateMatrixWorld(true);
    const hittable = !!shootables && shootables.includes(root);
    root.traverseVisible((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.children.length) return;
      const m = o.material, g = o.geometry;
      if (Array.isArray(m) || m.transparent || g.morphAttributes.position || o.renderOrder) return;
      if (!g.boundingSphere) g.computeBoundingSphere();
      center.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld);
      const attrs = Object.keys(g.attributes).filter((k) => /^(position|uv|uv1|color)$/.test(k)).sort();
      const key = [signature(m), attrs, o.castShadow, o.receiveShadow, hittable,
        Math.floor(center.x / CELL), Math.floor(center.z / CELL)].join('~');
      if (!buckets.has(key)) buckets.set(key, { meshes: [], hittable });
      buckets.get(key).meshes.push(o);
    });
  }

  const inverse = new THREE.Matrix4();
  parent.updateMatrixWorld(true);
  inverse.copy(parent.matrixWorld).invert();
  for (const { meshes, hittable } of buckets.values()) {
    if (meshes.length < 2) continue;
    const geometry = mergeGeometries(meshes.map(bake), false);
    if (!geometry) continue;
    geometry.applyMatrix4(inverse);
    const merged = new THREE.Mesh(geometry, meshes[0].material);
    merged.castShadow = meshes[0].castShadow;
    merged.receiveShadow = meshes[0].receiveShadow;
    merged.userData.shootable = hittable;
    parent.add(merged);
    if (hittable) shootables.push(merged);
    for (const o of meshes) {
      o.removeFromParent();
      const i = shootables ? shootables.indexOf(o) : -1;
      if (i >= 0) shootables.splice(i, 1);
    }
  }
}
