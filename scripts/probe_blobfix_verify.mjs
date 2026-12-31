// BLOB FIX VERIFICATION: west+north views before/after fix, ship view
// (portholes should now be ON the hull), boss BRUTE spawn sky test.
// Run: node scripts/probe_blobfix_verify.mjs (:3000)
import pw from './lib/pw.mjs';

const SHOTS = '/home/z/my-project/download';
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 892, height: 412 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error' && !/firestore|gstatic|favicon|ERR_/i.test(m.text())) errs.push('console: ' + m.text().slice(0, 150)); });

const frames = (n) => page.evaluate((n) => new Promise((res) => {
  let k = 0; const tick = () => { if (++k >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

await page.goto('http://localhost:3000/?zone=breakwater', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics, null, { timeout: 300000, polling: 500 });
await page.evaluate(() => {
  window.__WZ__.quality.setTier?.(1, true);
  for (let i = 0; i < 7; i++) window.__WZ__.hud.menus.unlockGun(i);
});
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
await frames(25);
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  g.dead = false; g.health = g.maxHealth ?? 100;
  for (const z of W.zombies?.zombies || []) z.active = false;
});

// ---- 1) west view from (0,35): the user's exact blob report location
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game, c = W.controls;
  g.playerPos.set(0, 1.7, 35);
  c.groundY = 1.7; c.vy = 0;
  c.yaw = Math.atan2(-(-30 - 0), -(35 - 35)); c.pitch = 0.12;
  W.camera.updateMatrixWorld(true);
});
await frames(14);
await page.screenshot({ path: `${SHOTS}/blobfix_west_FIXED.jpg`, type: 'jpeg', quality: 88, timeout: 120000 });

// count remaining floating orphan meshes near the old blob coordinates
const orphans = await page.evaluate(() => {
  const W = window.__WZ__, scene = W.scene;
  let n = 0;
  scene.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const c = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
    if (Math.abs(c.x) > 7 && Math.abs(c.x) < 10 && c.y > 3 && c.y < 6 && Math.abs(c.z - 32) < 4) n++;
  });
  return n;
});
console.log('[verify] orphan meshes near old blob coords:', orphans);

// ---- 2) ship view: portholes should sit on the hull now
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game, c = W.controls;
  g.playerPos.set(43.5, 1.7, -73.15);
  c.groundY = 1.7; c.vy = 0;
  c.yaw = Math.atan2(-(74.5 - 43.5), -(-20 - -73.15)); c.pitch = 0.06;
  W.camera.updateMatrixWorld(true);
});
await frames(14);
await page.screenshot({ path: `${SHOTS}/blobfix_ship_portholes.jpg`, type: 'jpeg', quality: 88, timeout: 120000 });

// ---- 3) north view from spawn
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game, c = W.controls;
  g.playerPos.set(0, 1.7, 40);
  c.groundY = 1.7; c.vy = 0; c.yaw = 0; c.pitch = 0.12;
  W.camera.updateMatrixWorld(true);
});
await frames(14);
await page.screenshot({ path: `${SHOTS}/blobfix_north_FIXED.jpg`, type: 'jpeg', quality: 88, timeout: 120000 });

// ---- 4) boss BRUTE spawn sky test
const boss = await page.evaluate(() => {
  const W = window.__WZ__;
  const zm = W.zombies;
  const z = zm.spawnSuperAt ? zm.spawnSuperAt(10, -50, {}) : null;
  if (!z) return { ok: false, reason: 'no spawnSuperAt' };
  const bb = new W.THREE.Box3().setFromObject(z.holder || z.obj);
  return {
    ok: true, objY: +z.obj.position.y.toFixed(2),
    worldBoxY: [+bb.min.y.toFixed(2), +bb.max.y.toFixed(2)],
    holderY: +(z.holder?.position.y ?? 0).toFixed(2)
  };
});
await frames(6);
console.log('[verify] boss spawn:', JSON.stringify(boss));
// deactivate the boss again
await page.evaluate(() => {
  for (const z of window.__WZ__.zombies?.zombies || []) if (z.variant === 'X') { z.active = false; if (z.holder) z.holder.visible = false; }
});

console.log('[verify] pageErrors:', errs.length, errs.slice(0, 3));
await browser.close();
process.exit(0);
