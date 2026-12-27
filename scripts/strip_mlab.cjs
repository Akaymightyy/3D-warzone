// Strip MotionLab_Mira.glb to: skeleton + skin + mesh (no morph targets) +
// Walk animation only. GCs accessors/bufferViews and rebuilds the binary chunk.
// Usage: node scripts/strip_mlab.cjs <in.glb> <out.glb>
const fs = require('fs');

const [, , inFile, outFile] = process.argv;
if (!inFile || !outFile) { console.error('usage: strip_mlab.cjs <in.glb> <out.glb>'); process.exit(2); }

const buf = fs.readFileSync(inFile);
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
const binStart = 20 + jsonLen + 8;
const binLen = buf.readUInt32LE(20 + jsonLen);

// 1. keep only the Walk animation
json.animations = json.animations.filter((a) => a.name === 'Walk');
if (!json.animations.length) { console.error('no Walk animation'); process.exit(1); }

// 2. drop morph targets + weights from the mesh
for (const m of json.meshes || []) {
  for (const pr of m.primitives) { delete pr.targets; }
  delete m.weights;
  delete m.extras;
}
for (const n of json.nodes || []) { delete n.weights; }

// 3. GC accessors + bufferViews from everything that still references them
const usedAcc = new Set();
const addAcc = (i) => { if (i != null) usedAcc.add(i); };
for (const a of json.animations) for (const c of a.channels) {
  const s = a.samplers[c.sampler]; addAcc(s.input); addAcc(s.output);
}
for (const s of json.skins || []) addAcc(s.inverseBindMatrices);
for (const m of json.meshes || []) for (const pr of m.primitives) {
  for (const v of Object.values(pr.attributes)) addAcc(v);
  addAcc(pr.indices);
}

const accMap = new Map();
const newAccessors = [];
for (const i of [...usedAcc].sort((a, b) => a - b)) {
  accMap.set(i, newAccessors.length);
  newAccessors.push(json.accessors[i]);
}
json.accessors = newAccessors;

const usedBV = new Set();
for (const a of json.accessors) if (a.bufferView != null) usedBV.add(a.bufferView);
// images may reference bufferViews too (keep the texture if present)
for (const img of json.images || []) if (img.bufferView != null) usedBV.add(img.bufferView);

const bvMap = new Map();
const newBV = [];
let outBin = [];
let offset = 0;
for (const i of [...usedBV].sort((a, b) => a - b)) {
  const bv = json.bufferViews[i];
  const start = binStart + (bv.byteOffset || 0);
  let data = buf.slice(start, start + bv.byteLength);
  const pad = (4 - (offset % 4)) % 4;
  if (pad) { outBin.push(Buffer.alloc(pad)); offset += pad; }
  bvMap.set(i, newBV.length);
  newBV.push({ buffer: 0, byteOffset: offset, byteLength: bv.byteLength });
  outBin.push(data);
  offset += bv.byteLength;
}
json.bufferViews = newBV;
for (const a of json.accessors) if (a.bufferView != null) a.bufferView = bvMap.get(a.bufferView);
for (const img of json.images || []) if (img.bufferView != null) img.bufferView = bvMap.get(img.bufferView);
for (const a of json.animations) for (const c of a.channels) {
  const s = a.samplers[c.sampler];
  s.input = accMap.get(s.input); s.output = accMap.get(s.output);
}
for (const s of json.skins || []) if (s.inverseBindMatrices != null) s.inverseBindMatrices = accMap.get(s.inverseBindMatrices);
for (const m of json.meshes || []) for (const pr of m.primitives) {
  for (const k of Object.keys(pr.attributes)) pr.attributes[k] = accMap.get(pr.attributes[k]);
  if (pr.indices != null) pr.indices = accMap.get(pr.indices);
}

// 4. serialize: pad JSON chunk to 4, build GLB
let jsonStr = JSON.stringify(json);
while (jsonStr.length % 4) jsonStr += ' ';
const jsonBuf = Buffer.from(jsonStr, 'utf8');
const binBuf = Buffer.concat(outBin);
while (binBuf.length % 4) outBin.push(Buffer.alloc(1));
const out = Buffer.concat([
  Buffer.from([0x67, 0x54, 0x46, 0x43]),              // 'glTF' magic... (0x46546C67 LE)
  Buffer.from([2, 0, 0, 0]),
  Buffer.alloc(8),
]);
// rebuild properly
const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546C67, 0);                  // glTF
header.writeUInt32LE(2, 4);
header.writeUInt32LE(total, 8);
const jHead = Buffer.alloc(8);
jHead.writeUInt32LE(jsonBuf.length, 0);
jHead.writeUInt32LE(0x4E4F534A, 4);                   // JSON
const bHead = Buffer.alloc(8);
bHead.writeUInt32LE(binBuf.length, 0);
bHead.writeUInt32LE(0x004E4942, 4);                   // BIN
fs.writeFileSync(outFile, Buffer.concat([header, jHead, jsonBuf, bHead, binBuf]));
console.log(outFile, (binBuf.length / 1048576).toFixed(2), 'MB binary,', Object.keys(json).join(','), '| anims:', json.animations.map(a => a.name).join(','));
