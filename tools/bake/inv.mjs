// Inventory of animation FBX files: clip names, durations, skeleton, motion metrics + stick-figure contact sheets.
//   node tools/bake/inv.mjs <dir-under-repo-root> <out-prefix>      (vite on :5199 must be running)
import pw from '/opt/npm-tools/node_modules/playwright/index.js';
import fs from 'node:fs';
const [dir, out] = [process.argv[2], process.argv[3] || '/tmp/inv'];
const files = fs.readdirSync(dir).filter((f) => /\.fbx$/i.test(f)).sort();
const b = await pw.chromium.launch(); const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5199/tools/bake/index.html'); await p.waitForFunction(() => window.ready);
const rows = [];
for (const f of files) {
  const url = '/' + dir.replace(/^\.?\//, '') + '/' + f;
  const r = await p.evaluate(async ({ url, f }) => {
    const { THREE, FBXLoader } = window.api;
    const g = await new FBXLoader().loadAsync(url);
    const bones = []; g.traverse((o) => { if (o.isBone) bones.push(o); });
    let skinned = 0, tris = 0; g.traverse((o) => { if (o.isSkinnedMesh) { skinned++; tris += (o.geometry.index?.count || o.geometry.attributes.position.count) / 3; } });
    const find = (re) => bones.find((x) => re.test(x.name));
    const hips = find(/hips$/i), hR = find(/righthand$/i), hL = find(/lefthand$/i), fR = find(/rightfoot$/i), fL = find(/leftfoot$/i), head = find(/head$/i);
    const res = { f, bones: bones.length, skinned, tris: Math.round(tris), hasMixamoNames: bones.some((x) => /mixamorig/.test(x.name)), clips: [] };
    for (const clip of g.animations) {
      const mixer = new THREE.AnimationMixer(g); const act = mixer.clipAction(clip); act.play();
      const N = 24, V = new THREE.Vector3(), samples = [], H0 = new THREE.Vector3();
      const info = { name: clip.name, dur: +clip.duration.toFixed(2), tracks: clip.tracks.length, m: {} };
      const hp = [], rel = (b2, base) => { b2.getWorldPosition(V); return V.clone().sub(base); };
      let hipH0 = 0;
      for (let i = 0; i <= N; i++) {
        mixer.setTime(clip.duration * i / N); g.updateMatrixWorld(true);
        const hw = hips.getWorldPosition(new THREE.Vector3());
        if (i === 0) { H0.copy(hw); hipH0 = hw.y; }
        const fr = {}; for (const b2 of bones) { b2.getWorldPosition(V); fr[b2.name] = [V.x, V.y, V.z]; }
        samples.push({ hips: [hw.x, hw.y, hw.z], rh: hR && rel(hR, hw).toArray(), lh: hL && rel(hL, hw).toArray(), rf: fR && rel(fR, hw).toArray(), lf: fL && rel(fL, hw).toArray(), head: head && rel(head, hw).toArray(), fr });
      }
      const ext = (k, ax) => { const v = samples.map((s) => s[k][ax]); return +(Math.max(...v) - Math.min(...v)).toFixed(1); };
      const sc = hipH0 || 1;
      info.m = {
        hipTravel: +Math.hypot(samples[N].hips[0] - samples[0].hips[0], samples[N].hips[2] - samples[0].hips[2]).toFixed(1),
        hipsY: [+Math.min(...samples.map((s) => s.hips[1])).toFixed(0), +Math.max(...samples.map((s) => s.hips[1])).toFixed(0)],
        handR: [ext('rh', 0), ext('rh', 1), ext('rh', 2)], handL: [ext('lh', 0), ext('lh', 1), ext('lh', 2)],
        footR: [ext('rf', 0), ext('rf', 1), ext('rf', 2)],
        handGap: [+Math.min(...samples.map((s) => Math.hypot(...s.rh.map((v, i) => v - s.lh[i])))).toFixed(1), +Math.max(...samples.map((s) => Math.hypot(...s.rh.map((v, i) => v - s.lh[i])))).toFixed(1)],
        hipH: +sc.toFixed(0)
      };
      // stick-figure sheet (side view) rendered into a canvas -> data URL
      const edges = bones.filter((x) => x.parent?.isBone).map((x) => [x.parent.name, x.name]);
      const cvs = document.createElement('canvas'); const cw = 150, ch = 190; cvs.width = cw * 8; cvs.height = ch * 2; const c = cvs.getContext('2d');
      c.fillStyle = '#10141a'; c.fillRect(0, 0, cvs.width, cvs.height);
      const idx = [0, 3, 6, 9, 12, 15, 18, 21];
      for (let row = 0; row < 2; row++) idx.forEach((si, col) => {
        const s = samples[Math.min(N, si + (row ? 1 : 0) * 0 + (row ? 2 : 0))]; const ox = col * cw + cw / 2, oy = row * ch + ch - 14;
        const k = (ch - 40) / (sc * 2.1);
        const P = (n) => { const q = s.fr[n]; return row === 0 ? [ox + (q[2] - s.hips[2]) * k, oy - q[1] * k * (1) + 0] : [ox + (q[0] - s.hips[0]) * k, oy - q[1] * k]; };
        c.lineWidth = 2;
        for (const [a, bnm] of edges) { const A = P(a), B2 = P(bnm); const nm = bnm.toLowerCase(); c.strokeStyle = /right/.test(nm) ? '#ff8a5c' : /left/.test(nm) ? '#6fc3ff' : '#d8e0ea'; c.beginPath(); c.moveTo(...A); c.lineTo(...B2); c.stroke(); }
        c.fillStyle = '#8a97a6'; c.font = '10px monospace'; c.fillText((row ? 'front ' : 'side ') + (si / N * clip.duration).toFixed(2) + 's', col * cw + 4, row * ch + 12);
      });
      info.sheet = cvs.toDataURL('image/png');
      mixer.stopAllAction(); res.clips.push(info);
    }
    return res;
  }, { url, f }).catch((e) => ({ f, err: String(e).slice(0, 160), clips: [] }));
  rows.push(r);
  for (const c of r.clips) { if (c.sheet) fs.writeFileSync(`${out}_${r.f.replace(/\.fbx$/i, '')}_${c.name.replace(/[^\w]+/g, '_').slice(0, 30)}.png`, Buffer.from(c.sheet.split(',')[1], 'base64')); delete c.sheet; }
  console.log(r.f, r.err || `${r.bones}b skinned=${r.skinned} tris=${r.tris} clips=${r.clips.map((c) => `${c.name}:${c.dur}s/${c.tracks}t`).join(',')}`);
}
fs.writeFileSync(out + '_inv.json', JSON.stringify(rows, null, 1));
await b.close();
