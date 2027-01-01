import pw from './lib/pw.mjs';
import fs from 'fs';
const OUT = '/tmp/render/weapon-audit';
fs.mkdirSync(OUT, { recursive: true });
const b = await pw.chromium.launch(); const p = await b.newPage({ viewport: { width: 900, height: 500 } });
p.on('pageerror', (e) => console.log('PAGEERROR:', String(e).slice(0, 200)));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
const stats = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const g = await gl.loadAsync('/models/weapon_ef88.glb');
  const root = g.scene;
  let tris = 0, meshes = 0, mats = [];
  root.traverse((o) => {
    if (o.isMesh) { meshes++; tris += Math.round((o.geometry.index?.count || o.geometry.attributes.position.count) / 3); mats.push([].concat(o.material).map((m) => '#' + m.color.getHexString()).join('+')); }
  });
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const dims = box.getSize(new THREE.Vector3());
  return { tris, meshes, matColors: mats.slice(0, 4), dims: [dims.x, dims.y, dims.z].map((x) => +x.toFixed(2)) };
}, { timeout: 120000 });
console.log('optimised EF88:', JSON.stringify(stats));
fs.writeFileSync(OUT + '/weapon_ef88-stats.json', JSON.stringify(stats));
for (const [tag, yaw] of [['front', Math.PI / 5], ['side', Math.PI / 2 + 0.4]]) {
  const data = await p.evaluate(async ({ yaw }) => {
    const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
    const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const g = await gl.loadAsync('/models/weapon_ef88.glb');
    const root = g.scene;
    const box = new THREE.Box3().setFromObject(root);
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const cvs = document.createElement('canvas');
    cvs.width = 720; cvs.height = 405;
    const renderer = new THREE.WebGLRenderer({ canvas: cvs, antialias: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x39414b);
    const scn = new THREE.Scene();
    scn.background = new THREE.Color(0x39414b);
    scn.add(new THREE.HemisphereLight(0xcfd8e2, 0x4d4334, 2.2));
    const key = new THREE.DirectionalLight(0xfff0d8, 2.2); key.position.set(2, 3, 2); scn.add(key);
    const rim = new THREE.DirectionalLight(0x9db3c8, 1.1); rim.position.set(-2, 1, -2); scn.add(rim);
    scn.add(root);
    root.position.sub(c);
    const cam = new THREE.PerspectiveCamera(35, 720 / 405, 0.01, 100);
    const d = size * 1.35;
    cam.position.set(Math.sin(yaw) * d * 0.9, size * 0.3, Math.cos(yaw) * d * 0.9);
    cam.lookAt(0, 0, 0);
    renderer.render(scn, cam);
    return cvs.toDataURL('image/png');
  }, { yaw }).catch(() => null);
  if (data) fs.writeFileSync(OUT + '/weapon_ef88-' + tag + '.png', Buffer.from(data.split(',')[1], 'base64'));
  console.log('preview', tag, data ? 'saved' : 'skipped');
}
await b.close();
