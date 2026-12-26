/* Probe 3: reproduce the QC sequence shot -> reload -> melee -> nade -> ADS hold,
   trace cur/busy/kick/shotAgo to see whether s_shoot re-appears during ADS. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[probe3]', ...a);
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
  const t = window.__tps, g = window.__WZ__.game;
  const an = t?.av?.anim;
  return { cur: an ? an.curName : null, busy: an ? !!an.busy : null,
    kick: t?.body?.userData?.gunState ? +t.body.userData.gunState.kick.toFixed(2) : null,
    shotAgo: g?._lastShotAt ? Math.round(performance.now() - g._lastShotAt) : null };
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

// replicate QC step 7-9 exactly
await page.mouse.click(240, 135);
log('click (shot)');
await waitS((s) => s.kick !== null && s.kick < 0.2, 120000);
log('kick settled', JSON.stringify(await snap()));
await page.keyboard.press('KeyR');
await waitS((s) => /reload/.test(s.cur || ''), 120000) && log('reload started');
await waitS((s) => s.cur === 's_idle' && !s.busy, 240000) && log('reload recovered');
await page.keyboard.press('KeyF');
await waitS((s) => s.cur === 's_idle' && !s.busy, 240000) && log('melee recovered');
await page.keyboard.press('KeyG');
await waitS((s) => s.cur === 's_idle' && !s.busy, 240000) && log('nade recovered', JSON.stringify(await snap()));

// now ADS with tracing
await page.mouse.move(240, 135);
await page.mouse.down({ button: 'right' });
log('RMB DOWN');
let prev = '';
for (let i = 0; i < 30; i++) {
  const s = await snap();
  const line = `t=${i * 2}s cur=${s.cur} busy=${s.busy} kick=${s.kick} shotAgo=${s.shotAgo}`;
  if (line !== prev) { console.log(line); prev = line; }
  await page.waitForTimeout(2000);
}
await browser.close();
