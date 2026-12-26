// print skinnedBounds + true world-Y bounds for the built recruit vs frank
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const b = await pw.chromium.launch();
const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready);
const out = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { buildSoldier } = await import('/src/ui/opview.js');
  const { skinnedBounds } = await import('/src/player/locomotion.js');
  const { CONFIG } = await import('/src/config.js');
  const meas = (body) => {
    body.updateMatrixWorld(true);
    const sb = skinnedBounds(body);
    // world-y bounds (rotation-safe)
    const t = new THREE.Vector3();
    let lo = Infinity, hi = -Infinity;
    body.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const n = o.geometry.attributes.position.count;
      for (let i = 0; i < n; i += 3) {
        o.getVertexPosition(i, t);
        o.localToWorld(t);
        lo = Math.min(lo, t.y); hi = Math.max(hi, t.y);
      }
    });
    // bone anchors (cur space)
    const find = (rx) => { let f = null; body.traverse((o) => { if (!f && o.isBone && rx.test(o.name.replace(/[^a-z0-9]/gi, '').toLowerCase())) f = o; }); return f; };
    const wp = (o) => { if (!o) return null; const v = new THREE.Vector3(); o.getWorldPosition(v); return body.worldToLocal(v).toArray().map((q) => +q.toFixed(2)); };
    return { skinnedBounds: sb, worldY: [+lo.toFixed(2), +hi.toFixed(2)], foot: wp(find(/foot/)), head: wp(find(/head/)) };
  };
  const rec = await buildSoldier('recruit', CONFIG.weapons[0]);
  const frk = await buildSoldier('frank', CONFIG.weapons[0]);
  return { recruit: meas(rec), frank: meas(frk) };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
