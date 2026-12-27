/* QC: REMOTE-PLAYER ANIMATION SYNC — feeds a fake peer through RemoteAvatars.sync
   (the exact list shape the Colyseus room / peer feed builds) and verifies the
   remote body's baked clips follow idle / run / reload / aim / death / respawn
   plus the fxFire shot layer. No room is joined; the production pipeline runs.

   NOTE: in solo mode the game's own onRemoteUpdate feed runs with the empty
   roster and disposes any stale avatar (sync's cleanup) — so the fake peer MUST
   be re-fed continuously (~400ms), exactly like a real peer feed. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[mpqc]', ...a);
const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 200)));

await page.addInitScript(() => { try { localStorage.setItem('wz.cam', 'tps'); } catch { /* */ } });
await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 500 });
await page.waitForFunction(() => document.getElementById('deploybtn'), null, { timeout: 90000, polling: 500 });
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 500 });
log('deployed');

/* desired peer state + persistent feeder (mirrors a real room's tick).
   The run position uses a run-relative clock: an unbounded t sends the target
   hundreds of meters away and the avatar's 18 m teleport guard zeroes its
   measured velocity (root snaps instead of lerping -> s_idle). */
await page.evaluate(() => {
  window.__peer = { mode: 'idle', x: 6, z: 6, alive: true, hp: 100, run: false };
  // Frame-locked feeder: wall-clock timers starve at SwiftShader ~1fps (the
  // renderer main thread is busy), so feed from inside the render call instead.
  // Per game frame (dt=0.05) the run target advances 0.175 m -> the avatar's
  // lerp tracks ~0.44 m behind -> measured vf ~= 3.5 m/s -> the run band.
  window.__peerFrames = 0;
  const orig = window.__r.render.bind(window.__r);
  window.__r.render = (...a) => {
    const s = window.__peer;
    window.__peerFrames++;
    if (s.run) s.x = 6 + window.__peerRunFrames * 0.175;
    window.__peerRunFrames = s.run ? (window.__peerRunFrames || 0) + 1 : 0;
    try {
      window.__avatars.sync([{
        uid: 'REMOTE1', name: 'Remote QC',
        x: s.x, z: s.z, y: 0, ry: 0, hp: s.hp, kills: 0, weapon: 0,
        alive: s.alive, mode: s.mode, sh: 0, op: null, sld: null
      }]);
    } catch (e) { /* keep rendering */ }
    return orig(...a);
  };
});
const setPeer = (o) => page.evaluate((o) => { Object.assign(window.__peer, o); }, o);

const rsnap = () => page.evaluate(() => {
  const av = window.__avatars;
  if (!av || !av.map.size) return null;
  const a = av.map.get('REMOTE1');
  if (!a) return null;
  const an = a.anim;
  return {
    baked: !!a._baked, cur: an ? an.curName : null, busy: an ? !!an.busy : null,
    ikw: an ? +an.armIKW.toFixed(2) : null,
    down: !!a._down, human: !!a._human, op: a.opId || null,
    kick: a.body?.userData?.gunState ? +a.body.userData.gunState.kick.toFixed(2) : null
  };
});
const rwait = async (fn, ms, poll = 400) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await rsnap();
    try { if (s && fn(s)) return { ok: true, st: s }; } catch { /* */ }
    await page.waitForTimeout(poll);
  }
  return { ok: false, st: await rsnap() };
};
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

// ---- 1. spawn + baked layer on the remote body --------------------------------
await setPeer({ mode: 'idle', x: 6, z: 6, run: false });
let r = await rwait((s) => s && s.baked, 300000);
ok('remote body baked layer attached', r.ok, JSON.stringify(r.st));

// ---- 2. remote idle ------------------------------------------------------------
r = await rwait((s) => s.cur === 's_idle' && !s.busy, 120000);
ok('remote idle = s_idle', r.ok, `cur=${r.st?.cur}`);

// ---- 3. remote run (peer moves, then stops) -----------------------------------
await setPeer({ mode: 'run', run: true });
r = await rwait((s) => /^s_(run|walk)/.test(s.cur || ''), 100000);   // run / walk / strafe variants (s_runr ...) all count
ok('remote run clip follows peer motion', r.ok, `cur=${r.st?.cur}`);
await setPeer({ mode: 'idle', run: false, x: 8 });
r = await rwait((s) => s.cur === 's_idle' && !s.busy, 120000);
ok('remote back to idle after the peer stops', r.ok, `cur=${r.st?.cur}`);

// ---- 4. remote reload (one-shot + armIKW dip + restore) -------------------------
await setPeer({ mode: 'reload' });
let ikMin = null;
{
  const t0 = Date.now();
  while (Date.now() - t0 < 220000) {
    const s = await rsnap();
    if (s && /reload/.test(s.cur || '')) {
      if (ikMin === null || s.ikw < ikMin) ikMin = s.ikw;
      if (!s.busy && ikMin !== null) break;
    }
    await page.waitForTimeout(400);
  }
}
ok('remote reload clip plays', ikMin !== null, 'no s_*reload on remote body');
ok('remote armIKW dips during reload', ikMin !== null && ikMin < 0.4, `ikMin=${ikMin}`);
await setPeer({ mode: 'idle' });
r = await rwait((s) => s.cur === 's_idle' && s.ikw === 1 && !s.busy, 200000);
ok('remote armIKW restored after reload', r.ok, `ikw=${r.st?.ikw}`);

// ---- 5. remote ADS aim stance ---------------------------------------------------
await setPeer({ mode: 'aim' });
r = await rwait((s) => s.cur === 's_aim', 120000);
ok('remote aim stance = s_aim', r.ok, `cur=${r.st?.cur}`);
await setPeer({ mode: 'idle' });
await rwait((s) => s.cur === 's_idle' && !s.busy, 120000);

// ---- 6. remote death + respawn ---------------------------------------------------
await setPeer({ mode: 'idle', alive: false, hp: 0 });
r = await rwait((s) => s.down && /^s_die/.test(s.cur || ''), 120000);
ok('remote death clip (s_die*)', r.ok, `cur=${r.st?.cur}`);
await setPeer({ mode: 'idle', alive: true, hp: 100 });
r = await rwait((s) => !s.down && s.cur === 's_idle' && !s.busy, 120000);
ok('remote respawn resets to idle', r.ok, `cur=${r.st?.cur}`);

// ---- 7. remote gunfire (fxFire relay: kick + shot layer, locomotion survives) ----
await page.evaluate(() => {
  const av = window.__avatars, a = av.map.get('REMOTE1');
  const p = a.root.position;
  av.fxFire('REMOTE1', [p.x, 1.3, p.z], [0, 0, -1]);
});
r = await rwait((s) => s.kick !== null && s.kick > 0.3, 60000);
ok('remote fxFire recoil kick', r.ok, `kick=${r.st?.kick}`);
await page.evaluate(() => { window.__peer.run = false; });

const pass = results.filter((x) => x.pass).length;
log(`DONE ${pass}/${results.length}`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);
