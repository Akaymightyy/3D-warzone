// BREAKWATER map verification: boots the REAL game on ?zone=breakwater and
// asserts the map is loaded, walkable, collidable, climbable and shootable,
// then captures viewpoint screenshots for the zone card + report.
// SwiftShader renders at ~1-3 s/frame, so EVERY wait is driven by rendered
// FRAME COUNTS (requestAnimationFrame), never wall-clock sleeps.
// Run: node scripts/probe_breakwater.mjs   (dev server on :3000)
import pw from './lib/pw.mjs';

const MODE = (process.env.BW_MODE || 'checks');   // 'checks' | 'shots'
const SHOTS = '/home/z/my-project/download';
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const W_ = MODE === 'checks' ? 320 : 640, H_ = MODE === 'checks' ? 180 : 360;
const ctx = await browser.newContext({ viewport: { width: W_, height: H_ } });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(String(e).slice(0, 220)));
page.on('console', (m) => { if (m.type() === 'error' && !/firestore|gstatic|favicon|ERR_/i.test(m.text())) errs.push('console: ' + m.text().slice(0, 180)); });

// wait for N RENDERED frames (rAF-driven — works at any frame rate)
const frames = (n) => page.evaluate((n) => new Promise((res) => {
  let k = 0;
  const tick = () => { if (++k >= n) res(); else requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}), n);

await page.goto('http://localhost:3000/?zone=breakwater', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics,
  null, { timeout: 300000, polling: 500 });
await page.evaluate((mode) => {
  window.__WZ__.quality.setTier?.(mode === 'checks' ? 0 : 1, true);
  for (let i = 0; i < 7; i++) window.__WZ__.hud.menus.unlockGun(i);
}, MODE);
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden')
  && window.__WZ__.game.mode === 'walk', null, { timeout: 120000, polling: 500 });
await frames(20);
console.log('[bw] deployed on', await page.evaluate(() => window.__loadedZone));

const heal = () => page.evaluate(() => {
  const g = window.__WZ__.game;
  g.dead = false;
  if (typeof g.health === 'number') g.health = g.maxHealth ?? 100;
  for (const z of window.__WZ__.zombies?.zombies || []) if (Math.hypot(z.pos.x - g.playerPos.x, z.pos.z - g.playerPos.z) < 10) z.active = false;
});

// drop the player from above a known surface, let physics settle over frames
const tpDrop = (x, z, y) => page.evaluate(([x, z, y]) => {
  const W = window.__WZ__, g = W.game, c = W.controls;
  g.playerPos.set(x, y, z);
  c.groundY = y;             // controller foot height: makes the target surface a step candidate
  c.vy = 0;
  W.camera.position.set(x, y + 1.7, z);
  W.camera.updateMatrixWorld(true);
}, [x, z, y]);
const groundY = async () => { await frames(MODE === 'checks' ? 18 : 40); return page.evaluate(() => +(window.__WZ__.controls.groundY ?? 0).toFixed(2)); };
const playerAt = () => page.evaluate(() => { const p = window.__WZ__.game.playerPos; return [+(p.x.toFixed(2)), +(p.z.toFixed(2))]; });

// ---------- 1. world contents + scene sanity
await heal();
const world = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game;
  const zones = await import('/src/world/zones.js');
  const cfg = await import('/src/config.js');
  const dmArr = zones.computeDmSpawns ? zones.computeDmSpawns(() => g.obstacles, { min: 8, max: 14 }) : [];
  let shootable = 0, meshes = 0;
  W.scene.traverse((o) => { if (o.isMesh) { meshes++; if (o.userData.shootable) shootable++; } });
  return {
    zone: window.__loadedZone,
    zones: (zones.ZONES || []).map((z) => z.id),
    containers: (cfg.CONFIG?.containers || []).length,
    stairs: (cfg.CONFIG?.containerStairs || []).length,
    structures: (cfg.CONFIG?.structures || []).length,
    obstacles: (g.obstacles || []).length,
    shootables: (g.shootables || []).length,
    meshes,
    dmSpawns: dmArr.length,
    zombies: W.zombies?.zombies?.length ?? 0,
    hmmwvs: g.hmmwvs ? g.hmmwvs.vehicles.length : 0
  };
});
console.log('[bw] world:', JSON.stringify(world));

// ---------- 2. climbability — deterministic surfaces, drop from above
await heal();
const surf = {};
// drop from just above each surface: at SwiftShader frame rates a long
// fall tunnels through the registry step in one frame, so keep drops < 0.3 m
await tpDrop(0, -70, 0.25);         surf.yardLane = await groundY();            // 0
await tpDrop(43.5, -73.15, 2.84);   surf.quayColumnTop = await groundY();       // 2.59
await tpDrop(-3.85, 6, 5.43);       surf.quayStackTop = await groundY();        // 5.18 (exposed stack)
await tpDrop(7.2, -49.1, 5.43);     surf.pinwheelStackTop = await groundY();    // 5.18 (exposed stack)
await tpDrop(43.5, -92.05, 8.02);   surf.quayCapTop = await groundY();          // 7.77 (3-tier cap)
await tpDrop(54, -64, 5.65);        surf.quayWatchtowerDeck = await groundY();  // ~5.4
await tpDrop(-70, -64, 7.25);       surf.port01Roof = await groundY();          // ~7.0
await tpDrop(0, -89.45, 0.25);      surf.underBridge = await groundY();         // 0
console.log('[bw] surfaces:', JSON.stringify(surf));
const near = (v, t, tol) => Math.abs(v - t) <= tol;
const climbOk = near(surf.yardLane, 0, 0.35)
  && near(surf.quayColumnTop, 2.59, 0.45)
  && near(surf.quayStackTop, 5.18, 0.55)
  && near(surf.pinwheelStackTop, 5.18, 0.55)
  && near(surf.quayCapTop, 7.77, 0.6)
  && near(surf.quayWatchtowerDeck, 5.4, 0.7)
  && near(surf.port01Roof, 7.0, 0.8)
  && near(surf.underBridge, 0, 0.35);

// ---------- 3. collision — teleport INTO solid volumes, expect push-out
await heal();
const collide = await page.evaluate(async (framesArg) => {
  const W = window.__WZ__, g = W.game;
  const rafFrames = (n) => new Promise((res) => { let k = 0; const t = () => (++k >= n ? res() : requestAnimationFrame(t)); requestAnimationFrame(t); });
  const tests = [];
  const escape = (cond, name, tries = 10) => {
    // returns a promise: true if cond() became true within `tries` × 4 frames
    return (async () => {
      for (let i = 0; i < tries; i++) {
        await rafFrames(4);
        if (cond()) return true;
      }
      return false;
    })();
  };
  const foot = (y) => { W.controls.groundY = y; W.controls.vy = 0; };
  // plain container at (43.5, -73.15): rect x 42.1..44.9, z -76.35..-69.95
  foot(1); g.playerPos.set(43.5, 1, -73.15);
  tests.push((await escape(() => !(g.playerPos.x > 42.2 && g.playerPos.x < 44.8 && g.playerPos.z > -76.2 && g.playerPos.z < -70.1), 'c')) ? 'container:pushed' : 'container:STUCK');
  // PORT-01 west wall at x -83
  foot(1); g.playerPos.set(-82.95, 1, -64);
  tests.push((await escape(() => Math.abs(g.playerPos.x - -83) > 0.3)) ? 'hangarWall:pushed' : 'hangarWall:STUCK');
  // the map logic itself: isWalkable refuses the basin + ship footprint rect
  const nav = await import('/src/world/nav.js');
  tests.push(nav.isWalkable(50, -50) ? 'bounds:in-ok' : 'bounds:in-BROKEN');
  tests.push(!nav.isWalkable(59.4, -50) ? 'bounds:sea-blocked' : 'bounds:sea-OPEN');
  // ship hull footprint registered
  tests.push(g.obstacles.some((o) => o.rect && o.rect[0] === 64 && o.rect[2] === 86) ? 'shipRect:ok' : 'shipRect:MISSING');
  return tests;
});
console.log('[bw] collision:', collide.join(', '));

// ---------- 4. shooting — fire at the ship's hull (metal) from the quay
await heal();
const shot = await page.evaluate(async () => {
  const W = window.__WZ__, w = W.weapon, g = W.game;
  g.playerPos.set(56, 1, -40);
  W.controls.groundY = 1;
  W.controls.yaw = Math.atan2(-(74.5 - 56), -(-40 - -40));   // face the SEA GUARDIAN's hull (east)
  W.controls.pitch = 0.05;
  w.state.mag = 30; w.state.reserve = 90; w.state.reloading = false; w.switching = -1; w.cooldown = 0;
  w.tryFire();
  return { fired: w.state.mag === 29, noEnemyMarker: !W.hud.hitmarkerEl.classList.contains('show') };
});
await frames(6);
console.log('[bw] shot:', JSON.stringify(shot));

// ---------- 5. horde traversal — force-activate zombies, track over frames
let horde = { zombies: 0, activated: 0, moved: false, samples: [] };
if (MODE !== 'shots') { await heal();
horde = await page.evaluate(async () => {
  const W = window.__WZ__;
  const zs = W.zombies?.zombies || [];
  const pts = [[-24, -50], [24, -26], [0, -108]];
  let k = 0;
  for (const z of zs) {
    if (k >= pts.length) break;
    if (z.active && z.state !== 3) continue;
    z.active = true;
    z.pos.set(pts[k][0], 0, pts[k][1]);
    z.homeY = 0;
    z.state = 1;
    k++;
  }
  const tracked = zs.filter((z) => z.active && z.state !== 3).slice(0, 3);
  const p0 = tracked.map((z) => ({ x: z.pos.x, z: z.pos.z }));
  // sample displacement every 12 rendered frames, up to 10 samples
  let moved = false, samples = [];
  for (let s = 0; s < 10 && !moved; s++) {
    await new Promise((res) => { let kk = 0; const t = () => (++kk >= 12 ? res() : requestAnimationFrame(t)); requestAnimationFrame(t); });
    samples = tracked.map((z, i) => +Math.hypot(z.pos.x - p0[i].x, z.pos.z - p0[i].z).toFixed(1));
    moved = samples.some((d) => d > 1.6);
  }
  return { zombies: zs.length, activated: tracked.length, moved, samples };
});
console.log('[bw] horde:', JSON.stringify(horde)); }

if (MODE !== 'shots') {
// ---------- 6. render stats over a real stretch of frames
await heal();
const perf = await page.evaluate(async () => {
  const W = window.__WZ__;
  await new Promise((res) => { let k = 0; const t = () => (++k >= 30 ? res() : requestAnimationFrame(t)); requestAnimationFrame(t); });
  const i = W.renderer?.info?.render;
  return i ? { calls: i.calls, tris: i.triangles, geoms: W.renderer?.info?.memory?.geometries } : null;
});
console.log('[bw] render stats:', JSON.stringify(perf));
}

// ---------- 7. screenshots (real HUD, MED tier) — shots mode only
if (MODE === 'shots') {
const views = [
  ['v1_spawn_checkpoint', 0, 40, 1.2, 0, -30, 0.0],         // gate arch left, yard + cranes + ship ahead
  ['v2_quay_ship', 43.5, -73.15, 3.0, 74.5, -20, 0.06],     // from the quay column top: cranes + SEA GUARDIAN
  ['v3_yard_maze', 0, -70, 1.2, 0, -49, 0.0],               // lanes + bridges + pinwheel
  ['v4_warehouse', -58, -64, 1.2, -70, -64, 0.0],           // PORT-01 face + loading bay
  ['v5_helipad_sea', 44, -104, 1.8, 148, 92, 0.08]          // helipad + basin + breakwater
];
for (const [name, x, z, y, tx, tz, pitch] of views) {
  await heal();
  await tpDrop(x, z, y);
  await page.evaluate(([tx, tz, pitch]) => {
    const W = window.__WZ__, p = W.game.playerPos;
    W.controls.yaw = Math.atan2(-(tx - p.x), -(tz - p.z));   // the game's own aim convention
    W.controls.pitch = pitch;
  }, [tx, tz, pitch]);
  await frames(24);
  await page.screenshot({ path: `${SHOTS}/breakwater_${name}.jpg`, type: 'jpeg', quality: 85, timeout: 120000 });
  console.log('[bw] shot', name, 'player@', JSON.stringify(await playerAt()));
}
await frames(10);
await page.screenshot({ path: `${SHOTS}/breakwater_zonecard.jpg`, type: 'jpeg', quality: 90, timeout: 120000 });
}

if (MODE !== 'shots') console.log('[bw] verdicts:', JSON.stringify({
  zoneOk: world.zone === 'breakwater',
  registryOk: world.zones.includes('breakwater'),
  dmOk: world.dmSpawns >= 8,
  zombiesPooled: world.zombies > 0,
  hmmwvOk: world.hmmwvs >= 3,
  climbOk,
  collideOk: collide.every((t) => !t.includes('STUCK') && !t.includes('MISSING') && !t.includes('INTO_SEA')),
  shotOk: shot.fired && shot.noEnemyMarker,
  hordeMoves: !!horde.moved,
  pageErrors: errs.length
}));
if (errs.length) console.log('[bw] errors:', errs.slice(0, 5));
await browser.close();
process.exit(0);
