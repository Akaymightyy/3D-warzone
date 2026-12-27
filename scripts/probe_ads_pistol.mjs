/* Probe 2: what plays s_shoot during RMB ADS hold? And does slot-5 switch to pistol clips? */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[probe2]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.waitForFunction(() => document.getElementById('deploybtn'), null, { timeout: 90000, polling: 500 });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 500 });
log('deployed');

const snap = () => page.evaluate(() => {
  const t = window.__tps, w = window.__WZ__, g = w.game, wp = w.weapon;
  const an = t?.av?.anim;
  return {
    baked: !!t?.av?._baked, cur: an ? an.curName : null, busy: an ? !!an.busy : null,
    ads: wp ? +wp.adsLerp.toFixed(2) : null, scoped: wp ? !!wp.scoped : null,
    shotAgo: g?._lastShotAt ? Math.round(performance.now() - g._lastShotAt) : null,
    locked: document.pointerLockElement === document.body || !!document.pointerLockElement,
    wIdx: wp ? wp.i ?? wp.idx ?? null : null, wName: wp?.def?.name ?? null
  };
});

await page.waitForFunction(() => window.__tps?.av?._baked === true, null, { timeout: 150000, polling: 400 }).catch(() => {});
log('baked ready', JSON.stringify(await snap()));

// --- phase 1: RMB hold trace ----------------------------------------------
await page.mouse.move(240, 135);
await page.mouse.down({ button: 'right' });
log('RMB DOWN');
let prev = '';
for (let i = 0; i < 40; i++) {
  const s = await snap();
  const line = `A t=${i * 2}s cur=${s.cur} busy=${s.busy} ads=${s.ads} scoped=${s.scoped} shotAgo=${s.shotAgo}`;
  if (line !== prev) { console.log(line); prev = line; }
  await page.waitForTimeout(2000);
}
await page.mouse.up({ button: 'right' });
log('RMB UP');

// --- phase 2: slot 5 switch trace ------------------------------------------
await page.keyboard.press('5');
log('pressed 5 (M9 PISTOL)');
prev = '';
for (let i = 0; i < 45; i++) {
  const s = await snap();
  const line = `B t=${i * 2}s cur=${s.cur} busy=${s.busy} wName=${s.wName} op=${(await snap()).op ?? ''}`;
  if (line !== prev) { console.log(line); prev = line; }
  if (/pistol/.test(s.cur || '') && i > 2) { log('PISTOL CLIPS ACTIVE'); break; }
  await page.waitForTimeout(2000);
}
const op = await page.evaluate(() => window.__tps?.body?.userData?.opId);
log('final opId:', op, JSON.stringify(await snap()));
await browser.close();
