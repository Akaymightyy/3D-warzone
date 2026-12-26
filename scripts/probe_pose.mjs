// measure the live recruit body: hips/feet world positions while playing a baked clip
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const b = await pw.chromium.launch();
const p = await b.newPage({ viewport: { width: 500, height: 640 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
p.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 200)); });
await p.goto('http://localhost:5199/tools/dbg/anim.html?op=recruit&clip=idle');
await p.waitForFunction(() => window.status && window.status !== 'building', { timeout: 30000 });
const out = await p.evaluate(async () => {
  const st = { status: window.status, info: window.info };
  // find bones + skinned bounds of the built body
  const THREE = (await import('/node_modules/three/build/three.module.js'));
  const body = document.querySelector('canvas');
  // re-derive from the page: buildSoldier was called inside the module — rebuild here to measure
  const { buildSoldier } = await import('/src/ui/opview.js');
  const { CONFIG } = await import('/src/config.js');
  const b2 = await buildSoldier('recruit', CONFIG.weapons[0]);
  b2.updateMatrixWorld(true);
  const find = (rx) => { let f = null; b2.traverse((o) => { if (!f && o.isBone && rx.test(o.name.replace(/[^a-z0-9]/gi, '').toLowerCase())) f = o; }); return f; };
  const wp = (o) => o.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3));
  const sb = (root) => { root.updateMatrixWorld(true); let lo = 1e9, hi = -1e9; const t = new THREE.Vector3(); root.traverse((o) => { if (!o.isSkinnedMesh) return; const n = o.geometry.attributes.position.count; for (let i = 0; i < n; i += 4) { o.getVertexPosition(i, t); o.localToWorld(t); lo = Math.min(lo, t.y); hi = Math.max(hi, t.y); } }); return { lo: +lo.toFixed(2), hi: +hi.toFixed(2) }; };
  st.rest = { hips: wp(find(/^pelvis/)), footL: wp(find(/^lfoot/)), footR: wp(find(/^rfoot/)), head: wp(find(/^head/)), bounds: sb(b2) };
  // play the baked idle and measure again
  const { ActorAnim } = await import('/src/player/actoranim.js');
  const anim = new ActorAnim(b2, b2.userData.animRig, 's');
  await anim.ready;
  if (anim.ok) {
    anim.play('idle', { fade: 0 });
    anim.cur.time = 1.0; anim.mixer.update(0);
    b2.updateMatrixWorld(true);
    st.idle = { hips: wp(find(/^pelvis/)), footL: wp(find(/^lfoot/)), footR: wp(find(/^rfoot/)), head: wp(find(/^head/)), bounds: sb(b2) };
    const hipsTrack = anim.clips['s_idle'].tracks.find((t) => t.name.endsWith('.position'));
    const arr = hipsTrack.values;
    st.hipsTrack = { name: hipsTrack.name, n: arr.length / 3, first: [arr[0], arr[1], arr[2]].map((v) => +v.toFixed(3)), min: Math.min(...arr.filter((_, i) => i % 3 === 1)).toFixed(3), max: Math.max(...arr.filter((_, i) => i % 3 === 1)).toFixed(3) };
  }
  return st;
});
console.log(JSON.stringify(out, null, 1));
await b.close();
