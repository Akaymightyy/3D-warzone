// PHONE SHADOW AUDIT (task 1): real numbers on Caldera + Breakwater at phone size.
// renderer.info does NOT count the r170 shadow pass, so we patch renderBufferDirect
// (shadow pass calls it with scene=null) for definitive per-pass numbers.
// Run: SHADOW_ZONE=<zone> SHADOW_TAG=<tag> node scripts/audit_shadows.mjs (:3000)
import pw from './lib/pw.mjs';

const ZONE = process.env.SHADOW_ZONE || 'caldera';
const TAG = process.env.SHADOW_TAG || 'check';
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 892, height: 412 } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error' && !/firestore|gstatic|favicon|ERR_/i.test(m.text())) errs.push('console: ' + m.text().slice(0, 150)); });

const frames = (n) => page.evaluate((n) => new Promise((res) => {
  let k = 0; const tick = () => { if (++k >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

await page.goto(`http://localhost:3000/?zone=${ZONE}`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics, null, { timeout: 300000, polling: 500 });
await page.evaluate(() => {
  window.__WZ__.quality.setTier?.(1, true);
  for (let i = 0; i < 7; i++) window.__WZ__.hud.menus.unlockGun(i);
});
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
await frames(30);
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  g.dead = false; if (typeof g.health === 'number') g.health = g.maxHealth ?? 100;
  for (const z of W.zombies?.zombies || []) z.active = false;
});
await frames(10);

const audit = await page.evaluate(() => {
  const W = window.__WZ__, r = W.renderer, scene = W.scene, cam = W.camera;
  const out = { zone: window.__loadedZone, tier: W.quality.current, dpr: r.getPixelRatio(), postfx: W.postFX?.enabled };

  let sC = 0, sT = 0, mC = 0, mT = 0;
  const orig = r.renderBufferDirect.bind(r);
  r.renderBufferDirect = (c, sc, geo, mat, obj, group) => {
    const idx = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
    if (sc === null) { sC++; sT += idx; } else { mC++; mT += idx; }
    return orig(c, sc, geo, mat, obj, group);
  };
  r.shadowMap.needsUpdate = true;
  r.render(scene, cam);
  r.renderBufferDirect = orig;
  out.mainPass = { calls: mC, tris: Math.round(mT) };
  out.shadowPass = { calls: sC, tris: Math.round(sT) };

  // static census state (budget applied?)
  const pp = W.game.playerPos;
  const sphere = new W.THREE.Sphere();
  const sun = scene.children.find((o) => o.isDirectionalLight && o.castShadow);
  sun.shadow.camera.updateMatrixWorld(true);
  const fr = new W.THREE.Frustum().setFromProjectionMatrix(
    new W.THREE.Matrix4().multiplyMatrices(sun.shadow.camera.projectionMatrix, sun.shadow.camera.matrixWorldInverse));
  let casters = 0, inFrustum = 0;
  scene.traverse((o) => {
    if (!o.isMesh || !o.castShadow) return;
    casters++;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    sphere.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld);
    if (fr.intersectsSphere(sphere)) inFrustum++;
  });
  out.castShadowTrue = casters;
  out.inShadowFrustum = inFrustum;
  return out;
});
console.log(`[shadow-audit ${TAG}]`, JSON.stringify(audit));
if (errs.length) console.log('[shadow-audit] errors:', errs.slice(0, 4));
await browser.close();
process.exit(0);
