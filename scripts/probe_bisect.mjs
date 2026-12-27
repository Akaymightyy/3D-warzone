/* Bisect the page crash: v1 full scenario, v2 no audio, v3 no HUD shield writes. */
import { chromium } from './lib/pw.mjs';

const log = (...a) => console.log('[bisect]', ...a);
const ARGS = ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage', '--disable-gpu-sandbox'];

async function attempt(variant) {
  const browser = await chromium.launch({ args: ARGS });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.on('crash', () => log(`v${variant}: PAGE CRASH EVENT`));
  browser.on('disconnected', () => log(`v${variant}: browser disconnected`));
  page.on('pageerror', (e) => log(`v${variant} [pageerror]`, String(e).slice(0, 160)));

  await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
  await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
  await page.evaluate(() => document.getElementById('deploybtn').click());
  await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
  log(`v${variant}: deployed`);

  let outcome;
  try {
    outcome = await page.evaluate(async (variant) => {
      const g = window.__WZ__.game;
      g.shield.reset(); g.armor = 0;
      if (variant === 2) {                       // stub all shield audio
        g.shield.audio.shieldHit = () => {}; g.shield.audio.shieldDown = () => {}; g.shield.audio.shieldUp = () => {};
      }
      if (variant === 3) {                       // stub HUD shield writes + notify
        g.shield.hud.setShield = () => {}; g.shield.hud.shieldFlash = () => {}; g.shield.hud.notify = () => {};
      }
      g.damagePlayer(60, null, 'bullet');        // ep 40
      const t0 = performance.now();
      let reachedFull = false;
      for (let i = 0; i < 80; i++) {
        await new Promise((r) => setTimeout(r, 120));
        if (g.shield.ep >= 100) { reachedFull = true; break; }
      }
      // breathe for 3s past the restore moment (the suspected killer)
      await new Promise((r) => setTimeout(r, 3000));
      return { ep: g.shield.ep, reachedFull, stillAlive: true, ms: Math.round(performance.now() - t0) };
    }, variant);
    log(`v${variant}: SURVIVED — ${JSON.stringify(outcome)}`);
  } catch (e) {
    log(`v${variant}: PAGE DIED — ${String(e).slice(0, 100)}`);
    outcome = { died: true };
  }
  await browser.close().catch(() => {});
  return outcome;
}

const v1 = await attempt(1);
if (v1.died) process.exit(2);
if (v1.died) {
  const v2 = await attempt(2);
  if (v2.died) await attempt(3);
} else {
  log('v1 did not reproduce — no stubs needed');
}
