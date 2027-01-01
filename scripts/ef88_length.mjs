import pw from './lib/pw.mjs';
const b = await pw.chromium.launch(); const p = await b.newPage();
p.on('pageerror', (e) => console.log('PAGEERROR:', String(e).slice(0, 180)));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });
const r = await p.evaluate(async () => {
  const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const g = await gl.loadAsync('/models/weapon_ef88.glb');
  const root = g.scene;
  const cvs = document.createElement('canvas');
  cvs.width = 800; cvs.height = 400;
  const renderer = new THREE.WebGLRenderer({ canvas: cvs, antialias: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0x000000);
  const scn = new THREE.Scene();
  scn.background = new THREE.Color(0x000000);
  scn.add(new THREE.HemisphereLight(0xffffff, 0x888888, 2.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.5); key.position.set(2, 3, 2); scn.add(key);
  scn.add(root);
  root.updateMatrixWorld(true);
  const cam = new THREE.PerspectiveCamera(35, 800 / 400, 0.01, 100);
  cam.position.set(0, 0, 5);
  cam.lookAt(0, 0, 0);
  renderer.render(scn, cam);
  const read = document.createElement('canvas');
  read.width = 800; read.height = 400;
  read.getContext('2d').drawImage(cvs, 0, 0);
  const img = read.getContext('2d').getImageData(0, 0, 800, 400).data;
  let minX = 800, maxX = -1;
  for (let y = 0; y < 400; y++) for (let x = 0; x < 800; x++) {
    const i = (y * 800 + x) * 4;
    if (img[i] + img[i + 1] + img[i + 2] > 40) { if (x < minX) minX = x; if (x > maxX) maxX = x; }
  }
  const pxW = maxX - minX;
  const worldPerPx = (2 * 5 * Math.tan((35 * Math.PI) / 360)) / 800;
  return { pxW, renderedLength: +(pxW * worldPerPx).toFixed(3) };
}, { timeout: 120000 });
console.log('rendered EF88 length:', JSON.stringify(r));
await b.close();
