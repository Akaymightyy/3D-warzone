// probe makeRetargeter internals for army_lowpoly
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const b = await pw.chromium.launch();
const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready);
const out = await p.evaluate(async () => {
  const { THREE, FBXLoader, GLTFLoader, MeshoptDecoder } = window.api;
  const { makeRetargeter, rigType } = await import('/tools/bake/retarget.js');
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), fbx = new FBXLoader();
  const g = await gl.loadAsync('/models/skins/army_lowpoly.glb');
  const dst = g.scene;
  const bn = []; dst.traverse((o) => { if (o.isBone) bn.push(o.name); });
  const dtype = rigType(bn);
  const model = await fbx.loadAsync('/assets-src/animation-packs/KinemIQ_CC0/KinemIQ_Mannequin.fbx');
  const rt = makeRetargeter(THREE, model, 'quat', dst, dtype);
  // frame up of the target: recompute like frameOf does
  const wp = (b0) => { const v = new THREE.Vector3(); b0.getWorldPosition(v); return v; };
  const hips = rt.DB.hips, neck = rt.DB.neck, footL = rt.DB.footL, thighL = rt.DB.thighL, thighR = rt.DB.thighR;
  const up = wp(neck).sub(wp(hips)).normalize();
  const left = wp(thighL).sub(wp(thighR));
  left.addScaledVector(up, -left.dot(up)).normalize();
  const fwd = new THREE.Vector3().crossVectors(left, up).normalize();
  // where does the FACE point? sample nose-ish: the head bone's child jaw
  const jaw = dst.getObjectByName('Jaw_07');
  const face = jaw ? wp(jaw).sub(wp(rt.DB.head)).normalize() : null;
  const q = rt.DB.hips.getWorldQuaternion(new THREE.Quaternion());
  return {
    dtype, found: Object.keys(rt.DB), missing: rt.missing, hRatio: +rt.hRatio.toFixed(3),
    up: up.toArray().map((v) => +v.toFixed(2)),
    left: left.toArray().map((v) => +v.toFixed(2)),
    fwd: fwd.toArray().map((v) => +v.toFixed(2)),
    face: face ? face.toArray().map((v) => +v.toFixed(2)) : null,
    hipsBind: wp(hips).toArray().map((v) => +v.toFixed(2)),
    footBind: wp(footL).toArray().map((v) => +v.toFixed(2)),
    bindHipsLocal: rt.bindHipsLocal
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
