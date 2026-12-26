// inspect army_lowpoly bind pose: bone world positions + rest pose render
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const b = await pw.chromium.launch();
const p = await b.newPage({ viewport: { width: 500, height: 620 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready);
const out = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const g = await gl.loadAsync('/models/skins/army_lowpoly.glb');
  const root = g.scene;
  root.updateMatrixWorld(true);
  const want = ['_Pelvis_02', '_Spine_03', '_Spine1_04', '_Neck_05', '_Head_06',
    'Bip01_L_Clavicle_010', '_L_UpperArm_011', '_L_ForeArm_00', '_L_Hand_012',
    '_L_Thigh_024', '_L_Calf_025', '_L_Foot_026', '_L_Toe0_027',
    '_R_Thigh_028', '_R_Calf_029', '_R_Foot_030'];
  const pos = {};
  root.traverse((o) => { if (o.isBone && want.includes(o.name)) pos[o.name] = o.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3)); });
  // skinned mesh rest bounds (vertices, not nodes)
  const box = new THREE.Box3();
  let sk = null;
  root.traverse((o) => { if (o.isSkinnedMesh) sk = o; });
  const t = new THREE.Vector3();
  if (sk) {
    const p0 = sk.geometry.attributes.position;
    for (let i = 0; i < p0.count; i += 3) { sk.getVertexPosition(i, t); sk.localToWorld(t); box.expandByPoint(t); }
  }
  // bone local axes: quaternion of L_Thigh in world (as a direction of its local +X?)
  const thigh = root.getObjectByName('_L_Thigh_024');
  const calf = root.getObjectByName('_L_Calf_025');
  const boneDir = thigh && calf ? calf.getWorldPosition(new THREE.Vector3()).sub(thigh.getWorldPosition(new THREE.Vector3())).normalize().toArray().map((v) => +v.toFixed(3)) : null;
  const skel = sk?.skeleton;
  const boneInversesOk = skel ? skel.boneInverses.length : 0;
  const boneCount = skel ? skel.bones.length : 0;
  const skinBindSameAsNode = (() => {
    if (!skel) return null;
    // compare skeleton bind (boneInverses inverted) world pos vs node world pos for pelvis
    const m = new THREE.Matrix4().copy(skel.boneInverses[skel.bones.indexOf(root.getObjectByName('_Pelvis_02'))]).invert();
    const ppp = new THREE.Vector3(), qq = new THREE.Quaternion(), ss = new THREE.Vector3();
    m.decompose(ppp, qq, ss);
    return { bind: ppp.toArray().map((v) => +v.toFixed(3)), node: pos['_Pelvis_02'] };
  })();
  return { pos, restBox: { min: box.min.toArray().map((v) => +v.toFixed(2)), max: box.max.toArray().map((v) => +v.toFixed(2)) }, boneDir, boneCount, boneInversesOk, skinBindSameAsNode };
});
console.log(JSON.stringify(out, null, 1));
// render the raw rest pose
const pg = await b.newPage({ viewport: { width: 500, height: 620 } });
await pg.goto('http://localhost:5199/tools/dbg/model.html?f=/models/skins/army_lowpoly.glb&a=0.7');
await pg.waitForFunction(() => window.done, { timeout: 30000 });
await pg.screenshot({ path: '/tmp/animqc/lowpoly_rest.png' });
await b.close();
