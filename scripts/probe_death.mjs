/* Capture everything around post-deploy death: console, errors, state. */
import { chromium } from './lib/pw.mjs';

const log = (...a) => console.log('[x]', ...a);
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--disable-gpu-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
let nerr = 0;
page.on('pageerror', (e) => { nerr++; log('[pageerror]', String(e).slice(0, 300)); });
page.on('crash', () => log('[CRASH EVENT]'));
page.on('console', (m) => {
  const t = String(m.text());
  if (/firestore|Firebase|gstatic|net::|Failed to load resource|WebGL|incapable|throttled/i.test(t)) return;
  if (m.type() === 'error' || /warn|shield|Error/i.test(t)) log(`[${m.type()}]`, t.slice(0, 240));
});
browser.on('disconnected', () => log('browser disconnected'));

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
log('booted');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed — probing state every 1.5s');
for (let i = 0; i < 15; i++) {
  await page.waitForTimeout(2000);
  const st = await Promise.race([
    page.evaluate(() => ({
      ep: window.__WZ__.game.shield?.ep, mode: window.__WZ__.game.mode,
      zombies: window.__WZ__.game.zombieMgr?.zombies?.length
    })).catch((e) => ({ dead: String(e).slice(0, 60) })),
    new Promise((r) => setTimeout(() => r({ timeout: true }), 12000))
  ]);
  log(`t=${(i + 1) * 2}s`, JSON.stringify(st));
  if (st.dead || st.timeout) log('...still unresponsive');
}
log('probe end');
await browser.close().catch(() => {});
