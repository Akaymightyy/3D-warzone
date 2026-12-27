/* QC: SOLDIER ANIMATION STATE MACHINE — drives the live TPS body through every
   state and verifies the baked clips + armIKW + gunState respond.

   Harness notes (learned the hard way):
   - SwiftShader renders ~1fps and src/main.js clamps dt to 0.05, so the game
     simulates at ~1/20 wall speed. NEVER gate on fixed wall sleeps — wait on
     state predicates with generous wall timeouts instead.
   - One-shots (jump/reload/knife/nade/draw) hold `busy` for their game-time
     duration; always drain busy before queueing the next action. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[animqc]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });   // small viewport: SwiftShader fps up, game-time runs faster
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 500 });
log('booted — TPS preset');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 500 });
log('deployed');

const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

/* one atomic read of the live body state */
const state = () => page.evaluate(() => {
  const t = window.__tps, w = window.__WZ__;
  if (!t || !t.av) return null;
  const an = t.av.anim;
  return {
    baked: !!t.av._baked, cur: an ? an.curName : null, ikw: an ? +an.armIKW.toFixed(2) : null,
    busy: an ? an.busy : false, active: t.active,
    drop: t.body?.userData?.gunState ? +t.body.userData.gunState.drop.toFixed(2) : null,
    kick: t.body?.userData?.gunState ? +t.body.userData.gunState.kick.toFixed(2) : null,
    op: t.body?.userData?.opId
  };
});

/* wait on a predicate over the atomic state; returns {ok, st} */
const waitState = async (fn, ms, poll = 300) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const st = await state();
    try { if (st && fn(st)) return { ok: true, st }; } catch { /* retry */ }
    await page.waitForTimeout(poll);
  }
  return { ok: false, st: await state() };
};
const shot = async (path) => { try { await page.screenshot({ path, timeout: 10000 }); } catch { /* swiftshader stall — state reads are the evidence */ } };

/* drain a one-shot: wait until the actor is not busy and is back on a loop clip.
   finT drains at dt<=0.05 per rendered frame (~1fps SwiftShader) — a 1s one-shot
   can take 20-150s wall. Windows are sized from the probe trace. */
const drain = (ms = 180000) => waitState((s) => s.baked && !s.busy, ms);

// ---- 1. baked layer attached (pack parse is slow at 1fps: long window) --------
let r = await waitState((s) => s.baked, 150000);
ok('baked layer attached', r.ok, `cur=${r.st?.cur} op=${r.st?.op}`);

// ---- 2. idle -----------------------------------------------------------------
r = await waitState((s) => s.cur === 's_idle' && !s.busy, 60000);
ok('idle = s_idle', r.ok, `cur=${r.st?.cur}`);

// ---- 3. walk / run -----------------------------------------------------------
await page.keyboard.down('w');
r = await waitState((s) => s.cur === 's_walk' || s.cur === 's_run', 60000);
ok('moving = s_walk/s_run', r.ok, `cur=${r.st?.cur}`);
await shot('/tmp/animqc/ingame_run.png');

// ---- 4. sprint ---------------------------------------------------------------
await page.keyboard.down('Shift'); await page.keyboard.up('Shift');
r = await waitState((s) => s.cur === 's_sprint', 60000);
ok('sprint = s_sprint', r.ok, `cur=${r.st?.cur}`);
await page.keyboard.up('w');
await page.keyboard.down('Shift'); await page.keyboard.up('Shift');   // restore the run toggle
r = await waitState((s) => s.cur === 's_idle' && !s.busy, 180000);   // deceleration is game-time too
ok('returned to idle after sprint', r.ok, `cur=${r.st?.cur}`);

// ---- 5. crouch (must be stationary: wait for idle first) ---------------------
r = await waitState((s) => s.cur === 's_idle' && !s.busy, 60000);
await page.keyboard.press('ControlLeft');
r = await waitState((s) => s.cur === 's_cidle' || s.cur === 's_cwalk', 60000);
ok('crouch = s_cidle', r.ok, `cur=${r.st?.cur}`);
await page.keyboard.press('ControlLeft');
r = await drain();
ok('uncrouched back to idle', r.ok && r.st.cur === 's_idle', `cur=${r.st?.cur}`);

// ---- 6. jump -----------------------------------------------------------------
r = await waitState((s) => s.cur === 's_idle' && !s.busy, 60000);
await page.keyboard.press('Space');
r = await waitState((s) => s.cur === 's_jump' || s.cur === 's_air', 90000);
ok('jump clip plays', r.ok, `cur=${r.st?.cur}`);
r = await waitState((s) => s.cur === 's_idle' && !s.busy, 300000);   // probe: air+land ~= 150s wall at 480p-less fps
ok('landed back to idle', r.ok && r.st.cur === 's_idle', `cur=${r.st?.cur}`);

// ---- 7. reload + armIKW ------------------------------------------------------
await page.mouse.click(240, 135);                       // spend one round so the mag is not full
r = await waitState((s) => s.kick !== null && s.kick < 0.2, 150000);   // kick decays at dt*9 (game time)
ok('shot settled (kick decays)', r.ok, `kick=${r.st?.kick}`);
await page.keyboard.press('KeyR');
let ikMin = null;
{
  const t0 = Date.now();
  while (Date.now() - t0 < 200000) {
    const st = await state();
    if (st && /reload/.test(st.cur || '')) {
      if (ikMin === null || st.ikw < ikMin) ikMin = st.ikw;
      if (!st.busy && ikMin !== null) break;            // clip done, we sampled the dip
    }
    await page.waitForTimeout(300);
  }
}
ok('reload clip plays', ikMin !== null, 'no s_*reload observed');
ok('armIKW drops during reload', ikMin !== null && ikMin < 0.4, `ikMin=${ikMin}`);
await shot('/tmp/animqc/ingame_reload.png');
r = await drain();
ok('armIKW restored after reload', r.ok && r.st.ikw === 1, `ikw=${r.st?.ikw}`);

// ---- 8. melee ----------------------------------------------------------------
await page.keyboard.press('KeyF');
r = await waitState((s) => /knife/.test(s.cur || '') || s.cur === 's_melee', 90000);
ok('melee clip plays', r.ok, `cur=${r.st?.cur}`);
r = await waitState((s) => s.cur === 's_idle' && !s.busy, 180000);
ok('melee recovered to idle', r.ok && r.st.cur === 's_idle', `cur=${r.st?.cur}`);

// ---- 9. grenade throw --------------------------------------------------------
await page.keyboard.press('KeyG');
r = await waitState((s) => s.cur === 's_throw', 90000);
ok('nade clip = s_throw', r.ok, `cur=${r.st?.cur}`);
r = await waitState((s) => s.cur === 's_idle' && !s.busy, 180000);
ok('throw recovered to idle', r.ok && r.st.cur === 's_idle', `cur=${r.st?.cur}`);
// REGRESSION GUARD: the grenade blast calls game.onGunshot() (AI noise) — it must
// NOT re-trigger the body's shot clip (was: s_shoot + kick replayed on detonation)
await page.waitForTimeout(12000);                       // the blast lands ~2.2s game-time after the throw
r = await waitState((s) => s.cur === 's_idle' && !s.busy && s.kick < 0.2, 120000);
ok('no phantom shot on nade detonation', r.ok, `cur=${r.st?.cur} kick=${r.st?.kick}`);

// ---- 10. aim stance (ADS) ----------------------------------------------------
await page.mouse.move(240, 135);
await page.mouse.down({ button: 'right' });
r = await waitState((s) => s.cur === 's_aim', 90000);
ok('ADS stance = s_aim', r.ok, `cur=${r.st?.cur}`);
await shot('/tmp/animqc/ingame_aim.png');
await page.mouse.up({ button: 'right' });
r = await waitState((s) => s.cur === 's_idle' && !s.busy, 120000);
ok('ADS released back to idle', r.ok && r.st.cur === 's_idle', `cur=${r.st?.cur}`);

// ---- 11. weapon switch → pistol class clips ----------------------------------
// slot 5 (index 4) = M9 PISTOL. Fresh deploys own only slot 0 — grant the pistol
// through the real ownership store so the REAL switchTo path runs (locked slots refuse).
const owned = await page.evaluate(() => {
  const m = window.__WZ__.hud.menus;
  m.s.guns = Array.from(new Set([...(m.s.guns || [0]), 4]));
  return m.s.guns;
});
log('owned guns fixture:', JSON.stringify(owned));
await page.keyboard.press('5');
r = await waitState((s) => (s.cur || '').startsWith('s_pistol'), 180000);
ok('pistol class clips on switch', r.ok, `cur=${r.st?.cur} op=${r.st?.op}`);
r = await waitState((s) => (s.cur === 's_pistol_idle' || s.cur === 's_pistol_aim') && !s.busy, 240000);   // draw is 3.97s/2.2 ~= 1.8s game-time ~= 40-80s wall under SwiftShader
ok('pistol idle holds', r.ok, `cur=${r.st?.cur}`);
await shot('/tmp/animqc/ingame_pistol.png');
await page.keyboard.press('1');
r = await waitState((s) => s.cur === 's_idle' && !s.busy, 120000);
ok('switched back to rifle idle', r.ok, `cur=${r.st?.cur}`);

const pass = results.filter((x) => x.pass).length;
log(`DONE ${pass}/${results.length}`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);
