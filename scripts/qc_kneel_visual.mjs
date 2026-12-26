/* QC: s_rpg_kneel VISUAL + INTEGRATION — a RECRUIT peer with the RPG in the real
   game scene. Exercises the production drive path: mode 'crouch' -> locomotion
   'cidle' -> CLASS_ALIAS resolves s_rpg_kneel; mode 'idle' -> s_rpg_aim.
   Captures multi-angle screenshots + numeric pose evidence (hips height,
   lowest body point). The orbit hook drives the game camera pre-render. */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[kneelqc]', ...a);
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

/* RECRUIT peer with the RPG, frame-locked feeder (wall timers starve at ~1fps) */
await page.evaluate(() => {
  window.__peer = { mode: 'idle' };
  const orig = window.__r.render.bind(window.__r);
  window.__r.render = (...a) => {
    const s = window.__peer;
    try {
      window.__avatars.sync([{
        uid: 'RECRUIT_QC', name: 'Kneel QC',
        x: window.__WZ__.controls.position.x + 2.0, z: window.__WZ__.controls.position.z + 2.0, y: 0,
        ry: Math.PI * 0.75, hp: 100, kills: 0, weapon: 3,
        alive: true, mode: s.mode, sh: 0, op: 'recruit', sld: null
      }]);
    } catch (e) { /* keep rendering */ }
    return orig(...a);
  };
});

const pose = () => page.evaluate(() => {
  const a = window.__avatars.map.get('RECRUIT_QC');
  if (!a) return null;
  const an = a.anim;
  if (!a._baked || !an) return { baked: !!a._baked, cur: an ? an.curName : null };
  const bones = [];
  a.body.traverse((o) => { if (o.isBone) bones.push(o); });
  const hips = bones.find((b) => /pelvis|hips/i.test(b.name));
  a.body.updateMatrixWorld(true);
  let low = 1e9, hi = -1e9;
  const v = new window.__WZ__.THREE.Vector3();
  for (const b of bones) { b.getWorldPosition(v); low = Math.min(low, v.y); hi = Math.max(hi, v.y); }
  return {
    baked: true, cur: an.curName, busy: !!an.busy, ikw: +an.armIKW.toFixed(2),
    hipsY: hips ? +(hips.getWorldPosition(new window.__WZ__.THREE.Vector3()).y - a.root.position.y).toFixed(3) : null,
    lowY: +low.toFixed(3), hiY: +hi.toFixed(3), op: a.opId, rootY: +a.root.position.y.toFixed(3)
  };
});
const waitP = async (fn, ms, poll = 400) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await pose();
    try { if (s && fn(s)) return { ok: true, st: s }; } catch { /* */ }
    await page.waitForTimeout(poll);
  }
  return { ok: false, st: await pose() };
};
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

// orbit hook: aim the game camera at the peer before each render
await page.evaluate(() => {
  const a = window.__avatars.map.get('RECRUIT_QC');
  window.__orbitTarget = a.root.position;
  window.__orbit = { yaw: 0.6, dist: 2.6, h: 1.0 };
  const orig = window.__r.render.bind(window.__r);
  window.__r.render = ((fn) => (...args) => {
    const o = window.__orbit, t = window.__orbitTarget;
    if (o && t) {
      const cam = window.__WZ__.camera;
      cam.position.set(t.x + Math.sin(o.yaw) * o.dist, t.y + o.h, t.z + Math.cos(o.yaw) * o.dist);
      cam.lookAt(t.x, t.y + 0.85, t.z);
    }
    return fn(...args);
  })(orig);
});

const shot = async (name) => { try { await page.screenshot({ path: `/tmp/animqc/kneel_${name}.png`, timeout: 25000 }); log('shot', name); } catch (e) { log('shot fail', name, String(e).slice(0, 60)); } };

// ---- 1. baked RECRUIT + shouldered idle ----------------------------------------
let r = await waitP((s) => s && s.baked && s.op === 'recruit' && s.cur === 's_rpg_aim' && !s.busy, 300000);
ok('recruit baked, shouldered rpg idle', r.ok, JSON.stringify(r.st));
const idleRef = r.st;
await page.waitForTimeout(2000);
await shot('idle_shoulder');

// ---- 2. crouch -> kneel (the production path) -----------------------------------
await page.evaluate(() => { window.__peer.mode = 'crouch'; });
r = await waitP((s) => s.cur === 's_rpg_kneel', 120000);
ok('crouch plays s_rpg_kneel (alias path)', r.ok, `cur=${r.st?.cur}`);
await page.waitForTimeout(2500);
const kneelSt = await pose();
log('kneel pose:', JSON.stringify(kneelSt));
ok('kneel hips drop below standing', kneelSt && idleRef && kneelSt.hipsY < idleRef.hipsY - 0.25,
  `hips ${kneelSt?.hipsY} vs idle ${idleRef?.hipsY}`);
ok('kneel keeps launcher grip (armIKW=1)', kneelSt && kneelSt.ikw === 1, `ikw=${kneelSt?.ikw}`);
await shot('kneel_side');
await page.evaluate(() => { window.__orbit.yaw = 2.2; });
await page.waitForTimeout(1800);
await shot('kneel_front');
await page.evaluate(() => { window.__orbit.yaw = 4.0; window.__orbit.h = 0.5; });
await page.waitForTimeout(1800);
await shot('kneel_low3q');

// ---- 3. stand back up (crossfade out) -------------------------------------------
await page.evaluate(() => { window.__peer.mode = 'idle'; });
r = await waitP((s) => s.cur === 's_rpg_aim' && !s.busy, 120000);
ok('stand up returns to s_rpg_aim', r.ok, `cur=${r.st?.cur}`);
await page.evaluate(() => { window.__orbit.h = 1.0; window.__orbit.yaw = 0.6; });
await page.waitForTimeout(1800);
await shot('idle_back');

// ---- 4. crouch-walk keeps the shared cwalk (no kneel-sliding) --------------------
await page.evaluate(() => {
  window.__peer.mode = 'cwalk';
  window.__peerWalkT0 = performance.now();
});
r = await waitP((s) => s.cur === 's_cwalk', 90000);
ok('crouch-walk stays s_cwalk (no kneel drift)', r.ok, `cur=${r.st?.cur}`);
await page.evaluate(() => { window.__peer.mode = 'idle'; });

const pass = results.filter((x) => x.pass).length;
log(`DONE ${pass}/${results.length}`);
await browser.close();
process.exit(pass === results.length ? 0 : 1);
