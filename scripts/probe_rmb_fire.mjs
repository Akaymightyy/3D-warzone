/* Probe 4: pin down what fires a shot on RMB down after the click->reload->melee->nade sequence. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[probe4]', ...a);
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
  const t = window.__tps, g = window.__WZ__.game, wp = window.__WZ__.weapon;
  const an = t?.av?.anim;
  return { cur: an ? an.curName : null, busy: an ? !!an.busy : null,
    kick: t?.body?.userData?.gunState ? +t.body.userData.gunState.kick.toFixed(2) : null,
    shotAgo: g?._lastShotAt ? Math.round(performance.now() - g._lastShotAt) : null,
    fired: (window.__fired || []).length };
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

// instrument the fire paths BEFORE the sequence
await page.evaluate(() => {
  const w = window.__WZ__;
  window.__fired = [];
  const wp = w.weapon, c = w.controls, hud = w.hud;
  const origTry = wp.tryFire.bind(wp);
  wp.tryFire = (...a) => { window.__fired.push('tryFire: ' + String(new Error().stack).split('\n').slice(1, 5).join(' | ')); return origTry(...a); };
  const origC = c.onFire;
  c.onFire = () => { window.__fired.push('controls.onFire'); origC(); };
  if (hud && hud.onFire) { const origH = hud.onFire; hud.onFire = () => { window.__fired.push('hud.onFire'); origH(); }; }
});
log('instrumented');

await page.mouse.click(240, 135);
await waitS((s) => s.kick !== null && s.kick < 0.2, 120000);
log('after click', JSON.stringify(await snap()));
await page.keyboard.press('KeyR');
await waitS((s) => s.cur === 's_idle' && !s.busy && s.kick < 0.05, 240000);
log('after reload', JSON.stringify(await snap()));
await page.keyboard.press('KeyF');
await waitS((s) => s.cur === 's_idle' && !s.busy, 240000);
log('after melee');
await page.keyboard.press('KeyG');
await waitS((s) => s.cur === 's_idle' && !s.busy, 240000);
log('after nade', JSON.stringify(await snap()));

await page.evaluate(() => { window.__fired.length = 0; });   // clear log before RMB
await page.mouse.move(240, 135);
await page.mouse.down({ button: 'right' });
await page.waitForTimeout(6000);
log('AFTER RMB DOWN:', JSON.stringify(await snap()));
const fired = await page.evaluate(() => window.__fired);
for (const f of fired) console.log('FIRED >>', f.slice(0, 400));
await page.mouse.up({ button: 'right' });
await browser.close();
