// EF88 STAGE 2 (revised) — the export's skinning data is degenerate
// (zero-translation boneInverses), so geometry rebaking is unreliable.
// three.js's own render path assembles the rifle correctly (verified preview),
// so we keep the file exactly as uploaded (skeleton + skinned meshes) and
// compress it losslessly-ish with gltf-transform meshopt.
// Original upload untouched.
import { execSync } from 'node:child_process';
const IN = '/tmp/ef88-raw.glb';
const OUT = 'public/models/weapon_ef88.glb';
execSync(`npx gltf-transform optimize "${IN}" "${OUT}" --compress meshopt --texture-compress webp`, { stdio: 'inherit' });
console.log('written', OUT);
