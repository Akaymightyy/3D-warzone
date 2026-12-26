/* Probe: jump -> land -> what does the local TPS baked state machine do?
   Samples {cur, busy, jumping, vy} every ~600ms wall for 90s after Space. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[probe]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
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
  const t = window.__tps, c = window.__WZ__.controls;
  const an = t?.av?.anim;
  return {
    baked: !!t?.av?._baked, cur: an ? an.curName : null, busy: an ? !!an.busy : null,
    finT: an ? +an._finT.toFixed(2) : null, loco: an ? an._loco : null,
    jumping: !!c.jumping, vy: +c.vy.toFixed(2), moving: !!c.moveState.moving
  };
});

const r0 = await page.waitForFunction(() => window.__tps?.av?._baked === true, null, { timeout: 150000, polling: 400 }).then(() => true).catch(() => false);
log('baked ready:', r0, JSON.stringify(await snap()));

await page.keyboard.press('Space');
log('Space pressed');
const t0 = Date.now();
let prev = '';
for (let i = 0; i < 150; i++) {
  const s = await snap();
  const line = `t=${((Date.now() - t0) / 1000).toFixed(0)}s cur=${s.cur} busy=${s.busy} finT=${s.finT} loco=${s.loco} jumping=${s.jumping} vy=${s.vy}`;
  if (line !== prev) { console.log(line); prev = line; }
  if (s.cur === 's_idle' && !s.busy && s.jumping === false && i > 8) { log('CONVERGED to idle'); break; }
  await page.waitForTimeout(600);
}
await browser.close();
