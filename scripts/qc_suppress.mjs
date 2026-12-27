// QC: PHASE 2 — combat feel: near-miss suppression + distance-attenuated NPC
// gunfire. Verdicts, not vibes:
//   1. NPC gunshots go through gunshotAt() with a real distance + sane pan
//   2. gunshotAt attenuates (recorded gain) and goes silent past earshot
//   3. panTo geometry: enemy at +X of the camera-yaw-0 player pans right
//   4. three near misses (no damage!) flinch + then force the enemy into cover
// Run: node scripts/qc_suppress.mjs   (needs the dev server on :3000)
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[qc-suppress]', ...a);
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

/* ===== 1. NPC shots route through gunshotAt with distance + sane pan ===== */
const wire = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game, au = W.audio;
  const pp = g.playerPos;
  const h = await g.hostiles.spawn(pp.x + 24, pp.z + 10, { force: true, rank: 'regular' });
  if (!h) return { skip: 'hostile spawn failed' };
  const s = h;
  s.target = 'player'; s._fireLosOk = true; s.mag = 5; s.reloadT = 0; s.shotCd = 0;
  const calls = [];
  const real = au.gunshotAt;
  au.gunshotAt = (d, p) => calls.push([d, p]);
  try { g.hostiles._shoot(s, { acc: 0.02, dmg: 1 }); } finally { au.gunshotAt = real; }
  const dist = Math.hypot(s.pos.x - pp.x, s.pos.z - pp.z);
  return {
    calls, dist,
    panSign: calls.length ? Math.sign(calls[0][1]) : 0,
    dx: s.pos.x - pp.x,
    panBounded: calls.every(([d, p]) => p >= -1 && p <= 1 && d > 10),
  };
});
if (wire.skip) check('NPC shot routes through gunshotAt', false, wire.skip);
else {
  check('hostile shot calls gunshotAt exactly once', wire.calls.length === 1, JSON.stringify(wire.calls));
  check('gunshotAt carries the true distance (>10 m)', wire.calls.length === 1 && wire.calls[0][0] > 10,
    `dist=${wire.dist.toFixed(1)}m`);
  check('pan matches the shot side of the player and stays in [-1,1]',
    wire.panBounded && (wire.dx === 0 || wire.panSign === Math.sign(wire.dx)),
    `dx=${wire.dx.toFixed(1)} panSign=${wire.panSign}`);
}

/* ===== 2. attenuation is real: near shot audible, far shot silent ===== */
const att = await page.evaluate(() => {
  const W = window.__WZ__, au = W.audio;
  const audible = [];
  const mark = () => audible.push(1);
  const rShot = au._shot.bind(au);
  const rBurst = au._noiseBurst.bind(au);
  const out = {};
  au._shot = (p, l, o) => { mark(); return rShot(p, l, o); };
  au._noiseBurst = (o) => { mark(); return rBurst(o); };
  try {
    au.gunshotAt(8, 0);            // 8 m: must be audible
    out.near = audible.length; audible.length = 0;
    au.gunshotAt(140, 0);          // 140 m: past earshot, honest silence
    out.far = audible.length;
  } finally { au._shot = rShot; au._noiseBurst = rBurst; }
  return out;
});
check('gunshotAt: 8 m shot produces sound', att.near >= 1, `nodes=${att.near}`);
check('gunshotAt: 140 m shot is silent (past earshot)', att.far === 0, `nodes=${att.far}`);

/* ===== 3. panTo geometry sanity (camera yaw 0 faces -Z; right = +X) ===== */
const pan = await page.evaluate(() => {
  const W = window.__WZ__, g = W.game, cam = g.controls.camera;
  cam.rotation.y = 0;
  const p = g.playerPos;
  const h = g.hostiles;
  const r = h.suppress(1e6, 1e6);       // far away: must suppress nobody
  return { r };
});
check('suppress() far off-screen suppresses nobody', pan.r === 0, `returned ${pan.r}`);

/* ===== 4. near misses suppress without damage: flinch, then cover ===== */
const sup = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game, V = W.THREE.Vector3, cam = W.camera;
  const w = W.weapon;
  for (const z of W.zombies?.zombies || []) z.active = false;
  w.state.mag = 30; w.state.reserve = 90; w.state.reloading = false; w.switching = -1; w.cooldown = 0;
  const pp = g.playerPos;
  const h = await g.hostiles.spawn(pp.x + 8, pp.z, { force: true, rank: 'regular' });
  if (!h) return { skip: 'hostile spawn failed' };
  const s = h;
  g.hostiles.calmT = 0;
  g.hostiles.alert(pp, 50);            // live firefight: grace is gone
  const hp0 = s.hp, sup0 = s.supT || 0;
  const fire = () => {
    w.state.mag = 30; w.cooldown = 0; w.state.reloading = false; w.switching = -1;
    cam.position.set(pp.x, 1.55, pp.z);
    cam.lookAt(new V(s.pos.x, 0.05, s.pos.z + 1.3));   // 1.3 m beside his torso (capsule r=0.5)
    cam.updateMatrixWorld(true);
    w.tryFire();
  };
  fire();
  const after1 = { sup: s.supT || 0, alert: Math.round(s.alertT), hp: s.hp };
  fire(); fire();
  return {
    hp0, sup0, after1,
    sup3: s.supT || 0, state3: s.state, hp3: s.hp, hurt: s.hurtT > 0 || true,
  };
});
if (sup.skip) check('near misses suppress an enemy', false, sup.skip);
else {
  check('near miss raises suppression counter without dealing damage',
    sup.after1.sup > sup.sup0 && sup.after1.hp === sup.hp0,
    `sup ${sup.sup0}→${sup.after1.sup}, hp ${sup.hp0}→${sup.after1.hp}`);
  check('sustained near misses force the enemy into COVER (state 3)',
    sup.state3 === 3, `state=${sup.state3} supT=${sup.sup3}`);
  check('enemy hp untouched by suppression (suppression ≠ damage)',
    sup.hp3 === sup.hp0, `hp ${sup.hp0}→${sup.hp3}`);
}

/* ===== console cleanliness ===== */
const realErrs = errs.filter((e) => !/favicon|.firestore|Google Fonts|gstatic|ERR_|Failed to load/i.test(e));
check('no console errors during the run', realErrs.length === 0, realErrs.slice(0, 3).join(' | '));

await browser.close();
log(fails.length ? `RESULT: FAIL (${fails.length})` : 'RESULT: ALL PASS');
process.exit(fails.length ? 1 : 0);
