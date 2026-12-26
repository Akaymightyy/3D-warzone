import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const b = await pw.chromium.launch();
const p = await b.newPage();
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready);
const out = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const g = await gl.loadAsync('/models/skins/army_lowpoly.glb');
  const root = g.scene;
  root.updateMatrixWorld(true);
  const pos = {};
  root.traverse((o) => { if (o.isBone && /Thigh|Calf|Foot|Toe0_0|Pelvis/.test(o.name) && !/end/i.test(o.name)) pos[o.name] = o.getWorldPosition(new THREE.Vector3()).toArray().map((v) => +v.toFixed(3)); });
  return pos;
});
console.log(JSON.stringify(out, null, 1));
await b.close();
