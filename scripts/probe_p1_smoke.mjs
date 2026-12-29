// Phase 1 functional smoke (T1–T8): drives the REAL game and asserts numeric
// outcomes. Headless SwiftShader runs at ~1 fps with clamped dt, so:
//  - every wait POLLS for a state transition (no fixed sleeps),
//  - T2/T4 timings are measured on the GAME CLOCK (w.elapsed), frame-rate independent,
//  - the player is healed between steps (an idle player dies to the horde).
// Run: node scripts/probe_p1_smoke.mjs (dev server on :3000)
import pw from './lib/pw.mjs';

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 320, height: 180 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
page.on('console', (m) => { if (m.type() === 'error' && !/firestore|gstatic|favicon|ERR_/i.test(m.text())) errs.push('console: ' + m.text().slice(0, 160)); });
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics,
  null, { timeout: 240000, polling: 250 });
await page.evaluate(() => {
  window.__WZ__.game.hud.onQuality?.(2);          // idx 2 = LOCK MED (tier 1): casings/wisps gates read this
  for (let i = 0; i < 7; i++) window.__WZ__.hud.menus.unlockGun(i);
});
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden')
  && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
console.log('[smoke] deployed');

const heal = () => page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  window.__WZ__.quality.setTier?.(1, true);   // keep the gates at MED even if something unlocks
  g.dead = false;
  if (typeof g.health === 'number') g.health = g.maxHealth ?? 100;
  for (const z of window.__WZ__.zombies?.zombies || []) if (Math.hypot(z.pos.x - g.playerPos.x, z.pos.z - g.playerPos.z) < 9) z.active = false;
});

// ---------- T2: draw timing on the GAME CLOCK (per-weapon drawTime)
await heal();
const draw = await page.evaluate(async () => {
  const W = window.__WZ__, w = W.weapon;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const gameDraw = async (idx) => {
    w.switchTo(idx);
    const e0 = w.elapsed;
    const t0 = performance.now();
    while (w.switching >= 0 && performance.now() - t0 < 75000) await sleep(40);
    return +(w.elapsed - e0).toFixed(2);
  };
  const times = {};
  await gameDraw(5);                              // park on the MP5
  times.m9 = await gameDraw(4);
  times.rpg = await gameDraw(3);
  times.bolt = await gameDraw(0);
  return { times, distinct: times.m9 < times.rpg - 0.2 && times.bolt > times.m9 };
});
console.log('[smoke] T2 draw times (game s):', JSON.stringify(draw));

// ---------- T4: ADS speed on the GAME CLOCK (M9 fast, RPG slow)
await heal();
const ads = await page.evaluate(async () => {
  const W = window.__WZ__, w = W.weapon;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = {};
  w.setAds(false);
  for (const [idx, key] of [[4, 'm9'], [3, 'rpg']]) {
    w.switchTo(idx);
    const t0 = performance.now();
    while (w.switching >= 0 && performance.now() - t0 < 75000) await sleep(40);
    // best-of-3: frame scheduling at ~1 fps makes a single trial noisy; the
    // MINIMUM across trials approaches the true exponential time constant
    let best = Infinity;
    for (let trial = 0; trial < 3; trial++) {
      w.setAds(false);
      await sleep(250);
      w.adsLerp = 0;                   // deterministic start
      w.setAds(true);
      const e0 = w.elapsed;
      const tb = performance.now();    // each trial gets its OWN deadline
      while (w.adsLerp < 0.8 && performance.now() - tb < 30000) await sleep(30);
      best = Math.min(best, w.elapsed - e0);
    }
    out[key + '_gameTimeToAds80'] = +best.toFixed(3);
    w.setAds(false);
    await sleep(300);
  }
  out.m9FasterThanRpg = out.m9_gameTimeToAds80 > 0 && out.rpg_gameTimeToAds80 > 0
    && out.m9_gameTimeToAds80 < out.rpg_gameTimeToAds80 * 0.7;
  return out;
});
console.log('[smoke] T4 ADS speeds (game s):', JSON.stringify(ads));

// ---------- T5: casings pool + ejection + ground settle (tier 1 = casings on)
await heal();
const casings = await page.evaluate(async () => {
  const W = window.__WZ__, w = W.weapon;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  w.switchTo(5);                              // MP5 (auto, brass)
  const t0 = performance.now();
  while (w.switching >= 0 && performance.now() - t0 < 75000) await sleep(40);
  const pre = { def: w.def.name, casing: w.def.casing, qc: w.quality.current };
  w.state.mag = 32; w.state.reserve = 96; w.state.reloading = false; w.cooldown = 0;
  w.tryFire();
  await sleep(200);
  const pool = w.casings;
  const visible = pool ? pool.items.filter((i) => i.m.visible).length : -1;
  await sleep(2500);                          // casings land, bounce, shrink out
  const settled = pool ? pool.items.filter((i) => i.m.visible).length : -1;
  return { pre, magAfter: w.state.mag, poolCreated: !!pool, visibleAfterShot: visible, stillVisibleAfterSettle: settled, poolSize: pool ? pool.items.length : 0, pooled: pool && pool.items.length === 16 };
});
console.log('[smoke] T5 casings:', JSON.stringify(casings));

// ---------- T8: wall shot must NOT show a hit marker
await heal();
const wall = await page.evaluate(async () => {
  const W = window.__WZ__, w = W.weapon;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const z of W.zombies?.zombies || []) z.active = false;
  w.state.mag = 30; w.state.reserve = 90; w.state.reloading = false; w.switching = -1; w.cooldown = 0;
  const el = W.hud.hitmarkerEl;
  w.tryFire();                                 // whatever the aim hits: NOT an enemy
  await sleep(150);
  return { markerOnWallShot: el.classList.contains('show') };
});
console.log('[smoke] T8 wall shot:', JSON.stringify(wall));

// ---------- T8b: enemy hit MUST show the hit marker
await heal();
const enemy = await page.evaluate(async () => {
  const W = window.__WZ__, w = W.weapon, g = W.game;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const zs = W.zombies.zombies;
  let aimed = false;
  if (zs.length) {
    // open street (Main Ave, z=20): no walls between player and target
    W.controls.position.set(0, W.controls.groundY ?? 0, 20);
    g.playerPos.set(0, g.playerPos.y, 20);
    const z = zs[0];                           // revive/force a pool zombie
    z.active = true;
    z.stagger = 0;
    if (typeof z.state === 'number' && z.state === 3) z.state = 0;
    z.pos.set(0, 1.0, 15);                     // chest height: footY = 0
    W.controls.pitch = 0;                      // level aim: head ~1.58 m, eye ~1.7 m
    W.controls.yaw = Math.atan2(-(z.pos.x - 0), -(z.pos.z - 20));
    // the camera transform is one frame stale after a teleport: sync it so the
    // hitscan origin/direction match the intended aim (main loop keeps it there)
    W.camera.position.set(0, (W.controls.groundY ?? 0) + 1.7, 20);
    W.camera.rotation.set(0, W.controls.yaw, 0, 'YXZ');
    W.camera.updateMatrixWorld(true);
    w.state.mag = 30; w.state.reserve = 90; w.state.reloading = false; w.switching = -1; w.cooldown = 0;
    w.tryFire();
    await sleep(150);
    aimed = true;
  }
  return { aimedAtZombie: aimed, markerOnEnemyShot: W.hud.hitmarkerEl.classList.contains('show') };
});
console.log('[smoke] T8 enemy shot:', JSON.stringify(enemy));

// ---------- T1: reload hands actually move (right-hand wrist travels)
await heal();
const reloadHands = await page.evaluate(async () => {
  const W = window.__WZ__, w = W.weapon;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  w.switchTo(0);                              // bolt rifle
  const t0 = performance.now();
  while (w.switching >= 0 && performance.now() - t0 < 75000) await sleep(40);
  const armsOk = !!(w.arms && w.arms.right && w.arms.right.hand);
  if (!armsOk) return { armsOk };
  w.state.mag = 0; w.state.reserve = 45;
  w.reload();
  const wr = w.arms.right.hand.position;      // animated hand BONE offset (gun space)
  const samples = [];
  while (w.state.reloading && samples.length < 600) {
    await sleep(50);
    samples.push([+wr.x.toFixed(3), +wr.y.toFixed(3), +wr.z.toFixed(3)]);
  }
  let travel = 0;
  for (let i = 1; i < samples.length; i++) {
    travel += Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1], samples[i][2] - samples[i - 1][2]);
  }
  return { armsOk, samples: samples.length, handTravel: +travel.toFixed(3), moved: travel > 0.08, mag: w.state.mag, magSize: w.def.magSize };
});
console.log('[smoke] T1 reload hands:', JSON.stringify(reloadHands));

// ---------- T7: FOV punch on heavy weapons
await heal();
const punch = await page.evaluate(async () => {
  const W = window.__WZ__, w = W.weapon;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  w.switchTo(0);                              // bolt = heavy
  const t0 = performance.now();
  while (w.switching >= 0 && performance.now() - t0 < 75000) await sleep(40);
  const fov0 = W.camera.fov;
  w.state.mag = 5; w.state.reserve = 45; w.state.reloading = false; w.switching = -1; w.cooldown = 0;
  w.tryFire();
  const tp = performance.now();
  let seen = 0;
  while (performance.now() - tp < 4000) { await sleep(60); seen = Math.max(seen, fov0 - W.camera.fov); }
  const out = { punchArmed: w._punchAmp, fovDropped: seen > 0.05, peakDrop: +seen.toFixed(3) };
  w._punchT = 0;
  return out;
});
console.log('[smoke] T7 punch:', JSON.stringify(punch));

// ---------- T3: inertia — gun offset responds to a yaw flick, then settles
await heal();
const inertia = await page.evaluate(async () => {
  const W = window.__WZ__, w = W.weapon;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const z of W.zombies?.zombies || []) z.active = false;   // bites kick the camera -> drive the spring
  // wait for a REAL settle: camera deltas near zero AND spring quiet for 6 straight polls
  const sum = () => Math.abs(w._inertia.x) + Math.abs(w._inertia.y) + Math.abs(w._inertia.vx) + Math.abs(w._inertia.vy);
  let lastYaw = W.controls.yaw, lastPitch = W.controls.pitch, stable = 0;
  const ts = performance.now();
  while (stable < 6 && performance.now() - ts < 20000) {
    await sleep(80);
    const camD = Math.abs(W.controls.yaw - lastYaw) + Math.abs(W.controls.pitch - lastPitch);
    lastYaw = W.controls.yaw; lastPitch = W.controls.pitch;
    if (camD < 1e-5 && sum() < 3e-3) stable++; else stable = 0;
  }
  await sleep(400);
  const idleOff = sum();
  const yaw0 = W.controls.yaw;
  W.controls.yaw = yaw0 - 0.5;                 // one big flick right
  const t0 = performance.now();
  let peak = 0;
  while (performance.now() - t0 < 2000) { await sleep(40); peak = Math.max(peak, Math.abs(w._inertia.x)); }
  let stable2 = 0;
  let ly = W.controls.yaw, lp = W.controls.pitch;
  const te = performance.now();
  while (stable2 < 6 && performance.now() - te < 20000) {
    await sleep(80);
    const camD = Math.abs(W.controls.yaw - ly) + Math.abs(W.controls.pitch - lp);
    ly = W.controls.yaw; lp = W.controls.pitch;
    if (camD < 1e-5 && sum() < 3e-3) stable2++; else stable2 = 0;
  }
  await sleep(400);
  const settled = sum();
  return { idleOffset: +idleOff.toFixed(4), peakAfterFlick: +peak.toFixed(4), settled: +settled.toFixed(4), works: peak > 0.01 && settled < Math.max(8e-3, peak * 0.35),   // 1 fps sampling catches the decay mid-phase
    // idle: the spring must DECAY once the camera is still (settled <= idle);
    // at 1 fps the pre-flick sample can catch a mid-decay transient, so compare
    noIdleDrift: idleOff < 0.01 && settled <= idleOff + 3e-3 };
});
console.log('[smoke] T3 inertia:', JSON.stringify(inertia));

console.log('[smoke] page errors:', errs.length ? errs.slice(0, 5) : 'none');
await browser.close();
const bad = errs.length > 0
  || !draw.distinct
  || !ads.m9FasterThanRpg
  || !casings.pooled || casings.visibleAfterShot <= 0 || casings.stillVisibleAfterSettle > 4
  || wall.markerOnWallShot
  || (enemy.aimedAtZombie && !enemy.markerOnEnemyShot)
  || !(reloadHands.armsOk && reloadHands.moved)
  || !punch.fovDropped
  || !inertia.works || !inertia.noIdleDrift;
console.log(bad ? '[smoke] RESULT: FAIL' : '[smoke] RESULT: ALL PASS');
process.exit(bad ? 1 : 0);
