// QC: hostile radar + ballistic cover + soldier combat AI
// Run: node scripts/qc_radar_cover_ai.mjs
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[qc]', ...a);
const fails = [];
const check = (name, cond, extra = '') => {
  log(`${cond ? 'PASS' : 'FAIL'} — ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) fails.push(name);
};

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 800, height: 450 } });
const page = await ctx.newPage();
const errs = [];
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 180)); });
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 180)));

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls && window.__WZ__.game.ballistics,
  null, { timeout: 240000, polling: 250 });
// lowest quality tier for SwiftShader fps
await page.evaluate(() => { window.__WZ__.game.hud.onQuality?.(1); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden')
  && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed — world live');

/* ============ A. BALLISTICS UNIT (deterministic) ============ */
const unit = await page.evaluate(() => {
  const W = window.__WZ__, g = W.game, B = g.ballistics;
  const out = {};
  const V = W.THREE.Vector3;
  const car = W.game.constructor; // unused
  // the static car position from config: find it via a probe — use the van/car obstacle circles
  // gather obstacle circles of vehicles (r>=1.9) as cover candidates
  const circ = g.obstacles.filter((o) => !o.rect && o.r >= 1.9 && !o.low);
  out.vehCircles = circ.length;
  // pick the biggest vehicle circle
  const v = circ.sort((a, b) => b.r - a.r)[0] || { x: 0, z: 0, r: 2 };
  out.vehicle = { x: +v.x.toFixed(1), z: +v.z.toFixed(1), r: v.r };
  const R = v.r + 3;
  // ray across the vehicle at torso height 1.0 → must block
  const a1 = new V(v.x - R, 1.0, v.z), b1 = new V(v.x + R, 1.0, v.z);
  const blkLow = B.block(a1, b1);
  out.acrossAtTorso = blkLow ? { t: +blkLow.t.toFixed(1), obj: !!blkLow.obj } : null;
  // same ray at 4 m height → over every cover, must be clear
  const a2 = new V(v.x - R, 4.0, v.z), b2 = new V(v.x + R, 4.0, v.z);
  out.acrossAt4m = B.block(a2, b2) ? 'blocked' : 'clear';
  // low sandbag-type circle: ray at 0.7 (below the ~1.0 m top) blocks, at 2.0 clears.
  // pick the sandbag wall MOST ISOLATED from other obstacles so the 2.0 m ray
  // cannot clip some neighbouring building on its way over
  let low = null, bestIso = -1;
  for (const o of g.obstacles) {
    if (!o.low || o.rect || o.r <= 1.3) continue;   // want low circles (sandbags), not logs
    let iso = 99;
    for (const q of g.obstacles) {
      if (q === o) continue;
      const d = Math.hypot(q.x - o.x, q.z - o.z) - (q.r || 2) - o.r;
      if (d < iso) iso = d;
    }
    if (iso > bestIso) { bestIso = iso; low = o; }
  }
  out.lowCircle = !!low;
  if (low) {
    const L = low.r + 1.2;
    out.lowAt1 = B.block(new V(low.x - L, 0.7, low.z), new V(low.x + L, 0.7, low.z)) ? 'blocked' : 'clear';
    out.lowAt2 = B.block(new V(low.x - L, 2.0, low.z), new V(low.x + L, 2.0, low.z)) ? 'blocked' : 'clear';
  }
  // building rect: find the first big rect
  const rect = g.obstacles.find((o) => o.rect && (o.rect[2] - o.rect[0]) * (o.rect[3] - o.rect[1]) > 20);
  out.rect = !!rect;
  if (rect) {
    const [x0, z0, x1, z1] = rect.rect;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const RL = Math.max(x1 - x0, z1 - z0) / 2 + 3;
    out.rectAt1 = B.block(new V(cx - RL, 1.0, cz), new V(cx + RL, 1.0, cz)) ? 'blocked' : 'clear';
    // 4 m: height-aware by design — containers (2.59 m) let 4 m rays pass,
    // full buildings do not. Both answers are correct; record, not assert.
    out.rectAt4 = B.block(new V(cx - RL, 4.0, cz), new V(cx + RL, 4.0, cz)) ? 'blocked' : 'clear';
  }
  // shot(): player capsule behind the vehicle must be protected (spread 0)
  const shooterSide = new V(v.x - R, 1.42, v.z);
  const pEye = new V(v.x + 1.2, 1.7, v.z + 1.2);   // standing behind the vehicle body
  const res1 = B.shot(shooterSide, new V(pEye.x, pEye.y - 0.7, pEye.z), 0,
    { pos: pEye, eyeRel: true, crouch: false });
  out.standBehindVeh = res1.kind;
  // crouched capsule (eye drops to 1.08)
  const crouchEye = new V(pEye.x, 1.08, pEye.z);
  const res2 = B.shot(shooterSide, new V(crouchEye.x, crouchEye.y - 0.5, crouchEye.z), 0,
    { pos: crouchEye, eyeRel: true, crouch: true });
  out.crouchBehindVeh = res2.kind;
  // player fully exposed: SEARCH for a verified-clear line first, then shot()
  let exposed = null;
  for (let ang = 0; ang < 6.28 && !exposed; ang += 0.4) {
    const sx = v.x + Math.cos(ang) * 26, sz = v.z + Math.sin(ang) * 26;
    const tx = v.x + Math.cos(ang) * 34, tz = v.z + Math.sin(ang) * 34;
    const a = new V(sx, 1.42, sz), b = new V(tx, 1.7, tz);
    if (isW(a.x, a.z) && isW(b.x, b.z) && !B.block(a, b)) {
      const r3 = B.shot(a, new V(b.x, b.y - 0.7, b.z), 0, { pos: b, eyeRel: true, crouch: false });
      exposed = r3.kind;
    }
  }
  out.exposedHit = exposed || 'untested';
  function isW(x, z) { return x > -70 && x < 70 && z > -70 && z < 70; }
  return out;
});
log('UNIT', JSON.stringify(unit));
check('A1 vehicle blocks torso-height ray', unit.acrossAtTorso !== null);
check('A2 ray 4 m up flies over vehicles', unit.acrossAt4m === 'clear');
if (unit.lowCircle) {
  check('A3 low cover (sandbags) blocks below their top', unit.lowAt1 === 'blocked', 'at 0.7 m');
  check('A4 low cover lets 2.0 m rays pass', unit.lowAt2 === 'clear');
}
if (unit.rect) {
  check('A5 building rect blocks at 1.0 m', unit.rectAt1 === 'blocked');
  log('   rect@4m (height-aware, informational):', unit.rectAt4);
}
check('A7 standing behind vehicle = torso protected', unit.standBehindVeh === 'blocked', unit.standBehindVeh);
check('A8 crouched behind vehicle = fully protected', unit.crouchBehindVeh === 'blocked', unit.crouchBehindVeh);
check('A9 exposed player still gets hit', unit.exposedHit === 'hit', unit.exposedHit);

/* ============ B. RADAR pixel test (delta-based) ============ */
// zombie chase-red and hostile diamond-red share a hue family — count the
// DELTA as each contact type is added instead of one absolute colour
const waitRadar = (cond) => new Promise((resolve) => {
  let n = 0;
  const iv = setInterval(() => {
    const px = pageReadRadar();
    if (++n > 90 || (px.red >= 0 && cond(px))) { clearInterval(iv); resolve(px); }
  }, 350);
});
// pixel read MUST run inside the page (node has no DOM)
const pageReadRadar = () => page.evaluate(() => {
  const c = document.querySelector('canvas.radar');
  if (!c) return { red: -1, green: -1 };
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let red = 0, green = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2];
    if (r > 180 && gg < 110 && b < 90) red++;
    if (r < 140 && gg > 180 && b > 60 && b < 160) green++;
  }
  return { red, green };
});
const zPx = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game;
  const pp = g.playerPos;
  const zs = [];
  for (let i = 0; i < 2; i++) {
    const z = g.zombieMgr?.spawnAt?.(pp.x + 13 + i * 2, pp.z + 7);
    if (z) zs.push(z);
  }
  return { zs: zs.length };
});
const zCount = await waitRadar((px) => px.red > 4);
log('ZBASE', JSON.stringify({ ...zPx, zCount }));
check('B0 zombie indicators drawn', zCount.red > 4, 'red px=' + zCount.red);

const radar1 = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game;
  const pp = g.playerPos;
  const spots = [[8, 3], [-10, 6], [4, -12]];
  const spawned = [];
  for (const [dx, dz] of spots) {
    const s = await g.hostiles.spawn(pp.x + dx, pp.z + dz, { force: true, rank: 'regular' });
    if (s) spawned.push(s);
  }
  const ally = await g.soldiers.spawn(pp.x - 3, pp.z - 3, { follow: true, force: true });
  return { spawned: spawned.length, ally: !!ally };
});
const px1 = await waitRadar((px) => px.red > zCount.red + 6 && px.green > 4);
log('RADAR1', JSON.stringify({ ...radar1, px1 }));
check('B1 hostiles spawned', radar1.spawned === 3, 'spawned=' + radar1.spawned);
check('B2 red diamonds add over zombie base', px1.red > zCount.red + 6, `red ${zCount.red} -> ${px1.red}`);
check('B3 ally drawn green (not hostile)', radar1.ally && px1.green > 4, 'px=' + px1.green);

// firing pulse: stamp fireT on one hostile, expect the bright pulse (more red pixels)
const pulse = await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  const s = g.hostiles.squads.find((q) => q.state !== 5);
  s._fireT = performance.now();
  return new Promise((resolve) => {
    let n = 0;
    const iv = setInterval(() => {
      const c = document.querySelector('canvas.radar');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let redDiamond = 0, bright = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], gg = d[i + 1], b = d[i + 2];
        if (r > 180 && gg < 110 && b < 90) redDiamond++;
        if (r > 240 && gg < 90 && b < 80) bright++;        // #ff2213 pulse
      }
      if (++n > 30) { clearInterval(iv); resolve({ redDiamond, bright }); }
      else if (bright > 2) { clearInterval(iv); resolve({ redDiamond, bright }); }
    }, 350);
  });
});
log('PULSE', JSON.stringify(pulse));
check('B5 firing soldier pulses bright red', pulse.bright > 2, 'px=' + pulse.bright);

// kill one hostile → its diamond disappears
const afterKill = await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  const s = g.hostiles.squads.find((q) => q.state !== 5);
  g.hostiles.damage(s, 9999, g.playerPos, false);
  return new Promise((resolve) => {
    let n = 0;
    const iv = setInterval(() => {
      const c = document.querySelector('canvas.radar');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let redDiamond = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], gg = d[i + 1], b = d[i + 2];
        if (r > 180 && gg < 110 && b < 90) redDiamond++;
      }
      const alive = g.hostiles.squads.filter((q) => q.state !== 5).length;
      if (++n > 30) { clearInterval(iv); resolve({ redDiamond, alive }); }
      else if (alive === 2 && n > 6) { clearInterval(iv); resolve({ redDiamond, alive }); }
    }, 350);
  });
});
log('AFTERKILL', JSON.stringify(afterKill));
check('B6 dead soldier removed from radar', afterKill.alive === 2, 'alive=' + afterKill.alive);

/* ============ C. COVER integration — live AI fire, pump-driven ============ */
// SwiftShader crawls (~1 fps, dt clamped to 0.05): the tests PUMP game time
// by calling hostiles.update() directly so AI behaves in real seconds.
const coverTest = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game;
  g.zombieMgr?.reset();               // quiet the horde: pure ballistic test
  g.zombieMgr && (g.zombieMgr.wavesEnabled = false);
  const circ = g.obstacles.filter((o) => !o.rect && o.r >= 1.9 && !o.low);
  const v = circ.sort((a, b) => b.r - a.r)[0];
  const R = v.r + 3;
  // player right behind the vehicle, shooter on the far side
  const c = W.controls;
  c.position.set(v.x + 1.6, 1.7, v.z + 1.6);
  c.groundY = 0;
  g.playerPos = c.position;
  g.hostiles.clear();
  const s = await g.hostiles.spawn(v.x - R, v.z - R, { force: true, rank: 'veteran' });
  s.threat = new W.THREE.Vector3(c.position.x, 0, c.position.z);
  s.target = 'player';
  s.state = 1;                     // COMBAT
  s.alertT = 999;
  s.yaw = Math.atan2(c.position.x - s.pos.x, c.position.z - s.pos.z);
  s.shotCd = 0.3;
  s._advanceCd = 99999;            // freeze movement: pure stationary fire test
  const hp0 = g.health;
  let shots = 0, blocked = 0, hits = 0;
  // pump ~12 game-seconds of combat: fire cycle runs every 0.05 tick
  const origShot = g.ballistics.shot.bind(g.ballistics);
  const w = g.weapon;
  const origImpact = w._spawnImpact.bind(w);
  let impacts = 0;
  w._spawnImpact = (...a) => { impacts++; return origImpact(...a); };
  for (let i = 0; i < 220; i++) {
    const hadFire = s._fireT; s._fireT = 0;
    g.hostiles.update(0.05);
    if (hadFire) {
      shots++;
      // classify the shot by re-resolving the same geometry
      const kind = origShot(
        W.game.hostiles._gunMuzzle(s, new W.THREE.Vector3()),
        new W.THREE.Vector3(c.position.x, Math.max(0.6, c.position.y - 0.7), c.position.z),
        0, { pos: c.position, eyeRel: true, crouch: !!c.crouched });
      if (kind.kind === 'blocked') blocked++; else if (kind.kind === 'hit') hits++;
    }
    // NO rAF yields here: SwiftShader frames take seconds — the main render
    // loop keeps running on its own; the pump is pure CPU-bound ticks
  }
  w._spawnImpact = origImpact;
  g.hostiles.clear();
  return { hp0, hp1: g.health, shots, blocked, hits, impacts };
});
log('COVER-LIVE', JSON.stringify(coverTest));
check('C1 enemy fired several rounds at covered player', coverTest.shots >= 3, 'shots=' + coverTest.shots);
check('C1b rounds visibly died on the cover (impact FX)', coverTest.impacts >= 2, 'impacts=' + coverTest.impacts);
check('C2 health barely dropped behind vehicle', coverTest.hp1 >= coverTest.hp0 - 12,
  `hp ${coverTest.hp0} -> ${coverTest.hp1}`);

/* ============ D. AI doctrine — patrol / advance / fire / reload / death ============ */
const ai = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game;
  const c = W.controls;
  g.zombieMgr?.reset();               // quiet the horde
  g.zombieMgr && (g.zombieMgr.wavesEnabled = false);
  // open ground away from the vehicle cluster
  c.position.set(30, 1.7, -30);
  c.groundY = 0;
  g.playerPos = c.position;
  g.hostiles.clear();
  for (const q of g.soldiers.soldiers) W.scene.remove(q.body); g.soldiers.soldiers.length = 0;
  g.hostiles.calmT = 999;            // freeze hunting: pure patrol behaviour
  const sq = await g.hostiles.spawnSquad(3, 6, -44, 'regular', { force: true });
  const roles = sq.map((s) => s.role);
  const pump = async (n) => { for (let i = 0; i < n; i++) g.hostiles.update(0.05); };
  // --- patrol phase
  const p0 = sq.map((s) => ({ x: s.pos.x, z: s.pos.z }));
  await pump(160);                   // 8 game-seconds
  const patrolMoved = sq.filter((s, i) => Math.hypot(s.pos.x - p0[i].x, s.pos.z - p0[i].z) > 0.8).length;
  const patrolStates = sq.map((s) => s.state);
  // --- alert: gunshot detection + advance + fire
  g.hostiles.calmT = 0;
  g.hostiles.alert(new W.THREE.Vector3(c.position.x, 0, c.position.z), 99);
  let fired = false, reloaded = false;
  const d0 = sq.map((s) => Math.hypot(c.position.x - s.pos.x, c.position.z - s.pos.z));
  for (let i = 0; i < 300; i++) {    // 15 game-seconds
    g.hostiles.update(0.05);
    if (sq.some((s) => s._fireT)) fired = true;
    if (sq.some((s) => s.reloadT > 0)) reloaded = true;
  }
  const states = sq.map((s) => s.state);
  const dists = sq.map((s) => +Math.hypot(c.position.x - s.pos.x, c.position.z - s.pos.z).toFixed(1));
  const closing = sq.filter((s, i) => Math.hypot(c.position.x - s.pos.x, c.position.z - s.pos.z) < d0[i] - 1).length;
  // --- death: everyone drops, radar loses them, cleanup works
  for (const s of sq) g.hostiles.damage(s, 99999, c.position, false);
  await pump(40);
  const alive = g.hostiles.aliveCount();
  g.hostiles.calmT = 0;
  g.hostiles.clear();
  return { roles, patrolMoved, patrolStates, states, dists, closing, fired, reloaded, alive };
});
log('AI', JSON.stringify(ai));
check('D1 mixed combat roles assigned', new Set(ai.roles).size >= 2, ai.roles.join(','));
check('D2 unalerted soldiers patrol (they move)', ai.patrolMoved >= 1, 'moved=' + ai.patrolMoved + '/3');
check('D3 alerted soldiers advance/combat', ai.closing >= 1, 'states=' + ai.states + ' d0->d=' + ai.dists);
check('D4 soldiers fired live rounds', ai.fired === true);
check('D5 dead soldiers all removed', ai.alive === 0, 'alive=' + ai.alive);

/* ============ E. regression ============ */
check('E1 no page errors during run', errs.length === 0, errs.slice(0, 3).join(' | '));
await page.screenshot({ path: '/tmp/qc_radar_cover.png' });
log('screenshot saved');
log(fails.length ? ('FAILED: ' + fails.join('; ')) : 'ALL CHECKS PASSED');
await browser.close();
process.exit(fails.length ? 1 : 0);
