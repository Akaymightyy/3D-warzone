/* QC: deterministic ActorAnim state-machine checks driven in-page (no keyboard
   timing races under SwiftShader). Tests locomotion bands, one-shots, armIKW
   blending, class clips (pistol/rpg), upper-layer aim-hold, death + reset. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[animunit]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));
await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed — waiting for baked layer');
await page.waitForFunction(() => window.__tps?.av?._baked === true, null, { timeout: 180000, polling: 500 });
log('baked layer live');

// in-page driver: deterministic anim ticking (game paused so the live drive
// loop does not fight the manual state changes)
await page.evaluate(() => {
  window.__WZ__.game.paused = true;
  window.__tps.update = () => {};   // silence the live drive: this QC owns the state machine
  window.__A = window.__tps.av.anim;
  window.__tick = (dt, n = 1) => {
    const a = window.__A, t = window.__tps;
    for (let i = 0; i < n; i++) a.update(dt);
    t.body.userData.aimArms?.(a.armIKW);
    t.body.updateMatrixWorld(true);
    return { cur: a.curName, ikw: +a.armIKW.toFixed(2), busy: a.busy, upper: !!a.uAction };
  };
  // capture the right-hand wrist world quaternion (arm-ownership proof)
  window.__handQ = () => {
    let h = null;
    window.__tps.body.traverse((o) => {
      if (h) return;
      if (!o.isBone) return;
      const c = o.name.replace(/[^a-z0-9]/gi, '').toLowerCase();
      if (/righthand$|bip01rhand$/.test(c) || (!h && /^rhand/.test(c))) h = o;
    });
    if (!h) return null;
    const q = h.getWorldQuaternion(new (window.__WZ__.THREE.Quaternion)());
    return [q.x, q.y, q.z, q.w].map((v) => +v.toFixed(3));
  };
});
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };
const evaljs = (fn, arg) => page.evaluate(fn, arg);
const tick = (dt, n) => evaljs((a) => window.__tick(a[0], a[1]), [dt, n]);

const SECT = +(process.env.ANIM_SECT || 1);
const inSect = (n) => SECT === 1 ? n <= 5 : n > 5;
const run = (n, fn) => { if (inSect(n)) return fn(); console.log(`SKIP  section ${n} (ANIM_SECT=${SECT})`); };

if (SECT === 1) {
// 1. locomotion bands
await evaljs(() => { window.__A.locomotion(0); });
let r = await tick(0.016, 6);
ok('idle band → s_idle', r.cur === 's_idle', r.cur);
await evaljs(() => { window.__A.locomotion(2.0, { vf: 2, vr: 0 }); });
r = await tick(0.016, 6);
ok('walk band → s_walk', r.cur === 's_walk', r.cur);
await evaljs(() => { window.__A.locomotion(4.5, { vf: 4.5, vr: 0 }); });
r = await tick(0.016, 6);
ok('run band → s_run', r.cur === 's_run', r.cur);
await evaljs(() => { window.__A.locomotion(6.2, { vf: 6.2, vr: 0 }); });
r = await tick(0.016, 6);
ok('sprint band → s_sprint', r.cur === 's_sprint', r.cur);
await evaljs(() => { window.__A.locomotion(1.4, { vf: 0, vr: 2.2 }); });
r = await tick(0.016, 6);
ok('strafe → s_walkl/r', r.cur === 's_walkl' || r.cur === 's_walkr', r.cur);
await evaljs(() => { window.__A.locomotion(1.2, { vf: -1.3, vr: 0 }); });
r = await tick(0.016, 6);
ok('backpedal → s_walkb', r.cur === 's_walkb', r.cur);
await evaljs(() => { window.__A.locomotion(0.12, { crouch: true }); });
r = await tick(0.016, 6);
ok('crouch → s_cidle', r.cur === 's_cidle', r.cur);
await evaljs(() => { window.__A.locomotion(0, { crouch: true }); window.__A.locomotion(1.0, { crouch: true }); });
r = await tick(0.016, 6);
ok('crouch-walk → s_cwalk', r.cur === 's_cwalk', r.cur);
await evaljs(() => { window.__A.locomotion(0); });

// 2. reload + armIKW blend
const hBefore = await evaljs(() => window.__handQ());
await evaljs(() => { window.__A.reload(); });
r = await tick(0.016, 20);
const hDuring = await evaljs(() => window.__handQ());
ok('reload one-shot → s_reload', r.cur === 's_reload', r.cur);
ok('armIKW ramps to 0 during reload', r.ikw < 0.35, `ikw=${r.ikw}`);
const handMoved = hBefore && hDuring && hBefore.some((v, i) => Math.abs(v - hDuring[i]) > 0.02);
ok('hands follow the reload clip (wrist moved)', handMoved, `${hBefore} -> ${hDuring}`);
let r2 = r;
for (let i = 0; i < 400 && r2.busy; i++) r2 = await tick(0.05, 4);
await evaljs(() => { window.__A.locomotion(0); });   // drive re-picks locomotion once the one-shot clamps
r = await tick(0.016, 30);
ok('armIKW returns to 1 after reload', r.ikw === 1, `ikw=${r.ikw} cur=${r.cur}`);
ok('locomotion resumes after reload', r.cur === 's_idle', r.cur);

// 3. knife slash + gun drop
await evaljs(() => { const gs = window.__tps.body.userData.gunState; if (gs) gs.drop = 1; window.__A.play('knife_slash', { once: true, fade: 0.08, timeScale: 1 }); });
r = await tick(0.016, 14);
ok('knife slash one-shot', r.cur === 's_knife_slash', r.cur);
r = await tick(0.016, 200);
ok('slash finishes and clamps then releases', !r.busy, `cur=${r.cur}`);
await evaljs(() => { const gs = window.__tps.body.userData.gunState; if (gs) gs.drop = 0; });

// 4. jump / land chain
await evaljs(() => { window.__A.jump(); });
r = await tick(0.016, 10);
ok('jump take-off', r.cur === 's_jump', r.cur);
for (let i = 0; i < 200 && r.cur === 's_jump'; i++) r = await tick(0.05, 4);
ok('jump chains into air loop', r.cur === 's_air', r.cur);
await evaljs(() => { window.__A.land(); });
r = await tick(0.016, 10);
ok('landing absorb', r.cur === 's_land', r.cur);
for (let i = 0; i < 200 && r.busy; i++) r = await tick(0.05, 4);
await evaljs(() => { window.__A.locomotion(0); });
r = await tick(0.016, 6);
ok('recovers to idle after landing', r.cur === 's_idle', r.cur);

// 5. pistol class clips
await evaljs(() => { window.__A.setClass('pistol'); window.__A.locomotion(0); });
r = await tick(0.016, 6);
ok('pistol idle carry', r.cur === 's_pistol_idle', r.cur);
await evaljs(() => { window.__A.play('draw', { once: true, fade: 0.1, timeScale: 1 }); });
r = await tick(0.016, 14);
ok('pistol draw one-shot', r.cur === 's_pistol_draw', r.cur);
for (let i = 0; i < 400 && r.busy; i++) r = await tick(0.05, 4);
await evaljs(() => { window.__A.setClass(''); window.__A.locomotion(0); });
r = await tick(0.016, 6);
}   // end SECT 1

run(6, async () => {
// 6. RPG class clips (Bazooka bake)
await evaljs(() => { window.__A.setClass('rpg'); window.__A.locomotion(0); });
r = await tick(0.016, 6);
ok('RPG shouldered idle (alias)', r.cur === 's_rpg_aim', r.cur);
await evaljs(() => { window.__A.shoot(); });
r = await tick(0.016, 10);
ok('RPG full-body fire', r.cur === 's_rpg_shoot', r.cur);
for (let i = 0; i < 400 && r.busy; i++) r = await tick(0.05, 4);
await evaljs(() => { window.__A.reload(); });
r = await tick(0.016, 14);
ok('RPG reload clip', r.cur === 's_rpg_reload', r.cur);
for (let i = 0; i < 400 && r.busy; i++) r = await tick(0.05, 4);
await evaljs(() => { window.__A.setClass(''); window.__A.locomotion(0); });
r = await tick(0.016, 6);
});

run(7, async () => {
// 7. upper-body shot layer over locomotion (shoot while running)
await evaljs(() => { window.__A.locomotion(4.5, { vf: 4.5, vr: 0 }); window.__A.shootMove(1.2); });
r = await tick(0.016, 8);
ok('upper shot layer active while running', r.upper && (r.cur === 's_run'), `cur=${r.cur} upper=${r.upper}`);
await evaljs(() => { window.__A.stopUpper(); window.__A.locomotion(0); });
r = await tick(0.016, 6);
});

run(8, async () => {
// 8. held aim over movement (aimHold upper layer)
await evaljs(() => { window.__A.locomotion(2.0, { vf: 2, vr: 0 }); window.__A.aimHold(true); });
r = await tick(0.016, 8);
ok('moving ADS: aim layer over walk legs', r.upper && r.cur === 's_walk', `cur=${r.cur} upper=${r.upper}`);
await evaljs(() => { window.__A.aimHold(false); window.__A.locomotion(0); });
r = await tick(0.016, 6);
});

run(9, async () => {
// 9. death + reset
await evaljs(() => { window.__A.die(); });
r = await tick(0.016, 20);
ok('death clip (s_die family)', /^s_die/.test(r.cur), r.cur);
await evaljs(() => { window.__A.reset(); window.__A.locomotion(0); });
r = await tick(0.016, 6);
ok('reset stands back up', r.cur === 's_idle' && !r.busy, `cur=${r.cur} ikw=${r.ikw}`);
});

const pass = results.filter((x) => x.pass).length;
log(`DONE ${pass}/${results.length}`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);
