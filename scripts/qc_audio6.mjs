// QC: PHASE 6 — NPC footsteps + audible-position zombie screams.
// Verifies wiring (distance+pan travel through walkStep / zombie mgr) and
// the attenuation math (near audible, far silent) in the REAL game page.
// Run: node scripts/qc_audio6.mjs   (dev server on :3000)
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[qc-audio6]', ...a);
const fails = [];
const check = (name, cond, extra = '') => {
  log(`${cond ? 'PASS' : 'FAIL'} — ${name}${extra ? ' :: ' + extra : ''}`);
  if (!cond) fails.push(name);
};

const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: 640, height: 360 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 160)));
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.game.ballistics,
  null, { timeout: 240000, polling: 250 });
await page.evaluate(() => { window.__WZ__.game.hud.onQuality?.(1); });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start')?.classList.contains('hidden')
  && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed');

/* ===== 1. footstep attenuation: 3 m audible, 300 m silent ===== */
const att = await page.evaluate(() => {
  const au = window.__WZ__.audio;
  const ctx = au.ctx;
  let made = 0;
  const real = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = (...a) => { made++; return real(...a); };
  const out = {};
  try {
    au.footstep(false, 3, 0);  out.near = made; made = 0;
    au.footstep(false, 300, 0); out.far = made;
  } finally { ctx.createBufferSource = real; }
  return out;
});
check('footstep at 3 m produces audio nodes', att.near >= 1, `nodes=${att.near}`);
check('footstep at 300 m is silent (past earshot)', att.far === 0, `nodes=${att.far}`);

/* ===== 2. zombieScreamAt: near audible, 200 m silent ===== */
const scr = await page.evaluate(() => {
  const au = window.__WZ__.audio;
  const ctx = au.ctx;
  let made = 0;
  const real = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = (...a) => { made++; return real(...a); };
  const out = {};
  try {
    au.zombieScreamAt(6, 0.3);  out.near = made; made = 0;
    au.zombieScreamAt(200, 0);  out.far = made;
  } finally { ctx.createBufferSource = real; }
  return out;
});
check('zombie scream at 6 m produces audio', scr.near >= 1, `nodes=${scr.near}`);
check('zombie scream at 200 m is silent', scr.far === 0, `nodes=${scr.far}`);

/* ===== 3. NPC footsteps travel through walkStep with distance + pan ===== */
const steps = await page.evaluate(async () => {
  const W = window.__WZ__, g = W.game;
  for (const z of W.zombies?.zombies || []) z.active = false;
  g.hostiles?.squads && g.hostiles.squads.splice(0, g.hostiles.squads.length);
  const calls = [];
  const au = W.audio;
  const real = au.footstep.bind(au);
  au.footstep = (run, dist, pan) => calls.push([run, +Number(dist).toFixed(1), +Number(pan).toFixed(2)]);
  // a recruit dropped 10 m ahead of the player, ordered to follow: he walks
  // back into his slot, and walkStep must emit audible, panned steps
  const p = g.playerPos;
  const s = await g.soldiers.spawn(p.x, p.z + 10, { follow: true, force: true });
  if (!s) return { skip: 'spawn failed' };
  for (let i = 0; i < 140; i++) g.soldiers.update(0.06);   // ~8.4 s of walk
  au.footstep = real;
  return {
    n: calls.length,
    sane: calls.every(([r, d, pn]) => d <= 26 && pn >= -1 && pn <= 1),
    sample: calls.slice(0, 4),
  };
});
if (steps.skip) check('NPC footsteps fire while walking', false, steps.skip);
else {
  check('walking NPC emits footsteps through walkStep', steps.n >= 2, `calls=${steps.n}`);
  check('every NPC step carries sane distance (<=26 m) and pan', steps.sane,
    JSON.stringify(steps.sample));
}

/* ===== console cleanliness ===== */
const realErrs = errs.filter((e) => !/favicon|firestore|gstatic|ERR_/i.test(e));
check('no page errors during the run', realErrs.length === 0, realErrs.slice(0, 3).join(' | '));
await browser.close();
log(fails.length ? `RESULT: FAIL (${fails.length})` : 'RESULT: ALL PASS');
process.exit(fails.length ? 1 : 0);
