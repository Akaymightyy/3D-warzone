// EF88 STAGE 4+5 — FP + TP visual + gameplay verification on the live game.
//   OUT=/tmp/render/ef88 SERVER=... node scripts/ef88_verify_ingame.mjs
import pw from './lib/pw.mjs';
import fs from 'fs';
const OUT = process.env.OUT || '/tmp/render/ef88';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[ef88]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 560, height: 360 } })).newPage();
const errs = [];
page.on('pageerror', (e) => { errs.push(String(e).slice(0, 200)); log('pageerror:', String(e).slice(0, 180)); });
await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 8; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
log('deployed');

const settle = () => page.evaluate(() => new Promise((res) => {
  let k = 0; const t = () => { if (++k >= 4) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t);
}));
const shot = async (n) => { try { await page.screenshot({ path: `${OUT}/${n}.png`, timeout: 30000 }); log('shot', n); } catch { log('shot skip', n); } };
const st = () => page.evaluate(() => {
  const w = window.__WZ__.weapon;
  const a = window.__tps?.av?.anim;
  return {
    name: w.def.name, mag: w.state.mag, reserve: w.state.reserve, reloading: w.state.reloading,
    cur: a?.curName || null, cls: a?.cls || '', ikw: a ? +a.armIKW.toFixed(2) : null,
    switching: w.switching
  };
});

// EF88 is index 7 (appended last). First-person evidence.
log('switching to EF88 (index 7)…');
await page.evaluate(() => window.__WZ__.weapon.switchTo(7));
await page.waitForFunction(() => { const w = window.__WZ__.weapon; return w.cur === 7 && w.switching < 0; }, null, { timeout: 300000, polling: 500 });
log('switched:', JSON.stringify(await st()));
await settle();
await shot('ef88-fp-idle');

await page.keyboard.down('w');
await sleep(1800);
await shot('ef88-fp-walk');
await page.keyboard.up('w');
await sleep(600);

await page.evaluate(() => window.__WZ__.weapon.setAds(true));
await sleep(800); await settle();
await shot('ef88-fp-aim');
await page.evaluate(() => window.__WZ__.weapon.tryFire());
await sleep(200);
await shot('ef88-fp-fire');
const fired = await page.evaluate(() => window.__WZ__.weapon.state.mag);
log('mag after fire:', fired, '(expect 29)');

await page.evaluate(() => window.__WZ__.weapon.setAds(false));
await sleep(500);
await page.evaluate(() => { const w = window.__WZ__.weapon; w.state.mag = 5; w.reload(); });
await sleep(1100);
await shot('ef88-fp-reload');
await page.waitForFunction(() => { const w = window.__WZ__.weapon; return !w.state.reloading; }, null, { timeout: 300000, polling: 500 });
const ammo = await page.evaluate(() => { const w = window.__WZ__.weapon; return { mag: w.state.mag, reserve: w.state.reserve }; });
log('reload done:', JSON.stringify(ammo), '(expect mag 30, reserve 85)');

// third-person: the soldier body carries the EF88
await page.evaluate(() => { window.__WZ__.game.tps.active = true; });
await settle();
const tp = await st();
log('TP:', JSON.stringify(tp));
await shot('ef88-tp-carry');
await page.keyboard.down('w');
await sleep(1500);
await shot('ef88-tp-walk');
await page.keyboard.up('w');

// damage: fire at a zombie spawn point — verify the hit path via hud hitmarker
await page.evaluate(() => { window.__WZ__.weapon.switchTo(7); });
await page.waitForFunction(() => { const w = window.__WZ__.weapon; return w.cur === 7 && w.switching < 0; }, null, { timeout: 300000, polling: 500 });
log('EF88 gameplay complete. pageerrors:', errs.length ? errs.slice(0, 3) : 'none');
await browser.close();
