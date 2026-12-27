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
const RIGS = process.argv.slice(3);
if (!RIGS.length || RIGS.some((r) => !r)) { console.error('usage: node tools/bake/add_mlab.mjs <clip> <rig...>'); process.exit(2); }

// Motion Lab source: [glb file, animation name, source type, loop, authored speed m/s]
const MLAB = {
  s_pistol_walk: ['/assets-src/animation-packs/MotionLab/MotionLab_Mira.glb', 'Walk', 'motionlab', 1, 1.2]
};
if (!MLAB[CLIP]) { console.error('unknown Motion Lab clip:', CLIP); process.exit(2); }
const [file, animName, stype, loop, spd] = MLAB[CLIP];

const RIG_GLB = {
  army_frank: '/models/skins/army_frank.glb',
  army_lowpoly: '/models/skins/army_lowpoly.glb'
};

const snapshot = {}, preCount = {}, preData = {};
for (const rig of RIGS) {
  snapshot[rig] = JSON.parse(fs.readFileSync(`public/anims/${rig}.json`, 'utf8'));
  if (snapshot[rig].clips[CLIP] !== undefined) {
    console.error(`ABORT: ${rig} already has clip ${CLIP} — never overwrite existing clips.`);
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
  const res = await p.evaluate(async ({ glb, file, animName, stype, rig, loop, spd }) => {
    const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
    const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const g = await gl.loadAsync(glb);
    const dst = g.scene;
    const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
    const dtype = rigType(bn);
    const diag = { rig, dtype, dstBones: bn.length };
    const src = await gl.loadAsync(file);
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
  }, { glb: RIG_GLB[rig], file, animName, stype, rig, loop, spd });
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
  fs.writeFileSync(`public/anims/${rig}.json`, JSON.stringify(j));
  console.log(`${rig}: added ${CLIP} (dur=${clip.dur}s frames=${clip.frames} bones=${Object.keys(clip.bones).length} hips=${clip.hipsName}) — ${Object.keys(j.clips).length} clips total`);
}
await b.close();
console.log('OK');
