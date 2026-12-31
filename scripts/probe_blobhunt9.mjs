// BLOB HUNT 9 (confirmation): hide super_human holders + USDRoot crane assembly,
// retake the west-from-(0,35) and north-from-spawn shots, compare.
// Run: node scripts/probe_blobhunt9.mjs (:3000)
import pw from './lib/pw.mjs';

const SHOTS = '/home/z/my-project/download';
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 892, height: 412 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERR', String(e).slice(0, 160)));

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

// park at (0,35) facing west with a steeper pitch to catch high sky
const view = (pitch) => page.evaluate((pitch) => {
  const W = window.__WZ__, g = W.game, c = W.controls;
  g.playerPos.set(0, 1.7, 35);
  c.groundY = 1.7; c.vy = 0;
  c.yaw = Math.atan2(-(-30 - 0), -(35 - 35));
  c.pitch = pitch;
  W.camera.updateMatrixWorld(true);
}, pitch);

// state A: baseline west shot
await view(0.12); await frames(12);
await page.screenshot({ path: `${SHOTS}/blobfix_west_before.jpg`, type: 'jpeg', quality: 85, timeout: 120000 });

// state B: hide super holders + USDRoot assembly
const hidden = await page.evaluate(() => {
  const W = window.__WZ__, scene = W.scene;
  W.__fixSave = [];
  scene.traverse((o) => {
    // super_human holders: scene-level Group containing Sketchfab_Scene whose
    // descendants reach y > 60
    if (o.type === 'Group' && o.parent === scene) {
      const bb = new W.THREE.Box3().setFromObject(o);
      const isSuper = JSON.stringify(o.children.map((k) => k.name || k.type)).includes('Sketchfab_Scene');
      if (isSuper && (bb.max.y > 60 || o.position.y > 60)) {
        W.__fixSave.push([o, o.visible]);
        o.visible = false;
        return;
      }
      // USDRoot crane assembly floating high
      const names = [];
      o.traverse((k) => { if (names.length < 6) names.push(k.name || k.type); });
      if (names.join(',').includes('USDRoot') && bb.max.y > 25 && bb.min.y > 20) {
        W.__fixSave.push([o, o.visible]);
        o.visible = false;
      }
    }
  });
  return W.__fixSave.length;
});
console.log('[fix] hidden assemblies:', hidden);
await view(0.12); await frames(10);
await page.screenshot({ path: `${SHOTS}/blobfix_west_after.jpg`, type: 'jpeg', quality: 85, timeout: 120000 });
await view(0.35); await frames(10);
await page.screenshot({ path: `${SHOTS}/blobfix_west_after_up.jpg`, type: 'jpeg', quality: 85, timeout: 120000 });

// restore
await page.evaluate(() => { for (const [o, v] of window.__WZ__.__fixSave || []) o.visible = v; });

// north view from spawn, same hide test
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game, c = W.controls;
  g.playerPos.set(0, 1.7, 40);
  c.groundY = 1.7; c.vy = 0;
  c.yaw = 0; c.pitch = 0.12;
  W.camera.updateMatrixWorld(true);
});
await frames(10);
await page.screenshot({ path: `${SHOTS}/blobfix_north_before.jpg`, type: 'jpeg', quality: 85, timeout: 120000 });
await page.evaluate(() => {
  const W = window.__WZ__, scene = W.scene;
  for (const [o, v] of W.__fixSave || []) o.visible = false;
});
await frames(10);
await page.screenshot({ path: `${SHOTS}/blobfix_north_after.jpg`, type: 'jpeg', quality: 85, timeout: 120000 });

console.log('[fix] done');
await browser.close();
process.exit(0);
