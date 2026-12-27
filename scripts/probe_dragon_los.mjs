/* Probe: dragon damage with guaranteed clear LOS (dragon teleported near+high). */
import { chromium } from './lib/pw.mjs';

const log = (...a) => console.log('[probe]', ...a);
const browser = await chromium.launch({ args: ['--no-sandbox', '--use-gl=swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => log('[pageerror]', String(e).slice(0, 220)));

await page.goto('http://localhost:3000/', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__WZ__ && window.__WZ__.controls, null, { timeout: 240000, polling: 250 });
await page.waitForFunction(() => document.getElementById('start') && !document.getElementById('start').classList.contains('hidden'), null, { timeout: 90000, polling: 250 });
log('booted');
await page.evaluate(() => document.getElementById('deploybtn').click());
await page.waitForFunction(() => document.getElementById('start').classList.contains('hidden') && window.__WZ__.game.mode === 'walk', null, { timeout: 60000, polling: 250 });
log('deployed');

const res = await page.evaluate(async () => {
  const { game: g, weapon: w, camera, controls, THREE } = window.__WZ__;
  const d = g.dragon;
  try { await d.ensureLoaded(); } catch (e) { return { err: 'load: ' + e }; }
  if (!d.loaded) return { err: 'not loaded', failed: d.failed };
  if (!d.spawn(10)) return { err: 'spawn failed' };

  // free-fire instrumentation
  const probe = { toD: 0, scan: 0, impact: 0 };
  const dh = g.dragonHit.bind(g);
  g.dragonHit = (...a) => { probe.toD++; return dh(...a); };
  const hs = w._hitscan.bind(w);
  w._hitscan = (def) => { probe.scan++; return hs(def); };
  const im = w._spawnImpact?.bind(w);
  if (im) w._spawnImpact = (...a) => { probe.impact++; return im(...a); };

  const aimExact = (tx, ty, tz) => {
    const eye = new THREE.Vector3(); camera.getWorldPosition(eye);
    const to = new THREE.Vector3(tx - eye.x, ty - eye.y, tz - eye.z);
    controls.yaw = Math.atan2(-to.x, -to.z);
    controls.pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
    camera.rotation.set(controls.pitch, controls.yaw, 0);
    return { dist: +to.length().toFixed(1), pitch: +controls.pitch.toFixed(2) };
  };
  const losUp = () => {
    const origin = new THREE.Vector3(); camera.getWorldPosition(origin);
    const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
    const rc = new THREE.Raycaster(origin, dir, 0.05, 140);
    const wh = rc.intersectObjects(w._solidTargets(), false);
    return wh.length ? +wh[0].distance.toFixed(1) : null;
  };
  const place = () => {                       // park the dragon clear of cover
    const p = g.playerPos;
    d.root.position.set(p.x + 14, 14, p.z - 9);
    d.center = new THREE.Vector3(p.x, 0, p.z);
    d.vel.set(0, 0, 0);
    const lp = d.lockPoint(new THREE.Vector3());
    return aimExact(lp.x, lp.y, lp.z);
  };

  await new Promise((r) => setTimeout(r, 200));
  const hp0 = d.hp;
  const shots = [];
  for (let i = 0; i < 4; i++) {
    const aim = place();
    await new Promise((r) => setTimeout(r, 120));
    const wh = losUp();
    const pre = probe.toD;
    if (w.state) { w.state.reloading = false; w.state.mag = Math.max(w.state.mag ?? 0, 3); }
    w.cooldown = 0; w.switching = -1; w.boltAnim = 0;
    w.tryFire();
    await new Promise((r) => setTimeout(r, 220));
    shots.push({ i, aim, worldHit: wh, hit: probe.toD > pre, hp: d.hp });
  }
  return { hp0, hp1: d.hp, alive: d.alive, calls: probe, shots };
});
log('DRAGON-LOS:', JSON.stringify(res, null, 1));
log(res.err ? `VERDICT DRAGON: SKIP — ${res.err}`
  : (res.hp0 - res.hp1 > 0 ? `VERDICT DRAGON: TAKES DAMAGE OK (loss ${res.hp0 - res.hp1})` : 'VERDICT DRAGON: STILL BLOCKED'));
await browser.close();
