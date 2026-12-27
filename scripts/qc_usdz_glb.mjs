// QC: PHASE 4 — the converted USDZ assets must actually parse in the game's
// own three.js (r170 GLTFLoader), with sane bounds, before anyone talks about
// integration. Run: node scripts/qc_usdz_glb.mjs   (dev server on :3000)
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
import { readFileSync } from 'node:fs';

const log = (...a) => console.log('[qc-usdz-glb]', ...a);
const fails = [];
const check = (name, cond, extra = '') => {
  log(`${cond ? 'PASS' : 'FAIL'} — ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) fails.push(name);
};

const FILES = [
  ['assets-src/uploads-2026-12/converted/warehouse_interior_decimated.glb', 4.0, 36.7],  // [minTris, sceneWidthMin]
  ['assets-src/uploads-2026-12/converted/combat_robot_decimated.glb', 0.05, 2.0],
];

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 160)));
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.THREE, null, { timeout: 240000, polling: 250 });

for (const [file, minTris] of FILES) {
  const buf = readFileSync(file);
  const b64 = buf.toString('base64');
  const res = await page.evaluate(async (b64) => {
    const T = window.__WZ__.THREE;
    const { GLTFLoader } = await import('/@fs/home/z/my-project/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
    const gl = await new Promise((res, rej) => new GLTFLoader().parse(bin, '', res, rej));
    let tris = 0, meshes = 0, mats = new Set();
    gl.scene.traverse((o) => {
      if (o.isMesh) {
        meshes++;
        tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) mats.add(m.uuid);
      }
    });
    const box = new T.Box3().setFromObject(gl.scene);
    const size = box.getSize(new T.Vector3());
    return {
      meshes, tris: Math.round(tris), mats: mats.size,
      size: [+size.x.toFixed(1), +size.y.toFixed(1), +size.z.toFixed(1)],
    };
  }, b64);
  check(`${file.split('/').pop()} parses in three r170 GLTFLoader`, res.meshes > 0 && res.tris > minTris * 1000,
    `meshes=${res.meshes} tris=${res.tris} mats=${res.mats}`);
  check(`${file.split('/').pop()} has sane world scale (metres)`,
    res.size[0] > 1 && res.size[1] > 0.5 && res.size[2] > 1 && res.size[0] < 60,
    `size=${res.size.join('x')} m`);
}

const realErrs = errs.filter((e) => !/favicon|firestore|gstatic|ERR_/i.test(e));
check('no page errors during GLB parsing', realErrs.length === 0, realErrs.slice(0, 3).join(' | '));
await browser.close();
log(fails.length ? `RESULT: FAIL (${fails.length})` : 'RESULT: ALL PASS');
process.exit(fails.length ? 1 : 0);
