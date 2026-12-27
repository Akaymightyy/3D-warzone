// QC: PLAYER-side bullet cover parity (Phase 1) — player bullets, rockets and
// the DM wall-cap must respect the same blockers as AI fire, and every
// drivable must be a solid world collider for walkers.
// Run: node scripts/qc_player_cover.mjs   (needs the dev server on :3000)
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[qc-player]', ...a);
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
await page.evaluate(() => { window.__WZ__.game.hud.onQuality?.(1); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden')
  && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed — world live');

/* ===== 1. rectDistance unit parity (deterministic) ===== */
const unit = await page.evaluate(() => {
  const W = window.__WZ__, g = W.game, V = W.THREE.Vector3;
  const rects = g.obstacles.filter((o) => o.rect
    && (o.rect[2] - o.rect[0]) * (o.rect[3] - o.rect[1]) >= 9
    && (o.rect[2] - o.rect[0]) * (o.rect[3] - o.rect[1]) < 60
    && o.y0 === undefined);                       // ground-floor container-scale footprints
  const out = { rects: rects.length };
  if (!rects.length) return out;
  const r = rects.sort((a, b) =>
    (b.rect[2] - b.rect[0]) * (b.rect[3] - b.rect[1])
    - (a.rect[2] - a.rect[0]) * (a.rect[3] - a.rect[1]))[0].rect;
  const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
  const pad = 3.5;
  const RD = (a, d, len) => W.rectDistance(g.obstacles, a.x, a.y, a.z, d.x, d.y, d.z, len);
  // horizontal ray across the footprint at chest height 1.5 → rect must block
  const dir = { x: 1, y: 0, z: 0 };
  const across = RD(new V(r[0] - pad, 1.5, cz), dir, (r[2] - r[0]) + 2 * pad);
  const over3m = RD(new V(r[0] - pad, 3.2, cz), dir, (r[2] - r[0]) + 2 * pad);
  const fromInside = RD(new V(cx, 1.5, cz), dir, 20);
  const norm = (x) => x == null ? null : { t: +x.t.toFixed(2), nx: x.nx, nz: x.nz };
  out.across = norm(across);
  out.over3m = norm(over3m);
  out.fromInside = norm(fromInside);
  return out;
});
check('obstacle rects exist in the zone', unit.rects > 0, `n=${unit.rects}`);
if (unit.across !== undefined) {
  check('rectDistance: chest-height ray across a footprint BLOCKED', !!unit.across,
    unit.across ? `t=${unit.across.t.toFixed(1)} nx=${unit.across.nx}` : 'null');
  check('rectDistance: 3.2 m ray over a container roof stays CLEAR', !unit.over3m,
    unit.over3m ? `t=${unit.over3m.t.toFixed(1)}` : 'clear');
  check('rectDistance: ray starting INSIDE the footprint is not self-blocked', !unit.fromInside,
    unit.fromInside ? `t=${unit.fromInside.t.toFixed(1)}` : 'clear');
}

/* ===== 2. PLAYER bullet blocked by a rect wall (real weapon path) ===== */
const shot1 = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game, V = W.THREE.Vector3, cam = W.camera;
  // silence the zombie pool so no zombie capsule can eat the test ray
  for (const z of W.zombies.zombies) z.active = false;
  // find a ground-floor rect with clear approach space on both sides
  const rects = g.obstacles.filter((o) => o.rect
    && (o.rect[2] - o.rect[0]) * (o.rect[3] - o.rect[1]) >= 9 && o.y0 === undefined);
  let pick = null;
  for (const o of rects) {
    const [x0, z0, x1, z1] = o.rect;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    if (w < 3 || d < 3) continue;
    const out = new V(x0 - 2.5, 1.5, cz);          // 2.5 m west of the wall face
    const inb = new V(x1 + 1.4, 0, cz);            // capsule 1.4 m past the east face
    const okWalk = W.nav.isWalkable(out.x, out.z) && W.nav.isWalkable(inb.x, inb.z);
    if (okWalk) { pick = { rect: o.rect, out, inb, cx, cz }; break; }
  }
  if (!pick) return { skip: 'no suitable rect' };
  // weapon ready + one hostile capsule on the far side of the wall
  const w = W.weapon;
  w.state.mag = 30; w.state.reserve = 90; w.state.reloading = false; w.switching = -1; w.cooldown = 0;
  const h = await g.hostiles.spawn(pick.inb.x, pick.inb.z, { force: true, rank: 'regular' });
  if (!h) return { skip: 'hostile spawn failed' };
  const hp0 = h.hp;
  // aim the camera from behind the wall at the hostile chest, fire once
  cam.position.copy(pick.out);
  const chest = new V(h.pos.x, 1.35, h.pos.z);
  cam.lookAt(chest);
  cam.updateMatrixWorld(true);
  w.tryFire();
  // give the same-frame verdict: hp unchanged means the round died on the wall
  return { hp0, hp1: h.hp, blocked: h.hp === hp0, dist: +pick.out.distanceTo(pick.inb).toFixed(1) };
});
check('player bullet stops at a rect wall (hostile behind it unharmed)',
  shot1.blocked === true, shot1.skip || `hp ${shot1.hp0} → ${shot1.hp1} @ ${shot1.dist} m`);

/* ===== 3. control shot — clear line must still damage ===== */
const shot2 = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game, V = W.THREE.Vector3, cam = W.camera;
  const w = W.weapon;
  w.state.mag = 30; w.state.reloading = false; w.switching = -1; w.cooldown = 0;
  // search open space: from the player, walk the compass until a direction has
  // no rect blocker and no obstacle circle within 3 m for 12 m
  const pp = g.playerPos;
  let spot = null;
  for (let a = 0; a < 24; a++) {
    const ang = (a / 24) * Math.PI * 2;
    const dx = Math.sin(ang), dz = Math.cos(ang);
    let clear = true;
    for (let t = 1.5; t <= 12; t += 0.5) {
      const x = pp.x + dx * t, z = pp.z + dz * t;
      if (!W.nav.isWalkable(x, z)) { clear = false; break; }
      for (const o of g.obstacles) {
        const rr = (o.rect
          ? (x > o.rect[0] - 0.7 && x < o.rect[2] + 0.7 && z > o.rect[1] - 0.7 && z < o.rect[3] + 0.7)
          : Math.hypot(x - o.x, z - o.z) < (o.r || 0) + 1.2);
        if (rr) { clear = false; break; }
      }
      if (!clear) break;
    }
    if (clear) { spot = { x: pp.x + dx * 8, z: pp.z + dz * 8 }; break; }
  }
  if (!spot) return { skip: 'no open direction found' };
  const h = await g.hostiles.spawn(spot.x, spot.z, { force: true, rank: 'regular' });
  if (!h) return { skip: 'hostile spawn failed' };
  const hp0 = h.hp;
  const eye = cam.position.clone();
  cam.position.set(pp.x, 1.55, pp.z);
  cam.lookAt(new V(h.pos.x, 1.3, h.pos.z));
  cam.updateMatrixWorld(true);
  w.tryFire();
  const hp1 = h.hp;
  return { hp0, hp1, hit: hp1 < hp0 };
});
check('player bullet hits an exposed hostile (control)', shot2.hit === true,
  shot2.skip || `hp ${shot2.hp0} → ${shot2.hp1}`);

/* ===== 4. vehicles are world colliders for walkers ===== */
const veh = await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  const out = { colliders: (g.vehColliders || []).length };
  const vc = (g.vehColliders || [])[0];
  if (!vc) return out;
  // truck registered in the shared obstacle list (walkers + cover-pick read it)
  out.inObstacles = g.obstacles.includes(vc);
  // walker radius 0.42 + circle must keep bodies out — emulate the zombie rule
  const d = Math.hypot(vc.x + 0.4 - vc.x, vc.z + 0.4 - vc.z);   // 0.57 m from centre
  out.circleKeepsOut = d < (vc.r + 0.4);
  return out;
});
check('truck registered as a world vehicle collider', veh.colliders >= 1 && veh.inObstacles === true,
  `colliders=${veh.colliders} inObstacles=${veh.inObstacles}`);

/* ===== 5. hostiles LOS now sees every circle (no cap regression probe) ===== */
const los = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game;
  const h = g.hostiles;
  const vc = (g.vehColliders || [])[0];
  if (!vc) return { skip: 'no vehicle collider' };
  const s = await h.spawn(vc.x + 6, vc.z + 6, { force: true, rank: 'regular' });
  if (!s) return { skip: 'hostile spawn failed' };
  // segment from the soldier THROUGH the vehicle circle centre to a point past it
  const bx = vc.x + (vc.x - s.pos.x) * 0.5, bz = vc.z + (vc.z - s.pos.z) * 0.5;
  const blocked = h._losBlocked({ x: s.pos.x, z: s.pos.z }, { x: bx, z: bz });
  return { blocked };
});
check('hostile LOS treats vehicles as blockers', los.blocked === true, los.skip || String(los.blocked));

/* ===== console cleanliness ===== */
const realErrs = errs.filter((e) => !/favicon|.firestore|Google Fonts|gstatic|ERR_|Failed to load/i.test(e));
check('no console errors during the run', realErrs.length === 0, realErrs.slice(0, 3).join(' | '));

await browser.close();
log(fails.length ? `RESULT: FAIL (${fails.length})` : 'RESULT: ALL PASS');
process.exit(fails.length ? 1 : 0);
