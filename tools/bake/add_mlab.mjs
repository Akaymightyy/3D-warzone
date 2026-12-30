// STAGE A additive bake: bake ONE Motion Lab clip onto existing rigs WITHOUT
// touching any existing clip entry. usage:
//   node tools/bake/add_mlab.mjs s_pistol_walk army_frank army_lowpoly
// (needs `npx vite --port 5199` from the repo root). The source table
// 'motionlab' (tools/bake/retarget.js) maps the Motion Lab human skeleton.
// MERGE POLICY: every pre-existing clip key must survive byte-identical;
// the script hard-fails rather than overwrite anything.
import pw from '../../scripts/lib/pw.mjs';
import fs from 'fs';

const CLIP = process.argv[2] || 's_pistol_walk';
const argv = process.argv.slice(3);
let OUT = process.env.BAKE_OUT || '';
const oi = argv.indexOf('--out');
if (oi >= 0) { OUT = argv[oi + 1] || ''; argv.splice(oi, 2); }
const RIGS = argv;
if (!RIGS.length || RIGS.some((r) => !r)) { console.error('usage: node tools/bake/add_mlab.mjs <clip> <rig...> [--out experimental.json]'); process.exit(2); }

// Motion Lab source: [glb file, animation name, source type, loop, authored speed m/s]
const MLAB = {
  s_pistol_walk: ['/assets-src/animation-packs/MotionLab/MotionLab_Mira_walk.glb', 'Walk', 'motionlab', 1, 1.2]
};
if (!MLAB[CLIP]) { console.error('unknown Motion Lab clip:', CLIP); process.exit(2); }
const [file, animName, stype, loop, spd] = MLAB[CLIP];

// every rig the game ships (auto = static mesh -> runtime autoRig, same as cut.mjs)
const RIG_GLB = {
  army_frank: '/models/skins/army_frank.glb',
  army_lowpoly: '/models/skins/army_lowpoly.glb',
  military_male_03: '/models/skins/military_male_03.glb',
  business_male_01: '/models/skins/business_male_01.glb',
  scifi_soldier: '/models/skins/scifi_soldier.glb',
  robot_soldier: '/models/skins/robot_soldier.glb'
};
const AUTO = { scifi_soldier: 1, robot_soldier: 1 };

const snapshot = {}, preCount = {}, preData = {}, outPath = {};
for (const rig of RIGS) {
  // --out contract: a .json path = verbatim target (single-rig runs); a
  // directory or prefix = <prefix>_<rig>.json; default = production
  outPath[rig] = OUT
    ? (OUT.endsWith('.json') && RIGS.length === 1 ? OUT : `${OUT.replace(/\.json$/, '')}_${rig}.json`)
    : `public/anims/${rig}.json`;
  const src = fs.existsSync(outPath[rig]) ? outPath[rig] : `public/anims/${rig}.json`;
  snapshot[rig] = JSON.parse(fs.readFileSync(src, 'utf8'));
  if (snapshot[rig].clips[CLIP] !== undefined) {
    console.error(`ABORT: ${rig} already has clip ${CLIP} in ${src} — never overwrite existing clips.`);
    process.exit(3);
  }
  preCount[rig] = Object.keys(snapshot[rig].clips).length;
  preData[rig] = JSON.stringify(snapshot[rig].clips);   // immutable pre-state for the merge assertion
}

const b = await pw.chromium.launch();
const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 200)); });
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready);

const baked = {};
for (const rig of RIGS) {
  const res = await p.evaluate(async ({ glb, file, animName, stype, rig, loop, spd, auto }) => {
    const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
    const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const loadG = (u) => gl.loadAsync(u).catch((e) => { throw new Error('LOAD FAIL [' + u + ']: ' + String(e).slice(0, 140)); });
    const g = await loadG(glb);
    let dst = g.scene;
    if (auto) {
      const { autoRig } = await import('/src/player/autorig.js');   // same rig the game builds at runtime
      dst = autoRig(dst);
    }
    const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
    const dtype = rigType(bn);
    const diag = { rig, dtype, dstBones: bn.length };
    const src = await loadG(file);
    const model = src.scene;
    const clip = src.animations.find((a) => a.name === animName);
    if (!clip) throw new Error('animation not found: ' + animName);
    clip.tracks = clip.tracks.filter((t) => !/^(Rig|Armature|RootNode)\./.test(t.name) && !t.name.endsWith('.scale'));
    const mixer = new THREE.AnimationMixer(model);
    const rt = makeRetargeter(THREE, model, stype, dst, dtype);
    diag.srcKeys = rt.keys.length;
    diag.srcMissing = rt.missing;
    diag.hRatio = +rt.hRatio.toFixed(4);
    const act = mixer.clipAction(clip); act.play();
    const fps = 20, frames = Math.max(2, Math.round(clip.duration * fps) + 1);
    const tracks = {}, hips = [];
    let hipXZ = 0, hipYmin = 1e9, hipYmax = -1e9;
    const bindHips = rt.bindHipsLocal;
    for (const k of rt.order) tracks[k] = [];
    for (let i = 0; i < frames; i++) {
      mixer.setTime(Math.min(clip.duration, i / fps));
      const r = rt.pose();
      for (const k of rt.order) tracks[k].push(...r.quats[k].map((v) => Math.round(v * 10000) / 10000));
      hips.push(...r.hips.map((v) => Math.round(v * 10000) / 10000));
      hipXZ = Math.max(hipXZ, Math.hypot(r.hips[0] - bindHips[0], r.hips[2] - bindHips[2]));
      hipYmin = Math.min(hipYmin, r.hips[1]); hipYmax = Math.max(hipYmax, r.hips[1]);
    }
    mixer.stopAllAction(); mixer.uncacheRoot(model); rt.reset();
    const bones = {};
    for (const k of rt.order) bones[rt.DB[k].name] = tracks[k];
    // loop continuity on the BAKED output: first vs last frame of every bone quat
    let worstDot = 1;
    for (const k of rt.order) {
      const arr = tracks[k];
      let dot = 0;
      for (let i = 0; i < 4; i++) dot += arr[i] * arr[(frames - 1) * 4 + i];
      worstDot = Math.min(worstDot, Math.abs(dot));
    }
    diag.hipXZtravel = +hipXZ.toFixed(3);
    diag.hipY = [+hipYmin.toFixed(3), +hipYmax.toFixed(3)];
    diag.loopDot = +worstDot.toFixed(4);
    return { clip: { dur: +clip.duration.toFixed(3), loop, speed: spd, frames, bones, hips, hipsName: rt.DB.hips.name }, diag };
  }, { glb: RIG_GLB[rig], file, animName, stype, rig, loop, spd, auto: AUTO[rig] || 0 });
  console.log('bake diagnostics', rig + ':', JSON.stringify(res.diag));
  if (!res.clip || !Object.keys(res.clip.bones).length) { console.error('EMPTY BAKE — aborting'); await b.close(); process.exit(4); }
  baked[rig] = res;
}

// merge: existing keys untouched, new key appended
for (const rig of RIGS) {
  const j = snapshot[rig];
  const clip = baked[rig].clip;
  j.clips[CLIP] = clip;
  // assert: every pre-existing key still present with identical data
  for (const [k, v] of Object.entries(JSON.parse(preData[rig]))) {
    if (JSON.stringify(j.clips[k]) !== JSON.stringify(v)) {
      console.error(`ABORT: clip ${k} changed in ${rig}`); process.exit(6);
    }
  }
  if (Object.keys(j.clips).length !== preCount[rig] + 1) {
    console.error('ABORT: clip count mismatch'); process.exit(7);
  }
  fs.writeFileSync(outPath[rig], JSON.stringify(j));
  console.log(`${rig}: added ${CLIP} -> ${outPath[rig]} (dur=${clip.dur}s frames=${clip.frames} bones=${Object.keys(clip.bones).length} hips=${clip.hipsName}) — ${Object.keys(j.clips).length} clips total${OUT ? ' [EXPERIMENTAL — production untouched]' : ''}`);
}
await b.close();
console.log('OK');
