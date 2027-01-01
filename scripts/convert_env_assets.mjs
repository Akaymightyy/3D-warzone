// Stage A2: convert vegetation FBX -> GLB, fixing the FBX material trap
// (opacity=0 + transparent=true on all materials) and baking the cm->m scale.
// Run: node scripts/convert_env_assets.mjs <in.fbx> <out.glb> <leafColorHex> [trunkColorHex]
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { readFile, writeFile } from 'node:fs/promises';

const [inFile, outFile, leafHex, trunkHex] = process.argv.slice(2);
if (!inFile || !outFile) { console.error('usage: convert_env_assets.mjs <in.fbx> <out.glb> <leafHex> [trunkHex]'); process.exit(1); }

const loader = new FBXLoader();
const buf = await readFile(inFile);
const obj = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');

// 1. bake every node's world transform into geometry, reset transforms.
// FBXLoader applies a unit scale of 100 on the root (FBX declares cm while
// the source geometry is authored in metres-of-intent) — strip that root
// scale so real-world dims survive: grass ~0.2 m tufts, bushes ~1-1.5 m.
obj.updateMatrixWorld(true);
const keep = new THREE.Group();
const addSub = (geo, matName, mats) => {
  const hex = /tree|trunk|bark/i.test(matName) ? (trunkHex || '#4a3220') : (leafHex || '#6f8f3a');
  const std = new THREE.MeshStandardMaterial({
    name: matName || 'veg',
    color: new THREE.Color(hex),
    roughness: 1.0,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  keep.add(new THREE.Mesh(geo, std));
};
obj.traverse((o) => {
  if (!o.isMesh) return;
  const g = o.geometry.clone();
  g.applyMatrix4(o.matrixWorld);
  // exact uniform-scale strip from matrixWorld (handles scale on any node level)
  const e = o.matrixWorld.elements;
  const wscale = Math.hypot(e[0], e[1], e[2]);
  if (Math.abs(wscale - 1) > 1e-4) g.scale(1 / wscale, 1 / wscale, 1 / wscale);
  const m = o.material;
  if (Array.isArray(m) && g.groups.length) {
    // multi-material mesh: split per group, recolour by material name
    for (const grp of g.groups) {
      const idx = g.index ? g.index.array.slice(grp.start, grp.start + grp.count) : null;
      const sub = new THREE.BufferGeometry();
      sub.setAttribute('position', g.attributes.position);
      if (g.attributes.normal) sub.setAttribute('normal', g.attributes.normal);
      if (idx) sub.setIndex(new THREE.BufferAttribute(idx, 1));
      addSub(sub, (m[grp.materialIndex] || m[0]).name || 'veg');
    }
  } else {
    addSub(g, (Array.isArray(m) ? m[0] : m).name || 'veg');
  }
});

// 2. ground-align: shift so bbox min y = 0, and centre x/z on origin
const box = new THREE.Box3().setFromObject(keep);
const size = box.getSize(new THREE.Vector3());
const c = box.getCenter(new THREE.Vector3());
keep.children.forEach((m) => m.geometry.translate(-c.x, -box.min.y, -c.z));

// 3. write binary GLB by hand (untextured meshes only — no exporter dependency)
function writeGLB(meshes) {
  const buffers = [];
  const bufferViews = [], accessors = [], materials = [], meshesJson = [], nodesJson = [];
  const pushView = (data, target) => {
    const byteOffset = buffers.reduce((a, b) => a + b.byteLength, 0);
    const pad = (4 - (byteOffset % 4)) % 4;
    if (pad) buffers.push(new Uint8Array(pad));
    const off = buffers.reduce((a, b) => a + b.byteLength, 0);
    buffers.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    return bufferViews.push({ buffer: 0, byteOffset: off, byteLength: data.byteLength, target: target || undefined }) - 1;
  };
  meshes.forEach((m, mi) => {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const pv = pushView(new Float32Array(pos.array));
    const min = [0, 0, 0].map((_, i) => { let v = Infinity; for (let j = i; j < pos.array.length; j += 3) v = Math.min(v, pos.array[j]); return +v.toFixed(4); });
    const max = [0, 0, 0].map((_, i) => { let v = -Infinity; for (let j = i; j < pos.array.length; j += 3) v = Math.max(v, pos.array[j]); return +v.toFixed(4); });
    const pa = accessors.push({ bufferView: pv, componentType: 5126, count: pos.count, type: 'VEC3', min, max }) - 1;
    let na = null;
    if (nor) { const nv = pushView(new Float32Array(nor.array)); na = accessors.push({ bufferView: nv, componentType: 5126, count: nor.count, type: 'VEC3' }) - 1; }
    const matIdx = materials.push({
      name: m.material.name || `mat${mi}`,
      pbrMetallicRoughness: { baseColorFactor: [m.material.color.r, m.material.color.g, m.material.color.b, 1], roughnessFactor: 1, metallicFactor: 0 },
      doubleSided: true,
    }) - 1;
    const prim = { attributes: { POSITION: pa, ...(na ? { NORMAL: na } : {}) }, material: matIdx, mode: 4 };
    meshesJson.push({ name: `veg_${mi}`, primitives: [prim] });
    nodesJson.push({ mesh: mi, name: `veg_${mi}` });
  });
  const bin = (() => { const total = buffers.reduce((a, b) => a + b.byteLength, 0); const out = new Uint8Array(total); let o = 0; for (const b of buffers) { out.set(b, o); o += b.byteLength; } return out; })();
  const json = {
    asset: { version: '2.0', generator: 'wz-veg-convert' },
    scene: 0, scenes: [{ nodes: nodesJson.map((_, i) => i) }],
    nodes: nodesJson, meshes: meshesJson, materials,
    bufferViews, accessors, buffers: [{ byteLength: bin.byteLength }],
  };
  const enc = new TextEncoder();
  const js = enc.encode(JSON.stringify(json));
  const jpad = (4 - (js.byteLength % 4)) % 4;
  const bpad = (4 - (bin.byteLength % 4)) % 4;
  const total = 12 + 8 + js.byteLength + jpad + 8 + bin.byteLength + bpad;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, js.byteLength + jpad, true); dv.setUint32(16, 0x4E4F534A, true);
  new Uint8Array(out, 20).set(js); if (jpad) new Uint8Array(out, 20 + js.byteLength).set(new Uint8Array(jpad).fill(0x20));
  const binStart = 20 + js.byteLength + jpad;
  dv.setUint32(binStart, bin.byteLength + bpad, true); dv.setUint32(binStart + 4, 0x004E4942, true);
  new Uint8Array(out, binStart + 8).set(bin);
  return Buffer.from(out);
}

const glb = writeGLB(keep.children);
await writeFile(outFile, glb);
const outBox = new THREE.Box3().setFromObject(keep);
const outSize = outBox.getSize(new THREE.Vector3());
console.log(`${inFile.split('/').pop()} -> ${outFile}  tris=${Math.round(keep.children.reduce((a, m) => a + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0))}  dims=${outSize.x.toFixed(2)}x${outSize.y.toFixed(2)}x${outSize.z.toFixed(2)}m  mats=${keep.children.length}`);
