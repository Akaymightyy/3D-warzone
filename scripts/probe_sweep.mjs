/* Minimal: force uRestore sweep directly on a healthy shield. */
import { chromium } from './lib/pw.mjs';

const log = (...a) => console.log('[t]', ...a);
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--disable-gpu-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
page.on('crash', () => log('PAGE CRASH EVENT'));
browser.on('disconnected', () => log('browser disconnected'));
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
log('booted');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed');
await page.waitForTimeout(1200);

for (const step of ['uRegen=1', 'uRestore=1 (sweep)', 'uActive pulse']) {
  try {
    await page.evaluate((s) => {
      const r = window.__WZ__.game.shield.rig;
      if (s === 'uRegen=1') r.setRegen(1);
      else if (s === 'uRegen=1 (off)') r.setRegen(0);
      else if (s === 'uRestore=1 (sweep)') r.uniforms.uRestore.value = 1;
      else if (s === 'uActive pulse') { r.uniforms.uActive.value = 0.2; }
    }, step);
    await page.waitForTimeout(2500);
    const alive = await page.evaluate(() => !!window.__WZ__.game.shield).catch(() => null);
    log(`${step} -> ${alive === null ? 'PAGE DIED' : 'alive'}`);
    if (alive === null) { log(`KILLER: ${step}`); process.exit(2); }
  } catch (e) {
    log(`${step} -> evaluate threw: ${String(e).slice(0, 90)}`);
    log(`KILLER: ${step}`);
    process.exit(2);
  }
}
log('all survived');
await browser.close();
