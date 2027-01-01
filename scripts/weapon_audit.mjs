// WEAPONS BATCH 2+3 — read-only inspection probe (no files modified).
// Loads every uploaded GLB on the bake page and reports geometry, materials,
// textures, dimensions, orientation, skeleton/animation + renders 2 preview
// renders per model (3/4 and side views).
//   node scripts/weapon_audit.mjs   (vite on :5199)
import pw from './lib/pw.mjs';
import fs from 'fs';

const BATCHES = [
  'assets-src/uploads-2027-01/weapons-batch2',
  'assets-src/uploads-2027-01/weapons-batch3'
];
const OUT = process.env.OUT || '/tmp/render/weapons-audit';
const log = (...a) => console.log('[audit]', ...a);
fs.mkdirSync(OUT, { recursive: true });

const b = await pw.chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('PAGEERROR:', String(e).slice(0, 200)));
await p.goto('http://localhost:5199/tools/bake/index.html');
await p.waitForFunction(() => window.ready, null, { timeout: 60000 });

const report = [];
for (const dir of BATCHES) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.glb')).sort();
  for (const f of files) {
    const url = '/' + dir + '/' + f;
    const bytes = fs.statSync(dir + '/' + f).size;
    log('inspecting', f, (bytes / 1048576).toFixed(2) + ' MB');
    const r = await p.evaluate(async ({ url, name }) => {
      const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
      const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const g = await gl.loadAsync(url);
      const root = g.scene;
      let tris = 0, verts = 0, meshes = [], mats = new Map(), tex = new Map(), bones = 0;
      root.traverse((o) => {
        if (o.isBone) bones++;
        if (!o.isMesh) return;
        meshes.push(o.name + (o.isSkinnedMesh ? ' (skinned)' : ''));
        const pa = o.geometry.attributes.position;
        if (pa) { verts += pa.count; tris += o.geometry.index ? o.geometry.index.count / 3 : pa.count / 3; }
        const ml = [].concat(o.material || []);
        for (const m of ml) {
          const e = mats.get(m) || { name: m.name || '(unnamed)', type: m.type, metalness: m.metalness, roughness: m.roughness, maps: {} };
          for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) {
            const t = m[slot];
            if (t?.image) {
              const key = slot + ':' + (t.image.src?.split('/').pop() || t.image.name || 'embedded') + ':' + t.image.width + 'x' + t.image.height;
              e.maps[slot] = t.image.width + 'x' + t.image.height + (t.flipY ? ' flipY' : '');
              tex.set(key, t.image.width + 'x' + t.image.height);
            }
          }
          mats.set(m, e);
        }
      });
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const dims = box.getSize(new THREE.Vector3());
      const longest = Math.max(dims.x, dims.y, dims.z);
      const axis = dims.x === longest ? 'X' : dims.y === longest ? 'Y' : 'Z';
      // vertex-level extent: real geometry span per axis (bbox can include skin padding)
      const ext = { x: [Infinity, -Infinity], y: [Infinity, -Infinity], z: [Infinity, -Infinity] };
      const v = new THREE.Vector3();
      root.traverse((o) => {
        if (!o.isMesh) return;
        const pa = o.geometry.attributes.position;
        for (let i = 0; i < pa.count; i += 2) {
          v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld);
          ext.x[0] = Math.min(ext.x[0], v.x); ext.x[1] = Math.max(ext.x[1], v.x);
          ext.y[0] = Math.min(ext.y[0], v.y); ext.y[1] = Math.max(ext.y[1], v.y);
          ext.z[0] = Math.min(ext.z[0], v.z); ext.z[1] = Math.max(ext.z[1], v.z);
        }
      });
      return {
        name,
        meshes: meshes.length, meshNames: meshes.slice(0, 12), tris: Math.round(tris), verts,
        mats: [...mats.values()], texCount: tex.size, texSizes: [...tex.values()],
        bones, clips: g.animations.length, clipNames: g.animations.map((a) => a.name).slice(0, 8),
        dims: { x: +dims.x.toFixed(2), y: +dims.y.toFixed(2), z: +dims.z.toFixed(2) },
        geomSpan: {
          x: +(ext.x[1] - ext.x[0]).toFixed(2), y: +(ext.y[1] - ext.y[0]).toFixed(2), z: +(ext.z[1] - ext.z[0]).toFixed(2)
        },
        yMin: +ext.y[0].toFixed(2), axis
      };
    }, { url, name: f }).catch((e) => ({ name: f, err: String(e).slice(0, 200) }));

    // ---- previews: 3/4 + side, on a neutral backdrop
    if (!r.err) {
      for (const [tag, yaw] of [['front', Math.PI / 5], ['side', Math.PI / 2 + 0.4]]) {
        const data = await p.evaluate(async ({ url, yaw }) => {
          const { THREE, GLTFLoader, MeshoptDecoder } = window.api;
          const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
          const g = await gl.loadAsync(url);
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
          root.position.sub(c);   // centre the model
          const cam = new THREE.PerspectiveCamera(35, 720 / 405, 0.01, 100);
          const d = size * 1.35;
          cam.position.set(Math.sin(yaw) * d * 0.9, size * 0.28, Math.cos(yaw) * d * 0.9);
          cam.lookAt(0, 0, 0);
          renderer.render(scn, cam);
          return cvs.toDataURL('image/png');
        }, { url, yaw }).catch((e) => null);
        if (data) fs.writeFileSync(`${OUT}/${f.replace(/\.glb$/, '')}-${tag}.png`, Buffer.from(data.split(',')[1], 'base64'));
      }
    }
    report.push({ file: f, bytes, ...r });
    console.log(JSON.stringify(r));
  }
}
fs.writeFileSync(OUT + '/audit.json', JSON.stringify(report, null, 1));
console.log('[audit] done →', OUT);
await b.close();
