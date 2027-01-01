// Stage C/D/E visual probe: deploy, auto-aim camera at named detail meshes
// (gd_* decals), save screenshots + "after" perf stats for comparison.
//   ZONE=sector-7 node scripts/probe_env_shots.mjs
import { chromium } from './lib/pw.mjs';
import fs from 'fs';

const ZONE = process.env.ZONE || 'sector-7';
const TAG = process.env.TAG || 'after';
const SHOTS_DIR = process.env.SHOTS_DIR || `/tmp/render/env/${ZONE}-${TAG}`;
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--js-flags=--max-old-space-size=1024'] });
const ctx = await browser.newContext({ viewport: { width: 892, height: 412 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 200)));

const frames = (n) => page.evaluate((n) => new Promise((res) => {
  let k = 0;
  const tick = () => { if (++k >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

await page.goto(`http://localhost:3000/?zone=${ZONE}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics, null, { timeout: 300000, polling: 500 });
if (!process.env.NODEPLOY) {
  await page.evaluate(() => { window.__WZ__.game.hud.onQuality?.(1); });
  await page.evaluate(() => document.getElementById('deploybtn').click());
  try {
    await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 240000, polling: 500 });
  } catch (e) {
    const diag = await page.evaluate(() => ({
      mode: window.__WZ__?.game?.mode,
      startHidden: document.getElementById('start')?.classList.contains('hidden'),
      deployDisabled: document.getElementById('deploybtn')?.disabled,
      startText: (document.getElementById('start')?.innerText || '').slice(0, 260).replace(/\n/g, ' | '),
    }));
    console.log('[env] DEPLOY DIAG:', JSON.stringify(diag));
    throw e;
  }
}
if (process.env.NODEPLOY) {
  // hide menu overlays so the raw scene shows (world already built)
  await page.evaluate(() => {
    document.querySelectorAll('.ov, .overlay, .menu, .panel').forEach((e) => { e.style.display = 'none'; });
  });
}
await frames(10);
console.log('[env] deployed on', await page.evaluate(() => window.__loadedZone));

// collect per-blob centers from merged decal geometries (11 verts per fan)
const targets = await page.evaluate(() => {
  const out = [];
  window.__WZ__.scene.traverse((o) => {
    if (o.isMesh && o.material && String(o.material.name || '').startsWith('gd_')) {
      const pos = o.geometry.attributes.position;
      const per = o.geometry.index ? o.geometry.index.count / 3 : pos.count / 3;
      // each blob is a 10-triangle fan built from 11 vertices (indexed)
      const vCount = o.geometry.attributes.position.count;
      const blobVerts = Math.round(vCount / Math.max(1, Math.round(vCount / 11)));
      void per;
      const arr = pos.array;
      const nb = Math.round(vCount / blobVerts);
      for (let b = 0; b < nb; b++) {
        const i = b * blobVerts * 3;                             // vertex 0 of each fan = exact blob center
        out.push({ name: o.material.name, x: +arr[i].toFixed(1), y: +arr[i + 1].toFixed(1), z: +arr[i + 2].toFixed(1) });
      }
    }
  });
  return out;
});
console.log('[env] blob centers:', targets.length);

// screenshot each target from a low angled view (max 8, prioritise variety)
const seen = new Set();
let shots = 0;
for (const t of targets) {
  if (shots >= +(process.env.SHOTS || 5)) break;
  const key = t.name + Math.round(t.x / 18) + ',' + Math.round(t.z / 18);
  if (seen.has(key)) continue;
  seen.add(key);
  const eye = 6.2, back = 8.5;
  await page.evaluate(([ox, oz, tx, ty, tz, eye]) => {
    const W = window.__WZ__, c = W.controls;
    if (W.game?.playerPos) W.game.playerPos.set(ox, 0, oz);
    if (c) { c.groundY = 0; c.vy = 0; c.skydive = null; }
    W.camera.position.set(ox, eye, oz);
    W.camera.rotation.set(0, 0, 0);
    W.camera.rotation.order = 'YXZ';
    W.camera.lookAt(tx, ty, tz);
    W.camera.updateMatrixWorld(true);
    for (const zb of W.zombies?.zombies || []) zb.active = false;
  }, [t.x + back * 0.6, t.z + back * 0.6, t.x, t.y, t.z, eye]);
  await frames(6);
  await page.screenshot({ path: `${SHOTS_DIR}/${t.name}-${shots}.png` });
  console.log('[env] shot', t.name, shots, 'at', t.x, t.z);
  shots++;
}

// one unambiguous macro shot: straight down onto the first road patch
const p0 = targets.find((t) => t.name === 'gd_patch');
if (p0) {
  await page.evaluate(([x, z]) => {
    const W = window.__WZ__;
    W.camera.position.set(x + 0.05, 4.4, z + 0.05);
    W.camera.rotation.set(0, 0, 0);
    W.camera.rotation.order = 'YXZ';
    W.camera.lookAt(x, 0, z);
    W.camera.updateMatrixWorld(true);
  }, [p0.x, p0.z]);
  await frames(6);
  await page.screenshot({ path: `${SHOTS_DIR}/macro-patch.png` });
  console.log('[env] macro shot at', p0.x, p0.z);
}

// after-stats for the baseline comparison
await frames(10);
const after = await page.evaluate(() => {
  const W = window.__WZ__;
  let tris = 0, meshes = 0;
  W.scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine) { meshes++; if (o.geometry?.attributes?.position) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
  const r = W.renderer.info;
  return { zone: W.scene.userData.zone || window.__loadedZone, tier: W.quality.current, calls: r.render.calls, geoms: r.memory.geometries, texs: r.memory.textures, meshes, tris: Math.round(tris) };
});
after.pageErrors = errs.length;
fs.writeFileSync(`/tmp/env_after_${ZONE}.json`, JSON.stringify(after, null, 2));
console.log('[env] after-stats:', JSON.stringify(after));
console.log('[env] errors:', errs.length ? errs.slice(0, 8) : 'none');
await browser.close();
