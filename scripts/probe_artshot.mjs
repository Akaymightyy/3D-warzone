// ART CLOSEUP shot only (fast): container/wall detail at 892x412 phone.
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
await frames(20);
await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  g.dead = false; g.health = g.maxHealth ?? 100;
  for (const z of W.zombies?.zombies || []) z.active = false;
  g.playerPos.set(-12, 1.6, -52);
  W.controls.groundY = 1.6; W.controls.vy = 0;
  W.controls.yaw = Math.atan2(-(-4 - -12), -(-62 - -52));
  W.controls.pitch = -0.01;
  W.camera.updateMatrixWorld(true);
});
await frames(12);
await page.screenshot({ path: `${SHOTS}/art_closeup_yard.jpg`, type: 'jpeg', quality: 88, timeout: 240000 });
console.log('[art] saved');
await browser.close();
process.exit(0);
