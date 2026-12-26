// step through loadModel for recruit: where does the anchor break?
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const b = await pw.chromium.launch();
const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready);
const out = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const g = await gl.loadAsync('/models/skins/army_lowpoly.glb');
  const root = g.scene;
  // 1. raw: is the mesh's node transform the same as the bind pose?
  let sk = null;
  root.traverse((o) => { if (o.isSkinnedMesh) sk = o; });
  const bindW = new THREE.Matrix4();
  const bi = sk.skeleton.bones.indexOf(root.getObjectByName('_Pelvis_02'));
  bindW.copy(sk.skeleton.boneInverses[bi]).invert();
  const bp = new THREE.Vector3(), bq = new THREE.Quaternion(), bs = new THREE.Vector3();
  bindW.decompose(bp, bq, bs);
  const np = new THREE.Vector3(), nq = new THREE.Quaternion(), ns = new THREE.Vector3();
  sk.matrixWorld.decompose(np, nq, ns);
  const pelvisNode = root.getObjectByName('_Pelvis_02');
  const pp = new THREE.Vector3(), pq = new THREE.Quaternion(), ps = new THREE.Vector3();
  pelvisNode.matrixWorld.decompose(pp, pq, ps);
  return {
    meshMatrix: { p: np.toArray().map((v) => +v.toFixed(3)), q: [nq.x, nq.y, nq.z, nq.w].map((v) => +v.toFixed(3)) },
    pelvisBindFromInverse: { p: bp.toArray().map((v) => +v.toFixed(3)), q: [bq.x, bq.y, bq.z, bq.w].map((v) => +v.toFixed(3)) },
    pelvisNodeWorld: { p: pp.toArray().map((v) => +v.toFixed(3)), q: [pq.x, pq.y, pq.z, pq.w].map((v) => +v.toFixed(3)) },
    rootRot: root.rotation.toArray().slice(0, 3).map((v) => +v.toFixed(3)),
    sceneScale: root.scale.toArray().map((v) => +v.toFixed(3)),
    parentChain: (() => { const c = []; for (let o = sk.parent; o; o = o.parent) c.push(o.name || o.type + (o.rotation.y ? ':rotY' + o.rotation.y.toFixed(2) : '') + (o.rotation.z ? ':rotZ' + o.rotation.z.toFixed(2) : '')); return c; })()
  };
});
console.log(JSON.stringify(out, null, 1));
await b.close();
