// usage: node tools/bake/run.mjs   (needs `npx vite --port 5199` running from the repo root)
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
import fs from 'fs';
const KQ = '/assets-src/animation-packs/KinemIQ_CC0/FBX/', HS = '/assets-src/animation-packs/HumanSoldier_FREE/Animations_Male/';
const H = (p) => HS + p;
const MS = '/assets-src/animation-packs/MotionSmith/MotionSmith_';   // UE5 Manny skeleton (retargets as 'quat'); .glb sources carry their own skin

// name -> [source file, sourceType, loop, nominal speed m/s on the SOURCE scale (0 = not locomotion)]
const SET = {
  z_idle:  [KQ+'Idle_zombie.fbx','quat',1,0], z_walk: [KQ+'Walk_zombie_forwards.fbx','quat',1,0.9], z_run: [KQ+'Run_sprint.fbx','quat',1,5.0],
  z_claw:  [KQ+'Strike_zombie_scratch.fbx','quat',0,0], z_swipe:[KQ+'Punch_hook_right_2.fbx','quat',0,0], z_bite:[KQ+'Punch_cross_right_2.fbx','quat',0,0],
  z_hit:   [KQ+'Hit_to_the_chest.fbx','quat',0,0], z_hithead:[KQ+'Hit_to_the_head.fbx','quat',0,0], z_knock:[KQ+'Hit_knockback.fbx','quat',0,0],
  z_die:   [KQ+'Death_fall_backwards.fbx','quat',0,0], z_getup:[KQ+'Move_get_up_from_the_ground.fbx','quat',0,0],
  s_idle:  [H('Idles/HumanM@MilitaryIdle01.fbx'),'human',1,0], s_walk:[H('Movement/Walk/HumanM@Walk01_Forward.fbx'),'human',1,1.5],
  s_run:   [H('Movement/Run/HumanM@Run01_Forward.fbx'),'human',1,4.0], s_sprint:[KQ+'Run_sprint.fbx','quat',1,5.5],
  s_cidle: [KQ+'Idle_crouching.fbx','quat',1,0], s_cwalk:[KQ+'Walk_crouched_forwards.fbx','quat',1,1.1],
  s_aim:   [H('Combat/Rifle/HumanM@Rifle_Aim01.fbx'),'human',1,0], s_shoot:[H('Combat/Rifle/HumanM@Rifle_Aim01_Shoot01.fbx'),'human',0,0],
  s_reload:[H('Combat/Rifle/HumanM@Rifle_Reload01.fbx'),'human',0,0],
  s_hit:   [H('Combat/HumanM@Damage01.fbx'),'human',0,0], s_hit2:[H('Combat/HumanM@Damage02.fbx'),'human',0,0],
  s_die:   [H('Combat/HumanM@Death01.fbx'),'human',0,0], s_die2:[H('Combat/HumanM@Death02.fbx'),'human',0,0], s_die3:[H('Combat/HumanM@Death03.fbx'),'human',0,0],
  s_throw: [H('Combat/Grenade/HumanM@ThrowGrenade01_L.fbx'),'human',0,0],
  s_climb: [KQ+'Move_climb_up_1_m.fbx','quat',0,0], s_roll: [KQ+'Dodge_roll.fbx','quat',0,0],
  s_jump:  [KQ+'Jump_take_off.fbx','quat',0,0], s_air: [KQ+'Jump_in_the_air.fbx','quat',1,0], s_land: [KQ+'Jump_landing.fbx','quat',0,0],
  // weapon-profile clips (MotionSmith): s_<profile>_<state> wins over the shared rifle clip in ActorAnim._name
  s_pistol_idle:   [MS+'pistol_idle_low_take5_Looped.fbx','quatn',1,0], s_pistol_aim: [MS+'pistol_aim_lower_take2.glb','quat',1,0],
  s_pistol_reload: [MS+'pistol_reload_take2.glb','quat',0,0], s_pistol_draw: [MS+'pistol_draw_take1.glb','quat',0,0],
  s_pistol_shoot:  [H('Combat/Gun/HumanM@Gun_Aim01_Shoot01.fbx'),'human',0,0],   // one-handed pistol shot (Human Soldier Gun pack)
  s_shotgun_aim:   [MS+'shotgun_aim_take1.fbx','quatn',1,0],
  s_rpg_aim:   [H('Combat/Bazooka/HumanM@Bazooka_Aim01.fbx'),'human',1,0],        // shouldered launcher (Human Soldier Bazooka pack)
  s_rpg_shoot: [H('Combat/Bazooka/HumanM@Bazooka_Aim01_Shoot01.fbx'),'human',0,0],
  s_rpg_reload:[H('Combat/Bazooka/HumanM@Bazooka_Reload01.fbx'),'human',0,0],
  s_knife_slash: [MS+'knife_slash_take1.glb','quat',0,0],
  s_runl:  [H('Movement/Run/HumanM@Run01_Left.fbx'),'human',1,4.0], s_runr: [H('Movement/Run/HumanM@Run01_Right.fbx'),'human',1,4.0], s_runb: [H('Movement/Run/HumanM@Run01_Backward.fbx'),'human',1,4.0],
  s_walkl: [H('Movement/Walk/HumanM@Walk01_Left.fbx'),'human',1,1.5], s_walkr: [H('Movement/Walk/HumanM@Walk01_Right.fbx'),'human',1,1.5], s_walkb: [H('Movement/Walk/HumanM@Walk01_Backward.fbx'),'human',1,1.5]
};
const RIGS = {
  zombie_a: ['/models/zombie_a.glb', 'z'], zombie_b: ['/models/zombie_b.glb', 'z'], zombie_c: ['/models/zombie_c.glb', 'z'],
  army_frank: ['/models/skins/army_frank.glb', 's'], military_male_03: ['/models/skins/military_male_03.glb', 's'],
  business_male_01: ['/models/skins/business_male_01.glb', 's'],
  army_lowpoly: ['/models/skins/army_lowpoly.glb', 's'],                       // RECRUIT (default skin) — _Pelvis_NN rig
  scifi_soldier: ['/models/skins/scifi_soldier.glb', 's', 1],                  // STRIKER-9 — static mesh -> runtime autoRig (1)
  robot_soldier: ['/models/skins/robot_soldier.glb', 's', 1],                  // WARDEN-X — static mesh -> runtime autoRig (1)
  army_uniform: ['/models/skins/army_uniform.glb', 's', 2]                     // TROOPER — static meshes, drop the far-off armoured torso (2)
};
const only = process.argv[2];
const b = await pw.chromium.launch(); const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 200)); });
await p.goto('http://localhost:5199/tools/bake/index.html'); await p.waitForFunction(() => window.ready);
fs.mkdirSync('public/anims', { recursive: true });
for (const rig in RIGS) {
  if (only && only !== rig) continue;
  const [glb, kind, auto] = RIGS[rig];
  const names = Object.keys(SET).filter((n) => n.startsWith(kind + '_'));
  const res = await p.evaluate(async ({ glb, names, SET, rig, auto }) => {
    const { THREE, FBXLoader, GLTFLoader, MeshoptDecoder } = window.api;
    const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), fbx = new FBXLoader();
    const g = await gl.loadAsync(glb);
    let dst = g.scene;
    if (auto) {
      if (auto === 2) {   // the Trooper ships a second, armoured torso far off to the side — the game hides it; drop it before rigging
        const drop = [];
        dst.traverse((m) => { if (m.isMesh && /armou?red/i.test(m.name)) drop.push(m); });
        for (const m of drop) m.parent.remove(m);
      }
      const { autoRig } = await import('/src/player/autorig.js');   // same rig the game builds at runtime
      dst = autoRig(dst);
    }
    const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
    const dtype = rigType(bn);
    const out = { rig, type: dtype, fps: 20, clips: {}, notes: [] };
    const srcCache = {};
    const binds = {};   // bind-pose source per type
    const bindFile = { quat: '/assets-src/animation-packs/KinemIQ_CC0/KinemIQ_Mannequin.fbx', human: '/assets-src/animation-packs/HumanSoldier_FREE/Models/HumanM_Model.fbx' };
    for (const n of names) {
      const [file, stype, loop, spd, flag] = SET[n];
      try {
        // source: the clip's own skeleton, bound from the pack's model so rest pose is the real bind
        // MotionSmith files carry their own skeleton + skin: bind from the file itself, not from a pack model
        const isG = file.endsWith('.glb'), own = isG || file.includes('MotionSmith');
        const gsrc = isG ? (srcCache['g' + file] ??= await gl.loadAsync(file)) : own ? (srcCache['f' + file] ??= await fbx.loadAsync(file)) : null;
        const model = isG ? gsrc.scene : own ? gsrc : (srcCache[stype] ??= await fbx.loadAsync(bindFile[stype]));
        const clip = own ? (isG ? gsrc.animations[0] : gsrc.animations[0]).clone() : (await fbx.loadAsync(file)).animations[0];
        clip.tracks = clip.tracks.filter((t) => !/^(Rig|Armature|RootNode)\./.test(t.name) && !t.name.endsWith('.scale'));   // container-node tracks carry unit/axis fixes, not motion
        // play the clip on the MODEL skeleton (same bone names) so bind + animation share one skeleton
        const mixer = new THREE.AnimationMixer(model);
        const rt = (srcCache['rt' + (own ? file : stype) + rig] ??= makeRetargeter(THREE, model, stype, dst, dtype));
        const act = mixer.clipAction(clip); act.play();
        const fps = 20, frames = Math.max(2, Math.round(clip.duration * fps) + 1);
        const tracks = {}, hips = [];
        // 'plant': this clip's root height channel is not usable (root-motion drift) -> lower the hips so the lowest
        // foot of every frame stands on the ground line of the bind pose (geometric foot plant, no invented motion)
        const feetY = () => { dst.updateMatrixWorld(true); const v = new THREE.Vector3(); return Math.min(rt.DB.footL.getWorldPosition(v).y, rt.DB.footR.getWorldPosition(v).y); };
        rt.reset(); const groundY = flag === 'plant' ? feetY() : 0;
        for (const k of rt.order) tracks[k] = [];
        // hip travel for locomotion speed sanity
        for (let i = 0; i < frames; i++) {
          mixer.setTime(Math.min(clip.duration, i / fps));
          const r = rt.pose();
          if (flag === 'plant') {
            const hb = rt.DB.hips, bp0 = rt.bindHipsLocal;
            hb.position.set(bp0[0], bp0[1], bp0[2]); hb.parent.updateWorldMatrix(true, false);   // drop the drifting height, keep the pose
            const sh = groundY - feetY(); const w = hb.getWorldPosition(new THREE.Vector3()); w.y += sh;
            const lp = hb.parent.worldToLocal(w); hb.position.copy(lp); r.hips = [lp.x, lp.y, lp.z];
          }
          for (const k of rt.order) tracks[k].push(...r.quats[k].map((v) => Math.round(v * 10000) / 10000));
          hips.push(...r.hips.map((v) => Math.round(v * 10000) / 10000));
        }
        mixer.stopAllAction(); mixer.uncacheRoot(model); rt.reset();
        const bones = {};
        for (const k of rt.order) bones[rt.DB[k].name] = tracks[k];
        out.clips[n] = { dur: +clip.duration.toFixed(3), loop, speed: spd, frames, bones, hips, hipsName: rt.DB.hips.name };
        out.hRatio = rt.hRatio; out.missing = rt.missing;
      } catch (e) { out.notes.push(n + ': ' + e.message); }
    }
    return out;
  }, { glb, names, SET, rig, auto });
  fs.writeFileSync(`public/anims/${rig}.json`, JSON.stringify(res));
  console.log(rig, res.type, 'clips', Object.keys(res.clips).length, 'missing', res.missing?.join(','), 'ratio', res.hRatio?.toFixed(2), 'KB', (fs.statSync(`public/anims/${rig}.json`).size / 1024) | 0, res.notes.join(' | '));
}
await b.close();
