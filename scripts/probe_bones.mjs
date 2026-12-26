// dump bone inventories of the soldier skins to plan retarget tables
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const b = await pw.chromium.launch();
const p = await b.newPage();
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready);
const out = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const files = ['army_lowpoly', 'army_uniform', 'scifi_soldier', 'robot_soldier', 'army_frank'];
  const res = {};
  for (const f of files) {
    try {
      const g = await gl.loadAsync(`/models/skins/${f}.glb`);
      const bones = [];
      g.scene.traverse((o) => { if (o.isBone) bones.push(o.name); });
      const meshes = [];
      g.scene.traverse((o) => { if (o.isMesh) meshes.push(`${o.name || '?'}:${o.isSkinnedMesh ? 'skinned' : 'static'}`); });
      const rootRot = g.scene.rotation.y, rootPos = g.scene.position.toArray();
      const box = new THREE.Box3().setFromObject(g.scene);
      const size = box.getSize(new THREE.Vector3());
      res[f] = { n: bones.length, bones: bones.slice(0, 40), meshes: meshes.slice(0, 10), clips: g.animations.length, rootRot, rootPos, size: [+size.x.toFixed(2), +size.y.toFixed(2), +size.z.toFixed(2)] };
    } catch (e) { res[f] = { err: e.message }; }
  }
  return res;
});
console.log(JSON.stringify(out, null, 1));
await b.close();
