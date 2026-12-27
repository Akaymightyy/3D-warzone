// STAGE A audit: which rigs carry zero-motion stub diagonal clips, and the
// full weapon-class fallback matrix (which states fall back to rifle clips).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const animsDir = path.join(root, 'public', 'anims');

function motionMag(c) {
  let total = 0, n = 0;
  for (const [, arr] of Object.entries(c.bones)) {
    const stride = 4, frames = c.frames || (arr.length / stride);
    for (let f = 1; f < frames; f++) for (let k = 0; k < 4; k++) {
      const a = arr[(f - 1) * stride + k], b = arr[f * stride + k];
      if (typeof a === 'number' && typeof b === 'number') { total += Math.abs(b - a); n++; }
    }
    break;
  }
  return n ? total / n : 0;
}

const rigs = ['army_frank', 'army_lowpoly', 'military_male_03', 'business_male_01', 'scifi_soldier', 'robot_soldier'];
for (const rig of rigs) {
  const j = JSON.parse(fs.readFileSync(path.join(animsDir, rig + '.json'), 'utf8'));
  const stubs = [], empty = [];
  for (const n of Object.keys(j.clips)) {
    const c = j.clips[n];
    if (!c || !c.bones) { empty.push(n); continue; }
    if (motionMag(c) < 1e-5) stubs.push(`${n}(dur=${c.dur}f=${c.frames})`);
  }
  console.log(`${rig.padEnd(18)} type=${(j.type || '?').padEnd(7)} clips=${String(Object.keys(j.clips).length).padStart(2)} stubs=[${stubs.join(' ')}] empty=[${empty.join(',')}] missingBones=${JSON.stringify(j.missing)}`);
}

// fallback matrix: which class-specific clip names the runtime CAN request (actoranim._name)
// vs what exists in the bake SET. States requested per weapon class:
const STATES = ['idle', 'walk', 'run', 'sprint', 'walkl', 'walkr', 'walkb', 'walkfl', 'walkfr',
  'runl', 'runr', 'runb', 'runfl', 'runfr', 'cwalk', 'aim', 'shoot', 'reload', 'hit', 'die', 'throw'];
const CLASSES = ['pistol', 'shotgun', 'smg', 'rpg', 'knife'];
const baked = new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(animsDir, 'army_frank.json'), 'utf8')).clips));
console.log('\n=== CLASS-STATE CLIP COVERAGE (name exists in bake output?) — army_frank ===');
for (const cls of CLASSES) {
  const miss = [];
  for (const st of STATES) {
    const cn = `s_${cls}_${st}`;
    // rifle-class states fall back to shared clips; only flag states that WOULD be requested
    const requested = !(st === 'hit' || st === 'die' || st === 'throw'); // those use shared clips always
    if (requested && !baked.has(cn)) miss.push(st);
  }
  console.log(`${cls.padEnd(8)} falls back to rifle clips for: ${miss.join(', ')}`);
}
console.log('\nnote: smg/rifle intentionally share rifle clips. knife has no gunCarry (body keeps rifle-free carry).');
