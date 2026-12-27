/* Probe v5: full identity of the deploy-point occluder + visibility audit. */
import { chromium } from './lib/pw.mjs';

const log = (...a) => console.log('[probe]', ...a);
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 220)));

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
log('booted');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed — walk mode');

await page.waitForTimeout(800);

const out = await page.evaluate(() => {
  const { game: g, weapon: w, camera, THREE, controls } = window.__WZ__;
  const p = g.playerPos;
  const eye = new THREE.Vector3(); camera.getWorldPosition(eye);

  const audit = [];
  for (const s of w.shootables) {
    if (s.name !== 'Sketchfab_Scene') continue;
    const bb = new THREE.Box3().setFromObject(s);
    const ctr = bb.getCenter(new THREE.Vector3());
    const size = bb.getSize(new THREE.Vector3());
    audit.push({
      pos: [+s.position.x.toFixed(2), +s.position.y.toFixed(2), +s.position.z.toFixed(2)],
      bboxMin: bb.min.toArray().map((v) => +v.toFixed(1)),
      bboxMax: bb.max.toArray().map((v) => +v.toFixed(1)),
      center: ctr.toArray().map((v) => +v.toFixed(1)),
      size: size.toArray().map((v) => +v.toFixed(1)),
      distToPlayer: +Math.hypot(ctr.x - p.x, ctr.z - p.z).toFixed(1),
      visibleChain: (() => { let q = s, v = []; while (q) { v.push(q.visible); q = q.parent; } return v; })(),
      mats: (() => { const m = new Set(); s.traverse((n) => { if (n.isMesh && n.material) { m.add(JSON.stringify({ t: n.material.type, op: n.material.opacity, tr: !!n.material.transparent, col: n.material.color ? n.material.color.getHexString() : null })); } }); return [...m].slice(0, 4); })(),
      meshCount: (() => { let c = 0; s.traverse((n) => { if (n.isMesh) c++; }); return c; })()
    });
  }

  // ray toward a point 7 m east of the player (mimic the zombie spawn)
  const tgt = new THREE.Vector3(p.x + 7, eye.y - 0.6, p.z + 1);
  const dir = tgt.clone().sub(eye).normalize();
  const rc = new THREE.Raycaster(eye, dir, 0.05, 140);
  const hits = rc.intersectObjects(w._solidTargets(), false);
  const hitInfo = hits.slice(0, 3).map((h) => {
    let owner = null, q = h.object;
    for (const s of w.shootables) { let f = null; s.traverse((n) => { if (n === h.object) f = s; }); if (f) { owner = s.name || s.type; break; } }
    return { dist: +h.distance.toFixed(2), owner, objName: h.object.name, matOp: h.object.material?.opacity, vis: h.object.visible };
  });

  return {
    zone: localStorage.getItem('wz_zone') || '(default)',
    playerPos: p.toArray().map((v) => +v.toFixed(1)),
    eye: eye.toArray().map((v) => +v.toFixed(1)),
    solidCount: w._solidTargets().length,
    sketchfabEntries: audit,
    eastRayHits: hitInfo,
    shootableRoots: w.shootables.map((s) => s.name || s.type).slice(0, 40)
  };
});
log('FULL:', JSON.stringify(out, null, 1));
await browser.close();
