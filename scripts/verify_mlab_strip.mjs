// Verify the stripped MotionLab GLB bakes a byte-identical s_pistol_walk clip
// vs the one already in public/anims/<rig>.json (baked from the FULL GLB).
import pw from './lib/pw.mjs';
import fs from 'fs';

const b = await pw.chromium.launch();
const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready);

const BAKE = `async ({ glb, file, animName, stype }) => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const g = await gl.loadAsync(glb);
  const dst = g.scene;
  const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
  const dtype = rigType(bn);
  const src = await gl.loadAsync(file);
  const model = src.scene;
  const clip = src.animations.find((a) => a.name === animName);
  clip.tracks = clip.tracks.filter((t) => !/^(Rig|Armature|RootNode)\\./.test(t.name) && !t.name.endsWith('.scale'));
  const mixer = new THREE.AnimationMixer(model);
  const rt = makeRetargeter(THREE, model, stype, dst, dtype);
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
  mixer.stopAllAction(); mixer.uncacheRoot(model); rt.reset();
  const bones = {};
  for (const k of rt.order) bones[rt.DB[k].name] = tracks[k];
  return { dur: +clip.duration.toFixed(3), loop: 1, speed: 1.2, frames, bones, hips, hipsName: rt.DB.hips.name };
}`;

let allOk = true;
for (const rig of ['army_frank', 'army_lowpoly']) {
  const glb = rig === 'army_frank' ? '/models/skins/army_frank.glb' : '/models/skins/army_lowpoly.glb';
  const expr = `(${BAKE})(${JSON.stringify({ glb, file: '/assets-src/animation-packs/MotionLab/MotionLab_Mira_walk.glb', animName: 'Walk', stype: 'motionlab' })})`;
  const out = await p.evaluate(expr);
  const committed = JSON.parse(fs.readFileSync(`public/anims/${rig}.json`, 'utf8')).clips.s_pistol_walk;
  const a = JSON.stringify(out), c = JSON.stringify(committed);
  const same = a === c;
  console.log(`${rig}: ${same ? 'IDENTICAL' : 'DIFFERS'} (${a.length} vs ${c.length} chars)`);
  if (!same) {
    allOk = false;
    // find the first difference point
    for (let i = 0; i < Math.max(a.length, c.length); i++) {
      if (a[i] !== c[i]) { console.log('  first diff @', i, JSON.stringify(a.slice(i - 40, i + 40)), 'vs', JSON.stringify(c.slice(i - 40, i + 40))); break; }
    }
  }
}
await b.close();
console.log(allOk ? 'STRIP VERIFIED — byte-identical bake' : 'STRIP MISMATCH');
process.exit(allOk ? 0 : 1);
