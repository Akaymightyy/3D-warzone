// Phase 1 visual evidence (1-fps-safe): time-sampled contact-sheet frames.
// Instead of exact-state windows (which a 1 fps frame loop skips over), each
// phase takes evenly spaced page.screenshot()s and records the REAL state at
// capture time in the filename. Side views of the camera-locked FP viewmodel
// are captured by offsetting the viewCamera (runtime debug only).
// Run: node scripts/probe_p1_sheets.mjs (dev server on :3000)
import pw from './lib/pw.mjs';
import fs from 'fs';

const dir = '/tmp/p1_frames';
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 480, height: 300 } })).newPage();
page.on('pageerror', (e) => console.log('[sheets] pageerror:', String(e).slice(0, 160)));
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics,
  null, { timeout: 240000, polling: 250 });
await page.evaluate(() => {
  window.__WZ__.game.hud.onQuality?.(2);          // lock MED (tier 1): casings/wisps on
  for (let i = 0; i < 7; i++) window.__WZ__.hud.menus.unlockGun(i);
});
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden')
  && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 250 });
console.log('[sheets] deployed');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const heal = () => page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  W.quality.setTier?.(1, true);
  g.dead = false;
  if (typeof g.health === 'number') g.health = g.maxHealth ?? 100;
});
const state = () => page.evaluate(() => {
  const w = window.__WZ__.weapon;
  return {
    name: w.def.name.replace(/[^A-Z0-9]+/gi, '-').toLowerCase(),
    reloading: !!w.state.reloading,
    rt: w.state.reloading ? +(w.state.reloadT / w.def.reloadTime).toFixed(2) : null,
    switching: w.switching >= 0 ? +w.switching.toFixed(2) : null,
    ads: +w.adsLerp.toFixed(2),
    inertia: +Math.abs(w._inertia.x).toFixed(3),
    casings: w.casings ? w.casings.active : 0,
    wisps: w.wisps ? w.wisps.items.filter((x) => x.life > 0).length : 0,
    marker: window.__WZ__.hud.hitmarkerEl.classList.contains('show')
  };
});
let seq = 0;
const shot = async (tag) => {
  const s = await state();
  const name = `${String(++seq).padStart(2, '0')}_${tag}_${s.name}${s.reloading ? `_rt${s.rt}` : ''}${s.switching !== null ? `_sw${s.switching}` : ''}_ads${s.ads}${s.casings ? `_cas${s.casings}` : ''}${s.wisps ? `_wisp${s.wisps}` : ''}${s.marker ? '_MARKER' : '_nomark'}${s.inertia > 0.004 ? `_lag${s.inertia}` : ''}`;
  try { await page.screenshot({ path: `${dir}/${name}.png` }); console.log('[sheets]', name); }
  catch (e) { console.log('[sheets] shot-fail', name, String(e).slice(0, 80)); }
};
const sideView = (on) => page.evaluate((on) => {
  const vc = window.__WZ__.weapon.viewCamera;
  if (on) { vc.position.set(0.5, 0.06, 0.28); vc.lookAt(0.08, -0.16, -0.7); }
  else { vc.position.set(0, 0, 0); vc.rotation.set(0, 0, 0); }
}, on);
/** fire-and-forget trigger + a burst of evenly spaced captures */
const burst = async (tag, n, gapMs) => { for (let i = 0; i < n; i++) { await shot(tag); await sleep(gapMs); } };
const waitSwitchDone = async () => {
  const t0 = Date.now();
  while (Date.now() - t0 < 90000) { if (await page.evaluate(() => window.__WZ__.weapon.switching < 0)) return true; await sleep(60); }
  return false;
};

/* ===== 1. reload hand movement: bolt rifle (tilt + bolt) then AKM (mag change) ===== */
await heal();
await page.evaluate(() => {
  const W = window.__WZ__, w = W.weapon;
  w.switchTo(5);                                   // park elsewhere first
});
await waitSwitchDone();
await page.evaluate(() => {
  const w = window.__WZ__.weapon;
  w.switchTo(0);                                   // bolt rifle
  w.state.mag = 0; w.state.reserve = 45;           // triggers the auto-reload after the draw
});
await waitSwitchDone();
await page.evaluate(() => { const w = window.__WZ__.weapon; if (!w.state.reloading) { w.state.mag = 0; w.reload(); } });
await burst('reload-bolt', 7, 1400);
await heal();
await page.evaluate(() => {
  const w = window.__WZ__.weapon;
  w.switchTo(1);                                   // AKM
  w.state.mag = 5; w.state.reserve = 60;
});
await waitSwitchDone();
await page.evaluate(() => { const w = window.__WZ__.weapon; w.state.mag = 5; w.reload(); });
await burst('reload-akm', 7, 1300);

/* ===== 2. draw / raise: RPG (heavy) and M9 (fast) ===== */
await heal();
await page.evaluate(() => { window.__WZ__.weapon.switchTo(3); });   // RPG
await burst('draw-rpg', 6, 1400);
await heal();
await page.evaluate(() => { window.__WZ__.weapon.switchTo(4); });   // M9
await burst('draw-m9', 5, 1100);

/* ===== 3. inertia during a flick (side view on for the viewmodel offset) ===== */
await heal();
await page.evaluate(() => { window.__WZ__.weapon.switchTo(1); });   // AKM
await waitSwitchDone();
await page.waitForTimeout(700);
await shot('inertia-rest');
await page.evaluate(() => { window.__WZ__.controls.yaw -= 0.5; });
await burst('inertia-flick', 4, 350);
await page.waitForTimeout(900);
await shot('inertia-recovered');

/* ===== 4. shell casing ejection (MP5 burst) ===== */
await heal();
await page.evaluate(() => {
  const w = window.__WZ__.weapon;
  w.switchTo(5);
  w.state.mag = 32; w.state.reserve = 96; w.state.reloading = false; w.cooldown = 0;
});
await waitSwitchDone();
await page.evaluate(() => { window.__WZ__.weapon.tryFire(); });
await burst('casing-mp5', 5, 420);

/* ===== 5. muzzle flash + smoke wisp + FOV punch (shotgun) ===== */
await heal();
await page.evaluate(() => {
  const w = window.__WZ__.weapon;
  w.switchTo(6);
  w.state.mag = 6; w.state.reserve = 24; w.state.reloading = false; w.cooldown = 0;
});
await waitSwitchDone();
await page.evaluate(() => { window.__WZ__.weapon.tryFire(); });
await burst('shotgun-fire', 6, 380);

/* ===== 5b. side view: reload hands + grip from the right ===== */
await heal();
await sideView(true);
await page.evaluate(() => {
  const w = window.__WZ__.weapon;
  w.switchTo(0);
  w.state.mag = 0; w.state.reserve = 45;
});
await waitSwitchDone();
await page.evaluate(() => { const w = window.__WZ__.weapon; if (!w.state.reloading) { w.state.mag = 0; w.reload(); } });
await burst('side-reload-bolt', 5, 1500);
await sideView(false);

/* ===== 6. different handling: M9 vs RPG mid-ADS ===== */
await heal();
await page.evaluate(() => {
  const w = window.__WZ__.weapon;
  w.switchTo(4);
  w.state.mag = 15; w.state.reserve = 60; w.state.reloading = false; w.cooldown = 0;
});
await waitSwitchDone();
await page.evaluate(() => { window.__WZ__.weapon.adsLerp = 0; window.__WZ__.weapon.setAds(true); });
await burst('ads-m9', 4, 500);
await page.evaluate(() => { window.__WZ__.weapon.setAds(false); });
await heal();
await page.evaluate(() => { window.__WZ__.weapon.switchTo(3); });
await waitSwitchDone();
await page.evaluate(() => { window.__WZ__.weapon.adsLerp = 0; window.__WZ__.weapon.setAds(true); });
await burst('ads-rpg', 4, 500);
await page.evaluate(() => { window.__WZ__.weapon.setAds(false); });

/* ===== 7. hit-marker truth: wall (none) then zombie (marker) ===== */
await heal();
await page.evaluate(() => {
  const W = window.__WZ__, w = W.weapon, g = W.game;
  for (const z of W.zombies?.zombies || []) z.active = false;
  w.switchTo(1);                                   // AKM, no scope overlay
  w.state.mag = 30; w.state.reserve = 90; w.state.reloading = false; w.cooldown = 0;
});
await waitSwitchDone();
await page.evaluate(() => { window.__WZ__.weapon.tryFire(); });
await burst('hitmarker-wall', 3, 250);
await heal();
await page.evaluate(() => {
  const W = window.__WZ__, w = W.weapon, g = W.game;
  W.controls.position.set(0, W.controls.groundY ?? 0, 20);
  g.playerPos.set(0, g.playerPos.y, 20);
  const z = W.zombies.zombies[0];
  z.active = true; z.stagger = 0;
  if (typeof z.state === 'number' && z.state === 3) z.state = 0;
  z.pos.set(0, 1.0, 15);
  W.controls.pitch = 0;
  W.controls.yaw = Math.atan2(0, 5);
  W.camera.position.set(0, (W.controls.groundY ?? 0) + 1.7, 20);
  W.camera.rotation.set(0, W.controls.yaw, 0, 'YXZ');
  W.camera.updateMatrixWorld(true);
  w.state.mag = 30; w.state.reserve = 90; w.state.reloading = false; w.switching = -1; w.cooldown = 0;
  w.tryFire();
});
await burst('hitmarker-zombie', 3, 250);

await browser.close();
const n = fs.readdirSync(dir).filter((f) => f.endsWith('.png')).length;
console.log(`[sheets] done: ${n} frames in ${dir}`);
process.exit(n >= 24 ? 0 : 1);
