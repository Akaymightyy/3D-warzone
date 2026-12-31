// Audit vegetation FBX files: geometry, materials, scale, animations.
// Run: node scripts/audit_env_fbx.mjs <file1.fbx> [file2.fbx ...]
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const files = process.argv.slice(2);
if (!files.length) { console.error('usage: node scripts/audit_env_fbx.mjs <fbx...>'); process.exit(1); }

const loader = new FBXLoader();

for (const f of files) {
  try {
    const buf = await readFile(f);
    const obj = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    let tris = 0, verts = 0, meshes = 0;
    const mats = new Map();
    const anims = obj.animations ? obj.animations.length : 0;
    obj.traverse((o) => {
      if (o.isMesh) {
        meshes++;
        const g = o.geometry;
        const pos = g.attributes.position;
        if (pos) verts += pos.count;
        if (g.index) tris += g.index.count / 3;
        else if (pos) tris += pos.count / 3;
        const m = o.material;
        const list = Array.isArray(m) ? m : [m];
        for (const mm of list) {
          const key = mm.uuid;
          if (!mats.has(key)) {
            mats.set(key, {
              name: mm.name || '(unnamed)',
              type: mm.type,
              color: mm.color ? mm.color.getHexString() : null,
              opacity: mm.opacity,
              transparent: mm.transparent,
              vertexColors: !!mm.vertexColors,
              map: mm.map ? 'embedded/external' : null,
              alphaMap: !!mm.alphaMap,
              side: mm.side,
            });
          }
        }
      }
    });
    const bbox = new THREE.Box3().setFromObject(obj);
    const size = bbox.getSize(new THREE.Vector3());
    const scaleInfo = [];
    obj.traverse((o) => { if (o.scale && (Math.abs(o.scale.x - 1) > 1e-4 || Math.abs(o.scale.y - 1) > 1e-4 || Math.abs(o.scale.z - 1) > 1e-4)) scaleInfo.push(`${o.name||'?'}:[${o.scale.x.toFixed(3)},${o.scale.y.toFixed(3)},${o.scale.z.toFixed(3)}]`); });
    console.log('='.repeat, '');
    console.log('='.repeat(80));
    console.log(`FILE: ${f}  (${(buf.length/1024).toFixed(1)} KB)`);
    console.log(`  meshes: ${meshes} | tris: ${Math.round(tris).toLocaleString()} | verts: ${verts.toLocaleString()} | animations: ${anims}`);
    console.log(`  bbox size (post-load metres): x=${size.x.toFixed(3)} y=${size.y.toFixed(3)} z=${size.z.toFixed(3)}`);
    console.log(`  bbox min y: ${bbox.min.y.toFixed(4)} (ground contact)`);
    if (scaleInfo.length) console.log(`  non-unit node scales: ${scaleInfo.slice(0, 8).join(', ')}`);
    console.log(`  materials (${mats.size}):`);
    for (const m of mats.values()) console.log(`    - ${m.name} (${m.type}) color=#${m.color} opacity=${m.opacity} transparent=${m.transparent} vertexColors=${m.vertexColors} map=${m.map} alphaMap=${m.alphaMap} side=${m.side}`);
    // geometry attributes present
    const attrSet = new Set();
    obj.traverse((o) => { if (o.isMesh && o.geometry) Object.keys(o.geometry.attributes).forEach((k) => attrSet.add(k)); });
    console.log(`  geometry attributes: ${[...attrSet].join(', ')}`);
  } catch (e) {
    console.log(`FILE: ${f}`);
    console.log(`  LOAD FAILED: ${e.message}`);
  }
}
