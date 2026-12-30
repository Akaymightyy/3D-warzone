// PHASE 3C experimental bake: Human Soldier FREE "Gun" reload FBX -> additive
// bake into public/anims-experimental/<rig>.json (production never touched).
//   node tools/bake/add_gunreload.mjs military_male_03 [army_lowpoly ...]
// (needs `npx vite --port 5199` warm from the repo root). Sources:
//   HumanM@Gun_Reload01.fbx -> s_pistol_reload_g1
//   HumanM@Gun_Reload02.fbx -> s_pistol_reload_g2
// Same safety contract as add_mlab.mjs: snapshot from the experimental file
// (or production when it doesn't exist yet), merge-append only, hard-fail if
// any pre-existing clip key changes.
import pw from '../../scripts/lib/pw.mjs';
import fs from 'fs';

const argv = process.argv.slice(2);
const oi = argv.indexOf('--out');
let OUT = oi >= 0 ? (argv[oi + 1] || '') : '';
if (oi >= 0) argv.splice(oi, 2);
const RIGS = argv.filter(Boolean);
if (!RIGS.length) { console.error('usage: node tools/bake/add_gunreload.mjs <rig...> [--out public/anims-experimental]'); process.exit(2); }

const H = (p) => '/assets-src/animation-packs/HumanSoldier_FREE/Animations_Male/' + p;
const SRCS = [
  { key: 's_pistol_reload_g1', file: H('Combat/Gun/HumanM@Gun_Reload01.fbx'), animName: 'HumanM@Gun_Reload01' },
  { key: 's_pistol_reload_g2', file: H('Combat/Gun/HumanM@Gun_Reload02.fbx'), animName: 'HumanM@Gun_Reload02' }
];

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
  outPath[rig] = OUT
    ? (OUT.endsWith('.json') && RIGS.length === 1 ? OUT : `${OUT.replace(/\.json$/, '')}_${rig}.json`)
    : `public/anims-experimental/${rig}.json`;
  const src = fs.existsSync(outPath[rig]) ? outPath[rig] : `public/anims/${rig}.json`;
  snapshot[rig] = JSON.parse(fs.readFileSync(src, 'utf8'));
  for (const { key } of SRCS) {
    if (snapshot[rig].clips[key] !== undefined) {
      console.error(`ABORT: ${rig} already has clip ${key} in ${src} — never overwrite existing clips.`);
      process.exit(3);
    }
  }
  preCount[rig] = Object.keys(snapshot[rig].clips).length;
  preData[rig] = JSON.stringify(snapshot[rig].clips);
}

const b = await pw.chromium.launch();
const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 200)); });
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });

const bakedByRig = {};
for (const rig of RIGS) {
  bakedByRig[rig] = [];
  for (const src of SRCS) {
    const res = await p.evaluate(async ({ glb, file, animName, rig, auto }) => {
      const { THREE, GLTFLoader, MeshoptDecoder, FBXLoader } = window.api;
      const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
      const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const loadG = (u) => (/\.fbx$/i.test(u)
        ? new FBXLoader().loadAsync(u)
        : gl.loadAsync(u)).catch((e) => { throw new Error('LOAD FAIL [' + u + ']: ' + String(e).slice(0, 140)); });
      const g = await loadG(glb);
      let dst = g.scene;
      if (auto) {
        const { autoRig } = await import('/src/player/autorig.js');
        dst = autoRig(dst);
      }
      const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
      const dtype = rigType(bn);
      const diag = { rig, dtype, dstBones: bn.length };
      const srcG = await loadG(file);
      const model = (/\.fbx$/i.test(file) ? srcG : srcG.scene);   // FBXLoader resolves to the group itself
      const clip = srcG.animations.find((a) => a.name === animName) || srcG.animations[0];
      if (!clip) throw new Error('animation not found in ' + file);
      clip.tracks = clip.tracks.filter((t) => !/^(Rig|Armature|RootNode)\./.test(t.name) && !t.name.endsWith('.scale'));
      const mixer = new THREE.AnimationMixer(model);
      const rt = makeRetargeter(THREE, model, 'human', dst, dtype);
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
      diag.hipXZtravel = +hipXZ.toFixed(3);
      diag.hipY = [+hipYmin.toFixed(3), +hipYmax.toFixed(3)];
      return { clip: { dur: +clip.duration.toFixed(3), loop: 0, speed: 0, frames, bones, hips, hipsName: rt.DB.hips.name }, diag };
    }, { glb: RIG_GLB[rig], file: src.file, animName: src.animName, rig, auto: AUTO[rig] || 0 });
    console.log('bake diagnostics', rig + ' ' + src.key + ':', JSON.stringify(res.diag));
    if (!res.clip || !Object.keys(res.clip.bones).length) { console.error('EMPTY BAKE — aborting'); await b.close(); process.exit(4); }
    bakedByRig[rig].push({ key: src.key, clip: res.clip });
  }
}

// merge: existing keys untouched, the two new keys appended
for (const rig of RIGS) {
  const j = snapshot[rig];
  for (const { key, clip } of bakedByRig[rig]) j.clips[key] = clip;
  for (const [k, v] of Object.entries(JSON.parse(preData[rig]))) {
    if (JSON.stringify(j.clips[k]) !== JSON.stringify(v)) {
      console.error(`ABORT: clip ${k} changed in ${rig}`); process.exit(6);
    }
  }
  if (Object.keys(j.clips).length !== preCount[rig] + SRCS.length) {
    console.error('ABORT: clip count mismatch'); process.exit(7);
  }
  fs.writeFileSync(outPath[rig], JSON.stringify(j));
  console.log(`${rig}: added ${bakedByRig[rig].map((x) => x.key).join(' + ')} -> ${outPath[rig]} (${bakedByRig[rig].map((x) => x.clip.dur + 's/' + x.clip.frames + 'f').join(', ')}) — ${Object.keys(j.clips).length} clips total [EXPERIMENTAL — production untouched]`);
}
await b.close();
console.log('OK');
