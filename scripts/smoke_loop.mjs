// Smoke: does the game loop tick after deploy? does switchTo progress?
import pw from './lib/pw.mjs';

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader', '--disable-dev-shm-usage'] });
const page = await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage();
page.on('pageerror', (e) => console.log('pageerror:', String(e).slice(0, 200)));
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 300000, polling: 500 });
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 7; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 180000, polling: 500 });
for (let i = 0; i < 8; i++) {
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => {
    const w = window.__WZ__.weapon;
    let raf = 0;
    return { cur: w.cur, switching: w.switching, reloading: !!w.state?.reloading, mode: window.__WZ__.game.mode, tps: !!window.__tps?.av };
  });
  console.log(i, JSON.stringify(st));
}
await page.evaluate(() => window.__WZ__.weapon.switchTo(1));
for (let i = 0; i < 6; i++) {
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => { const w = window.__WZ__.weapon; return { cur: w.cur, switching: w.switching }; });
  console.log('switch', i, JSON.stringify(st));
}
await browser.close();
