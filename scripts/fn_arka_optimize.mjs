// FN ARKA material pass — optimize: material pass only (keep the weapon-parts skeleton
// — the bullpup assembly depends on it; stripping it makes the barrel detach).
// The crush-lift uses diffuse-forward values so untextured parts read correctly
// under the FP view's hemisphere light (no env map). Then meshopt-compress.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { readFile, writeFile } from 'node:fs/promises';

class FileReaderShim {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then((ab) => { this.result = ab; this.onload?.(); this.onloadend?.(); }); }
  readAsDataURL(blob) { blob.arrayBuffer().then((ab) => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(ab).toString('base64'); this.onload?.(); this.onloadend?.(); }); }
  readAsText(blob) { blob.text().then((t) => { this.result = t; this.onload?.(); this.onloadend?.(); }); }
}
globalThis.FileReader = FileReaderShim;

const IN = 'assets-src/uploads-2027-01/weapons-batch3/rifle_fn_arka.glb';
const RAW = '/tmp/fn_arka-raw.glb';

const buf = await readFile(IN);
const loader = new GLTFLoader();
const g = await new Promise((res, rej) => loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', res, rej));
const root = g.scene;

// ---- material pass: diffuse-forward values (hue preserved, no textures invented)
const matStats = [];
const seen = new Set();
root.traverse((o) => {
  if (!o.isMesh) return;
  for (const m of [].concat(o.material)) {
    if (seen.has(m)) return;
    seen.add(m);
    const c = m.color;
    const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
    if (lum < 0.08) {
      c.setHSL(0.58, 0.05, 0.155);
      m.metalness = 0.12;
      m.roughness = 0.55;
    } else if (m.roughness >= 1) {
      m.roughness = 0.86;
    }
    matStats.push({ name: m.name, color: '#' + c.getHexString(), metal: +m.metalness.toFixed(2), rough: +m.roughness.toFixed(2) });
  }
});

// ---- prune non-mesh wrappers (Light, Camera — Sketchfab exports carry them)
let pruned = 0;
const prune = (o) => {
  let n = 0;
  for (let i = o.children.length - 1; i >= 0; i--) n += prune(o.children[i]);
  if ((o.type === 'Light' || o.type === 'Camera' || (o.type === 'Object3D' && o.children.length === 0 && o !== root)) && !o.isBone && !o.isMesh) { o.parent.remove(o); return 1; }
  return n;
};
pruned = prune(root);

// ---- export (skeleton + skinning intact)
root.updateMatrixWorld(true);
const exporter = new GLTFExporter();
const glb = await exporter.parseAsync(root, { binary: true, onlyVisible: true });
await writeFile(RAW, Buffer.from(glb));
console.log('raw GLB:', RAW, (glb.byteLength / 1048576).toFixed(2), 'MB | materials passed:', matStats.length, '| pruned:', pruned);
console.log('materials:', JSON.stringify(matStats.slice(0, 8)));
