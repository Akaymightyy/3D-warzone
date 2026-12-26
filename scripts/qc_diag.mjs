// diagnose why the TPS baked layer did not attach
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';
const log = (...a) => console.log('[diag]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
const errs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text().slice(0, 220)); });
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 220)));
await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
await page.waitForTimeout(20000);
const diag = await page.evaluate(() => {
  const t = window.__tps;
  return {
    tpsExists: !!t, active: t?.active, body: !!t?.body, av: !!t?.av,
    baked: t?.av?._baked || false, animRig: t?.body?.userData?.animRig || null,
    opId: t?.body?.userData?.opId || null,
    animOk: t?.av?.anim ? t.av.anim.ok : null,
    key: t?.key || null, loading: t?.loading
  };
});
log('DIAG', JSON.stringify(diag));
log('CONSOLE ERRORS (last 12):');
for (const e of errs.slice(-12)) log('  ', e);
await browser.close();
