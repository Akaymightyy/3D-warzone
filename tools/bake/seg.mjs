// Segment the long "pack" clips (one FBX = many concatenated actions) by pose-discontinuity + dump per-segment stick sheets.
//   node tools/bake/seg.mjs <dir> <outprefix> [fbx name filter]
import pw from '/opt/npm-tools/node_modules/playwright/index.js';
import fs from 'node:fs';
const [dir, out, filt] = [process.argv[2], process.argv[3], process.argv[4]];
const files = fs.readdirSync(dir).filter((f) => /\.fbx$/i.test(f) && (!filt || f.includes(filt))).sort();
const b = await pw.chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 800 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5199/tools/bake/index.html'); await p.waitForFunction(() => window.ready);
const all = {};
for (const f of files) {
  const url = '/' + dir.replace(/^\.?\//, '') + '/' + f;
  const r = await p.evaluate(async ({ url }) => {
    const { THREE, FBXLoader } = window.api;
    const g = await new FBXLoader().loadAsync(url);
    const clip = g.animations[0]; const bones = []; g.traverse((o) => { if (o.isBone) bones.push(o); });
    const hips = bones.find((x) => /hips$/i.test(x.name));
    const names = ['Hips','Spine2','Head','LeftHand','RightHand','LeftFoot','RightFoot','LeftForeArm','RightForeArm','LeftLeg','RightLeg'];
    const B = {}; for (const n of names) B[n] = bones.find((x) => new RegExp(n + '$', 'i').test(x.name));
    const fps = 30, N = Math.floor(clip.duration * fps);
    const mixer = new THREE.AnimationMixer(g); mixer.clipAction(clip).play();
    const V = new THREE.Vector3(); const frames = [];
    for (let i = 0; i <= N; i++) {
      mixer.setTime(i / fps); g.updateMatrixWorld(true);
      const hw = hips.getWorldPosition(new THREE.Vector3());
      const q = new THREE.Quaternion(); hips.getWorldQuaternion(q); const inv = q.clone().invert();
      const f = { h: hw.toArray(), p: {} };
      for (const n of names) { B[n].getWorldPosition(V); f.p[n] = V.clone().sub(hw).applyQuaternion(inv).toArray(); }   // hips-local pose (ignores root travel/turn)
      f.all = bones.map((bn) => { bn.getWorldPosition(V); return [V.x, V.y, V.z]; });
      frames.push(f);
    }
    // frame-to-frame jump in hips-local pose + root jump
    const jump = frames.map((f, i) => { if (!i) return 0; let s = 0; for (const n of names) s += Math.hypot(...f.p[n].map((v, k) => v - frames[i - 1].p[n][k])); return s + Math.hypot(...f.h.map((v, k) => v - frames[i - 1].h[k])); });
    return { dur: clip.duration, fps, jump, hipsY: frames.map((f) => f.h[1]), rh: frames.map((f) => f.p.RightHand), lh: frames.map((f) => f.p.LeftHand), head: frames.map((f) => f.p.Head), hipsXZ: frames.map((f) => [f.h[0], f.h[2]]),
      all: frames.filter((_, i) => i % 3 === 0).map((f) => f.all), edges: bones.filter((x) => x.parent?.isBone).map((x) => [bones.indexOf(x.parent), bones.indexOf(x)]), bnames: bones.map((x) => x.name) };
  }, { url }).catch((e) => ({ err: String(e).slice(0, 200) }));
  if (r.err) { console.log(f, r.err); continue; }
  // boundaries: big jumps
  const sorted = [...r.jump].sort((a, b2) => a - b2), med = sorted[Math.floor(sorted.length / 2)] || 1;
  const thr = Math.max(med * 7, 25); const cuts = [0];
  r.jump.forEach((v, i) => { if (v > thr && i - cuts[cuts.length - 1] > 12) cuts.push(i); });
  cuts.push(r.jump.length);
  const segs = []; for (let i = 0; i < cuts.length - 1; i++) segs.push({ t0: +(cuts[i] / r.fps).toFixed(2), t1: +(cuts[i + 1] / r.fps).toFixed(2) });
  console.log(f, 'dur', r.dur.toFixed(1), 'medJump', med.toFixed(2), 'segments', segs.length, segs.map((s) => `${s.t0}-${s.t1}`).join(' '));
  all[f] = { dur: r.dur, segs };
  fs.writeFileSync(`${out}_${f.replace(/\.fbx$/i, '')}.json`, JSON.stringify(r));
}
fs.writeFileSync(out + '_segments.json', JSON.stringify(all, null, 1));
await b.close();
