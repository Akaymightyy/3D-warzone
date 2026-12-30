/* Bake ONE clip from a [t0,t1] window of a long "pack" FBX and MERGE it into an
   existing baked rig JSON — every pre-existing clip is left byte-identical.

   usage: node tools/bake/cut.mjs <rig> <clipName> <fbxPath-under-repo-root> <t0> <t1> [loop] [speed] [flag]
     rig      e.g. army_lowpoly (RECRUIT)
     clipName e.g. s_rpg_kneel   (must match ActorAnim._name: s_<class>_<state>)
     flag     'plant' = geometric foot plant (root-motion drift fix), same as run.mjs
   requires `npx vite --port 5199` running from the repo root (the bake page). */
import pw from '../../scripts/lib/pw.mjs';
import fs from 'fs';

const rawArgv = process.argv.slice(2);
const oi = rawArgv.indexOf('--out');
let OUT = process.env.BAKE_OUT || '';
let flagArg = rawArgv[7];
if (oi >= 0) { OUT = rawArgv[oi + 1] || ''; rawArgv.splice(oi, 2); flagArg = rawArgv[7]; }
const [rig, clipName, fileArg, t0s, t1s, loopArg, spdArg] = rawArgv;
if (!rig || !clipName || !fileArg || t0s === undefined || t1s === undefined) {
  console.error('usage: node tools/bake/cut.mjs <rig> <clipName> <fbxPath> <t0> <t1> [loop] [speed] [flag] [--out experimental.json]');
  process.exit(1);
}
const file = fileArg.startsWith('/') ? fileArg : '/' + fileArg;   // page URL is /tools/bake/ — a relative path would resolve wrong
const loop = loopArg ? +loopArg : 0, spd = spdArg ? +spdArg : 0, flag = flagArg || '';
const RIGS = {
  army_frank: ['/models/skins/army_frank.glb'], military_male_03: ['/models/skins/military_male_03.glb'],
  business_male_01: ['/models/skins/business_male_01.glb'], army_lowpoly: ['/models/skins/army_lowpoly.glb'],
  scifi_soldier: ['/models/skins/scifi_soldier.glb', 1], robot_soldier: ['/models/skins/robot_soldier.glb', 1],
  army_uniform: ['/models/skins/army_uniform.glb', 2]
};
// --out contract: a .json path = verbatim target (single-rig runs, matching
// add_mlab.mjs); a directory or prefix = <prefix>_<rig>.json; default = production
const packPath = OUT ? (OUT.endsWith('.json') ? OUT : `${OUT.replace(/\.json$/, '')}_${rig}.json`) : `public/anims/${rig}.json`;
if (!RIGS[rig]) { console.error('unknown rig', rig); process.exit(1); }
const srcPath = fs.existsSync(packPath) ? packPath : `public/anims/${rig}.json`;
const before = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
if (before.clips[clipName]) { console.error('REFUSING: clip', clipName, 'already exists in', srcPath, '- delete it first if a re-bake is really needed'); process.exit(1); }
if (OUT) console.log('[experimental] output ->', packPath, '(seeded from', srcPath + ')');

const b = await pw.chromium.launch(); const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 200)); });
await p.goto('http://localhost:5199/tools/bake/index.html'); await p.waitForFunction(() => window.ready);

const [glb, auto] = RIGS[rig];
const res = await p.evaluate(async ({ glb, auto, clipName, file, t0, t1, loop, spd, flag }) => {
  const { THREE, FBXLoader, GLTFLoader, MeshoptDecoder } = window.api;
  const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), fbx = new FBXLoader();
  const g = await gl.loadAsync(glb);
  let dst = g.scene;
  if (auto) {
    if (auto === 2) { const drop = []; dst.traverse((m) => { if (m.isMesh && /armou?red/i.test(m.name)) drop.push(m); }); for (const m of drop) m.parent.remove(m); }
    const { autoRig } = await import('/src/player/autorig.js');
    dst = autoRig(dst);
  }
  const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
  const dtype = rigType(bn);

  // source bind: the file's own node pose, with the bone table picked from the
  // skeleton actually inside the file (Guns/Combat zip = mixamorig; the Human
  // Soldier pack in-repo = B-root/B-hips 'human' names)
  const gsrc = await fbx.loadAsync(file);
  let sbones = ''; gsrc.traverse((o) => { if (o.isBone) sbones += o.name + ' '; });
  const stype = /mixamorig/i.test(sbones) ? 'mixamown' : 'human';
  let clip = gsrc.animations[0].clone();
  const rawDur = clip.duration;
  clip.tracks = clip.tracks.filter((t) => !/^(Rig|Armature|RootNode)\./.test(t.name) && !t.name.endsWith('.scale'));
  if (t0 > 0 || t1 < rawDur) clip = THREE.AnimationUtils.subclip(clip, clipName, Math.round(t0 * 30), Math.round(t1 * 30), 30);

  const model = gsrc;                                     // bind from the file's own node pose
  const mixer = new THREE.AnimationMixer(model);
  const rt = makeRetargeter(THREE, model, stype, dst, dtype);
  const act = mixer.clipAction(clip); act.play();
  const fps = 20, frames = Math.max(2, Math.round(clip.duration * fps) + 1);
  const tracks = {}, hips = [];
  const feetY = () => { dst.updateMatrixWorld(true); const v = new THREE.Vector3(); return Math.min(rt.DB.footL.getWorldPosition(v).y, rt.DB.footR.getWorldPosition(v).y); };
  rt.reset(); const groundY = flag === 'plant' ? feetY() : 0;
  for (const k of rt.order) tracks[k] = [];
  let hipYmin = 1e9, hipYmax = -1e9, feetYmin = 1e9, feetYmax = -1e9, feetY0 = null;
  for (let i = 0; i < frames; i++) {
    mixer.setTime(Math.min(clip.duration, i / fps));
    const r = rt.pose();
    if (flag === 'plant') {
      const hb = rt.DB.hips, bp0 = rt.bindHipsLocal;
      hb.position.set(bp0[0], bp0[1], bp0[2]); hb.parent.updateMatrixWorld(true, false);
      const sh = groundY - feetY(); const w = hb.getWorldPosition(new THREE.Vector3()); w.y += sh;
      const lp = hb.parent.worldToLocal(w); hb.position.copy(lp); r.hips = [lp.x, lp.y, lp.z];
    }
    for (const k of rt.order) tracks[k].push(...r.quats[k].map((v) => Math.round(v * 10000) / 10000));
    hips.push(...r.hips.map((v) => Math.round(v * 10000) / 10000));
    dst.updateMatrixWorld(true);
    const hp = rt.DB.hips.getWorldPosition(new THREE.Vector3());
    const fy = Math.min(rt.DB.footL.getWorldPosition(new THREE.Vector3()).y, rt.DB.footR.getWorldPosition(new THREE.Vector3()).y);
    hipYmin = Math.min(hipYmin, hp.y); hipYmax = Math.max(hipYmax, hp.y);
    feetYmin = Math.min(feetYmin, fy); feetYmax = Math.max(feetYmax, fy);
    if (feetY0 === null) feetY0 = fy;
  }
  mixer.stopAllAction(); mixer.uncacheRoot(model); rt.reset();
  const bones = {};
  for (const k of rt.order) bones[rt.DB[k].name] = tracks[k];
  return {
    clip: { dur: +clip.duration.toFixed(3), loop, speed: spd, frames, bones, hips, hipsName: rt.DB.hips.name },
    metrics: { rawDur, window: [t0, t1], hipY: [+hipYmin.toFixed(3), +hipYmax.toFixed(3)], feetY: [+feetYmin.toFixed(3), +feetYmax.toFixed(3)], feetY0: +feetY0.toFixed(3), missing: rt.missing, hRatio: +rt.hRatio.toFixed(3) }
  };
}, { glb, auto, clipName, file, t0: +t0s, t1: +t1s, loop, spd, flag });

if (!res || !res.clip) { console.log('BAKE FAILED', JSON.stringify(res)); await b.close(); process.exit(1); }
console.log('baked', clipName, 'on', rig);
console.log('metrics', JSON.stringify(res.metrics));

// merge: existing clips must stay byte-identical (same key order + same serialization)
const after = JSON.parse(JSON.stringify(before));
after.clips[clipName] = res.clip;
let identical = 0, changed = [];
for (const k of Object.keys(before.clips)) {
  if (JSON.stringify(before.clips[k]) === JSON.stringify(after.clips[k])) identical++;
  else changed.push(k);
}
if (changed.length) { console.log('REFUSING TO WRITE: existing clips changed:', changed.join(',')); await b.close(); process.exit(1); }
fs.writeFileSync(packPath, JSON.stringify(after));
const check = JSON.parse(fs.readFileSync(packPath, 'utf8'));
console.log('merged:', Object.keys(check.clips).length, 'clips (was', Object.keys(before.clips).length + '), original clips byte-identical:', identical, '/', Object.keys(before.clips).length, OUT ? '[EXPERIMENTAL — production untouched]' : '');
await b.close();
