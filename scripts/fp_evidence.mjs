// FP hands evidence probe (Phase 1 hands pass): per-weapon viewmodel
// screenshots in the states that matter — hip / hip-side close-up / ADS /
// firing / reload-mid — with per-weapon browser relaunch so a SwiftShader
// GPU crash only costs one attempt, not the whole pass.
//   SERVER=http://localhost:3000 OUT=/tmp/render/fp/after node scripts/fp_evidence.mjs
//   ONLY=m9,mp5   skips already-captured weapons (OUT/<name>-hip.png exists)
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/fp';
const REC = process.env.REC === '1';
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
fs.mkdirSync(OUT, { recursive: true });
const WEAPONS = [[0, 'bolt'], [1, 'akm'], [2, 'ar15'], [3, 'rpg'], [4, 'm9'], [5, 'mp5'], [6, 'shotgun']];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** fresh browser+page, boot, deploy, unlock the arsenal */
async function boot() {
  const b = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
  const page = await (await b.newContext({
    viewport: { width: 560, height: 360 },
    ...(REC ? { recordVideo: { dir: OUT + '-video', size: { width: 560, height: 360 } } } : {})
  })).newPage();
  page.on('pageerror', (e) => console.log('[fp] pageerror:', String(e).slice(0, 180)));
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
  console.log('[fp] deployed on', await page.evaluate(() => window.__loadedZone));
  return { b, page };
}

/** capture all states for one weapon */
async function states(page, idx, name) {
  const settle = () => page.evaluate(() => new Promise((res) => {
    let k = 0; const t = () => { if (++k >= 5) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t);
  }));
  const snap = async (sfx) => {
    try { await page.screenshot({ path: `${OUT}/${name}-${sfx}.png`, timeout: 30000 }); console.log('[fp]', name, sfx); }
    catch { console.log('[fp] shot skip', name, sfx); }
  };
  await page.evaluate((i) => window.__WZ__.weapon.switchTo(i), idx);
  await sleep(1100); await settle();

  await snap('hip');
  // side close-up: offset the viewCamera (runtime debug only)
  await page.evaluate(() => {
    const w = window.__WZ__.weapon;
    w.viewCamera.position.set(0.30, 0.10, 0.28);
    w.viewCamera.lookAt(0, -0.05, -0.15);
  });
  await settle(); await snap('hip-side');
  await page.evaluate(() => {
    const w = window.__WZ__.weapon;
    w.viewCamera.position.set(0, 0, 0);
    w.viewCamera.rotation.set(0, 0, 0);
    w.viewCamera.lookAt(0, 0, -1);
  });

  await page.evaluate(() => window.__WZ__.weapon.setAds(true));
  await sleep(700); await settle(); await snap('ads');
  await page.evaluate(() => window.__WZ__.weapon.setAds(false));
  await sleep(350);

  await page.evaluate(() => window.__WZ__.weapon.tryFire());
  await sleep(90); await snap('fire');
  await sleep(600);

  await page.evaluate(() => {
    const st = window.__WZ__.weapon.state;
    if (st.mag === window.__WZ__.weapon.def.magSize) st.mag = Math.max(0, st.mag - 3);
  });
  await page.evaluate(() => window.__WZ__.weapon.reload());
  await sleep(900); await settle(); await snap('reload-mid');
  await sleep(2600); await settle();

  const info = await page.evaluate(() => {
    const w = window.__WZ__.weapon;
    return { leftVisible: w.arms?.left?.group?.visible, name: w.def.name };
  });
  console.log('[fp]', name, JSON.stringify(info));
}

let { b: browser, page } = await boot();
for (const [idx, name] of WEAPONS) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  if (fs.existsSync(`${OUT}/${name}-hip.png`)) { console.log('[fp] have', name); continue; }
  let done = false;
  for (let attempt = 0; attempt < 2 && !done; attempt++) {
    try {
      await states(page, idx, name);
      done = true;
    } catch (e) {
      console.log('[fp] crash on', name, '—', String(e).slice(0, 140), '| relaunching');
      try { await browser.close(); } catch { /* already dead */ }
      ({ b: browser, page } = await boot());
    }
  }
}
console.log('[fp] done →', OUT);
if (REC) {
  await page.close();   // flush the webm
  const dir = OUT + '-video';
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) fs.renameSync(dir + '/' + f, dir + '/' + (process.env.TAG || 'run') + '.webm');
  console.log('[fp] video saved →', dir + '/' + (process.env.TAG || 'run') + '.webm');
}
await browser.close();
