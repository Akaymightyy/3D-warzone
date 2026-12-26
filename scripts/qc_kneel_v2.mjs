/* Kneel QC v2 — numeric axis check (idle vs kneel hips world XYZ on the RECRUIT
   avatar), tight multi-angle captures, and a MOVING cwalk check (the peer must
   actually advance: frame-locked 0.175 m/frame like the MP QC feeder). */
import pw from '/home/z/.npm-global/lib/node_modules/playwright/index.js';

const log = (...a) => console.log('[kneel2]', ...a);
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

await page.evaluate(() => {
  window.__peer = { mode: 'idle', walk: false };
  const orig = window.__r.render.bind(window.__r);
  let f = 0;
  window.__r.render = (...a) => {
    const s = window.__peer;
    f++;
    try {
      window.__avatars.sync([{
        uid: 'RECRUIT_QC', name: 'Kneel QC',
        x: window.__WZ__.controls.position.x + 2.0 + (s.walk ? f * 0.175 : 0), z: window.__WZ__.controls.position.z + 2.0, y: 0,
        ry: Math.PI * 0.75, hp: 100, kills: 0, weapon: 3,
        alive: true, mode: s.mode, sh: 0, op: 'recruit', sld: null
      }]);
    } catch (e) { /* keep rendering */ }
    return orig(...a);
  };
});

const pose = () => page.evaluate(() => {
  const a = window.__avatars.map.get('RECRUIT_QC');
  if (!a || !a._baked || !a.anim) return null;
  const an = a.anim;
  const bones = [];
  a.body.traverse((o) => { if (o.isBone) bones.push(o); });
  const hips = bones.find((b) => /pelvis|hips/i.test(b.name));
  a.body.updateMatrixWorld(true);
  let low = 1e9;
  const v = new window.__WZ__.THREE.Vector3();
  for (const b of bones) { b.getWorldPosition(v); low = Math.min(low, v.y); }
  const hw = hips.getWorldPosition(new window.__WZ__.THREE.Vector3());
  return {
    cur: an.curName, busy: !!an.busy, ikw: +an.armIKW.toFixed(2),
    hips: [+(hw.x - a.root.position.x).toFixed(3), +(hw.y - a.root.position.y).toFixed(3), +(hw.z - a.root.position.z).toFixed(3)],
    lowY: +low.toFixed(3), rootBodyY: +(a.body.position.y).toFixed(3)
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

// orbit hook (close framing on the peer)
await page.evaluate(() => {
  const a = window.__avatars.map.get('RECRUIT_QC');
  window.__orbitTarget = a.root.position;
  window.__orbit = { yaw: 0.7, dist: 1.5, h: 0.75 };
  const orig = window.__r.render.bind(window.__r);
  window.__r.render = ((fn) => (...args) => {
    const o = window.__orbit, t = window.__orbitTarget;
    if (o && t) {
      const cam = window.__WZ__.camera;
      cam.position.set(t.x + Math.sin(o.yaw) * o.dist, t.y + o.h, t.z + Math.cos(o.yaw) * o.dist);
      cam.lookAt(t.x, t.y + 0.75, t.z);
    }
    return fn(...args);
  })(orig);
});
const shot = async (name) => { try { await page.screenshot({ path: `/tmp/animqc/k2_${name}.png`, timeout: 25000 }); log('shot', name); } catch (e) { log('shot fail', name); } };

// 1. idle (shouldered rpg)
let r = await waitP((s) => s && s.cur === 's_rpg_aim' && !s.busy, 300000);
log('idle:', JSON.stringify(r.st));
const idleSt = r.st;
await page.waitForTimeout(1500);
await shot('idle');
await page.evaluate(() => { window.__orbit.dist = 3.4; window.__orbit.h = 1.1; });
await page.waitForTimeout(1200);
await shot('idle_wide');
await page.evaluate(() => { window.__orbit.dist = 1.5; window.__orbit.h = 0.75; });
await page.waitForTimeout(1200);

// 2. kneel via the production crouch path
await page.evaluate(() => { window.__peer.mode = 'crouch'; });
r = await waitP((s) => s.cur === 's_rpg_kneel', 120000);
log('kneel engaged:', JSON.stringify(r.st));
// the crossfade runs in GAME time (0.22s game ~= 5s wall at 1fps): wait for the drop itself
r = await waitP((s) => s.hips[1] < idleSt.hips[1] - 0.3, 120000);
log('kneel settled:', JSON.stringify(r.st));
const kneelSt = r.st;
await page.waitForTimeout(1000);
await shot('kneel_a');
await page.evaluate(() => { window.__orbit.yaw = 2.6; window.__orbit.h = 0.45; });
await page.waitForTimeout(1500);
await shot('kneel_b');

// numeric verdict
if (idleSt && kneelSt) {
  const d = kneelSt.hips.map((v, i) => +(v - idleSt.hips[i]).toFixed(3));
  log('hips delta (kneel - idle):', JSON.stringify(d));
  log('VERDICT: hips drop =', d[1], '(want ~ -0.4..-0.5); lowest bone', kneelSt.lowY, 'vs idle', idleSt.lowY);
}

// 3. crouch-WALK with real motion
await page.evaluate(() => { window.__peer.mode = 'cwalk'; window.__peer.walk = true; });
r = await waitP((s) => s.cur === 's_cwalk' && s.hips[1] < idleSt.hips[1] - 0.3, 150000);
log('cwalk:', JSON.stringify(r.st));
await page.evaluate(() => { window.__peer.mode = 'idle'; window.__peer.walk = false; });
await waitP((s) => s.cur === 's_rpg_aim', 90000);
log('done');
await browser.close();
