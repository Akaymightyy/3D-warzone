/* Probe 5: why does ONE LMB click call tryFire twice? Capture the stacks. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[probe5]', ...a);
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
  const an = window.__tps?.av?.anim;
  return { cur: an ? an.curName : null, busy: an ? !!an.busy : null };
});
const waitS = async (fn, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await snap();
    try { if (fn(s)) return s; } catch { /* */ }
    await page.waitForTimeout(400);
  }
  return null;
};
await waitS((s) => s.cur === 's_idle' && !s.busy, 150000);
log('idle ready');

await page.evaluate(() => {
  const w = window.__WZ__;
  window.__fired = [];
  const wp = w.weapon, c = w.controls, hud = w.hud;
  const origTry = wp.tryFire.bind(wp);
  wp.tryFire = (...a) => { window.__fired.push('tryFire: ' + String(new Error().stack).split('\n').slice(1, 4).join(' <= ')); return origTry(...a); };
  const origC = c.onFire;
  c.onFire = () => { window.__fired.push('controls.onFire'); origC(); };
  if (hud && hud.onFire) { const origH = hud.onFire; hud.onFire = () => { window.__fired.push('hud.onFire'); origH(); }; }
  // what overlay elements sit at the click point?
  const el = document.elementFromPoint(240, 135);
  window.__hitEl = el ? el.id || el.className || el.tagName : 'none';
});
log('element at (240,135):', await page.evaluate(() => window.__hitEl));

await page.mouse.click(240, 135);
await page.waitForTimeout(8000);
const fired = await page.evaluate(() => window.__fired);
log('tryFire calls after ONE click:', fired.length);
for (const f of fired) console.log('>>', f.slice(0, 320));
await browser.close();
