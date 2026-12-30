// PHASE 3A diagnosis — read-only probe of the bake page: why did the full-rig
// run.mjs bake produce empty retargets (ratio 0.01) in this environment?
// Loads the rig GLBs the same way run.mjs does and reports bone counts,
// rigType detection and a MotionLab source binding test. NO files written.
import pw from './lib/pw.mjs';

const b = await pw.chromium.launch(); const p = await b.newPage();
p.on('pageerror', (e) => console.log('PAGEERROR:', String(e).slice(0, 300)));
p.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE:', m.text().slice(0, 240)); });
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });

const out = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const out = [];
  for (const rig of ['military_male_03', 'army_lowpoly']) {
    const row = { rig };
    try {
      const g = await gl.loadAsync('/models/skins/' + rig + '.glb');
      const dst = g.scene;
      const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
      row.dstBones = bn.length;
      row.dtype = rigType(bn);
      row.sampleBones = bn.slice(0, 6).join(',');
      // MotionLab source binding (what add_mlab does)
      try {
        const src = await gl.loadAsync('/assets-src/animation-packs/MotionLab/MotionLab_Mira_walk.glb');
        const model = src.scene;
        const sb = []; model.traverse((o) => { if (o.isBone) sb.push(o.name); });
        row.srcBones = sb.length;
        const clip = src.animations.find((a) => a.name === 'Walk') || src.animations[0];
        row.srcClip = clip ? clip.name + ':' + clip.duration.toFixed(2) + 's/' + clip.tracks.length + 't' : 'NO CLIP';
        const rt = makeRetargeter(THREE, model, 'motionlab', dst, row.dtype);
        row.retKeys = rt.keys.length;
        row.retMissing = rt.missing;
        row.hRatio = +rt.hRatio.toFixed(3);
      } catch (e) { row.srcErr = String(e).slice(0, 160); }
    } catch (e) { row.glbErr = String(e).slice(0, 200); }
    out.push(row);
  }
  return out;
}, { timeout: 120000 }).catch((e) => ({ evalErr: String(e).slice(0, 300) }));

console.log(JSON.stringify(out, null, 1));
await b.close();
