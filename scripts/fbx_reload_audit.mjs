// PHASE 3C AUDIT — Gun_Reload01 / Gun_Reload02 FBX timelines.
// Loads both files in the bake-tool page (FBXLoader), dumps clip names,
// durations, bone names and sampled motion metrics: hips travel, hips Y
// range, right-hand range (weapon handling), left-hand range (mag work),
// feet lift (is the reload stationary?).
//   node scripts/fbx_reload_audit.mjs    (vite on :5199 must run)
import pw from './lib/pw.mjs';

const DIR = '/assets-src/animation-packs/HumanSoldier_FREE/Animations_Male/Combat/Gun';
const FILES = ['HumanM@Gun_Reload01.fbx', 'HumanM@Gun_Reload02.fbx'];

const b = await pw.chromium.launch({ args: ['--no-sandbox'] });
const p = await b.newPage({ viewport: { width: 1200, height: 800 } });
p.on('pageerror', (e) => console.log('ERR', String(e).slice(0, 200)));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });

for (const f of FILES) {
  const r = await p.evaluate(async ({ DIR, f }) => {
    const { THREE, FBXLoader } = window.api;
    const g = await new FBXLoader().loadAsync(`${DIR}/${f}`);
    const bones = [];
    g.traverse((o) => { if (o.isBone) bones.push(o.name); });
    const find = (re) => bones.find((x) => re.test(x));
    const out = { file: f, boneCount: bones.length, sampleBones: bones.slice(0, 16), clips: [] };
    const pick = (names) => names.map((n) => find(n)).filter(Boolean)[0];
    for (const clip of g.animations) {
      const mixer = new THREE.AnimationMixer(g);
      const act = mixer.clipAction(clip); act.play();
      const hipsB = g.getObjectByName(pick([/^.*Hips$/i, /hips/i]));
      const hR = g.getObjectByName(pick([/right.*hand$/i, /hand.*r$/i]));
      const hL = g.getObjectByName(pick([/left.*hand$/i, /hand.*l$/i]));
      const fR = g.getObjectByName(pick([/right.*foot$/i, /foot.*r$/i, /right.*toe$/i]));
      const N = 32, rh = [], lh = [], hy = [], hz = [], fy = [];
      let base = null;
      for (let i = 0; i <= N; i++) {
        mixer.setTime(Math.min(clip.duration, (clip.duration * i) / N));
        g.updateMatrixWorld(true);
        const hw = hipsB ? hipsB.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
        if (!base) base = [hw.x, hw.y, hw.z];
        hy.push(+hw.y.toFixed(3));
        hz.push(+(hw.z - base[2]).toFixed(3));
        if (hR) { const v = hR.getWorldPosition(new THREE.Vector3()).sub(hw); rh.push([+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]); }
        if (hL) { const v = hL.getWorldPosition(new THREE.Vector3()).sub(hw); lh.push([+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]); }
        if (fR) fy.push(+fR.getWorldPosition(new THREE.Vector3()).y.toFixed(3));
      }
      const ext = (arr, ax) => arr.length ? +(Math.max(...arr.map((v) => v[ax])) - Math.min(...arr.map((v) => v[ax]))).toFixed(3) : null;
      out.clips.push({
        name: clip.name, dur: +clip.duration.toFixed(2), tracks: clip.tracks.length, fps: +((-~(clip.tracks[0].times.length / clip.duration)) || 0),
        hipsYmin: +Math.min(...hy).toFixed(3), hipsYmax: +Math.max(...hy).toFixed(3),
        hipsTravelZ: +(Math.max(...hz) - Math.min(...hz)).toFixed(3),
        handR_zyx: rh.length ? [ext(rh, 2), ext(rh, 1), ext(rh, 0)] : null,
        handL_zyx: lh.length ? [ext(lh, 2), ext(lh, 1), ext(lh, 0)] : null,
        footYmin: fy.length ? +Math.min(...fy).toFixed(3) : null, footYmax: fy.length ? +Math.max(...fy).toFixed(3) : null,
        handL_pathZ: lh.length ? lh.map((v) => v[2]) : null,
        handL_pathY: lh.length ? lh.map((v) => v[1]) : null
      });
    }
    return out;
  }, { DIR, f });
  console.log(JSON.stringify(r));
}
await b.close();
process.exit(0);
