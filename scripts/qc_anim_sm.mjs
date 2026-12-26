/* QC: SOLDIER ANIMATION STATE MACHINE — drives the live TPS body through every
   state and verifies the baked clips + armIKW + gunState respond. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[animqc]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
log('booted — TPS preset');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed');

const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
const state = () => page.evaluate(() => {
  const t = window.__tps, w = window.__WZ__;
  if (!t || !t.av) return null;
  const an = t.av.anim;
  return {
    baked: !!t.av._baked, cur: an ? an.curName : null, ikw: an ? +an.armIKW.toFixed(2) : null,
    busy: an ? an.busy : false, mode: t.active,
    drop: t.body?.userData?.gunState ? +t.body.userData.gunState.drop.toFixed(2) : null,
    kick: t.body?.userData?.gunState ? +t.body.userData.gunState.kick.toFixed(2) : null,
    op: t.body?.userData?.opId
  };
});
const waitFor = (fn, ms, poll = 200) => page.waitForFunction(fn, null, { timeout: ms, polling: poll }).then(() => true).catch(() => false);

// ---- 1. baked layer attached -------------------------------------------------
let st;
const baked = await waitFor(() => window.__tps?.av?._baked === true, 30000);
st = await state();
ok('baked layer attached', baked, JSON.stringify(st));

// ---- 2. idle -----------------------------------------------------------------
await waitFor(() => { const s = window.__tps.av?.anim; return s && s.curName === 's_idle' && !s.busy; }, 8000);
st = await state();
ok('idle = s_idle', st.cur === 's_idle', `cur=${st.cur}`);

// ---- 3. walk / run -----------------------------------------------------------
await page.keyboard.down('w');
await page.waitForTimeout(1400);
st = await state();
ok('moving = s_walk/s_run', st.cur === 's_walk' || st.cur === 's_run', `cur=${st.cur}`);
const shot = async (path) => { try { await page.screenshot({ path, timeout: 8000 }); } catch { /* swiftshader stall — state reads are the evidence */ } };
await shot('/tmp/animqc/ingame_run.png');

// ---- 4. sprint ---------------------------------------------------------------
await page.keyboard.down('Shift'); await page.keyboard.up('Shift');
await page.waitForTimeout(1600);
st = await state();
ok('sprint = s_sprint', st.cur === 's_sprint', `cur=${st.cur}`);
await page.keyboard.up('w');
await page.waitForTimeout(1200);

// ---- 5. crouch ---------------------------------------------------------------
await page.keyboard.press('ControlLeft');
await page.waitForTimeout(900);
st = await state();
ok('crouch = s_cidle', st.cur === 's_cidle', `cur=${st.cur}`);
await page.keyboard.press('ControlLeft');
await page.waitForTimeout(600);

// ---- 6. jump -----------------------------------------------------------------
await page.keyboard.press('Space');
const jumped = await waitFor(() => { const s = window.__tps.av?.anim; return s && (s.curName === 's_jump' || s.curName === 's_air'); }, 4000);
st = await state();
ok('jump clip plays', jumped, `cur=${st.cur}`);
await page.waitForTimeout(2200);

// ---- 7. reload + armIKW ------------------------------------------------------
await page.keyboard.press('KeyR');
const rl = await waitFor(() => { const s = window.__tps.av?.anim; return s && s.curName === 's_reload'; }, 5000);
await page.waitForTimeout(400);
st = await state();
ok('reload clip = s_reload', rl, `cur=${st.cur}`);
ok('armIKW drops during reload', st.ikw !== null && st.ikw < 0.4, `ikw=${st.ikw}`);
await shot('/tmp/animqc/ingame_reload.png');
await page.waitForTimeout(2500);
st = await state();
ok('armIKW restored after reload', st.ikw === 1, `ikw=${st.ikw}`);

// ---- 8. melee ----------------------------------------------------------------
await page.keyboard.press('KeyF');
const ml = await waitFor(() => { const s = window.__tps.av?.anim; return s && s.curName === 's_knife_slash'; }, 5000);
st = await state();
ok('melee clip = s_knife_slash', ml, `cur=${st.cur} drop=${st.drop}`);
await page.waitForTimeout(1800);

// ---- 9. grenade throw --------------------------------------------------------
await page.keyboard.press('KeyG');
const nd = await waitFor(() => { const s = window.__tps.av?.anim; return s && s.curName === 's_throw'; }, 5000);
st = await state();
ok('nade clip = s_throw', nd, `cur=${st.cur}`);
await page.waitForTimeout(1800);

// ---- 10. aim stance (ADS) ----------------------------------------------------
await page.mouse.move(640, 360);
await page.mouse.down({ button: 'right' });
await page.waitForTimeout(1000);
st = await state();
ok('ADS stance = s_aim', st.cur === 's_aim', `cur=${st.cur}`);
await shot('/tmp/animqc/ingame_aim.png');
await page.mouse.up({ button: 'right' });
await page.waitForTimeout(900);

// ---- 11. weapon switch → pistol draw -----------------------------------------
await page.keyboard.press('2');
const drew = await waitFor(() => { const s = window.__tps.av?.anim; return s && (s.curName === 's_pistol_draw' || s.curName === 's_pistol_idle' || s.curName === 's_pistol_aim'); }, 12000);
st = await state();
ok('pistol class clips on switch', drew, `cur=${st.cur} op=${st.op}`);
await page.waitForTimeout(1500);
st = await state();
ok('pistol idle holds', st.cur === 's_pistol_idle' || st.cur === 's_pistol_aim', `cur=${st.cur}`);
await shot('/tmp/animqc/ingame_pistol.png');

const pass = results.filter((r) => r.pass).length;
log(`DONE ${pass}/${results.length}`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);
