// PHASE 3D compatibility fix: bake the four Human-Soldier diagonal walks/runs
// onto the rigs that only carry 0-frame stubs for them (every rig except
// RECRUIT, whose diagonals are real). The runtime treats a <0.05 s clip as
// missing (ActorAnim.has), so those rigs silently fall back to plain strafe
// legs while RECRUIT gets true 45-degree strides — a per-skin inconsistency.
// REPLACE POLICY: only a 0-frame stub (or absent key) may be replaced; any
// real clip aborts the run. Every other key must survive byte-identical.
// usage: node tools/bake/add_diag.mjs <rig...>   (vite :5199 warm)
import pw from '../../scripts/lib/pw.mjs';
import fs from 'fs';

const RIGS = process.argv.slice(2);
if (!RIGS.length) { console.error('usage: node tools/bake/add_diag.mjs <rig...>'); process.exit(2); }

const H = (p) => '/assets-src/animation-packs/HumanSoldier_FREE/Animations_Male/' + p;
const CLIPS = {
  s_walkfl: [H('Movement/Walk/HumanM@Walk01_ForwardLeft.fbx'), 1, 1.5],
  s_walkfr: [H('Movement/Walk/HumanM@Walk01_ForwardRight.fbx'), 1, 1.5],
  s_runfl:  [H('Movement/Run/HumanM@Run01_ForwardLeft.fbx'), 1, 4.0],
  s_runfr:  [H('Movement/Run/HumanM@Run01_ForwardRight.fbx'), 1, 4.0]
};

const RIG_GLB = {
  army_frank: '/models/skins/army_frank.glb',
  military_male_03: '/models/skins/military_male_03.glb',
  business_male_01: '/models/skins/business_male_01.glb',
  scifi_soldier: '/models/skins/scifi_soldier.glb',
  robot_soldier: '/models/skins/robot_soldier.glb'
};
const AUTO = { scifi_soldier: 1, robot_soldier: 1 };

const snapshots = {};
for (const rig of RIGS) {
  const raw = fs.readFileSync(`public/anims/${rig}.json`, 'utf8');
  snapshots[rig] = { raw, json: JSON.parse(raw) };
  const j = snapshots[rig].json;
  for (const key of Object.keys(CLIPS)) {
    const c = j.clips[key];
    if (c && c.dur >= 0.05) { console.error(`ABORT: ${rig} already has a REAL clip ${key} (${c.dur}s) — never overwrite real clips`); process.exit(3); }
  }
}

const b = await pw.chromium.launch();
const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 200)); });
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });

const bakedByRig = {};
for (const rig of RIGS) {
  bakedByRig[rig] = await p.evaluate(async ({ glb, CLIPS, auto, rig }) => {
    const { THREE, GLTFLoader, MeshoptDecoder, FBXLoader } = window.api;
    const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), fbx = new FBXLoader();
    const loadG = (u) => (/\.fbx$/i.test(u) ? fbx.loadAsync(u) : gl.loadAsync(u))
      .catch((e) => { throw new Error('LOAD FAIL [' + u + ']: ' + String(e).slice(0, 140)); });
    const g = await loadG(glb);
    let dst = g.scene;
    if (auto) { const { autoRig } = await import('/src/player/autorig.js'); dst = autoRig(dst); }
    const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
    const dtype = rigType(bn);
    const out = { rig, dtype, clips: {}, diag: {} };
    const srcCache = {};
    for (const [key, [file, loop, spd]] of Object.entries(CLIPS)) {
      const srcG = srcCache[file] ??= await loadG(file);
      const model = (/\.fbx$/i.test(file) ? srcG : srcG.scene);
      const clip = srcG.animations[0];
      if (!clip || !clip.duration) throw new Error('no animation in ' + file);
      clip.tracks = clip.tracks.filter((t) => !/^(Rig|Armature|RootNode)\./.test(t.name) && !t.name.endsWith('.scale'));
      const mixer = new THREE.AnimationMixer(model);
      const rt = (srcCache['rt' + rig] ??= makeRetargeter(THREE, model, 'human', dst, dtype));
      const act = mixer.clipAction(clip); act.play();
      const fps = 20, frames = Math.max(2, Math.round(clip.duration * fps) + 1);
      const tracks = {}, hips = [];
      for (const k of rt.order) tracks[k] = [];
      for (let i = 0; i < frames; i++) {
        mixer.setTime(Math.min(clip.duration, i / fps));
        const r = rt.pose();
        for (const k of rt.order) tracks[k].push(...r.quats[k].map((v) => Math.round(v * 10000) / 10000));
        hips.push(...r.hips.map((v) => Math.round(v * 10000) / 10000));
      }
      mixer.stopAllAction(); mixer.uncacheRoot(model);
      const bones = {};
      for (const k of rt.order) bones[rt.DB[k].name] = tracks[k];
      // loop continuity on the baked output (worst first<->last frame dot)
      let worstDot = 1;
      for (const k of rt.order) {
        const arr = tracks[k]; let dot = 0;
        for (let i = 0; i < 4; i++) dot += arr[i] * arr[(frames - 1) * 4 + i];
        worstDot = Math.min(worstDot, Math.abs(dot));
      }
      out.clips[key] = { dur: +clip.duration.toFixed(3), loop, speed: spd, frames, bones, hips, hipsName: rt.DB.hips.name };
      out.diag[key] = { dur: +clip.duration.toFixed(3), frames, bones: Object.keys(bones).length, loopDot: +worstDot.toFixed(4) };
    }
    return out;
  }, { glb: RIG_GLB[rig], CLIPS, auto: AUTO[rig] || 0, rig }).catch((e) => { console.error('BAKE FAIL', rig, String(e).slice(0, 300)); process.exit(4); });
  console.log(`baked ${rig}:`, JSON.stringify(bakedByRig[rig].diag));
}

for (const rig of RIGS) {
  const j = snapshots[rig].json, pre = JSON.parse(snapshots[rig].raw).clips;
  const baked = bakedByRig[rig].clips;
  for (const [key, clip] of Object.entries(baked)) {
    if (!clip.bones || !Object.keys(clip.bones).length) { console.error(`ABORT: empty bake ${rig} ${key}`); process.exit(4); }
    j.clips[key] = clip;
  }
  for (const [k, v] of Object.entries(pre)) {
    if (baked[k]) continue;
    if (JSON.stringify(j.clips[k]) !== JSON.stringify(v)) { console.error(`ABORT: unlisted clip ${k} changed in ${rig}`); process.exit(6); }
  }
  fs.writeFileSync(`public/anims/${rig}.json`, JSON.stringify(j));
  console.log(`${rig}: replaced stubs with real diagonals ${Object.keys(baked).join(', ')} — ${Object.keys(j.clips).length} clips total`);
}
await b.close();
console.log('OK');
