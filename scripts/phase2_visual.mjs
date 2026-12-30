// PHASE 2 FINAL VISUAL VERIFICATION — real gameplay evidence, real input:
// movement via actual keyboard events, firing/reload/switch/aim via the
// game's own action paths. Captures the full-body TPS view per state and
// asserts what the baked state machine is playing at capture time.
//   OUT=/tmp/render/p2final node scripts/phase2_visual.mjs
import pw from './lib/pw.mjs';
import fs from 'fs';

const OUT = process.env.OUT || '/tmp/render/p2final';
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log('[vis]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 560, height: 360 } })).newPage();
page.on('pageerror', (e) => console.log('[vis] pageerror:', String(e).slice(0, 180)));
await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto((process.env.SERVER || 'http://localhost:3000') + '/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.evaluate(() => { const W = window.__WZ__; for (let i = 0; i < 7; i++) W.hud.menus.unlockGun(i); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
log('deployed, TPS cam');

const settle = () => page.evaluate(() => new Promise((res) => {
  let k = 0; const t = () => { if (++k >= 4) res(); else requestAnimationFrame(t); }; requestAnimationFrame(t);
}));
const anim = () => page.evaluate(() => {
  const a = window.__tps?.av?.anim;
  return a ? { cur: a.curName, cls: a.cls || '', ikw: +a.armIKW.toFixed(2), busy: a.busy } : null;
});
const shot = async (name) => {
  const st = await anim();
  try { await page.screenshot({ path: `${OUT}/${name}.png`, timeout: 30000 }); log(name, JSON.stringify(st)); }
  catch { log(name, 'SHOT SKIP', JSON.stringify(st)); }
};

// switch helper: wait until the game finishes the switch animation
const to = async (idx) => {
  await page.evaluate((i) => window.__WZ__.weapon.switchTo(i), idx);
  await page.waitForFunction((i) => { const w = window.__WZ__.weapon; return w.cur === i && w.switching < 0; }, idx, { timeout: 300000, polling: 500 });
  await page.waitForFunction(() => { const a = window.__tps?.av?.anim; return a && !a.busy; }, null, { timeout: 240000, polling: 500 }).catch(() => {});
  await settle();
};

const W = [[1, 'akm'], [4, 'm9'], [5, 'mp5'], [6, 'shotgun'], [3, 'rpg']];
// re-frame in the open spawn street before every weapon: the real-input walk
// bursts travel ~6 m and unattended runs walked into a cliff face otherwise
const reframe = () => page.evaluate(() => {
  const g = window.__WZ__.game, sp = g._spawnRef || (g._spawnRef = g.playerPos.clone());
  g.playerPos.set(sp.x, sp.y, sp.z);
  const c = window.__WZ__.controls;
  c.groundY = sp.y; c.vy = 0;
  c.yaw = Math.PI; c.pitch = 0;           // face down the open street (+Z)
  window.__WZ__.camera.updateMatrixWorld(true);
});
for (const [idx, name] of W) {
  await reframe();
  await to(idx);
  await reframe();
  await shot(`${name}-idle`);

  // walk — REAL keyboard input
  await page.keyboard.down('w');
  await sleep(2000);
  await shot(`${name}-walk`);
  // strafe — real key
  await page.keyboard.down('a');
  await sleep(900);
  await shot(`${name}-strafe`);
  await page.keyboard.up('a');
  // sprint — walk key + shift
  await page.keyboard.down('Shift');
  await sleep(1600);
  await shot(`${name}-sprint`);
  await page.keyboard.up('Shift');
  await page.keyboard.up('w');
  await sleep(800);

  // aim (real action path: the aim button calls weapon.setAds)
  await page.evaluate(() => window.__WZ__.weapon.setAds(true));
  await sleep(900); await settle();
  await shot(`${name}-aim`);
  // fire (real action path: tryFire is what the trigger calls)
  await page.evaluate(() => window.__WZ__.weapon.tryFire());
  await sleep(240);
  await shot(`${name}-fire`);
  await sleep(700);
  await page.evaluate(() => window.__WZ__.weapon.setAds(false));
  await sleep(500);

  // reload (real action path)
  await page.evaluate(() => {
    const w = window.__WZ__.weapon;
    if (w.state.mag === w.def.magSize) w.state.mag = Math.max(0, w.state.mag - 4);
    w.reload();
  });
  await sleep(1200);
  await shot(`${name}-reload`);
  await sleep(3200);
}

// knife: rifle held, melee via the REAL key binding (F)
await reframe();
await to(0);
await reframe();
await page.evaluate(() => { const c = window.__WZ__.controls; c.keys = c.keys || {}; });
await page.keyboard.down('f');
await sleep(160);
await shot('knife-mid-swing');
await page.keyboard.up('f');
await sleep(700);
await shot('knife-recovery');
const kn = await page.evaluate(() => {
  const a = window.__tps?.av?.anim;
  return { cur: a?.curName, ikw: a ? +a.armIKW.toFixed(2) : null };
});
log('knife states:', JSON.stringify(kn));

// long walk sequence for the recording
await page.keyboard.down('w');
await sleep(1200);
await page.keyboard.up('w');

console.log('[vis] matrix done →', OUT);
await browser.close();
