// true rendered bounds via SkinnedMesh.boneTransform (real skinning math)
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
  const { CONFIG } = await import('/src/config.js');
  const body = await buildSoldier('recruit', CONFIG.weapons[0]);
  body.updateMatrixWorld(true);
  // true skinned bounds in body space
  const box = new THREE.Box3();
  const t = new THREE.Vector3();
  let skinnedMeshes = 0, verts = 0;
  body.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    skinnedMeshes++;
    const n = o.geometry.attributes.position.count;
    for (let i = 0; i < n; i += 7) {
      o.applyBoneTransform ? o.applyBoneTransform(i, t) : o.boneTransform(i, t);          // FULL skinning: bones + weights
      o.localToWorld(t);
      box.expandByPoint(body.worldToLocal(t));
      verts++;
    }
  });
  const bmin = box.min.toArray().map((v) => +v.toFixed(3)), bmax = box.max.toArray().map((v) => +v.toFixed(3));
  // bone anchors in the same space
  const find = (rx) => { let f = null; body.traverse((o) => { if (!f && o.isBone && rx.test(o.name.replace(/[^a-z0-9]/gi, '').toLowerCase())) f = o; }); return f; };
  const wp = (o) => { const v = new THREE.Vector3(); o.getWorldPosition(v); return body.worldToLocal(v).toArray().map((q) => +q.toFixed(3)); };
  // same measurement for frank (known-good) for comparison
  const frank = await buildSoldier('frank', CONFIG.weapons[0]);
  frank.updateMatrixWorld(true);
  const boxF = new THREE.Box3();
  frank.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const n = o.geometry.attributes.position.count;
    for (let i = 0; i < n; i += 7) { o.applyBoneTransform ? o.applyBoneTransform(i, t) : o.boneTransform(i, t); o.localToWorld(t); boxF.expandByPoint(frank.worldToLocal(t)); }
  });
  const ffind = (rx) => { let f = null; frank.traverse((o) => { if (!f && o.isBone && rx.test(o.name.replace(/[^a-z0-9]/gi, '').toLowerCase())) f = o; }); return f; };
  return {
    recruit: { min: bmin, max: bmax, hips: wp(find(/^pelvis/)), footL: wp(find(/^lfoot/)), head: wp(find(/^head/)), meshes: skinnedMeshes, verts },
    frank: { min: boxF.min.toArray().map((v) => +v.toFixed(3)), max: boxF.max.toArray().map((v) => +v.toFixed(3)), hips: (() => { const f = ffind(/hips/); const v = new THREE.Vector3(); f.getWorldPosition(v); return frank.worldToLocal(v).toArray().map((q) => +q.toFixed(3)); })(), footL: (() => { const f = ffind(/foot/); const v = new THREE.Vector3(); f.getWorldPosition(v); return frank.worldToLocal(v).toArray().map((q) => +q.toFixed(3)); })() }
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
