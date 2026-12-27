// QC: PHASE 3 — friendly squad formation: wedge slots behind the player,
// mutual separation, nobody standing on the player. Deterministic: the game
// loop renders ~1 fps under SwiftShader, so squad.update(dt) is driven
// manually with a fixed timestep inside page.evaluate.
// Run: node scripts/qc_formation.mjs   (needs the dev server on :3000)
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[qc-formation]', ...a);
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

/* ===== 1. slot geometry: distinct wedge positions behind the facing ===== */
const slots = await page.evaluate(() => {
  const W = window.__WZ__, g = W.game;
  const sq = g.soldiers;
  // four virtual followers in array order to read their slots
  const fake = [0, 1, 2, 3].map((i) => ({ state: 1, assigned: true, stowed: false, id: 'f' + i, body: { uuid: 'f' + i } }));
  sq.soldiers.push(...fake);
  const out = fake.map((f) => sq._followSlot(f));
  for (let i = 0; i < 4; i++) sq.soldiers.pop();
  const cy = g.controls.yaw;
  return { out, cy, yaw: cy };
});
const real = slots.out.filter(Boolean);
check('_followSlot returns a standable spot for every follower', real.length === 4,
  `slots=${JSON.stringify(slots.out)}`);
if (real.length === 4) {
  let minPair = Infinity;
  for (let i = 0; i < real.length; i++)
    for (let j = i + 1; j < real.length; j++)
      minPair = Math.min(minPair, Math.hypot(real[i].x - real[j].x, real[i].z - real[j].z));
  check('the four slots are spread apart (>= 1.6 m between slot centres)', minPair >= 1.6,
    `minPair=${minPair.toFixed(2)}m`);
}

/* ===== 2. live squad: spawn 4 recruits clumped together, let them settle ===== */
const live = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game;
  // test isolation: no zombies gnawing, no hostile squads shooting
  for (const z of W.zombies?.zombies || []) z.active = false;
  g.hostiles?.squads && g.hostiles.squads.splice(0, g.hostiles.squads.length);
  // find open ground: 24-compass ray with nothing within 12 m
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
    if (clear) { spot = { x: pp.x + dx * 7, z: pp.z + dz * 7 }; break; }
  }
  if (!spot) return { skip: 'no open ground' };
  // teleport the squad command post: move the player himself
  g.controls.position.x = spot.x; g.controls.position.z = spot.z;
  g.controls.yaw = 0;                                  // face -Z: slots land behind (+Z)
  // four recruits dropped in a tight clump at the player's feet
  const offs = [[0.3, 0], [0.9, 0.2], [-0.7, 0.3], [0.5, -0.8]];
  const spawned = [];
  for (const [ox, oz] of offs) {
    const s = await g.soldiers.spawn(spot.x + ox, spot.z + oz, { follow: true, force: true });
    if (s) spawned.push(s);
  }
  if (spawned.length < 3) return { skip: `only ${spawned.length} recruits spawned` };
  // settle: 10 s of fixed-step squad updates (anim rig fallback handles dt)
  for (let i = 0; i < 100; i++) g.soldiers.update(0.1);
  const px = g.controls.position.x, pz = g.controls.position.z;
  const pos = spawned.map((s) => ({ x: +s.pos.x.toFixed(2), z: +s.pos.z.toFixed(2), st: s.state }));
  let minPair = Infinity;
  for (let i = 0; i < spawned.length; i++)
    for (let j = i + 1; j < spawned.length; j++)
      minPair = Math.min(minPair, Math.hypot(spawned[i].pos.x - spawned[j].pos.x, spawned[i].pos.z - spawned[j].pos.z));
  let minPlayer = Infinity;
  for (const s of spawned)
    minPlayer = Math.min(minPlayer, Math.hypot(s.pos.x - px, s.pos.z - pz));
  const behind = spawned.every((s) => s.pos.z > pz - 0.6);   // yaw 0 → slots behind = +Z
  const keptUp = spawned.every((s) => Math.hypot(s.pos.x - px, s.pos.z - pz) < 7.5);
  return { n: spawned.length, pos, minPair: +minPair.toFixed(2), minPlayer: +minPlayer.toFixed(2), behind, keptUp };
});
if (live.skip) check('live squad settles into formation', false, live.skip);
else {
  check('recruits stay in FOLLOW while following', live.pos.every((p) => p.st === 1),
    `states=${live.pos.map((p) => p.st).join(',')}`);
  check('no two soldiers share a spot (pairwise >= 0.9 m)', live.minPair >= 0.9,
    `minPair=${live.minPair}m`);
  check('no follower stands on the player (>= 1.0 m)', live.minPlayer >= 1.0,
    `minPlayer=${live.minPlayer}m`);
  check('the wedge settles BEHIND the player (yaw 0 → +Z side)', live.behind,
    JSON.stringify(live.pos));
  check('followers keep up (all within 7.5 m)', live.keptUp);
}

/* ===== console cleanliness ===== */
const realErrs = errs.filter((e) => !/favicon|.firestore|Google Fonts|gstatic|ERR_|Failed to load/i.test(e));
check('no console errors during the run', realErrs.length === 0, realErrs.slice(0, 3).join(' | '));

await browser.close();
log(fails.length ? `RESULT: FAIL (${fails.length})` : 'RESULT: ALL PASS');
process.exit(fails.length ? 1 : 0);
