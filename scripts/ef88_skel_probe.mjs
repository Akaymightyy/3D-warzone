import pw from './lib/pw.mjs';
const b = await pw.chromium.launch(); const p = await b.newPage();
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
const out = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const g = await gl.loadAsync('/assets-src/uploads-2027-01/weapons-batch3/rifle_ef88_austeyr.glb');
  const root = g.scene;
  const out = {};
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isSkinnedMesh || out.skel) return;
    const sk = o.skeleton;
    out.skel = {
      bones: sk.bones.length,
      inverses: sk.boneInverses.length,
      hasBindMatrix: !!sk.bindMatrix,
      bindMode: sk.bindMode,
      inverseSample: sk.boneInverses[0] ? sk.boneInverses[0].elements.slice(12, 15).map((x) => +x.toFixed(2)) : null
    };
    const v = new THREE.Vector3(), sv = new THREE.Vector3();
    o.getVertexPosition(0, v);
    o.applyBoneTransform(0, sv);
    out.sample0 = { bind: v.toArray().map((x) => +x.toFixed(2)), skinned: Number.isNaN(sv.x) ? 'NaN' : sv.toArray().map((x) => +x.toFixed(2)) };
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const pa = o.geometry.attributes.position;
    const skinIdx = o.geometry.attributes.skinIndex, skinWt = o.geometry.attributes.skinWeight;
    const vB = new THREE.Vector3(), wv = new THREE.Vector3(), tmp = new THREE.Matrix4();
    const acc = new THREE.Matrix4();
    for (let i = 0; i < pa.count; i++) {
      o.getVertexPosition(i, vB);
      acc.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1);
      for (let k = 0; k < 4; k++) {
        const bi = skinIdx.getComponent(i, k), wt = skinWt.getComponent(i, k);
        if (wt < 1e-4 || bi >= sk.bones.length) continue;
        tmp.copy(sk.bones[bi].matrixWorld).multiply(sk.boneInverses[bi] || new THREE.Matrix4());
        for (let e2 = 0; e2 < 16; e2++) acc.elements[e2] += tmp.elements[e2] * wt;
      }
      wv.copy(vB).applyMatrix4(acc).applyMatrix4(o.bindMatrixInverse);
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], wv.getComponent(k)); hi[k] = Math.max(hi[k], wv.getComponent(k)); }
    }
    out.manualSpan = [+(hi[0] - lo[0]).toFixed(2), +(hi[1] - lo[1]).toFixed(2), +(hi[2] - lo[2]).toFixed(2)];
    out.manualMinY = +lo[1].toFixed(2);
    out.manualMinX = +lo[0].toFixed(2);
    out.manualMaxX = +hi[0].toFixed(2);
  });
  return out;
}, { timeout: 180000 });
console.log(JSON.stringify(out, null, 1));
await b.close();
