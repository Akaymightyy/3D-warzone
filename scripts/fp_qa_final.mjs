// PHASE 1 FINAL QA captures: shell-count-true shotgun reload, MP5 ADS cinch,
// grip wrap close-ups, knife melee state, and webm recordings of the
// switch -> ADS -> fire -> reload transitions.
//   SERVER=... OUT=... [REC=1] node scripts/fp_qa_final.mjs
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/fp/final';
const REC = process.env.REC === '1';
fs.mkdirSync(OUT, { recursive: true });
if (REC) fs.mkdirSync(OUT + '-video', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function boot() {
  const b = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
  const page = await (await b.newContext({
    viewport: { width: 560, height: 360 },
    ...(REC ? { recordVideo: { dir: OUT + '-video', size: { width: 560, height: 360 } } } : {})
  })).newPage();
  page.on('pageerror', (e) => console.log('[qa] pageerror:', String(e).slice(0, 180)));
  await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics, null, { timeout: 240000, polling: 500 });
  await page.evaluate(() => {
    const W = window.__WZ__;
    W.game.hud.onQuality?.(2);
    for (let i = 0; i < 7; i++) W.hud.menus.unlockGun(i);
  });
  await page.evaluate(() => document.getElementById('deploybtn').click());
  await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
  await page.evaluate(() => { window.__WZ__.game.gunOwned = () => true; });
  return { b, page };
}

const settle = (page) => page.evaluate(() => new Promise((res) => {
  let k = 0; const t = () => { if (++k >= 5) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t);
}));
const snap = async (page, name) => {
  try { await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 30000 }); console.log('[qa]', name); }
  catch { console.log('[qa] skip', name); }
};

let { b: browser, page } = await boot();

// ---- shotgun: reload with 1 shell needed vs 6 shells needed
await page.evaluate(() => window.__WZ__.weapon.switchTo(6));
await sleep(1100); await settle(page);
await page.evaluate(() => {
  const w = window.__WZ__.weapon;
  w.viewCamera.position.set(0.3, 0.08, 0.3);
  w.viewCamera.lookAt(0, -0.06, -0.2);
});
await settle(page);
await page.evaluate(() => { const w = window.__WZ__.weapon; w.state.mag = 5; w.reload(); });   // 1 shell
await sleep(1500); await snap(page, 'shotgun-reload-1shell');
await sleep(2400);
await page.evaluate(() => { const w = window.__WZ__.weapon; w.state.mag = 0; w.state.reserve = 24; w.reload(); });  // 6 shells
await sleep(1100); await snap(page, 'shotgun-reload-6shell-a');
await sleep(700); await snap(page, 'shotgun-reload-6shell-b');
await sleep(700); await snap(page, 'shotgun-reload-6shell-c');
await sleep(2600);
const shells = await page.evaluate(() => {
  const w = window.__WZ__.weapon;
  return { mag: w.state.mag, reloading: w.state.reloading };
});
console.log('[qa] shotgun after reload:', JSON.stringify(shells));

// ---- MP5: ADS cinch (hip vs ADS support hand)
await page.evaluate(() => {
  const w = window.__WZ__.weapon;
  w.viewCamera.position.set(0.26, 0.06, 0.3);
  w.viewCamera.lookAt(0, -0.08, -0.25);
});
await page.evaluate(() => window.__WZ__.weapon.switchTo(5));
await sleep(1100); await settle(page); await snap(page, 'mp5-wrap-hip');
await page.evaluate(() => window.__WZ__.weapon.setAds(true));
await sleep(800); await settle(page); await snap(page, 'mp5-wrap-ads');
await page.evaluate(() => window.__WZ__.weapon.setAds(false));

// ---- AKM + M9 wrap close-ups
await page.evaluate(() => window.__WZ__.weapon.switchTo(1));
await sleep(1100); await settle(page); await snap(page, 'akm-wrap');
await page.evaluate(() => window.__WZ__.weapon.switchTo(4));
await sleep(1100); await settle(page); await snap(page, 'm9-cup-side');

// ---- knife: mid-swing state
await page.evaluate(() => window.__WZ__.weapon.switchTo(0));
await sleep(1100); await settle(page);
await page.evaluate(() => { window.__WZ__.weapon.meleeT = 0.25; });
await sleep(260); await snap(page, 'knife-melee-mid');
const kn = await page.evaluate(() => ({ knifeOn: !!window.__WZ__.weapon._knifeOn, meleeT: +window.__WZ__.weapon.meleeT.toFixed(2) }));
console.log('[qa] knife:', JSON.stringify(kn));

console.log('[qa] captures done →', OUT);
await page.close();
await browser.close();
