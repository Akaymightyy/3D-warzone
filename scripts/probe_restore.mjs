/* Minimal: does the restore sweep crash the renderer? */
import { chromium } from './lib/pw.mjs';

const log = (...a) => console.log('[t]', ...a);
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--disable-gpu-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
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
await page.waitForTimeout(1500);

log('step1: force restore path');
try {
  await page.evaluate(() => {
    const g = window.__WZ__.game;
    g.shield.reset();
    g.shield.ep = 0; g.shield.down = true; g.shield._wasDown = true;
    g.shield.rig.setEnergy(0);
    log('armed');
  });
  log('armed ok');
} catch (e) { log('FAIL arm:', String(e).slice(0, 120)); }

try {
  await page.evaluate(() => {
    const g = window.__WZ__.game;
    g._lastHurtT = g.survived - 6;       // regen begins; ep -> 100 within ~5s; restore fires
  });
  log('fast-forward ok, polling...');
  for (let i = 0; i < 14; i++) {
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => ({
      ep: window.__WZ__.game.shield.ep,
      restore: window.__WZ__.game.shield.rig.uniforms.uRestore.value,
      active: window.__WZ__.game.shield.rig.uniforms.uActive.value
    })).catch((e) => { log('poll FAIL at', i, String(e).slice(0, 80)); return null; });
    if (!st) { log('PAGE DIED during restore'); process.exit(2); }
    log(`t=${i * 0.5}s ep=${st.ep.toFixed(1)} restore=${st.restore.toFixed(2)} active=${st.active.toFixed(2)}`);
    if (st.restore > 0) log('>>> RESTORE SWEEP ACTIVE — surviving so far');
  }
  log('SURVIVED the restore path');
} catch (e) { log('FAIL restore:', String(e).slice(0, 120)); process.exit(2); }

await browser.close();
log('done');
