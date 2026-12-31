// PHASE 3D compatibility fix: re-bake the Human-Soldier-sourced clips so the
// destination's middle spine bone (mixamorigSpine1 / Bip01_Spine1) finally
// gets a track. The 'human' source table has no s2 (the pack walks
// Hips->Spine->Chest), so every clip baked from it carried only the two end
// spine bones and the middle vertebra sat in the bind pose (kinked torso).
// tools/bake/retarget.js now synthesizes the middle spine as the proportional
// in-between of the s1/s3 world deltas. This tool re-bakes ONLY those clips:
//   - every non-listed clip key must survive byte-identical
//   - hips tracks byte-identical for the run.mjs-baked keys (the s_pistol_
//     reload2/3 keys were baked by add_gunreload with a per-file bind model,
//     so for them hips are asserted numerically close instead)
//   - frame counts unchanged, loop/speed preserved
//   - each replaced clip gains exactly one bone track (the middle spine)
//   - shared bones' local quats must stay within a small angle of the old
//     values (only the s2 frame-skew may differ) — hard-fail past the guard
// usage: node tools/bake/fix_spine.mjs <rig...>   (vite :5199 warm)
import pw from '../../scripts/lib/pw.mjs';
import fs from 'fs';

const RIGS = process.argv.slice(2);
if (!RIGS.length) { console.error('usage: node tools/bake/fix_spine.mjs <rig...>'); process.exit(2); }

const HS = '/assets-src/animation-packs/HumanSoldier_FREE/';
const H = (p) => HS + 'Animations_Male/' + p;
const BIND_MODEL = HS + 'Models/HumanM_Model.fbx';   // same bind run.mjs uses for every 'human' clip
// the human-sourced keys (run.mjs SET entries with sourceType 'human') + the
// Phase 3C pistol reloads (same pack, baked with the same table)
const CLIPS = {
  s_idle:          [H('Idles/HumanM@MilitaryIdle01.fbx')],
  s_walk:          [H('Movement/Walk/HumanM@Walk01_Forward.fbx')],
  s_run:           [H('Movement/Run/HumanM@Run01_Forward.fbx')],
  s_aim:           [H('Combat/Rifle/HumanM@Rifle_Aim01.fbx')],
  s_shoot:         [H('Combat/Rifle/HumanM@Rifle_Aim01_Shoot01.fbx')],
  s_reload:        [H('Combat/Rifle/HumanM@Rifle_Reload01.fbx')],
  s_hit:           [H('Combat/HumanM@Damage01.fbx')],
  s_hit2:          [H('Combat/HumanM@Damage02.fbx')],
  s_die:           [H('Combat/HumanM@Death01.fbx')],
  s_die2:          [H('Combat/HumanM@Death02.fbx')],
  s_die3:          [H('Combat/HumanM@Death03.fbx')],
  s_throw:         [H('Combat/Grenade/HumanM@ThrowGrenade01_L.fbx')],
  s_pistol_shoot:  [H('Combat/Gun/HumanM@Gun_Aim01_Shoot01.fbx')],
  s_pistol_reload2:[H('Combat/Gun/HumanM@Gun_Reload01.fbx'), 'HumanM@Gun_Reload01'],
  s_pistol_reload3:[H('Combat/Gun/HumanM@Gun_Reload02.fbx'), 'HumanM@Gun_Reload02'],
  s_rpg_aim:       [H('Combat/Bazooka/HumanM@Bazooka_Aim01.fbx')],
  s_rpg_shoot:     [H('Combat/Bazooka/HumanM@Bazooka_Aim01_Shoot01.fbx')],
  s_rpg_reload:    [H('Combat/Bazooka/HumanM@Bazooka_Reload01.fbx')],
  s_runl:          [H('Movement/Run/HumanM@Run01_Left.fbx')],
  s_runr:          [H('Movement/Run/HumanM@Run01_Right.fbx')],
  s_runb:          [H('Movement/Run/HumanM@Run01_Backward.fbx')],
  s_walkl:         [H('Movement/Walk/HumanM@Walk01_Left.fbx')],
  s_walkr:         [H('Movement/Walk/HumanM@Walk01_Right.fbx')],
  s_walkb:         [H('Movement/Walk/HumanM@Walk01_Backward.fbx')]
};
const HIP_LOOSE = new Set(['s_pistol_reload2', 's_pistol_reload3']);   // different original bind source

const RIG_GLB = {
  army_frank: '/models/skins/army_frank.glb',
  military_male_03: '/models/skins/military_male_03.glb',
  business_male_01: '/models/skins/business_male_01.glb'
};
const GUARD_RAD = 0.35;   // max allowed local-quat drift on shared bones

const snapshots = {};
for (const rig of RIGS) {
  const raw = fs.readFileSync(`public/anims/${rig}.json`, 'utf8');
  snapshots[rig] = { raw, json: JSON.parse(raw) };
  const j = snapshots[rig].json;
  for (const key of Object.keys(CLIPS)) {
    if (!j.clips[key]) { console.error(`ABORT: ${rig} has no clip ${key} — not a Phase 3D target file`); process.exit(3); }
    if (j.clips[key].dur < 0.05) { console.error(`ABORT: ${rig} clip ${key} is a stub — wrong tool`); process.exit(3); }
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
  bakedByRig[rig] = await p.evaluate(async ({ glb, CLIPS, BIND_MODEL, rig }) => {
    const { THREE, GLTFLoader, MeshoptDecoder, FBXLoader } = window.api;
    const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), fbx = new FBXLoader();
    const loadG = (u) => (/\.fbx$/i.test(u) ? fbx.loadAsync(u) : gl.loadAsync(u))
      .catch((e) => { throw new Error('LOAD FAIL [' + u + ']: ' + String(e).slice(0, 140)); });
    const g = await loadG(glb);
    const dst = g.scene;
    const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
    const dtype = rigType(bn);
    // EXACTLY the run.mjs pattern: ONE shared pack model carries the bind pose
    // and plays every clip (tracks bind by bone name); ONE retargeter per rig.
    const bind = await fbx.loadAsync(BIND_MODEL);
    const rt = makeRetargeter(THREE, bind, 'human', dst, dtype);
    const out = { rig, dtype, clips: {}, diag: {} };
    const srcCache = {};
    for (const [key, [file, animName]] of Object.entries(CLIPS)) {
      const srcG = srcCache[file] ??= await fbx.loadAsync(file);
      const clip = (animName ? srcG.animations.find((a) => a.name === animName) : null) || srcG.animations[0];
      if (!clip) throw new Error('no animation in ' + file);
      clip.tracks = clip.tracks.filter((t) => !/^(Rig|Armature|RootNode)\./.test(t.name) && !t.name.endsWith('.scale'));
      const mixer = new THREE.AnimationMixer(bind);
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
      mixer.stopAllAction(); mixer.uncacheRoot(bind); rt.reset();
      const bones = {};
      for (const k of rt.order) bones[rt.DB[k].name] = tracks[k];
      out.clips[key] = { dur: +clip.duration.toFixed(3), loop: 0, speed: 0, frames, bones, hips, hipsName: rt.DB.hips.name };
      out.diag[key] = { bones: Object.keys(bones).length, frames };
    }
    return out;
  }, { glb: RIG_GLB[rig], CLIPS, BIND_MODEL, rig }).catch((e) => { console.error('BAKE FAIL', rig, String(e).slice(0, 300)); process.exit(4); });
  console.log(`baked ${rig}: ${Object.keys(bakedByRig[rig].clips).length} clips (${bakedByRig[rig].dtype})`);
}

// merge + verify
let worst = { rig: '', key: '', bone: '', ang: 0 };
for (const rig of RIGS) {
  const j = snapshots[rig].json, pre = JSON.parse(snapshots[rig].raw).clips;
  const baked = bakedByRig[rig].clips;
  for (const key of Object.keys(baked)) {
    const old = pre[key], nw = baked[key];
    nw.loop = old.loop; nw.speed = old.speed;                 // preserve gameplay meta
    if (Math.abs(nw.dur - old.dur) > 0.02) { console.error(`ABORT: ${rig} ${key} dur drifted ${old.dur} -> ${nw.dur}`); process.exit(5); }
    if (HIP_LOOSE.has(key)) {
      let maxDy = 0;
      for (let i = 0; i < Math.min(nw.hips.length, old.hips.length); i++) maxDy = Math.max(maxDy, Math.abs(nw.hips[i] - old.hips[i]));
      if (maxDy > 0.02) { console.error(`ABORT: ${rig} ${key} hips drifted ${maxDy.toFixed(4)} m`); process.exit(5); }
    } else if (JSON.stringify(nw.hips) !== JSON.stringify(old.hips)) {
      console.error(`ABORT: ${rig} ${key} hips track changed`); process.exit(5);
    }
    const added = Object.keys(nw.bones).filter((bn) => !old.bones[bn]);
    const removed = Object.keys(old.bones).filter((bn) => !nw.bones[bn]);
    if (added.length !== 1 || removed.length) { console.error(`ABORT: ${rig} ${key} bone-set change != +1 (added ${added}, removed ${removed})`); process.exit(5); }
    let maxAng = 0, maxBone = '';
    for (const bn of Object.keys(old.bones)) {
      const a = old.bones[bn], c = nw.bones[bn];
      if (a.length !== c.length) { console.error(`ABORT: ${rig} ${key} ${bn} frame count changed`); process.exit(5); }
      for (let i = 0; i < a.length; i += 4) {
        let dot = 0; for (let q = 0; q < 4; q++) dot += a[i + q] * c[i + q];
        const ang = 2 * Math.acos(Math.min(1, Math.abs(dot)));
        if (ang > maxAng) { maxAng = ang; maxBone = bn; }
        if (ang > GUARD_RAD) { console.error(`ABORT: ${rig} ${key} ${bn} drifted ${(ang * 180 / Math.PI).toFixed(1)} deg at frame ${i / 4}`); process.exit(5); }
      }
    }
    if (maxAng > worst.ang) worst = { rig, key, bone: maxBone, ang: maxAng };
    j.clips[key] = nw;
  }
  // every non-listed key byte-identical
  for (const [k, v] of Object.entries(pre)) {
    if (baked[k]) continue;
    if (JSON.stringify(j.clips[k]) !== JSON.stringify(v)) { console.error(`ABORT: unlisted clip ${k} changed in ${rig}`); process.exit(6); }
  }
  fs.writeFileSync(`public/anims/${rig}.json`, JSON.stringify(j));
  console.log(`${rig}: re-baked ${Object.keys(baked).length} clips (+1 middle-spine track each) — ${Object.keys(j.clips).length} clips total, verification passed`);
}
console.log(`worst shared-bone drift: ${(worst.ang * 180 / Math.PI).toFixed(2)} deg (${worst.rig} ${worst.key} ${worst.bone})`);
await b.close();
console.log('OK');
