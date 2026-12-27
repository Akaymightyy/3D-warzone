// STAGE A step 1+2: audit animation clips for army_frank + army_lowpoly.
// Read-only: lists clips (dur/frames/bones/loop/speed), baked "missing" markers,
// zero-motion clips (possible dead/fallback clips), and cross-rig diff.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const animsDir = path.join(root, 'public', 'anims');

function motionMag(c) {
  // crude total rotation delta across frames of hips+largest bone to spot dead clips
  let total = 0, n = 0;
  for (const [bone, arr] of Object.entries(c.bones)) {
    const stride = 4, frames = c.frames || (arr.length / stride);
    for (let f = 1; f < frames; f++) {
      for (let k = 0; k < 4; k++) {
        const a = arr[(f - 1) * stride + k], b = arr[f * stride + k];
        if (typeof a === 'number' && typeof b === 'number') { total += Math.abs(b - a); n++; }
      }
    }
    break; // just first bone is enough to spot a dead clip
  }
  return n ? total / n : 0;
}

function audit(file) {
  const json = JSON.parse(fs.readFileSync(path.join(animsDir, file), 'utf8'));
  console.log(`\n=== ${file} ===`);
  console.log(`rig=${json.rig} type=${json.type} fps=${json.fps} hRatio=${json.hRatio?.toFixed(4)} missingMarkers=${JSON.stringify(json.missing)}`);
  const names = Object.keys(json.clips).sort();
  console.log(`clip count: ${names.length}`);
  const dead = [];
  for (const n of names) {
    const c = json.clips[n];
    if (!c || !c.bones) { console.log(`  [${n}] <empty/no bones>`); dead.push(n); continue; }
    const bones = Object.keys(c.bones);
    const m = motionMag(c).toExponential(1);
    console.log(`  [${n}] dur=${c.dur}s frames=${c.frames} bones=${bones.length} loop=${c.loop} speed=${c.speed} avgDelta=${m}`);
    if (m < 1e-5) dead.push(n);
  }
  console.log(`zero/near-zero motion clips: ${dead.join(', ') || '(none)'}`);
  return names;
}

const frank = audit('army_frank.json');
const low = audit('army_lowpoly.json');

console.log('\n=== CROSS-RIG DIFF ===');
const of = frank.filter(n => !low.includes(n)), ol = low.filter(n => !frank.includes(n));
console.log(`only in army_frank:   ${of.join(', ') || '(none)'}`);
console.log(`only in army_lowpoly: ${ol.join(', ') || '(none)'}`);
